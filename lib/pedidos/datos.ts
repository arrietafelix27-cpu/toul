import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'
import type { Item } from '@/lib/catalogo/datos'

/* ══════════════════════════════════════════════════════════════
   Pedidos (SPEC §4). Estados: nuevo, vendido y cancelado. Un pedido
   Nuevo con más de 3 días queda archivado: no sale en el aviso ni en
   la lista (no hace falta guardarlo, se mira la fecha).
   ══════════════════════════════════════════════════════════════ */

const supabase = createClient()

export type EstadoPedido = 'nuevo' | 'vendido' | 'cancelado'

export interface LineaPedidoDB {
    id: string
    productoId: string | null
    varianteId: string | null
    comboId: string | null
    nombre: string
    presentacion: string | null
    cantidad: number
    precio: number
    subtotal: number
}

export interface PedidoDB {
    id: string
    codigo: string
    estado: EstadoPedido
    cliente: string
    entrega: 'envio' | 'recojo'
    direccion: string | null
    nota: string | null
    total: number
    creado: string
    ventaId: string | null
    lineas: LineaPedidoDB[]
}

export const DIAS_ARCHIVO = 3
const DIA_MS = 86_400_000
/** Un Nuevo de hace más de 3 días ya está archivado */
export const archivado = (p: Pick<PedidoDB, 'estado' | 'creado'>, ahora = Date.now()) =>
    p.estado === 'nuevo' && ahora - new Date(p.creado).getTime() > DIAS_ARCHIVO * DIA_MS

async function cargar(storeId: string): Promise<PedidoDB[]> {
    const desde = new Date(Date.now() - 30 * DIA_MS).toISOString()
    const { data, error } = await supabase.from('pedidos')
        .select('id, codigo, estado, cliente_nombre, entrega, direccion, nota, total, created_at, sale_id, pedido_items(id, product_id, variant_id, combo_id, nombre, presentacion, cantidad, precio, subtotal)')
        .eq('store_id', storeId).gte('created_at', desde)
        .order('created_at', { ascending: false }).limit(80)
    if (error) throw error
    return (data ?? []).map(p => ({
        id: p.id, codigo: p.codigo, estado: p.estado as EstadoPedido, cliente: p.cliente_nombre,
        entrega: p.entrega as 'envio' | 'recojo', direccion: p.direccion, nota: p.nota,
        total: Math.round(Number(p.total)), creado: p.created_at, ventaId: p.sale_id,
        lineas: ((p.pedido_items ?? []) as {
            id: string; product_id: string | null; variant_id: string | null; combo_id: string | null
            nombre: string; presentacion: string | null; cantidad: number; precio: number; subtotal: number
        }[]).map(l => ({
            id: l.id, productoId: l.product_id, varianteId: l.variant_id, comboId: l.combo_id,
            nombre: l.nombre, presentacion: l.presentacion, cantidad: l.cantidad,
            precio: Math.round(Number(l.precio)), subtotal: Math.round(Number(l.subtotal)),
        })),
    })).filter(p => !archivado(p))
}

export const LLAVE_PEDIDOS = 'pedidos'

export function usePedidos(storeId: string | null, activo: boolean) {
    return useSWR(activo && storeId ? [LLAVE_PEDIDOS, storeId] : null, ([, id]) => cargar(id as string), {
        revalidateOnFocus: true, keepPreviousData: true, dedupingInterval: 1000,
    })
}

export async function cancelarPedido(id: string) {
    const { error } = await supabase.rpc('toul_pedido_estado', { p_pedido: id, p_estado: 'cancelado' })
    if (error) throw error
}

/* ── De pedido a venta ───────────────────────────────────────── */

/** La línea del carrito de la caja: 'producto', 'producto:presentación' o 'combo:id' */
export function llaveCaja(l: LineaPedidoDB): string | null {
    if (l.comboId) return `combo:${l.comboId}`
    if (!l.productoId) return null
    return l.varianteId ? `${l.productoId}:${l.varianteId}` : l.productoId
}

/** El carrito de la caja con lo que pidió (null si algo ya no existe) */
export function carritoDe(p: PedidoDB): Record<string, number> | null {
    const carrito: Record<string, number> = {}
    for (const l of p.lineas) {
        const k = llaveCaja(l)
        if (!k) return null
        carrito[k] = (carrito[k] ?? 0) + l.cantidad
    }
    return carrito
}

/**
 * Lo que no alcanza con el stock de hoy (los combos piden de sus partes).
 * Vacío si todo alcanza. Nada sin stock se vende.
 */
export function faltantes(p: PedidoDB, items: Item[]): string[] {
    const porId = new Map(items.map(i => [i.id, i]))
    const pide = new Map<string, number>()
    const sumar = (k: string, n: number) => pide.set(k, (pide.get(k) ?? 0) + n)
    const faltan = new Set<string>()
    for (const l of p.lineas) {
        if (l.comboId) {
            const combo = porId.get(l.comboId)
            if (!combo?.activo || !combo.combo?.length) { faltan.add(l.nombre); continue }
            for (const parte of combo.combo) sumar(parte.varianteId ?? parte.productoId, parte.cantidad * l.cantidad)
        } else if (l.productoId) {
            const prod = porId.get(l.productoId)
            if (!prod?.activo) { faltan.add(l.nombre); continue }
            sumar(l.varianteId ?? l.productoId, l.cantidad)
        } else faltan.add(l.nombre)
    }
    const stockDe = (k: string): { nombre: string; stock: number } | null => {
        const prod = porId.get(k)
        if (prod) return { nombre: prod.nombre, stock: prod.stock }
        for (const it of items) {
            const v = it.variantes?.find(x => x.id === k)
            if (v) return { nombre: `${it.nombre} ${v.nombre}`, stock: v.stock }
        }
        return null
    }
    for (const [k, n] of pide) {
        const s = stockDe(k)
        if (!s) faltan.add('un producto que ya no existe')
        else if (s.stock < n) faltan.add(s.nombre)
    }
    return [...faltan]
}

/* El pedido que va camino a la caja: la caja lo lee al abrir y, si la
   venta sale con esas líneas, el pedido pasa a Vendido. */
const LLAVE_CAJA = 'toul-pedido-en-caja'
const CARRITO_CAJA = 'toul_pos_cart'
const VIDA_MS = 12 * 60 * 60 * 1000

/** Lo que el pedido le prometió al cliente por cada línea de la caja */
export interface PrecioPedido { nombre: string; precio: number; cantidad: number }

export interface PedidoEnCaja {
    pedidoId: string; codigo: string; carrito: Record<string, number>; clienteId: string | null; guardado: number
    precios?: Record<string, PrecioPedido>
}

/** ¿La caja tiene una venta empezada? */
export function cajaOcupada(): boolean {
    try {
        const raw = localStorage.getItem(CARRITO_CAJA)
        if (!raw) return false
        const v = JSON.parse(raw) as { cart?: Record<string, number>; savedAt?: number }
        return !!v.cart && Object.keys(v.cart).length > 0 && !!v.savedAt && Date.now() - v.savedAt < VIDA_MS
    } catch { return false }
}

/** Deja el carrito listo en la caja (el mismo que la caja guarda al vender) */
export function llevarACaja(p: PedidoDB, carrito: Record<string, number>, clienteId: string | null) {
    const ahora = Date.now()
    localStorage.setItem(CARRITO_CAJA, JSON.stringify({ cart: carrito, savedAt: ahora }))
    const precios: Record<string, PrecioPedido> = {}
    for (const l of p.lineas) {
        const k = llaveCaja(l)
        if (!k) continue
        const nombre = l.presentacion ? `${l.nombre} · ${l.presentacion}` : l.nombre
        precios[k] = { nombre, precio: Math.round(l.precio), cantidad: (precios[k]?.cantidad ?? 0) + l.cantidad }
    }
    const enCaja: PedidoEnCaja = { pedidoId: p.id, codigo: p.codigo, carrito, clienteId, guardado: ahora, precios }
    localStorage.setItem(LLAVE_CAJA, JSON.stringify(enCaja))
}

export function pedidoEnCaja(): PedidoEnCaja | null {
    try {
        const raw = localStorage.getItem(LLAVE_CAJA)
        if (!raw) return null
        const v = JSON.parse(raw) as PedidoEnCaja
        if (!v.pedidoId || Date.now() - v.guardado > VIDA_MS) { localStorage.removeItem(LLAVE_CAJA); return null }
        return v
    } catch { return null }
}

export interface CambioDePrecio { nombre: string; pedido: number; hoy: number }

/**
 * ¿La caja cobra distinto de lo que el pedido le prometió al cliente?
 * La caja solo cobra el precio de hoy (process_sale rechaza otro), así
 * que lo que el pedido salió más barato se cobra como descuento.
 * diferencia > 0: hoy cuesta más que en el pedido (ese es el descuento).
 */
export function diferenciaPedido(p: PedidoEnCaja, hoy: Record<string, { precio: number; cantidad: number }>) {
    const cambios: CambioDePrecio[] = []
    let diferencia = 0
    for (const [k, prom] of Object.entries(p.precios ?? {})) {
        const h = hoy[k]
        if (!h || h.precio === prom.precio) continue
        cambios.push({ nombre: prom.nombre, pedido: prom.precio, hoy: h.precio })
        diferencia += (h.precio - prom.precio) * Math.min(h.cantidad, prom.cantidad)
    }
    return { cambios, diferencia: Math.round(diferencia) }
}

const soltar = () => { try { localStorage.removeItem(LLAVE_CAJA) } catch { /* nada */ } }

/**
 * Después de una venta: si lleva todas las líneas del pedido, el pedido
 * pasa a Vendido con esa venta (y su cliente). Sin internet la venta queda
 * en la fila y el pedido sigue Nuevo.
 */
export async function ventaHecha(ventaId: string | null, vendido: Record<string, number>, clienteId: string | null) {
    const p = pedidoEnCaja()
    if (!p) return
    const lleva = Object.keys(p.carrito).every(k => (vendido[k] ?? 0) > 0)
    if (!lleva) return
    soltar()
    if (!ventaId) return
    const { error } = await supabase.rpc('toul_pedido_estado', {
        p_pedido: p.pedidoId, p_estado: 'vendido', p_sale_id: ventaId, p_customer_id: clienteId,
    })
    if (error) console.error('No se pudo marcar el pedido como vendido', error)
}
