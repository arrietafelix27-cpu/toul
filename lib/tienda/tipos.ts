/* ══════════════════════════════════════════════════════════════
   La tienda del cliente: lo que entrega toul_tienda_publica(slug)
   y lo que devuelve toul_crear_pedido. Nunca trae costos ni stock
   real (solo "max", hasta cuántas se pueden pedir, con tope de 20).
   ══════════════════════════════════════════════════════════════ */

export type Estilo = 'boutique' | 'toul' | 'vibrante'
export type Fondo = 'claro' | 'crema' | 'oscuro'

export interface FotoTienda { url: string; mini: string | null }

export interface PresentacionTienda {
    id: string
    nombre: string
    /** null cuando la tienda esconde los precios */
    precio: number | null
    agotada: boolean
    max: number
}

export interface IncluyeTienda {
    nombre: string
    presentacion: string | null
    cantidad: number
    precio: number | null
    foto: string | null
}

export interface ItemTienda {
    tipo: 'producto' | 'combo'
    id: string
    nombre: string
    descripcion: string | null
    /** null en un combo sin categoría: sale en "Combos" */
    categoria: string | null
    creado: string
    fotos: FotoTienda[]
    precio: number | null
    precio_max: number | null
    /** Productos sin presentaciones y combos; null si tiene presentaciones */
    max: number | null
    presentaciones: PresentacionTienda[]
    incluye: IncluyeTienda[]
    por_separado?: number | null
}

export interface AjustesTienda {
    nombre: string
    slug: string
    logo: string | null
    frase: string | null
    estilo: Estilo
    portada: string | null
    color: string
    fondo: Fondo
    /** null si el aviso está apagado */
    aviso: string | null
    mostrar_precios: boolean
    recibe_pedidos: boolean
    visible: boolean
}

export interface DatosTienda {
    tienda: AjustesTienda
    categorias: { id: string; nombre: string }[]
    destacados: { tipo: 'producto' | 'combo'; id: string }[]
    items: ItemTienda[]
}

export interface LineaPedido { kind: 'producto' | 'presentacion' | 'combo'; id: string; cantidad: number }

export interface PedidoNuevo {
    items: LineaPedido[]
    nombre: string
    entrega: 'envio' | 'recojo'
    direccion: string
    nota: string
    dispositivo: string
}

export interface PedidoCreado {
    codigo: string
    total: number | null
    whatsapp: string | null
    lineas: { nombre: string; presentacion: string | null; cantidad: number; subtotal: number | null }[]
}

/* ── Formato ───────────────────────────────────────────────── */

export const plataTienda = (n: number) => '$' + Math.round(n || 0).toLocaleString('es-CO')

/** "Desde $60.000" si las presentaciones cambian de precio; vacío si los precios están escondidos */
export function precioDe(item: ItemTienda): string {
    if (item.precio == null) return ''
    const desde = item.precio_max != null && item.precio_max !== item.precio
    return (desde ? 'Desde ' : '') + plataTienda(item.precio)
}

/** Las dos últimas palabras de la frase van aparte (en Vibrante van resaltadas) */
export function partirFrase(frase: string): [string, string] {
    const p = frase.trim().split(/\s+/)
    if (p.length <= 2) return ['', p.join(' ')]
    return [p.slice(0, -2).join(' '), p.slice(-2).join(' ')]
}

/** Negro en Vibrante se vuelve Mandarina */
export const MANDARINA = '#ff5c39'
export function acentoDe(color: string, estilo: Estilo): string {
    const c = (color || '').toLowerCase()
    if (estilo === 'vibrante' && (c === '#111111' || c === '#000000' || c === '#1d1d1f')) return MANDARINA
    return /^#[0-9a-f]{6}$/.test(c) ? c : '#111111'
}
/** Un color tan oscuro que no sirve de fondo de portada ni de acento */
export function muyOscuro(hex: string): boolean {
    const h = hex.replace('#', '')
    const lum = (parseInt(h.slice(0, 2), 16) * 299 + parseInt(h.slice(2, 4), 16) * 587 + parseInt(h.slice(4, 6), 16) * 114) / 1000
    return lum < 40
}

/** WhatsApp: solo números; un celular colombiano de 10 dígitos lleva el 57 */
export function numeroWhatsapp(n: string | null): string {
    const d = (n || '').replace(/\D/g, '')
    return d.length === 10 && d.startsWith('3') ? '57' + d : d
}

export function mensajePedido(tienda: string, pedido: PedidoCreado, datos: Pick<PedidoNuevo, 'nombre' | 'entrega' | 'direccion' | 'nota'>): string {
    const lineas = pedido.lineas.map(l =>
        `${l.cantidad} × ${l.nombre}${l.presentacion ? ' ' + l.presentacion : ''}${l.subtotal != null ? ' — ' + plataTienda(l.subtotal) : ''}`)
    const partes = [
        `Hola ${tienda}, quiero hacer este pedido:`,
        ...lineas,
        ...(pedido.total != null ? [`Total: ${plataTienda(pedido.total)}`] : []),
        '',
        `Nombre: ${datos.nombre.trim()}`,
        `Entrega: ${datos.entrega === 'envio' ? 'Envío a domicilio' : 'Recojo en la tienda'}`,
        ...(datos.entrega === 'envio' && datos.direccion.trim() ? [`Dirección: ${datos.direccion.trim()}`] : []),
        ...(datos.nota.trim() ? [`Nota: ${datos.nota.trim()}`] : []),
        '',
        `Pedido #${pedido.codigo}`,
    ]
    return partes.join('\n')
}

/* ── Mi tienda ─────────────────────────────────────────────── */

/** Los 8 colores de la marca (SPEC §5). En Vibrante, Negro se ve Mandarina */
export const COLORES: [string, string][] = [
    ['Negro', '#111111'], ['Verde botella', '#2f5d50'], ['Terracota', '#8a3b2a'], ['Azul', '#3346a3'],
    ['Fucsia', '#b0306a'], ['Dorado', '#9a7420'], ['Lavanda', '#6b4fb8'], ['Coral', '#d4553a'],
]
/** El negro de antes (#1d1d1f) cuenta como Negro */
export const mismoColor = (a: string, b: string) => {
    const n = (c: string) => { const x = (c || '').toLowerCase(); return x === '#1d1d1f' || x === '#000000' ? '#111111' : x }
    return n(a) === n(b)
}

/** "Perfumes Félix" → "perfumes-felix" */
export function slugDe(texto: string): string {
    return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'mi-tienda'
}

/** "3004127781" → "300 412 7781" */
export function telefonoBonito(n: string | null): string {
    const d = (n || '').replace(/\D/g, '')
    if (d.length === 10) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`
    if (d.length === 12 && d.startsWith('57')) return `${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`
    return d
}
