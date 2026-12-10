'use client'

import Image from 'next/image'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Figura, cx } from '@/components/catalogo/Tarjeta'
import { tonoDe, type Forma } from '@/lib/catalogo/formato'
import {
    acentoDe, mensajePedido, muyOscuro, numeroWhatsapp, partirFrase, plataTienda, precioDe,
    type DatosTienda, type ItemTienda, type LineaPedido, type PedidoCreado, type PresentacionTienda,
} from '@/lib/tienda/tipos'
import { useArrastre, useMovil } from '@/lib/motion/hooks'
import { RESORTES, proyectar, quieto as menosMovimiento } from '@/lib/motion/resorte'
import { entrarCapa, limpiarNivel, salirCapa } from '@/lib/catalogo/atras'
import { FUENTES_TIENDA } from './fuentes'
import s from './tienda.module.css'

/* ══════════════════════════════════════════════════════════════
   La tienda del cliente (SPEC §6). Un solo árbol para los 3 estilos:
   el estilo, el fondo y el color de la marca solo cambian variables.
   Celular o PC lo decide el ancho de la tienda, así sirve igual como
   página pública y como vista previa en Mi tienda.
   ══════════════════════════════════════════════════════════════ */

const quieto = menosMovimiento
/** Lo que dura el vuelo de la foto a la bolsa (el cierre del producto va a la vez) */
const VUELO_MS = 450

/** Dónde flota cada foto en la portada: [izquierda %, abajo px, escala] en celular y en PC */
const PORTADA: [number, number, number, number, number, number, number][] = [
    [40, 260, 1.5, 60, 120, 1.53, 0],
    [64, 250, 1.2, 74, 110, 1.27, 1.5],
    [18, 245, .95, 48, 105, .93, .8],
]

interface Linea { clave: string; item: ItemTienda; pres: PresentacionTienda | null; cantidad: number }
interface Volador { id: number; x: number; y: number; tx: number; ty: number; lado: number; item: ItemTienda }
/** La foto del producto: posición, escala y recorte (FLIP) y d = qué tanto se ve la página */
type EstProd = { tx: number; ty: number; k: number; cx: number; cy: number; r: number; d: number }
const ABIERTO: EstProd = { tx: 0, ty: 0, k: 1, cx: 0, cy: 0, r: 0, d: 1 }
const entre01 = (n: number) => Math.max(0, Math.min(1, n))
type Rect = { x: number; y: number; w: number; h: number }

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const formaDe = (item: ItemTienda): Forma => (item.tipo === 'combo' ? 'caja' : item.presentaciones.length ? 'frasco' : 'tubo')
const precioUnidad = (item: ItemTienda, pres: PresentacionTienda | null) => (pres ? pres.precio : item.precio)
const maximo = (item: ItemTienda, pres: PresentacionTienda | null) => Math.max(0, pres ? pres.max : item.max ?? 0)

function dispositivo(): string {
    try {
        let id = localStorage.getItem('toul-dispositivo')
        if (!id) { id = crypto.randomUUID(); localStorage.setItem('toul-dispositivo', id) }
        return id
    } catch { return '' }
}

/** La foto ya llegó: aparece suave sobre el color del producto (nada de cajas en blanco) */
const marcarCargada = (el: HTMLImageElement | null) => { if (el && el.complete && el.naturalWidth > 0) el.dataset.cargada = '' }
const alCargar = (e: { currentTarget: HTMLImageElement }) => { e.currentTarget.dataset.cargada = '' }

/**
 * La foto (o la figura con el tono del producto si no tiene).
 * Cuadrículas: siempre la miniatura (~400 px), directa y con caché larga.
 * Las fotos viejas sin miniatura pasan por el achicador de Next.
 * `prioridad`: la primera fila, se pide de una; lo de abajo espera a acercarse.
 */
function Foto({ item, sizes, ancho = 64, url, prioridad = false }: { item: ItemTienda; sizes: string; ancho?: number; url?: string | null; prioridad?: boolean }) {
    const f = item.fotos[0]
    if (url === undefined && f?.mini) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={marcarCargada} className={cx(s.foto, s.suave)} src={f.mini} alt="" draggable={false} onLoad={alCargar}
                loading={prioridad ? 'eager' : 'lazy'} fetchPriority={prioridad ? 'high' : 'auto'} decoding="async" />
        )
    }
    const src = url === undefined ? f?.url : url
    if (src) return <Image ref={marcarCargada} onLoad={alCargar} className={cx(s.foto, s.suave)} src={src} alt="" fill sizes={sizes} priority={prioridad} draggable={false} />
    return <span className={s.art}><Figura forma={formaDe(item)} tono={tonoDe(item.id)} ancho={ancho} /></span>
}

/** La foto grande del detalle. Debajo va la miniatura (ya está en pantalla), así el morph aterriza con foto */
function FotoGrande({ item, url, mini, sizes, ancho = 160 }: { item: ItemTienda; url?: string; mini?: string | null; sizes: string; ancho?: number }) {
    const f = url ? { url, mini: mini ?? null } : item.fotos[0]
    if (!f) return <span className={s.art}><Figura forma={formaDe(item)} tono={tonoDe(item.id)} ancho={ancho} /></span>
    if (!f.mini) return <Image ref={marcarCargada} onLoad={alCargar} className={cx(s.foto, s.suave)} src={f.url} alt="" fill sizes={sizes} priority draggable={false} />
    return (
        <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={s.foto} data-cargada="" src={f.mini} alt="" draggable={false} decoding="sync" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={marcarCargada} onLoad={alCargar} className={cx(s.foto, s.suave)} src={f.url} alt="" draggable={false} fetchPriority="high" decoding="async" />
        </>
    )
}

/** Baja la foto grande apenas el dedo toca la tarjeta (antes de soltar) */
const precargadas = new Set<string>()
function precargar(item: ItemTienda | undefined) {
    const f = item?.fotos[0]
    if (!f?.mini || precargadas.has(f.url)) return
    precargadas.add(f.url)
    const im = new window.Image()
    im.fetchPriority = 'high'
    im.src = f.url
}
const tono = (item: ItemTienda) => ({ '--tono': tonoDe(item.id) }) as CSSProperties

export function Tienda({ datos, vistaPrevia = false }: {
    datos: DatosTienda
    /** En Mi tienda: se ve y se toca igual, pero no manda pedidos */
    vistaPrevia?: boolean
}) {
    const { tienda, categorias, items, destacados } = datos
    const acento = acentoDe(tienda.color, tienda.estilo)
    const oscuroAcento = muyOscuro(acento)
    const recibe = tienda.recibe_pedidos
    const precios = tienda.mostrar_precios
    const [fraseA, fraseB] = partirFrase(tienda.frase?.trim() || tienda.nombre)

    const raizRef = useRef<HTMLDivElement>(null)
    const paginaRef = useRef<HTMLDivElement>(null)
    const bolsaRef = useRef<HTMLButtonElement>(null)
    const heroRef = useRef<HTMLDivElement>(null)
    const prodScrollRef = useRef<HTMLDivElement>(null)
    const fsRef = useRef<HTMLDivElement>(null)
    const coleccionRef = useRef<HTMLElement>(null)

    /* ── Qué se ve ─────────────────────────────────────────── */
    const [cat, setCat] = useState('todo')
    const [buscando, setBuscando] = useState(false)
    const [q, setQ] = useState('')
    const hayCombosSueltos = items.some(i => i.tipo === 'combo')
    const chips = useMemo(() => [
        { id: 'todo', nombre: 'Todo' },
        ...categorias,
        ...(hayCombosSueltos ? [{ id: 'combos', nombre: 'Combos' }] : []),
    ], [categorias, hayCombosSueltos])
    const catActual = chips.some(c => c.id === cat) ? cat : 'todo'
    const visibles = useMemo(() => {
        const t = sinTildes(q.trim())
        return items.filter(i =>
            (catActual === 'todo' || (catActual === 'combos' ? i.tipo === 'combo' : i.categoria === catActual))
            && (!t || sinTildes(i.nombre).includes(t)))
    }, [items, catActual, q])
    const porId = useMemo(() => new Map(items.map(i => [i.id, i])), [items])
    const masPedido = useMemo(() => destacados.map(d => porId.get(d.id)).filter((i): i is ItemTienda => !!i), [destacados, porId])
    const nombreCat = useMemo(() => new Map(categorias.map(c => [c.id, c.nombre])), [categorias])
    // Ya cargó la página: desde aquí las fotos que falten aparecen suave (las de antes ya se ven)
    useLayoutEffect(() => { if (raizRef.current) raizRef.current.dataset.listo = '' }, [])

    // Al apoyar el dedo en una tarjeta se empieza a bajar su foto grande
    useEffect(() => {
        const raiz = raizRef.current
        if (!raiz) return
        const toca = (e: PointerEvent) => {
            const id = (e.target as Element | null)?.closest?.('[data-img]')?.getAttribute('data-img')
            if (id) precargar(porId.get(id))
        }
        raiz.addEventListener('pointerdown', toca, { passive: true })
        return () => raiz.removeEventListener('pointerdown', toca)
    }, [porId])
    const enPortada = useMemo(() => {
        const conFoto = [...masPedido, ...items].filter((i, n, a) => i.fotos.length > 0 && a.indexOf(i) === n)
        return (conFoto.length ? conFoto : masPedido.length ? masPedido : items).slice(0, 3)
    }, [masPedido, items])

    /* ── El pedido ─────────────────────────────────────────── */
    const [carrito, setCarrito] = useState<Linea[]>([])
    const [golpe, setGolpe] = useState(0)
    const [voladores, setVoladores] = useState<Volador[]>([])
    const unidades = carrito.reduce((a, l) => a + l.cantidad, 0)
    const total = carrito.reduce((a, l) => a + (precioUnidad(l.item, l.pres) ?? 0) * l.cantidad, 0)

    /** Coordenadas dentro de la tienda (la vista previa va achicada con zoom) */
    const local = useCallback((r: DOMRect) => {
        const raiz = raizRef.current!
        const rr = raiz.getBoundingClientRect()
        const k = rr.width / (raiz.offsetWidth || rr.width) || 1
        return { x: (r.left - rr.left) / k, y: (r.top - rr.top) / k, w: r.width / k, h: r.height / k }
    }, [])

    /** La foto vuela de `desde` a la bolsa; `alLlegar` corre cuando aterriza. Sin bolsa o con menos movimiento, de una */
    const volar = useCallback((item: ItemTienda, desde: Rect | null, alLlegar: () => void) => {
        if (!desde || !bolsaRef.current || quieto()) { alLlegar(); return }
        const b = local(bolsaRef.current.getBoundingClientRect())
        const x = desde.x + desde.w / 2, y = desde.y + desde.h / 2
        const lado = Math.round(Math.max(56, Math.min(140, Math.min(desde.w, desde.h))))
        const v: Volador = { id: Date.now() + Math.random(), x, y, tx: b.x + b.w / 2 - x, ty: b.y + b.h / 2 - y, lado, item }
        setVoladores(l => [...l, v])
        window.setTimeout(alLlegar, VUELO_MS)
        window.setTimeout(() => setVoladores(l => l.filter(o => o.id !== v.id)), VUELO_MS + 40)
    }, [local])

    /** Suma al pedido. El contador salta cuando la foto llega a la bolsa */
    const agregar = useCallback((item: ItemTienda, pres: PresentacionTienda | null, cantidad: number, desde: Rect | null) => {
        const clave = item.id + (pres ? ':' + pres.id : '')
        const tope = maximo(item, pres)
        volar(item, desde, () => {
            setCarrito(c => {
                const ya = c.find(l => l.clave === clave)
                if (ya) return c.map(l => l === ya ? { ...l, cantidad: Math.min(tope, l.cantidad + cantidad) } : l)
                return [...c, { clave, item, pres, cantidad: Math.min(tope, cantidad) }]
            })
            setGolpe(g => g + 1)
        })
    }, [volar])
    const agregarRapido = useCallback((item: ItemTienda, el: HTMLElement) => agregar(item, null, 1, local(el.getBoundingClientRect())), [agregar, local])

    const cambiarCantidad = useCallback((clave: string, d: number) => {
        setCarrito(c => c.map(l => l.clave === clave ? { ...l, cantidad: Math.min(maximo(l.item, l.pres), l.cantidad + d) } : l).filter(l => l.cantidad > 0))
    }, [])

    /* ── La página del producto: la foto sale de su tarjeta y vuelve a ella ──
       Un resorte (lib/motion) mueve la foto, el fondo y el texto juntos.
       Se puede cerrar con la X, Esc, atrás o deslizando, y volver a abrir
       a mitad de camino: siempre arranca desde donde va. */
    const [sel, setSel] = useState<ItemTienda | null>(null)
    const [abierto, setAbierto] = useState(false)
    const [presSel, setPresSel] = useState<PresentacionTienda | null>(null)
    const [cant, setCant] = useState(1)
    const [foto, setFoto] = useState(0)
    const selRef = useRef<ItemTienda | null>(null)
    useLayoutEffect(() => { selRef.current = sel })
    const prodRef = useRef<HTMLDivElement>(null)
    const prodFondoRef = useRef<HTMLDivElement>(null)
    const prodInfoRef = useRef<HTMLDivElement>(null)
    const cerrarRef = useRef<HTMLButtonElement>(null)
    const barraRef = useRef<HTMLDivElement>(null)
    const origen = useRef<{ r: Rect; radio: number } | null>(null)
    const porAbrir = useRef(false)
    const velCierre = useRef<Partial<EstProd> | undefined>(undefined)
    const cerrarYaRef = useRef<() => void>(() => {})

    const movProd = useMovil<EstProd>({ ...ABIERTO, d: 0 }, () => [
        [heroRef.current, v => ({ transform: `translate3d(${v.tx}px, ${v.ty}px, 0) scale(${v.k})`, clipPath: `inset(${v.cy}px ${v.cx}px round ${Math.max(0, v.r)}px)` })],
        [prodFondoRef.current, v => ({ opacity: String(entre01(v.d)) })],
        [prodInfoRef.current, v => ({ opacity: String(entre01(v.d * 2 - 1)) })],
        [cerrarRef.current, v => ({ opacity: String(entre01(v.d * 2 - 1)) })],
        [barraRef.current, v => ({ opacity: String(entre01(v.d * 2 - 1)) })],
    ])

    /** Dónde está la foto grande sin moverla (en coordenadas de la tienda) */
    const cajaHero = useCallback((): Rect | null => {
        const hero = heroRef.current, sc = prodScrollRef.current
        if (!hero || !sc) return null
        const p = local(sc.getBoundingClientRect())
        return { x: p.x + hero.offsetLeft, y: p.y + hero.offsetTop - sc.scrollTop, w: hero.offsetWidth, h: hero.offsetHeight }
    }, [local])
    /** El estado en que la foto grande se ve igual que la tarjeta */
    const comoTarjeta = useCallback((r0: Rect, radio: number): EstProd | null => {
        const r1 = cajaHero()
        if (!r1 || !r1.w || !r1.h) return null
        const k = Math.max(r0.w / r1.w, r0.h / r1.h)
        return {
            tx: r0.x + r0.w / 2 - (r1.x + (r1.w * k) / 2), ty: r0.y + r0.h / 2 - (r1.y + (r1.h * k) / 2), k,
            cx: Math.max(0, (r1.w * k - r0.w) / 2 / k), cy: Math.max(0, (r1.h * k - r0.h) / 2 / k), r: radio / k, d: 0,
        }
    }, [cajaHero])
    /** La tarjeta de ese producto que se ve en pantalla (la cuadrícula o Lo más pedido) */
    const tarjetaVisible = useCallback((id: string): HTMLElement | null => {
        const raiz = raizRef.current
        if (!raiz) return null
        const rr = raiz.getBoundingClientRect()
        return [...raiz.querySelectorAll<HTMLElement>(`[data-img="${CSS.escape(id)}"]`)].find(el => {
            if (el.closest(`.${s.prod}`)) return false
            const r = el.getBoundingClientRect()
            return r.bottom > rr.top + 60 && r.top < rr.bottom && r.right > rr.left && r.left < rr.right
        }) ?? null
    }, [])
    /** La tarjeta se esconde mientras su foto está afuera (sin volver a pintar la cuadrícula) */
    const fantasma = useCallback((id: string | null, si: boolean) => {
        raizRef.current?.querySelectorAll<HTMLElement>('[data-fantasma]').forEach(el => { if (!si || el.dataset.img !== id) el.dataset.fantasma = 'false' })
        if (si && id) raizRef.current?.querySelectorAll<HTMLElement>(`[data-img="${CSS.escape(id)}"]`).forEach(el => { if (!el.closest(`.${s.prod}`)) el.dataset.fantasma = 'true' })
    }, [])

    const abrir = useCallback((item: ItemTienda, e: MouseEvent<HTMLElement>) => {
        const tile = (e.currentTarget.closest('[data-img]') ?? e.currentTarget.querySelector('[data-img]')) as HTMLElement | null
        origen.current = tile ? { r: local(tile.getBoundingClientRect()), radio: parseFloat(getComputedStyle(tile).borderTopLeftRadius) || 0 } : null
        // La misma que venía cerrándose: vuelve desde donde va
        if (selRef.current?.id !== item.id) {
            setSel(item)
            setPresSel(item.presentaciones.find(p => !p.agotada) ?? null)
            setCant(1)
            setFoto(0)
        }
        porAbrir.current = true
        setAbierto(true)
        precargar(item)
        if (!vistaPrevia) entrarCapa('producto', () => cerrarYaRef.current())
    }, [local, vistaPrevia])

    useLayoutEffect(() => {
        if (!abierto || !sel || !porAbrir.current) return
        porAbrir.current = false
        const volviendo = movProd.moviendose
        if (!volviendo) {
            if (prodScrollRef.current) prodScrollRef.current.scrollTop = 0
            const o = origen.current
            const desde = o && !quieto() ? comoTarjeta(o.r, o.radio) : null
            movProd.saltar(desde ?? { ...ABIERTO, d: 0 })
        }
        fantasma(sel.id, true)
        void movProd.ir(ABIERTO, RESORTES.morph).then(fin => { if (fin) fantasma(null, false) })
    }, [abierto, sel, movProd, comoTarjeta, fantasma])

    /** Cierra de verdad: la foto vuelve a su tarjeta (o se desvanece si la tarjeta no se ve) */
    const cerrarYa = useCallback(() => {
        const item = selRef.current
        if (!item) return
        setAbierto(false)
        const tile = tarjetaVisible(item.id)
        const hasta = tile && !quieto()
            ? comoTarjeta(local(tile.getBoundingClientRect()), parseFloat(getComputedStyle(tile).borderTopLeftRadius) || 0)
            : null
        const vel = velCierre.current
        velCierre.current = undefined
        if (hasta) fantasma(item.id, true)
        void movProd.ir(hasta ?? { ...movProd.valor(), d: 0 }, RESORTES.morph, vel ? { velocidad: vel } : {}).then(fin => {
            if (!fin) return
            fantasma(null, false)
            setSel(s0 => (s0 === item ? null : s0))
        })
    }, [tarjetaVisible, comoTarjeta, local, movProd, fantasma])
    useLayoutEffect(() => { cerrarYaRef.current = cerrarYa })
    /** La X, Esc, el gesto: por el historial si hay entrada (así "atrás" queda parejo) */
    const cerrar = useCallback(() => {
        if (vistaPrevia || !salirCapa('producto')) cerrarYa()
    }, [vistaPrevia, cerrarYa])

    // La página pública arranca sin capas viejas en el historial
    useEffect(() => { if (!vistaPrevia) limpiarNivel() }, [vistaPrevia])

    // Cerrar deslizando: hacia abajo desde arriba del todo, o desde el borde izquierdo (celular)
    useArrastre(prodRef, abierto, {
        empezar: (dx, dy, inicio) => {
            if (!window.matchMedia('(pointer: coarse)').matches) return false
            const enBorde = inicio.x - (raizRef.current?.getBoundingClientRect().left ?? 0) < 28 && dx > 0 && Math.abs(dx) > Math.abs(dy)
            const abajo = dy > 0 && Math.abs(dy) > Math.abs(dx) && (prodScrollRef.current?.scrollTop ?? 0) <= 0
            if (enBorde || abajo) movProd.agarrar()
            return enBorde || abajo
        },
        mover: (dx, dy) => {
            const w = raizRef.current?.offsetWidth || window.innerWidth
            const p = entre01(Math.max(dx, dy) / (w * 1.2))
            const k = 1 - 0.3 * p
            const r1 = cajaHero()
            movProd.saltar({ tx: Math.max(0, dx) * 0.5 + ((r1?.w ?? w) * (1 - k)) / 2, ty: Math.max(0, dy) * 0.6, k, cx: 0, cy: 0, r: (28 * p) / k, d: 1 - 0.7 * p })
        },
        soltar: (dx, dy, vx, vy) => {
            const w = raizRef.current?.offsetWidth || window.innerWidth
            const lejos = Math.max(dx + proyectar(vx), dy + proyectar(vy)) > w * 0.35
            if (lejos) { velCierre.current = { tx: vx * 0.5, ty: vy * 0.6 }; cerrar() }
            else void movProd.ir(ABIERTO, RESORTES.morph, { velocidad: { tx: vx * 0.5, ty: vy * 0.6 } })
        },
    })

    /** Agregar desde el producto: la foto vuela a la bolsa y el producto vuelve a su tarjeta, a la vez */
    const agregarDesdeProducto = useCallback(() => {
        const item = selRef.current
        if (!item) return
        const hero = heroRef.current
        agregar(item, presSel, cant, hero ? local(hero.getBoundingClientRect()) : null)
        cerrar()
    }, [agregar, presSel, cant, local, cerrar])

    /* ── El panel del pedido ───────────────────────────────── */
    const [bolsa, setBolsa] = useState(false)
    const [paso, setPaso] = useState(0)
    const [nombre, setNombre] = useState('')
    const [entrega, setEntrega] = useState<'envio' | 'recojo'>('envio')
    const [direccion, setDireccion] = useState('')
    const [nota, setNota] = useState('')
    const [enviando, setEnviando] = useState(false)
    const [error, setError] = useState('')
    const [mensaje, setMensaje] = useState('')
    const puedeEnviar = !!nombre.trim() && (entrega === 'recojo' || !!direccion.trim()) && carrito.length > 0 && !enviando && !vistaPrevia

    // Candado inmediato: dos toques seguidos nunca crean dos pedidos
    const enviandoRef = useRef(false)
    const enviar = useCallback(async () => {
        if (!puedeEnviar || enviandoRef.current) return
        enviandoRef.current = true
        setEnviando(true)
        setError('')
        const lineas: LineaPedido[] = carrito.map(l => ({
            kind: l.pres ? 'presentacion' : l.item.tipo === 'combo' ? 'combo' : 'producto',
            id: l.pres ? l.pres.id : l.item.id,
            cantidad: l.cantidad,
        }))
        const pedido = { items: lineas, nombre: nombre.trim(), entrega, direccion: entrega === 'envio' ? direccion.trim() : '', nota: nota.trim(), dispositivo: dispositivo() }
        const { data, error: err } = await createClient().rpc('toul_crear_pedido', { p_slug: tienda.slug, p_pedido: pedido })
        setEnviando(false)
        enviandoRef.current = false
        if (err || !data) {
            const m = err?.message ?? ''
            setError(!m || /fetch|network/i.test(m) ? 'No pudimos enviar tu pedido. Revisa tu conexión e intenta otra vez.' : m)
            return
        }
        const creado = data as PedidoCreado
        const texto = mensajePedido(tienda.nombre, creado, pedido)
        setMensaje(texto)
        setPaso(2)
        setCarrito([])
        const url = `https://wa.me/${numeroWhatsapp(creado.whatsapp)}?text=${encodeURIComponent(texto)}`
        const w = window.open(url, '_blank')
        if (w) w.opener = null
        else window.location.href = url
    }, [puedeEnviar, carrito, nombre, entrega, direccion, nota, tienda.slug, tienda.nombre])

    /* La bolsa y su paso de datos dejan su "atrás" (el del celular cierra
       solo lo de encima, no saca de la tienda). En la vista previa no. */
    const abrirBolsa = useCallback((alPedido: boolean) => {
        setPaso(p => (alPedido || p === 2 ? 0 : p))
        setBolsa(true)
        if (!vistaPrevia) entrarCapa('bolsa', () => setBolsa(false))
    }, [vistaPrevia])
    const cerrarBolsa = useCallback(() => {
        if (vistaPrevia || !salirCapa('bolsa')) setBolsa(false)
    }, [vistaPrevia])
    const irADatos = useCallback(() => {
        setPaso(1)
        if (!vistaPrevia) entrarCapa('bolsa-datos', () => setPaso(p => (p === 1 ? 0 : p)))
    }, [vistaPrevia])
    const volverAlPedido = useCallback(() => {
        if (vistaPrevia || !salirCapa('bolsa-datos')) setPaso(0)
    }, [vistaPrevia])

    const otraVez = useCallback(() => {
        cerrarBolsa()
        window.setTimeout(() => { setPaso(0); setNombre(''); setDireccion(''); setNota(''); setMensaje('') }, 600)
    }, [cerrarBolsa])

    // Esc cierra lo que esté encima
    useEffect(() => {
        const tecla = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return
            if (bolsa) cerrarBolsa()
            else if (abierto) cerrar()
        }
        window.addEventListener('keydown', tecla)
        return () => window.removeEventListener('keydown', tecla)
    }, [bolsa, abierto, cerrar, cerrarBolsa])

    const irColeccion = useCallback(() => {
        const p = paginaRef.current, c = coleccionRef.current
        if (p && c) p.scrollTo({ top: c.offsetTop - 64, behavior: quieto() ? 'auto' : 'smooth' })
    }, [])
    const correr = useCallback((d: number) => {
        const el = fsRef.current
        const paso = (el?.querySelector('button')?.getBoundingClientRect().width ?? 240) + 24
        el?.scrollBy({ left: d * paso, behavior: quieto() ? 'auto' : 'smooth' })
    }, [])

    /* ── Piezas ────────────────────────────────────────────── */
    const unidad = sel ? precioUnidad(sel, presSel) : null
    const topeSel = sel ? maximo(sel, presSel) : 0
    const textoAgregar = unidad != null ? `Agregar · ${plataTienda(unidad * cant)}` : 'Agregar'
    const catDe = (i: ItemTienda) => (i.categoria && nombreCat.get(i.categoria)) || (i.tipo === 'combo' ? 'Combo' : '')
    const aviso = tienda.aviso
    const cinta = `${aviso ? aviso + '  ✦  ' : ''}${tienda.nombre}  ✦  `

    const iconoBolsa = (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 7h12l-1 13H7z" /><path d="M9 7a3 3 0 0 1 6 0" />
        </svg>
    )
    const iconoLupa = (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    )
    const iconoCerrar = (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
    )
    const iconoWa = (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" /></svg>
    )

    const stepper = sel && (
        <span className={s.stp}>
            <button onClick={() => setCant(c => Math.max(1, c - 1))} disabled={cant <= 1} aria-label="Menos">−</button>
            <span>{cant}</span>
            <button onClick={() => setCant(c => Math.min(topeSel, c + 1))} disabled={cant >= topeSel} aria-label="Más">+</button>
        </span>
    )
    const botonAgregar = sel && (
        <button className={s.btn} disabled={topeSel < 1} onClick={agregarDesdeProducto}>
            {textoAgregar}
        </button>
    )

    return (
        <div ref={raizRef}
            className={cx(s.raiz, FUENTES_TIENDA, s[tienda.estilo], s[tienda.fondo], tienda.portada && s.conPortada)}
            data-acento-oscuro={oscuroAcento}
            style={{ '--acc': acento } as CSSProperties}>
            <div ref={paginaRef} className={s.pagina}>
                {aviso && <div className={cx(s.caps, s.aviso)}>{aviso}</div>}

                <header className={s.cabeza}>
                    <div className={s.izq}>
                        <button className={cx(s.ico, s.caps, s.icoTexto)} onClick={() => setBuscando(b => !b)} aria-label="Buscar" aria-expanded={buscando}>
                            {iconoLupa}<span className={s.soloPC}>Buscar</span>
                        </button>
                    </div>
                    <div className={s.marca}>
                        {tienda.logo && <span className={s.logo}><Image className={s.foto} src={tienda.logo} alt="" fill sizes="40px" /></span>}
                        <span className={cx(s.wm, s.marcaNombre)}>{tienda.nombre}</span>
                    </div>
                    <div className={s.der}>
                        {recibe && (
                            <button ref={bolsaRef} className={cx(s.ico, s.caps, s.icoTexto)} onClick={() => abrirBolsa(false)} aria-label="Tu pedido">
                                <span className={s.soloPC}>Pedido</span>{iconoBolsa}
                                {unidades > 0 && <span key={golpe} className={s.bdg}>{unidades}</span>}
                            </button>
                        )}
                    </div>
                </header>
                {buscando && (
                    <div className={s.buscar}>
                        <input className={s.fld} autoFocus aria-label="Buscar en la tienda" placeholder="Buscar" value={q} enterKeyHint="search"
                            onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') irColeccion() }} />
                    </div>
                )}

                <section className={s.cover}>
                    {tienda.portada ? (
                        <div className={s.coverFoto}><Image className={s.foto} src={tienda.portada} alt="" fill sizes="100vw" priority /></div>
                    ) : (
                        <>
                            <div className={s.coverLuz} />
                            <div className={s.coverSombra} />
                            <div className={cx(s.blob, s.blobA)} /><div className={cx(s.blob, s.blobB)} />
                            {enPortada.map((item, n) => {
                                const [l, b, k, lp, bp, kp, d] = PORTADA[n]
                                return (
                                    <div key={item.id} className={s.cv} style={{ '--dl': `${d}s`, '--l': `${l}%`, '--b': `${b}px`, '--k': k, '--lp': `${lp}%`, '--bp': `${bp}px`, '--kp': kp } as CSSProperties}>
                                        <span className={cx(s.cvFoto, s.tinte)} style={tono(item)}>
                                            <Foto item={item} sizes="200px" ancho={56} prioridad />
                                        </span>
                                    </div>
                                )
                            })}
                        </>
                    )}
                    <div className={s.coverTexto}>
                        <h1 className={cx(s.serif, s.frase, s.rise)} style={{ '--d': '160ms' } as CSSProperties}>
                            {fraseA}{fraseA && ' '}<span className={s.mk}>{fraseB}</span>
                        </h1>
                        <button className={cx(s.btno, s.rise)} style={{ '--d': '320ms' } as CSSProperties} onClick={irColeccion}>Ver la colección</button>
                    </div>
                    {aviso && <Sticker texto={aviso} />}
                </section>
                <div className={s.banda} aria-hidden="true"><div className={s.bandaPista}><span>{cinta.repeat(4)}</span><span>{cinta.repeat(4)}</span></div></div>

                {masPedido.length > 0 && (
                    <section className={s.seccion}>
                        <div className={s.seccionCab}>
                            <h2 className={cx(s.serif, s.h2)}>Lo más pedido</h2>
                            <div className={s.flechas}>
                                <button className={cx(s.ico, s.flecha)} onClick={() => correr(-1)} aria-label="Anteriores">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
                                </button>
                                <button className={cx(s.ico, s.flecha)} onClick={() => correr(1)} aria-label="Siguientes">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                                </button>
                            </div>
                        </div>
                        <div ref={fsRef} className={s.fs}>
                            <FilaMasPedido items={masPedido} precios={precios} alAbrir={abrir} />
                        </div>
                    </section>
                )}

                <section ref={coleccionRef} className={s.coleccion}>
                    <div className={s.colCab}>
                        <h2 className={cx(s.serif, s.h2)}>{catActual === 'todo' ? 'La colección' : chips.find(c => c.id === catActual)?.nombre}</h2>
                        {chips.length > 2 && (
                            <div className={s.cats}>
                                {chips.map(c => <button key={c.id} className={s.cl} data-on={catActual === c.id} onClick={() => setCat(c.id)}>{c.nombre}</button>)}
                            </div>
                        )}
                    </div>
                    <div className={s.rejilla}>
                        <Rejilla items={visibles} precios={precios} recibe={recibe} alAbrir={abrir} alAgregar={agregarRapido} />
                    </div>
                    {visibles.length === 0 && <div className={cx(s.serif, s.vacio)}>No encontramos productos</div>}
                </section>

                <footer className={s.pie}>
                    <div className={cx(s.wm, s.pieMarca)}>{tienda.nombre}</div>
                    {aviso && <div className={cx(s.caps, s.pieTexto)}>{aviso}</div>}
                </footer>
            </div>

            {/* La barrita del pedido */}
            {recibe && (
                <div className={s.fwrap} data-on={unidades > 0 && !bolsa && !sel}>
                    <button className={s.fbar} onClick={() => abrirBolsa(true)} tabIndex={unidades > 0 ? 0 : -1}>
                        <span className={s.bths}>
                            {carrito.slice(-3).map(l => (
                                <span key={l.clave} className={cx(s.bth, s.tinte)} style={tono(l.item)}><Foto item={l.item} sizes="42px" ancho={22} /></span>
                            ))}
                        </span>
                        <span className={s.caps} style={{ fontSize: 11 }}>Tu pedido · {unidades}</span>
                        {precios && <span className={s.fbarTotal}>{plataTienda(total)}</span>}
                    </button>
                </div>
            )}

            {/* El panel del pedido */}
            {recibe && (
                <div className={s.bag} data-on={bolsa} aria-hidden={!bolsa} inert={!bolsa}>
                    <div className={s.bagScr} onClick={cerrarBolsa} />
                    <div className={s.bagp} role="dialog" aria-modal="true" aria-label="Tu pedido">
                        <div className={s.bagCab}>
                            <span className={cx(s.serif, s.bagTitulo)}>{paso === 1 ? 'Tus datos' : 'Tu pedido'}</span>
                            <button className={s.ico} onClick={cerrarBolsa} aria-label="Cerrar">{iconoCerrar}</button>
                        </div>
                        <div className={s.vw} style={{ transform: `translateX(${-33.333 * paso}%)` }}>
                            <div inert={paso !== 0}>
                                {carrito.length === 0 ? (
                                    <div className={cx(s.serif, s.bagVacio)}>Aún no hay productos</div>
                                ) : (
                                    <>
                                        <div className={s.sc} style={{ flex: 1, minHeight: 0 }}>
                                            {carrito.map(l => {
                                                const pu = precioUnidad(l.item, l.pres)
                                                return (
                                                    <div key={l.clave} className={s.ln}>
                                                        <span className={cx(s.lnFoto, s.tinte)} style={tono(l.item)}><Foto item={l.item} url={l.item.fotos[0]?.mini ?? l.item.fotos[0]?.url ?? null} sizes="72px" ancho={34} /></span>
                                                        <span style={{ flex: 1, minWidth: 0 }}>
                                                            <span className={cx(s.serif, s.lnNombre)}>{l.item.nombre}</span>
                                                            {l.pres && <span className={s.lnSub}>{l.pres.nombre}</span>}
                                                            <span className={s.lnCant}>
                                                                <button onClick={() => cambiarCantidad(l.clave, -1)} aria-label="Quitar uno">−</button>
                                                                <span>{l.cantidad}</span>
                                                                <button onClick={() => cambiarCantidad(l.clave, 1)} disabled={l.cantidad >= maximo(l.item, l.pres)} aria-label="Agregar uno">+</button>
                                                            </span>
                                                        </span>
                                                        {pu != null && <span className={s.lnPrecio}>{plataTienda(pu * l.cantidad)}</span>}
                                                    </div>
                                                )
                                            })}
                                        </div>
                                        <div className={s.bagPie}>
                                            {precios && (
                                                <div className={s.totalFila}><span className={s.caps}>Total</span><span className={cx(s.serif, s.totalValor)}>{plataTienda(total)}</span></div>
                                            )}
                                            <button className={s.btn} onClick={irADatos}>Continuar</button>
                                        </div>
                                    </>
                                )}
                            </div>

                            <div inert={paso !== 1}>
                                <div className={s.sc} style={{ flex: 1, minHeight: 0, paddingTop: 18 }}>
                                    <div className={cx(s.caps, s.lbl)}>Nombre</div>
                                    <input className={s.fld} aria-label="Tu nombre" placeholder="¿Cómo te llamas?" value={nombre} maxLength={60} autoComplete="name" onChange={e => setNombre(e.target.value)} />
                                    <div className={cx(s.caps, s.lbl)}>Entrega</div>
                                    <div className={s.modos}>
                                        <button className={s.vb} data-on={entrega === 'envio'} onClick={() => setEntrega('envio')}>Envío</button>
                                        <button className={s.vb} data-on={entrega === 'recojo'} onClick={() => setEntrega('recojo')}>Recojo</button>
                                    </div>
                                    {entrega === 'envio' && (
                                        <div className={s.pop}>
                                            <div className={cx(s.caps, s.lbl)}>Dirección</div>
                                            <input className={s.fld} aria-label="Dirección" placeholder="Calle, número, barrio" value={direccion} maxLength={160} autoComplete="street-address" onChange={e => setDireccion(e.target.value)} />
                                        </div>
                                    )}
                                    <div className={cx(s.caps, s.lbl)}>Nota</div>
                                    <input className={s.fld} aria-label="Nota" placeholder="Opcional" value={nota} maxLength={200} onChange={e => setNota(e.target.value)} />
                                    {error && <div className={s.error} role="alert">{error}</div>}
                                </div>
                                <div className={cx(s.bagPie, s.dosBtn)}>
                                    <button className={cx(s.btn, s.btnLinea)} onClick={volverAlPedido} aria-label="Volver al pedido">
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
                                    </button>
                                    <button className={s.btn} disabled={!puedeEnviar} onClick={enviar}>{iconoWa}Enviar por WhatsApp</button>
                                </div>
                            </div>

                            <div inert={paso !== 2}>
                                <div className={s.sc} style={{ flex: 1, minHeight: 0, paddingTop: 30 }}>
                                    {paso === 2 && (
                                        <>
                                            <div className={cx(s.listoIco, s.pop)}>
                                                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
                                            </div>
                                            <div className={cx(s.serif, s.listoTitulo)}>Tu pedido está listo</div>
                                            <div className={s.burbuja}>{mensaje}</div>
                                        </>
                                    )}
                                </div>
                                <div className={s.bagPie}><button className={cx(s.btn, s.btnLinea)} onClick={otraVez}>Seguir viendo</button></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* La página del producto */}
            <div ref={prodRef} className={s.prod} data-on={abierto} data-vivo={!!sel} aria-hidden={!sel} inert={!abierto} role="dialog" aria-modal="true" aria-label={sel?.nombre ?? 'Producto'}>
                <div ref={prodFondoRef} className={s.prodFondo} />
                {sel && (
                    <>
                        <div ref={prodScrollRef} className={cx(s.prodScroll, s.sc)}>
                            <div ref={heroRef} className={cx(s.prodFoto, s.tinte)} style={tono(sel)}>
                                {sel.fotos.length > 1 ? (
                                    <>
                                        <div className={s.galeria} onScroll={e => setFoto(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1)))}>
                                            {sel.fotos.map((f, n) => (
                                                <div key={f.url} className={s.diapo}>{n === 0 || f.mini ? <FotoGrande item={sel} url={f.url} mini={f.mini} sizes="(max-width: 899px) 100vw, 760px" /> : <Image className={s.foto} src={f.url} alt="" fill sizes="(max-width: 899px) 100vw, 760px" />}</div>
                                            ))}
                                        </div>
                                        <div className={s.puntos} aria-hidden="true">{sel.fotos.map((f, n) => <i key={f.url} data-on={n === foto} />)}</div>
                                    </>
                                ) : (
                                    <FotoGrande item={sel} sizes="(max-width: 899px) 100vw, 760px" />
                                )}
                            </div>
                            <div ref={prodInfoRef} className={s.prodInfo}>
                                {catDe(sel) && <div className={cx(s.caps, s.prodCat, s.up)} style={{ '--d': '120ms' } as CSSProperties}>{catDe(sel)}</div>}
                                <h1 className={cx(s.serif, s.prodNombre, s.up)} style={{ '--d': '170ms' } as CSSProperties}>{sel.nombre}</h1>
                                {unidad != null && <div className={cx(s.prodPrecio, s.up)} style={{ '--d': '220ms' } as CSSProperties}>{plataTienda(unidad)}</div>}
                                {sel.descripcion && <div className={cx(s.prodDesc, s.up)} style={{ '--d': '270ms' } as CSSProperties}>{sel.descripcion}</div>}
                                {sel.presentaciones.length > 0 && (
                                    <div className={cx(s.vars, s.up)} style={{ '--d': '320ms' } as CSSProperties}>
                                        {sel.presentaciones.map(p => (
                                            <button key={p.id} className={s.vb} data-on={presSel?.id === p.id} disabled={p.agotada}
                                                onClick={() => { setPresSel(p); setCant(c => Math.max(1, Math.min(c, p.max))) }}>
                                                <span>{p.nombre}</span>{p.precio != null && <span className={s.varPrecio}>{plataTienda(p.precio)}</span>}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {sel.tipo === 'combo' && sel.incluye.length > 0 && (
                                    <div className={cx(s.inc, s.up)} style={{ '--d': '320ms' } as CSSProperties}>
                                        <div className={s.caps} style={{ opacity: .55, marginBottom: 4 }}>Incluye</div>
                                        {sel.incluye.map((c, n) => (
                                            <div key={n} className={s.incFila}>
                                                <span className={cx(s.incFoto, s.tinte)} style={{ '--tono': tonoDe(c.nombre) } as CSSProperties}>
                                                    {c.foto
                                                        ? <Image className={s.foto} src={c.foto} alt="" fill sizes="56px" />
                                                        : <span className={s.art}><Figura forma="frasco" tono={tonoDe(c.nombre)} ancho={26} /></span>}
                                                </span>
                                                <span style={{ flex: 1, minWidth: 0 }}>
                                                    <span className={cx(s.serif, s.incNombre)}>{c.cantidad > 1 ? `${c.cantidad} × ` : ''}{c.nombre}</span>
                                                    {c.presentacion && <span className={s.incSub}>{c.presentacion}</span>}
                                                </span>
                                                {c.precio != null && <span className={s.incPrecio}>{plataTienda(c.precio * c.cantidad)}</span>}
                                            </div>
                                        ))}
                                        {sel.por_separado != null && sel.precio != null && sel.por_separado > sel.precio && (
                                            <div className={s.ahorro}>
                                                <span style={{ opacity: .6 }}>Por separado {plataTienda(sel.por_separado)}</span>
                                                <span style={{ color: 'var(--accS)' }}>Ahorras {plataTienda(sel.por_separado - sel.precio)}</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {recibe && (
                                    <div className={cx(s.agregarPC, s.up)} style={{ '--d': '420ms' } as CSSProperties}>{stepper}{botonAgregar}</div>
                                )}
                            </div>
                        </div>
                        <button ref={cerrarRef} className={cx(s.ico, s.cerrar)} onClick={cerrar} aria-label="Cerrar">{iconoCerrar}</button>
                        <div ref={barraRef} className={s.prodBarra} data-oculta={!recibe}>{stepper}{botonAgregar}</div>
                    </>
                )}
            </div>

            {voladores.map(v => (
                <div key={v.id} className={cx(s.fly, s.tinte)} style={{ ...tono(v.item), left: v.x, top: v.y, '--tx': `${v.tx}px`, '--ty': `${v.ty}px`, '--lado': `${v.lado}px`, '--fin': 34 / v.lado } as CSSProperties}>
                    <Foto item={v.item} sizes="56px" ancho={26} />
                </div>
            ))}
        </div>
    )
}

/* ── La cuadrícula aparte: abrir o cerrar un producto no la vuelve a pintar ── */

const iconoMasChico = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
)

/* Lo que se ve al entrar (portada y primeras de Lo más pedido) sale con prioridad;
   la colección queda debajo del pliegue, así que espera a acercarse (lazy) */

const FilaMasPedido = memo(function FilaMasPedido({ items, precios, alAbrir }: {
    items: ItemTienda[]; precios: boolean; alAbrir: (item: ItemTienda, e: MouseEvent<HTMLElement>) => void
}) {
    return (
        <>
            {items.map((item, n) => (
                <button key={item.id} className={cx(s.fc, s.cd)} onClick={e => alAbrir(item, e)}>
                    <div className={s.fimg}>
                        <div className={cx(s.tile, s.fcTile, s.tinte)} data-img={item.id} data-fantasma="false" style={tono(item)}>
                            <span className={s.rk}>{n + 1}</span>
                            <Foto item={item} sizes="(max-width: 899px) 150px, 240px" ancho={64} prioridad={n < 2} />
                        </div>
                        <div className={cx(s.serif, s.fcNombre)}>{item.nombre}</div>
                        {precios && precioDe(item) && <div className={s.price}>{precioDe(item)}</div>}
                    </div>
                </button>
            ))}
        </>
    )
})

const Rejilla = memo(function Rejilla({ items, precios, recibe, alAbrir, alAgregar }: {
    items: ItemTienda[]; precios: boolean; recibe: boolean
    alAbrir: (item: ItemTienda, e: MouseEvent<HTMLElement>) => void
    alAgregar: (item: ItemTienda, el: HTMLElement) => void
}) {
    return (
        <>
            {items.map((item, n) => (
                <div key={item.id} className={s.depth}>
                    <div className={cx(s.cin, s.cd)} style={{ '--i': Math.min(n, 8) } as CSSProperties}>
                        <div className={cx(s.tile, s.colTile, s.tinte)} data-img={item.id} data-fantasma="false" style={tono(item)}>
                            <button className={s.abrir} onClick={e => alAbrir(item, e)} aria-label={`Ver ${item.nombre}`} />
                            <Foto item={item} sizes="(max-width: 899px) 50vw, 25vw" ancho={72} />
                            {recibe && (
                                <button className={s.plus} aria-label={`Agregar ${item.nombre}`}
                                    onClick={e => { if (item.presentaciones.length) alAbrir(item, e); else alAgregar(item, e.currentTarget) }}>
                                    {iconoMasChico}
                                </button>
                            )}
                        </div>
                        <div className={cx(s.serif, s.colNombre)}>{item.nombre}</div>
                        {precios && precioDe(item) && <div className={s.price}>{precioDe(item)}</div>}
                    </div>
                </div>
            ))}
        </>
    )
})

/** La calcomanía redonda que gira (Vibrante) con el texto del aviso */
function Sticker({ texto }: { texto: string }) {
    const t = `${texto.toUpperCase()} • `.repeat(Math.max(1, Math.ceil(46 / (texto.length + 3))))
    return (
        <svg className={s.sticker} viewBox="0 0 100 100" aria-hidden="true">
            <defs><path id="toul-sticker" d="M50 50m-36 0a36 36 0 1 1 72 0a36 36 0 1 1-72 0" /></defs>
            <circle cx="50" cy="50" r="49" fill="var(--amarillo)" stroke="var(--ink)" strokeWidth="2" />
            <text fontSize="8.4" fontWeight="800" letterSpacing="1" fill="currentColor" style={{ fontFamily: 'var(--fd)' }}>
                <textPath href="#toul-sticker" textLength="224">{t}</textPath>
            </text>
            <path d="M50 38l3.2 8.8L62 50l-8.8 3.2L50 62l-3.2-8.8L38 50l8.8-3.2z" fill="currentColor" />
        </svg>
    )
}

/** La tienda dentro de la vista previa de Mi tienda (iframe del mismo sitio).
    Es la misma página que abre el cliente; Mi tienda le manda lo que el
    dueño está cambiando para verlo al instante, antes de que se guarde. */
export function TiendaEnMarco({ inicial }: { inicial: DatosTienda | null }) {
    const [datos, setDatos] = useState(inicial)
    useEffect(() => {
        if (window.parent === window) return
        const oir = (e: MessageEvent) => {
            if (e.origin !== window.location.origin || e.source !== window.parent) return
            if (e.data?.tipo === 'toul-previa' && e.data.datos) setDatos(e.data.datos as DatosTienda)
        }
        window.addEventListener('message', oir)
        window.parent.postMessage({ tipo: 'toul-previa-lista' }, window.location.origin)
        return () => window.removeEventListener('message', oir)
    }, [])
    return (
        <main style={{ height: '100dvh' }}>
            {datos ? <Tienda datos={datos} vistaPrevia /> : null}
        </main>
    )
}
