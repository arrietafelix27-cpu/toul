/* ══════════════════════════════════════════════════════════════
   Catálogo nuevo: formatos y reglas de lo que dice cada tarjeta.
   Ver diseno/catalogo/nuevo/SPEC.md §2 y prototipos/catalogo-celular.html.
   Todo número que llega a pantalla pasa por Math.round.
   ══════════════════════════════════════════════════════════════ */

import { formatCOP } from '@/lib/utils'
import type { Item, ItemCombo, Variante } from './datos'

export const plata = (n: number) => formatCOP(Math.round(n || 0))

/** "120.000" para los campos de precio (vacío si es 0) */
export const miles = (n: number) => (n ? Math.round(n).toLocaleString('es-CO') : '')

/** Solo los dígitos de lo que escribió */
export const digitos = (texto: string) => parseInt(String(texto).replace(/\D/g, ''), 10) || 0

export const unidadesTexto = (n: number, uno: string, varios: string) => `${Math.round(n)} ${n === 1 ? uno : varios}`

/* ── Tono de cada producto sin foto ────────────────────────── */

/** Colores de la app (sin escribir ninguno a mano). El mismo producto siempre cae en el mismo */
const TONOS = [
    'var(--toul-secondary)',
    'var(--toul-info)',
    'var(--toul-warning)',
    'var(--toul-accent)',
    'var(--toul-error)',
    'var(--toul-accent-claro)',
]
export function tonoDe(id: string): string {
    let h = 0
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
    return TONOS[Math.abs(h) % TONOS.length]
}

export type Forma = 'tubo' | 'frasco' | 'caja'
export const formaDe = (item: Pick<Item, 'tipo'>): Forma =>
    item.tipo === 'combo' ? 'caja' : item.tipo === 'variantes' ? 'frasco' : 'tubo'

/* ── Lo que vale y lo que queda ────────────────────────────── */

export type Busqueda = (productoId: string, varianteId: string | null) => { item: Item; variante: Variante | null } | null

/** Precio de una parte del combo */
export function precioParte(parte: ItemCombo, buscar: Busqueda): number {
    const r = buscar(parte.productoId, parte.varianteId)
    if (!r) return 0
    return r.variante ? r.variante.precio : r.item.precio
}
/** Costo promedio de una parte del combo */
export function costoParte(parte: ItemCombo, buscar: Busqueda): number {
    const r = buscar(parte.productoId, parte.varianteId)
    if (!r) return 0
    return r.variante ? r.variante.costo : r.item.costo
}
/** Unidades que hay de una parte del combo (escondida o borrada = 0) */
export function stockParte(parte: ItemCombo, buscar: Busqueda): number {
    const r = buscar(parte.productoId, parte.varianteId)
    if (!r || !r.item.activo) return 0
    return Math.max(0, r.variante ? r.variante.stock : r.item.stock)
}
export function nombreParte(parte: ItemCombo, buscar: Busqueda): string {
    const r = buscar(parte.productoId, parte.varianteId)
    if (!r) return 'Producto borrado'
    return r.item.nombre + (r.variante ? ` ${r.variante.nombre}` : '')
}

export const porSeparado = (partes: ItemCombo[], buscar: Busqueda) =>
    partes.reduce((suma, p) => suma + precioParte(p, buscar) * p.cantidad, 0)
export const costoCombo = (partes: ItemCombo[], buscar: Busqueda) =>
    partes.reduce((suma, p) => suma + costoParte(p, buscar) * p.cantidad, 0)
/** Cuántos combos se pueden armar con lo que hay */
export function puedesArmar(partes: ItemCombo[], buscar: Busqueda): number {
    if (!partes.length) return 0
    return Math.min(...partes.map(p => Math.floor(stockParte(p, buscar) / Math.max(1, p.cantidad))))
}
/** La parte que se acaba primero */
export function seAcabaPrimero(partes: ItemCombo[], buscar: Busqueda): ItemCombo | null {
    if (!partes.length) return null
    return partes.slice().sort((a, b) => stockParte(a, buscar) / a.cantidad - stockParte(b, buscar) / b.cantidad)[0]
}

export type Tono = 'rojo' | 'ambar' | null
export interface InfoTarjeta {
    precio: number
    stock: number
    etiqueta: string
    tono: Tono
    rango: boolean
    precioTexto: string
}

/** La etiqueta de la tarjeta: Agotado, Quedan N, 1 agotada (regla del prototipo; "pocas" sale de toul_estado_stock, la misma de Inventario) */
export function infoTarjeta(item: Item, buscar: Busqueda): InfoTarjeta {
    let precio = item.precio, stock = item.stock, etiqueta = '', tono: Tono = null, rango = false
    if (item.tipo === 'combo') {
        stock = puedesArmar(item.combo ?? [], buscar)
        if (stock === 0) { etiqueta = 'Agotado'; tono = 'rojo' }
        else if (stock <= 3) { etiqueta = `Quedan ${stock}`; tono = 'ambar' }
    } else if (item.tipo === 'variantes') {
        const todas = item.variantes ?? []
        const visibles = todas.filter(v => v.publica).length ? todas.filter(v => v.publica) : todas
        precio = visibles.length ? Math.min(...visibles.map(v => v.precio)) : 0
        stock = visibles.reduce((s, v) => s + Math.max(0, v.stock), 0)
        const agotadas = visibles.filter(v => v.stock <= 0).length
        if (stock === 0) { etiqueta = 'Agotado'; tono = 'rojo' }
        else if (agotadas) { etiqueta = agotadas === 1 ? '1 agotada' : `${agotadas} agotadas`; tono = 'ambar' }
        rango = visibles.some(v => v.precio !== precio)
    } else {
        stock = Math.max(0, item.stock)
        if (stock === 0) { etiqueta = 'Agotado'; tono = 'rojo' }
        else if (item.estado === 'pocas') { etiqueta = `Quedan ${stock}`; tono = 'ambar' }
    }
    return { precio, stock, etiqueta, tono, rango, precioTexto: (rango ? 'Desde ' : '') + plata(precio) }
}

/* ── Orden ─────────────────────────────────────────────────── */

export const ORDENES = ['Más vendidos', 'Más recientes', 'Nombre (A–Z)', 'Menor precio', 'Mayor precio'] as const

/* ── La curva de "Últimos 14 días" (igual al prototipo) ────── */

export function curva(valores: number[], W = 350, H = 84) {
    const v = valores.map((x, i, a) => ((a[i - 1] || 0) + x * 2 + (a[i + 1] || 0)) / 4)
    const n = v.length
    const max = Math.max(...v) || 1
    const pts = v.map((x, i) => [i * W / (n - 1), H - 8 - x / max * (H - 22)])
    const r = (x: number) => Math.round(x * 10) / 10
    let d = `M0,${r(pts[0][1])}`
    for (let i = 0; i < n - 1; i++) {
        const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2
        d += ` C${r(p1[0] + (p2[0] - p0[0]) / 6)},${r(p1[1] + (p2[1] - p0[1]) / 6)} ${r(p2[0] - (p3[0] - p1[0]) / 6)},${r(p2[1] - (p3[1] - p1[1]) / 6)} ${r(p2[0])},${r(p2[1])}`
    }
    return { linea: d, area: `${d} L${W},${H} L0,${H} Z` }
}
