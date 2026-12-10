/* ══════════════════════════════════════════════════════════════
   Catálogo nuevo: los datos.
   Todo el catálogo llega en 5 consultas en paralelo, sin importar
   cuántos productos haya (nada de una consulta por producto):
   1. productos con sus presentaciones
   2. combos con lo que traen
   3. la tienda con sus categorías y los pedidos nuevos
   4. toul_estado_stock (Agotado / Quedan N, la misma regla de Inventario)
   5. lo vendido en los últimos 14 días (sale_items)
   El stock sale de las columnas que mantienen los triggers de
   inventario. Las ventas anuladas no están: anular borra la venta.
   Los días se cuentan en hora de Colombia (America/Bogota), sin
   importar la hora del equipo.
   ══════════════════════════════════════════════════════════════ */

import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'

const supabase = createClient()

export type EstadoStock = 'agotado' | 'pocas' | 'bien'

export interface Variante {
    id: string
    productoId: string
    nombre: string
    precio: number
    costo: number
    stock: number
    /** Costo promedio tal cual (sin respaldo): el mismo de Inventario */
    cpp: number
    publica: boolean
    estado: EstadoStock | null
}

export interface ItemCombo {
    productoId: string
    varianteId: string | null
    cantidad: number
}

/** Una foto: la grande (detalle, máx. 1200 px) y su miniatura (cuadrículas, ~400 px).
    Las fotos de antes no tienen miniatura (mini = null) */
export interface Foto { url: string; mini: string | null }
export const MAX_FOTOS = 3

export interface Item {
    /** p:<id> o c:<id> */
    clave: string
    id: string
    tipo: 'simple' | 'variantes' | 'combo'
    nombre: string
    /** La foto 1 (la principal): la que usan tarjetas, POS y tienda */
    imagen: string | null
    /** Hasta 3, en orden; la 1 es la principal */
    fotos: Foto[]
    categoriaId: string | null
    activo: boolean
    publico: boolean
    descripcion: string
    referencia: string
    creado: string
    /** Simple y combo */
    precio: number
    /** Costo promedio (simple) */
    costo: number
    /** Unidades (simple) */
    stock: number
    /** Costo promedio tal cual (simple): el mismo de Inventario */
    cpp: number
    estado: EstadoStock | null
    variantes?: Variante[]
    combo?: ItemCombo[]
}

export interface Categoria { id: string; nombre: string }

export interface Ventas {
    /** Unidades por día, de hace 13 días a hoy (días de Colombia) */
    dias: number[]
    /** Plata por día (solo lo vendido suelto) */
    plataDias: number[]
    unidades: number
    plata: number
}

export interface Pedido { id: string; cliente: string; creado: string }

export interface Tienda {
    id: string
    nombre: string
    logo: string | null
    publica: boolean
    categorias: Categoria[]
    pedidosNuevos: Pedido[]
}

export interface DatosCatalogo {
    tienda: Tienda
    items: Item[]
    ventas: Record<string, Ventas>
}

export const DIAS = 14

/* Colombia no cambia la hora en el año: siempre UTC−5 */
const ZONA = 'America/Bogota'
const DIA_MS = 86_400_000
const fechaBogota = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' })
/** Número del día en Colombia (días desde 1970) */
export function diaBogota(fecha: Date | string | number): number {
    const [y, m, d] = fechaBogota.format(new Date(fecha)).split('-').map(Number)
    return Math.round(Date.UTC(y, m - 1, d) / DIA_MS)
}
/** Medianoche de Colombia de ese día, como instante */
const medianocheBogota = (dia: number) => new Date(dia * DIA_MS + 5 * 3_600_000)

/** Medianoche (Colombia) de hace 13 días: los 14 días incluyen hoy */
export function inicioVentana(ahora = new Date()) {
    return medianocheBogota(diaBogota(ahora) - (DIAS - 1))
}

/** Medianoche (Colombia) del primero de los últimos `n` días (incluye hoy) */
export function inicioDias(n: number, ahora = new Date()) {
    return medianocheBogota(diaBogota(ahora) - (n - 1))
}

/** Letras de los últimos 7 días (L M M J V S D); el último es hoy */
export function letrasSemana(ahora = new Date()): string[] {
    const L = ['J', 'V', 'S', 'D', 'L', 'M', 'M'] // 1 ene 1970 fue jueves
    const hoy = diaBogota(ahora)
    return Array.from({ length: 7 }, (_, i) => L[(((hoy - 6 + i) % 7) + 7) % 7])
}

type FilaVariante = { id: string; name: string; sale_price: number; cpp: number; cost_price: number; stock: number; is_active: boolean; is_public: boolean | null }
type FilaProducto = {
    id: string; name: string; sale_price: number; cpp: number; cost_price: number; stock: number; image_url: string | null; photos: unknown
    category_id: string | null; is_active: boolean; is_public: boolean; description: string | null; reference: string | null; created_at: string
    variantes: FilaVariante[] | null
}
type FilaCombo = {
    id: string; name: string; sale_price: number; image_url: string | null; photos: unknown; category_id: string | null; is_active: boolean; is_public: boolean
    description: string | null; reference: string | null; created_at: string
    combo_items: { product_id: string | null; variant_id: string | null; quantity: number }[] | null
}
type FilaVenta = { product_id: string | null; variant_id: string | null; combo_id: string | null; quantity: number; unit_price: number; sales: { created_at: string } | { created_at: string }[] | null }

const n = (x: unknown) => Number(x) || 0

/** sale_items de la ventana, de a 1000 (el tope de Supabase por consulta) */
async function ventasDeLaVentana(storeId: string, desde: Date): Promise<FilaVenta[]> {
    const filas: FilaVenta[] = []
    for (let pagina = 0; ; pagina++) {
        const { data, error } = await supabase.from('sale_items')
            .select('product_id, variant_id, combo_id, quantity, unit_price, sales!inner(created_at)')
            .eq('store_id', storeId).gte('sales.created_at', desde.toISOString())
            .order('id').range(pagina * 1000, pagina * 1000 + 999)
        if (error) throw error
        filas.push(...((data ?? []) as unknown as FilaVenta[]))
        if (!data || data.length < 1000) return filas
    }
}

/** La lista guardada; si está vacía, la foto de siempre es la foto 1 (las de antes no se tocan) */
export function fotosDe(photos: unknown, imageUrl: string | null): Foto[] {
    const lista = Array.isArray(photos)
        ? photos.flatMap(f => (f && typeof f === 'object' && typeof (f as Foto).url === 'string'
            ? [{ url: (f as Foto).url, mini: typeof (f as Foto).mini === 'string' ? (f as Foto).mini : null }] : []))
        : []
    if (lista.length) return lista.slice(0, MAX_FOTOS)
    return imageUrl ? [{ url: imageUrl, mini: null }] : []
}

const mismasFotos = (a: Foto[], b: Foto[]) =>
    a.length === b.length && a.every((f, i) => f.url === b[i].url && f.mini === b[i].mini)

async function cargar(storeId: string): Promise<DatosCatalogo> {
    const desde = inicioVentana()
    const hace3Dias = new Date(Date.now() - 3 * 86400000).toISOString()

    const [productosR, combosR, tiendaR, estadosR, ventasFilas] = await Promise.all([
        supabase.from('products')
            .select('id, name, sale_price, cpp, cost_price, stock, image_url, photos, category_id, is_active, is_public, description, reference, created_at, variantes:product_variants(id, name, sale_price, cpp, cost_price, stock, is_active, is_public)')
            .eq('store_id', storeId),
        supabase.from('combos')
            .select('id, name, sale_price, image_url, photos, category_id, is_active, is_public, description, reference, created_at, combo_items(product_id, variant_id, quantity)')
            .eq('store_id', storeId),
        supabase.from('stores')
            .select('id, name, logo_url, catalog_public, product_categories(id, name, sort_order), pedidos(id, cliente_nombre, created_at)')
            .eq('id', storeId)
            .eq('pedidos.estado', 'nuevo').gte('pedidos.created_at', hace3Dias)
            .single(),
        supabase.rpc('toul_estado_stock'),
        ventasDeLaVentana(storeId, desde),
    ])
    if (productosR.error) throw productosR.error
    if (combosR.error) throw combosR.error
    if (tiendaR.error) throw tiendaR.error
    if (estadosR.error) throw estadosR.error

    // Agotado / pocas de cada producto y presentación
    const estadoDe = new Map<string, EstadoStock>()
    for (const e of (estadosR.data ?? []) as { product_id: string; variant_id: string | null; estado: EstadoStock }[]) {
        estadoDe.set(e.variant_id ?? e.product_id, e.estado)
    }

    const productoDeVariante = new Map<string, string>()
    const items: Item[] = []

    for (const p of (productosR.data ?? []) as unknown as FilaProducto[]) {
        const variantes: Variante[] = (p.variantes ?? []).filter(v => v.is_active).map(v => {
            productoDeVariante.set(v.id, p.id)
            return {
                id: v.id, productoId: p.id, nombre: v.name, precio: n(v.sale_price),
                costo: n(v.cpp) || n(v.cost_price), stock: n(v.stock), cpp: n(v.cpp), publica: v.is_public !== false,
                estado: estadoDe.get(v.id) ?? null,
            }
        }).sort((a, b) => a.precio - b.precio || a.nombre.localeCompare(b.nombre, 'es'))
        for (const v of p.variantes ?? []) productoDeVariante.set(v.id, p.id)
        items.push({
            clave: `p:${p.id}`, id: p.id, tipo: variantes.length ? 'variantes' : 'simple',
            nombre: p.name, imagen: p.image_url, fotos: fotosDe(p.photos, p.image_url), categoriaId: p.category_id,
            activo: p.is_active, publico: p.is_public, descripcion: p.description ?? '', referencia: p.reference ?? '',
            creado: p.created_at, precio: n(p.sale_price), costo: n(p.cpp) || n(p.cost_price), stock: n(p.stock),
            cpp: n(p.cpp), estado: estadoDe.get(p.id) ?? null,
            variantes: variantes.length ? variantes : undefined,
        })
    }

    for (const c of (combosR.data ?? []) as unknown as FilaCombo[]) {
        items.push({
            clave: `c:${c.id}`, id: c.id, tipo: 'combo', nombre: c.name, imagen: c.image_url, fotos: fotosDe(c.photos, c.image_url), categoriaId: c.category_id,
            activo: c.is_active, publico: c.is_public, descripcion: c.description ?? '', referencia: c.reference ?? '',
            creado: c.created_at, precio: n(c.sale_price), costo: 0, stock: 0, cpp: 0, estado: null,
            combo: (c.combo_items ?? []).map(ci => ({
                productoId: ci.product_id ?? productoDeVariante.get(ci.variant_id ?? '') ?? '',
                varianteId: ci.variant_id, cantidad: n(ci.quantity) || 1,
            })),
        })
    }

    // Últimos 14 días. Unidades: lo suelto + lo que salió dentro de combos
    // (igual que toul_unidades_vendidas, la fuente de Inventario). Plata: solo
    // lo suelto; la plata del combo queda en el combo (SPEC §10.2)
    const partesDe = new Map(items.filter(i => i.tipo === 'combo').map(i => [i.id, i.combo ?? []]))
    const hoy = diaBogota(new Date())
    const ventas: Record<string, Ventas> = {}
    const sumar = (clave: string, dia: number, unidades: number, plata: number) => {
        const v = (ventas[clave] ??= { dias: Array(DIAS).fill(0), plataDias: Array(DIAS).fill(0), unidades: 0, plata: 0 })
        v.dias[dia] += unidades
        v.plataDias[dia] += plata
        v.unidades += unidades
        v.plata += plata
    }
    for (const f of ventasFilas) {
        const venta = Array.isArray(f.sales) ? f.sales[0] : f.sales
        if (!venta) continue
        const atras = hoy - diaBogota(venta.created_at)
        if (atras < 0 || atras > DIAS - 1) continue
        const dia = DIAS - 1 - atras
        const cantidad = n(f.quantity)
        if (f.combo_id) {
            sumar(`c:${f.combo_id}`, dia, cantidad, cantidad * n(f.unit_price))
            for (const parte of partesDe.get(f.combo_id) ?? []) {
                if (parte.productoId) sumar(`p:${parte.productoId}`, dia, parte.cantidad * cantidad, 0)
            }
        } else if (f.product_id) {
            sumar(`p:${f.product_id}`, dia, cantidad, cantidad * n(f.unit_price))
        }
    }

    const t = tiendaR.data as unknown as {
        id: string; name: string; logo_url: string | null; catalog_public: boolean | null
        product_categories: { id: string; name: string; sort_order: number | null }[] | null
        pedidos: { id: string; cliente_nombre: string; created_at: string }[] | null
    }
    const tienda: Tienda = {
        id: t.id, nombre: t.name, logo: t.logo_url, publica: !!t.catalog_public,
        categorias: (t.product_categories ?? [])
            .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'es'))
            .map(c => ({ id: c.id, nombre: c.name })),
        pedidosNuevos: (t.pedidos ?? [])
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map(p => ({ id: p.id, cliente: p.cliente_nombre, creado: p.created_at })),
    }

    return { tienda, items, ventas }
}

/* Copia del último catálogo en este equipo: al volver a abrir la app los
   productos salen en la primera pintura y se actualizan solos detrás.
   Empieza por "toul": se borra al cambiar de cuenta (limpiarCuenta). */
const COPIA = 'toul-catalogo-copia'

export function leerCopia(): { storeId: string; datos: DatosCatalogo } | null {
    try {
        const c = JSON.parse(localStorage.getItem(COPIA) ?? 'null')
        return c && typeof c.storeId === 'string' && c.datos?.items ? c : null
    } catch { return null }
}

function guardarCopia(storeId: string, datos: DatosCatalogo) {
    try { localStorage.setItem(COPIA, JSON.stringify({ storeId, datos, t: Date.now() })) } catch { /* sin espacio o bloqueado */ }
}

/** La llave del catálogo en SWR (la caja la refresca después de vender) */
export const LLAVE = 'catalogo-nuevo'

/**
 * Todo el catálogo. `activo` en falso no pide nada (la otra vista está en pantalla).
 * La copia del equipo se ve de una, pero siempre se vuelve a pedir: al abrir,
 * al volver a la app y después de cada venta (la caja avisa con esta misma
 * llave). La copia nunca se usa para vender.
 */
export function useCatalogo(storeId: string | null, activo: boolean, copia: DatosCatalogo | undefined) {
    return useSWR(activo && storeId ? [LLAVE, storeId] : null, ([, id]) => cargar(id as string), {
        revalidateOnMount: true,
        revalidateOnFocus: true,
        focusThrottleInterval: 2000,
        revalidateOnReconnect: true,
        dedupingInterval: 1000,
        keepPreviousData: true,
        fallbackData: activo ? copia : undefined,
        onSuccess: datos => { if (storeId) guardarCopia(storeId, datos) },
    })
}
/** Lo que se ve apenas se toca Guardar (el servidor confirma detrás) */
export function aplicarEdicion(d: DatosCatalogo, item: Item, e: Edicion): DatosCatalogo {
    const nuevo: Item = {
        ...item, nombre: e.nombre.trim(), categoriaId: e.categoriaId, imagen: e.fotos[0]?.url ?? null, fotos: e.fotos,
        descripcion: e.descripcion.trim(), referencia: e.referencia.trim(),
    }
    if (item.tipo !== 'variantes') nuevo.precio = Math.round(e.precio)
    if (item.tipo === 'combo') nuevo.combo = (e.partes ?? []).map(p => ({ ...p }))
    if (item.tipo === 'variantes' && e.variantes) {
        const antes = new Map((item.variantes ?? []).map(v => [v.id, v]))
        nuevo.variantes = e.variantes.filter(v => v.nombre.trim()).map((v, i): Variante => {
            const previa = v.id ? antes.get(v.id) : undefined
            return previa
                ? { ...previa, nombre: v.nombre.trim(), precio: Math.round(v.precio), publica: v.publica }
                : { id: `nueva-${i}`, productoId: item.id, nombre: v.nombre.trim(), precio: Math.round(v.precio), costo: 0, stock: 0, cpp: 0, publica: v.publica, estado: 'agotado' }
        }).sort((a, b) => a.precio - b.precio || a.nombre.localeCompare(b.nombre, 'es'))
    }
    return { ...d, items: d.items.map(i => (i.clave === item.clave ? nuevo : i)) }
}

/** El interruptor "En tu tienda" cambia apenas se toca */
export function aplicarEnTienda(d: DatosCatalogo, item: Item, publico: boolean): DatosCatalogo {
    return { ...d, items: d.items.map(i => (i.clave === item.clave ? { ...i, publico } : i)) }
}

/* ══════════════════════════════════════════════════════════════
   Guardar. Cada función lanza el error tal cual; la pantalla lo
   explica con explainError.
   ══════════════════════════════════════════════════════════════ */

/* Fotos: se achican en el celular antes de subirlas. Grande (lado largo
   máx. 1200 px) para el detalle y miniatura (lado corto ~400 px) para las
   cuadrículas; WebP si el navegador sabe hacerlo, si no JPEG; cada una
   intenta quedar por debajo de ~200 KB bajando la calidad. */

const LADO_GRANDE = 1200
const LADO_MINI = 400
const PESO_MAX = 200 * 1024

async function abrirImagen(file: File): Promise<{ fuente: CanvasImageSource; w: number; h: number; cerrar: () => void }> {
    if (typeof createImageBitmap === 'function') {
        try {
            // Respeta la orientación de la foto del celular
            const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
            return { fuente: bmp, w: bmp.width, h: bmp.height, cerrar: () => bmp.close() }
        } catch { /* sigue con <img> */ }
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    try { await img.decode() } catch { URL.revokeObjectURL(url); throw new Error('No se pudo leer la foto.') }
    return { fuente: img, w: img.naturalWidth, h: img.naturalHeight, cerrar: () => URL.revokeObjectURL(url) }
}

const aBlob = (canvas: HTMLCanvasElement, tipo: string, calidad: number) =>
    new Promise<Blob | null>(r => canvas.toBlob(r, tipo, calidad))

async function codificar(fuente: CanvasImageSource, w: number, h: number): Promise<Blob> {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w))
    canvas.height = Math.max(1, Math.round(h))
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(fuente, 0, 0, canvas.width, canvas.height)
    let ultimo: Blob | null = null
    for (const q of [0.82, 0.74, 0.66, 0.58, 0.5]) {
        let b = await aBlob(canvas, 'image/webp', q)
        // Safari viejo devuelve PNG cuando no sabe hacer WebP
        if (!b || b.type !== 'image/webp') b = await aBlob(canvas, 'image/jpeg', q)
        if (!b) break
        ultimo = b
        if (b.size <= PESO_MAX) break
    }
    if (!ultimo) throw new Error('No se pudo preparar la foto.')
    return ultimo
}

async function subirBlob(path: string, blob: Blob): Promise<string> {
    // Cada archivo tiene nombre único y nunca cambia: el celular lo guarda un año
    const { error } = await supabase.storage.from('product-images').upload(path, blob, { upsert: false, contentType: blob.type, cacheControl: '31536000' })
    if (error) throw error
    return supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl
}

/** Achica y sube una foto (grande + miniatura) a la carpeta de la tienda */
export async function subirFoto(storeId: string, file: File): Promise<Foto> {
    const { fuente, w, h, cerrar } = await abrirImagen(file)
    try {
        const kG = Math.min(1, LADO_GRANDE / Math.max(w, h))
        const kM = Math.min(1, LADO_MINI / Math.min(w, h), (LADO_MINI * 2) / Math.max(w, h))
        const [grande, mini] = await Promise.all([codificar(fuente, w * kG, h * kG), codificar(fuente, w * kM, h * kM)])
        const base = `${storeId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const ext = (b: Blob) => (b.type === 'image/webp' ? 'webp' : 'jpg')
        const [url, urlMini] = await Promise.all([subirBlob(`${base}.${ext(grande)}`, grande), subirBlob(`${base}-mini.${ext(mini)}`, mini)])
        return { url, mini: urlMini }
    } finally { cerrar() }
}

export async function crearCategoria(storeId: string, nombre: string): Promise<Categoria> {
    const { data, error } = await supabase.from('product_categories')
        .insert({ store_id: storeId, name: nombre.trim() }).select('id, name').single()
    if (error) throw error
    return { id: data.id, nombre: data.name }
}

export interface NuevoBase {
    nombre: string
    categoriaId: string | null
    fotos: Foto[]
    publico: boolean
    descripcion: string
    referencia: string
}

/** Producto de un solo precio. Las unidades de hoy entran como Inventario inicial */
export async function crearSimple(storeId: string, base: NuevoBase, precio: number, costo: number, unidades: number): Promise<string> {
    const { data, error } = await supabase.from('products').insert({
        store_id: storeId, name: base.nombre.trim(), category_id: base.categoriaId,
        sale_price: Math.round(precio), cost_price: Math.round(costo), cpp: Math.round(costo), stock: 0,
        image_url: base.fotos[0]?.url ?? null, photos: base.fotos, is_active: true, is_public: base.publico,
        description: base.descripcion.trim() || null, reference: base.referencia.trim() || null,
    }).select('id').single()
    if (error) throw error
    if (unidades > 0) {
        const { error: e2 } = await supabase.rpc('toul_stock_inicial', {
            p_product_id: data.id, p_variant_id: null, p_cantidad: Math.round(unidades), p_costo: Math.round(costo),
        })
        if (e2) throw e2
    }
    return data.id
}

/** Las unidades de cada presentación entran como Inventario inicial con su costo (dentro de la misma
    función, por toul_stock_inicial): el costo promedio queda en lo que costó */
export async function crearConPresentaciones(base: NuevoBase, atributo: string, presentaciones: { nombre: string; precio: number; unidades: number; costo: number }[]): Promise<string> {
    const { data, error } = await supabase.rpc('toul_create_variant_product', {
        payload: {
            name: base.nombre.trim(), categoryId: base.categoriaId, imageUrl: base.fotos[0]?.url ?? null,
            description: base.descripcion.trim(), reference: base.referencia.trim(), isPublic: base.publico,
            attributes: [atributo],
            variants: presentaciones.map(p => ({ name: p.nombre, price: Math.round(p.precio), cost: Math.max(0, Math.round(p.costo)), stock: Math.max(0, Math.round(p.unidades)) })),
        },
    })
    if (error) throw error
    const id = (data as { productId: string }).productId
    // Las fotos 2 y 3 (la 1 ya va como imageUrl): si esto falla, el producto queda con su foto principal
    if (base.fotos.length > 1) await supabase.from('products').update({ photos: base.fotos }).eq('id', id)
    return id
}

const partesPayload = (partes: ItemCombo[]) =>
    partes.map(p => ({ productId: p.varianteId ? null : p.productoId, variantId: p.varianteId, quantity: p.cantidad }))

export async function crearCombo(storeId: string, base: NuevoBase, precio: number, partes: ItemCombo[]): Promise<string> {
    const { data, error } = await supabase.from('combos').insert({
        store_id: storeId, name: base.nombre.trim(), sale_price: Math.round(precio),
        image_url: base.fotos[0]?.url ?? null, photos: base.fotos,
        category_id: base.categoriaId, is_active: true, is_public: base.publico,
    }).select('id').single()
    if (error) throw error
    const { error: e2 } = await supabase.rpc('toul_guardar_combo', {
        payload: {
            comboId: data.id, name: base.nombre.trim(), categoryId: base.categoriaId, price: Math.round(precio),
            imageUrl: base.fotos[0]?.url ?? null, description: base.descripcion.trim(), reference: base.referencia.trim(),
            isPublic: base.publico, items: partesPayload(partes),
        },
    })
    if (e2) {
        // Sin lo que trae no queda un combo a medias
        await supabase.from('combos').delete().eq('id', data.id)
        throw e2
    }
    return data.id
}

export interface Edicion {
    nombre: string
    precio: number
    categoriaId: string | null
    descripcion: string
    referencia: string
    fotos: Foto[]
    variantes: { id: string | null; nombre: string; precio: number; publica: boolean }[] | null
    partes: ItemCombo[] | null
}

export async function guardarEdicion(storeId: string, item: Item, e: Edicion): Promise<void> {
    const fotosCambiaron = !mismasFotos(item.fotos, e.fotos)
    if (item.tipo === 'combo') {
        // Primero la lista: la base deja image_url = foto 1 y la función de abajo ya no la cambia
        if (fotosCambiaron) {
            const { error: ef } = await supabase.from('combos').update({ photos: e.fotos, image_url: e.fotos[0]?.url ?? null }).eq('id', item.id)
            if (ef) throw ef
        }
        const { error } = await supabase.rpc('toul_guardar_combo', {
            payload: {
                comboId: item.id, name: e.nombre.trim(), categoryId: e.categoriaId, price: Math.round(e.precio),
                imageUrl: e.fotos[0]?.url ?? null, description: e.descripcion.trim(), reference: e.referencia.trim(),
                isPublic: item.publico, items: partesPayload(e.partes ?? []),
            },
        })
        if (error) throw error
        return
    }

    const cambios: Record<string, unknown> = {
        name: e.nombre.trim(), category_id: e.categoriaId,
        description: e.descripcion.trim() || null, reference: e.referencia.trim() || null,
    }
    if (fotosCambiaron) { cambios.photos = e.fotos; cambios.image_url = e.fotos[0]?.url ?? null }
    if (item.tipo === 'simple') cambios.sale_price = Math.round(e.precio)
    const { error } = await supabase.from('products').update(cambios).eq('id', item.id)
    if (error) throw error

    if (item.tipo === 'variantes' && e.variantes) {
        const antes = new Map((item.variantes ?? []).map(v => [v.id, v]))
        const trabajos: PromiseLike<{ error: unknown }>[] = []
        for (const v of e.variantes) {
            const nombre = v.nombre.trim()
            if (!nombre) continue
            const previa = v.id ? antes.get(v.id) : null
            if (previa) {
                if (previa.nombre !== nombre || previa.precio !== v.precio || previa.publica !== v.publica) {
                    trabajos.push(supabase.from('product_variants')
                        .update({ name: nombre, sale_price: Math.round(v.precio), is_public: v.publica }).eq('id', previa.id))
                }
            } else {
                trabajos.push(supabase.from('product_variants').insert({
                    store_id: storeId, product_id: item.id, name: nombre, sale_price: Math.round(v.precio),
                    cost_price: 0, cpp: 0, is_active: true, is_public: v.publica,
                }))
            }
        }
        for (const r of await Promise.all(trabajos)) if (r.error) throw r.error
    }
}

/** Esconder (archivar) o volver a mostrar: sale de Catálogo, POS e Inventario */
export async function cambiarActivo(item: Item, activo: boolean) {
    const { error } = item.tipo === 'combo'
        ? await supabase.rpc('toul_set_combo_active', { p_combo_id: item.id, p_active: activo })
        : await supabase.rpc('toul_set_product_active', { p_product_id: item.id, p_active: activo })
    if (error) throw error
}

/** "En tu tienda": solo la tienda del cliente */
export async function cambiarEnTienda(item: Item, publico: boolean) {
    const { error } = await supabase.from(item.tipo === 'combo' ? 'combos' : 'products')
        .update({ is_public: publico }).eq('id', item.id)
    if (error) throw error
}
