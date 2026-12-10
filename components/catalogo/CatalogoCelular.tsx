'use client'

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useSWRConfig, type KeyedMutator } from 'swr'
import s from './catalogo.module.css'
import { IcoAlerta, IcoCheck, IcoDerecha, IcoLupa, IcoMas, IcoOrdenar } from '@/components/pos/ui/Iconos'
import { SinInternet } from '@/components/ui/SinInternet'
import { explainError } from '@/lib/errors'
import {
    aplicarEdicion, aplicarEnTienda, cambiarActivo, cambiarEnTienda, guardarEdicion, leerCopia, useCatalogo,
    type DatosCatalogo, type Edicion, type Item, type Variante,
} from '@/lib/catalogo/datos'
import { ORDENES, infoTarjeta, tonoDe, formaDe, type Busqueda, type InfoTarjeta } from '@/lib/catalogo/formato'
import { CURVA, DURACION, RESORTES, curvaDe, proyectar, quieto, variablesMovimiento } from '@/lib/motion/resorte'
import { mover } from '@/lib/motion/movil'
import { estadoFlip, useArrastre, useCapa, useMovil, usePresion, type Caja, type EstadoFlip } from '@/lib/motion/hooks'
import { FIGURA_HERO, Figura, IcoWhatsapp, Tarjeta, cx, fondoHero, miniDe, precargarHero } from './Tarjeta'
import { Detalle } from './Detalle'
import { Editar } from './Editar'
import { Crear, CrearPC } from './Crear'
import { DetallePC } from './DetallePC'
import { Pedidos } from './Pedidos'
import { Formulario } from './Editar'
import { MiTienda, esSub, type Sub } from '@/components/tienda/MiTienda'
import { entrarCapa, retomarCapa, limpiarNivel, olvidarCapas, salirCapa, urlCon } from '@/lib/catalogo/atras'

/* ══════════════════════════════════════════════════════════════
   Catálogo · celular (prototipos/catalogo-celular.html)
   Base (cuadrícula) → detalle con morph de ida y vuelta → editar
   por la derecha. Crear es una hoja de 3 pasos.

   Todo se mueve con resortes (lib/motion): se puede interrumpir a
   mitad de camino y arranca desde donde va, con su velocidad.
   ══════════════════════════════════════════════════════════════ */

type Aviso = { id: number; texto: string; tono: 'ok' | 'aviso'; sale: boolean } | null
/** f: escala de la figura (sin foto) · g: la sombra de abajo del hero ·
    r2: radio de las esquinas de la derecha (en PC la foto llega a una
    tarjeta redondeada solo a la izquierda) */
type EstadoMorph = EstadoFlip & { f: number; g: number; r2: number }

function pintarMorph(v: EstadoMorph): Keyframe {
    const a = Math.max(0, v.r), b = Math.max(0, v.r2)
    return {
        transform: `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.s})`,
        clipPath: `inset(${v.cy}px ${v.cx}px ${v.cy}px ${v.cx}px round ${a}px ${b}px ${b}px ${a}px)`,
    }
}

const TODOS = 'todos', COMBOS = 'combos', ESCONDIDOS = 'escondidos'
const ALTO_HERO = 300
const FIGURA_TARJETA = 64
const entre01 = (n: number) => Math.max(0, Math.min(1, n))

/** La cascada de entrada de la cuadrícula pasa una sola vez por sesión */
let yaEntro = false

function haceCuanto(iso: string) {
    const min = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
    if (min < 60) return `hace ${min} min`
    const h = Math.round(min / 60)
    if (h < 24) return `hace ${h} h`
    const d = Math.round(h / 24)
    return d === 1 ? 'ayer' : `hace ${d} días`
}

const iniciales = (nombre: string) => nombre.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()

const tarjetaDe = (raiz: HTMLElement | null, clave: string) =>
    raiz?.querySelector<HTMLElement>(`[data-clave="${CSS.escape(clave)}"] [data-th]`) ?? null

/** Escribiendo en un campo: las teclas son del campo, no atajos */
const escribiendo = (t: EventTarget | null) => {
    const el = t as HTMLElement | null
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

/** "Ana", "Ana y Luis", "Ana, Luis y 2 más": sin repetir a la misma persona */
function quienesPiden(clientes: string[]) {
    const vistos = new Map<string, string>()
    for (const c of clientes) {
        const n = (c.trim().split(/\s+/)[0] || 'Cliente')
        const k = n.toLocaleLowerCase('es')
        if (!vistos.has(k)) vistos.set(k, n)
    }
    const n = [...vistos.values()]
    if (n.length <= 2) return n.join(' y ')
    return `${n.slice(0, 2).join(', ')} y ${n.length - 2} más`
}

export function CatalogoCelular({ storeId, activo, pc = false }: {
    storeId: string | null
    /** Es la pantalla que se ve (celular o PC): solo esa pide datos y escucha teclas */
    activo: boolean
    pc?: boolean
}) {
    // La copia guardada deja pedir el catálogo sin esperar a saber la tienda
    const [copia] = useState(() => (typeof window === 'undefined' ? null : leerCopia()))
    const id = storeId ?? copia?.storeId ?? null
    const copiaDatos = copia && copia.storeId === id ? copia.datos : undefined
    const { data, error, mutate } = useCatalogo(id, activo, copiaDatos)

    useLayoutEffect(() => {
        if (document.getElementById('toul-movimiento')) return
        const st = document.createElement('style')
        st.id = 'toul-movimiento'
        st.textContent = variablesMovimiento()
        document.head.appendChild(st)
    }, [])

    // Sin internet y solo con la copia del equipo: nada de stock viejo en pantalla
    if (error && (!data || data === copiaDatos)) return <div className={cx(s.cat, pc ? s.basePC : s.base)}><div style={{ paddingTop: 80 }}><SinInternet onRetry={() => mutate()} que="tu catálogo" /></div></div>
    if (!data || !id || (pc && !activo)) return pc ? <EsqueletoPC /> : <Esqueleto />
    return <Pantalla datos={data} storeId={id} mutar={mutate} pc={pc} activo={activo} />
}

function Esqueleto() {
    return (
        <div className={cx(s.cat, s.base)} aria-busy="true">
            <div className={s.cabeza}>
                <h1 className={s.titulo}>Catálogo</h1>
                <div className={s.dosBotones}><span className={s.hb} /><span className={cx(s.hb, s.hbVerde)} /></div>
                <div className={s.filaBuscar}><span className={s.field} style={{ flex: 1, minHeight: 50, borderRadius: 16 }} /></div>
                <div className={s.chips} />
            </div>
            <div className={s.lista}>
                <div className={s.grid}>
                    {Array.from({ length: 6 }, (_, i) => <div key={i}><div className={s.esqueleto} /><div className={s.esqueletoTexto} /></div>)}
                </div>
            </div>
        </div>
    )
}

function EsqueletoPC() {
    return (
        <div className={cx(s.cat, s.basePC)} aria-busy="true">
            <div className={s.cabezaPC}>
                <h1 className={s.tituloPC}>Catálogo</h1>
                <span className={s.hb} style={{ width: 170 }} /><span className={cx(s.hb, s.hbVerde)} style={{ width: 230 }} />
            </div>
            <div className={s.barraHerramientas}><span className={s.field} style={{ width: 360, minHeight: 54, borderRadius: 18 }} /></div>
            <div className={s.gridPC}>
                {Array.from({ length: 10 }, (_, i) => <div key={i}><div className={s.esqueleto} style={{ borderRadius: 26 }} /><div className={s.esqueletoTexto} /></div>)}
            </div>
        </div>
    )
}

/** La cuadrícula aparte: abrir un producto no la vuelve a pintar */
const Rejilla = memo(function Rejilla({ filas, infos, nuevo, entrada, alAbrir }: {
    filas: Item[]
    infos: Map<string, InfoTarjeta>
    nuevo: string | null
    entrada: boolean
    alAbrir: (item: Item, e: MouseEvent<HTMLButtonElement>) => void
}) {
    return (
        <>
            {filas.map((item, i) => (
                <Tarjeta key={item.clave} item={item} info={infos.get(item.clave)!} entrada={entrada && i < 8 ? i : null}
                    nuevo={item.clave === nuevo} prioridad={i < 4} alAbrir={alAbrir} />
            ))}
        </>
    )
})

function Pantalla({ datos, storeId, mutar, pc, activo }: {
    datos: DatosCatalogo
    storeId: string
    mutar: KeyedMutator<DatosCatalogo>
    pc: boolean
    activo: boolean
}) {
    const { tienda, items, ventas } = datos

    const [cat, setCat] = useState(TODOS)
    const [q, setQ] = useState('')
    const [orden, setOrden] = useState(0)
    const [sel, setSel] = useState<string | null>(null)
    const [ultimo, setUltimo] = useState<string | null>(null)
    const [morph, setMorph] = useState<{ item: Item; src: string | null } | null>(null)
    const [editando, setEditando] = useState(false)
    const [vecesEditar, setVecesEditar] = useState(0)
    const [creando, setCreando] = useState(false)
    const [verPedidos, setVerPedidos] = useState(false)
    const recargar = useCallback(() => { void mutar() }, [mutar])

    /* ── "Atrás" (lib/catalogo/atras): cada capa deja una entrada en el
       historial; el ‹, el gesto del borde y el atrás del celular cierran
       solo la de arriba. Solo la pantalla activa (celular o PC) lo usa. */
    const activoRef = useRef(activo)
    useLayoutEffect(() => { activoRef.current = activo })
    // `abrirla` muestra la capa cuando le toca (después de un "atrás" en camino)
    const entrar = useCallback((id: string, cerrarla: () => void, url?: string, abrirla?: () => void) => {
        if (activoRef.current) entrarCapa(id, cerrarla, url, abrirla)
        else abrirla?.()
    }, [])
    const salir = useCallback((id: string, cerrarla: () => void) => {
        if (!activoRef.current || !salirCapa(id)) cerrarla()
    }, [])
    const abrirPedidos = useCallback(() => {
        entrar('pedidos', () => setVerPedidos(false), undefined, () => setVerPedidos(true))
    }, [entrar])
    const cerrarPedidos = useCallback(() => salir('pedidos', () => setVerPedidos(false)), [salir])

    /* Mi tienda: entra por la derecha encima de Catálogo (?tienda en la dirección) */
    const [verTienda, setVerTienda] = useState(false)
    const [tiendaMontada, setTiendaMontada] = useState(false)
    const [subInicial, setSubInicial] = useState<Sub | null>(null)
    const directo = useRef(false)
    const abrirTienda = useCallback(() => {
        entrar('tienda', () => setVerTienda(false), urlCon('tienda', ''), () => { setTiendaMontada(true); setVerTienda(true) })
    }, [entrar])
    const cerrarTienda = useCallback(() => salir('tienda', () => setVerTienda(false)), [salir])
    const sinAnimarTienda = useCallback(() => { const d = directo.current; directo.current = false; return d }, [])
    // Llegó con ?tienda (link directo, recarga o al volver de la caja): se arma el
    // historial para que "atrás" lleve a Catálogo y no fuera de la app
    // Lo que pedía la dirección al llegar (se lee una vez: si el efecto corre dos
    // veces, la dirección ya cambió y se perdería la pantalla pedida)
    const pedidaAlLlegar = useRef<string | null | undefined>(undefined)
    useEffect(() => {
        if (!activo) return
        if (pedidaAlLlegar.current === undefined) pedidaAlLlegar.current = new URLSearchParams(window.location.search).get('tienda')
        const ver = pedidaAlLlegar.current
        if (ver === null) { limpiarNivel(); return () => olvidarCapas() }
        // Si ya quedó armado (segunda vuelta del efecto), solo se retoma: sin entradas de más
        if (!retomarCapa('tienda', () => setVerTienda(false))) {
            limpiarNivel(urlCon(null, null))
            entrarCapa('tienda', () => setVerTienda(false), urlCon('tienda', ''))
        }
        const t = setTimeout(() => {
            directo.current = true
            setSubInicial(esSub(ver) ? ver : null)
            setTiendaMontada(true); setVerTienda(true)
        }, 0)
        return () => { clearTimeout(t); olvidarCapas() }
    }, [activo])
    const [vecesCrear, setVecesCrear] = useState(0)
    const [nuevo, setNuevo] = useState<string | null>(null)
    const [aviso, setAviso] = useState<Aviso>(null)
    const [entrada, setEntrada] = useState(() => !yaEntro)

    const baseRef = useRef<HTMLDivElement>(null)
    const gridRef = useRef<HTMLDivElement>(null)
    const detRef = useRef<HTMLElement>(null)
    const heroRef = useRef<HTMLDivElement>(null)
    const detScrollRef = useRef<HTMLDivElement>(null)
    const morphRef = useRef<HTMLDivElement>(null)
    const morphFigRef = useRef<HTMLSpanElement>(null)
    const morphImgRef = useRef<HTMLImageElement>(null)
    const morphSombraRef = useRef<HTMLSpanElement>(null)
    const edlRef = useRef<HTMLElement>(null)
    const bordeRef = useRef<HTMLElement | null>(null)
    const veloRef = useRef<HTMLDivElement>(null)
    // Solo PC: el velo desenfocado, la tarjeta centrada, el detalle de la derecha y el buscador
    const scrimRef = useRef<HTMLDivElement>(null)
    const dcardRef = useRef<HTMLDivElement>(null)
    const dvRef = useRef<HTMLDivElement>(null)
    const buscarRef = useRef<HTMLInputElement>(null)
    const relojAviso = useRef<ReturnType<typeof setTimeout>[]>([])
    const origen = useRef<{ clave: string } | null>(null)
    const enVuelo = useRef<string | null>(null)
    const velEditar = useRef(0)
    const datosRef = useRef(datos)
    useLayoutEffect(() => { datosRef.current = datos })

    useEffect(() => {
        yaEntro = true
        const t = setTimeout(() => setEntrada(false), 700)
        return () => { clearTimeout(t); relojAviso.current.forEach(clearTimeout) }
    }, [])

    const avisar = useCallback((texto: string, tono: 'ok' | 'aviso' = 'ok') => {
        relojAviso.current.forEach(clearTimeout)
        const id = Date.now()
        setAviso({ id, texto, tono, sale: false })
        relojAviso.current = [
            setTimeout(() => setAviso(a => (a && a.id === id ? { ...a, sale: true } : a)), 2400),
            setTimeout(() => setAviso(a => (a && a.id === id ? null : a)), 2400 + DURACION.salida),
        ]
    }, [])

    /* Buscar productos y presentaciones (para combos) */
    const buscar = useMemo<Busqueda>(() => {
        const productos = new Map(items.filter(i => i.tipo !== 'combo').map(i => [i.id, i]))
        const variantes = new Map<string, { item: Item; variante: Variante }>()
        for (const it of productos.values()) for (const v of it.variantes ?? []) variantes.set(v.id, { item: it, variante: v })
        return (productoId, varianteId) => {
            if (varianteId) return variantes.get(varianteId) ?? null
            const it = productos.get(productoId)
            return it ? { item: it, variante: null } : null
        }
    }, [items])

    const porClave = useMemo(() => new Map(items.map(i => [i.clave, i])), [items])
    const porClaveRef = useRef(porClave)
    useLayoutEffect(() => { porClaveRef.current = porClave })
    const infos = useMemo(() => new Map(items.map(i => [i.clave, infoTarjeta(i, buscar)])), [items, buscar])

    /* Chips: Todos, las categorías que tienen algo, Combos y Escondidos */
    const vivos = useMemo(() => items.filter(i => i.activo), [items])
    const escondidos = useMemo(() => items.filter(i => !i.activo), [items])
    const catCombos = tienda.categorias.find(c => c.nombre.trim().toLowerCase() === 'combos')
    const chips = useMemo(() => {
        const usadas = new Set(vivos.map(i => i.categoriaId))
        const lista = [{ id: TODOS, nombre: 'Todos' }]
        for (const c of tienda.categorias) if (usadas.has(c.id) && c.id !== catCombos?.id) lista.push({ id: c.id, nombre: c.nombre })
        if (vivos.some(i => i.tipo === 'combo') || (catCombos && usadas.has(catCombos.id))) lista.push({ id: COMBOS, nombre: 'Combos' })
        if (escondidos.length) lista.push({ id: ESCONDIDOS, nombre: `Escondidos · ${escondidos.length}` })
        return lista
    }, [vivos, escondidos.length, tienda.categorias, catCombos])
    // Si la categoría elegida se queda vacía, vuelve a Todos
    const catActual = chips.some(c => c.id === cat) ? cat : TODOS

    const filas = useMemo(() => {
        const texto = q.trim().toLowerCase()
        const lista = items.filter(i => {
            if (catActual === ESCONDIDOS) { if (i.activo) return false }
            else {
                if (!i.activo) return false
                if (catActual === COMBOS) { if (i.tipo !== 'combo' && i.categoriaId !== catCombos?.id) return false }
                else if (catActual !== TODOS && i.categoriaId !== catActual) return false
            }
            return !texto || i.nombre.toLowerCase().includes(texto) || i.referencia.toLowerCase().includes(texto)
        })
        const precio = (i: Item) => infos.get(i.clave)?.precio ?? 0
        const vendidas = (i: Item) => ventas[i.clave]?.unidades ?? 0
        const primero = (a: Item, b: Item) => Number(b.clave === nuevo) - Number(a.clave === nuevo)
        return lista.sort((a, b) => {
            if (orden === 2) return a.nombre.localeCompare(b.nombre, 'es')
            if (orden === 3) return precio(a) - precio(b)
            if (orden === 4) return precio(b) - precio(a)
            if (orden === 1) return primero(a, b) || b.creado.localeCompare(a.creado)
            return primero(a, b) || vendidas(b) - vendidas(a) || a.nombre.localeCompare(b.nombre, 'es')
        })
    }, [items, catActual, q, orden, infos, ventas, nuevo, catCombos])

    /* ── Reacomodo (FLIP): filtrar, buscar u ordenar no salta ──
       Se mide dónde se ve cada tarjeta antes del cambio; después, las que
       siguen se deslizan a su lugar y las nuevas aparecen. Si llega otro
       cambio a mitad, cada una parte desde donde va. */
    const antes = useRef<Map<string, DOMRect> | null>(null)
    const capturar = useCallback(() => {
        const g = gridRef.current
        if (!g || quieto()) return
        const m = new Map<string, DOMRect>()
        const alto = window.innerHeight
        g.querySelectorAll<HTMLElement>('[data-fl]').forEach(el => {
            const r = el.getBoundingClientRect()
            if (r.bottom > -120 && r.top < alto + 120) m.set(el.dataset.fl!, r)
        })
        antes.current = m
    }, [])
    useLayoutEffect(() => {
        const previo = antes.current
        antes.current = null
        const g = gridRef.current
        if (!previo || !g) return
        const { easing, ms } = curvaDe(RESORTES.reacomodo)
        const alto = window.innerHeight
        g.querySelectorAll<HTMLElement>('[data-fl]').forEach(el => {
            el.getAnimations().forEach(a => { if (a.id === 'fl') a.cancel() })
            const r = el.getBoundingClientRect()
            if (r.bottom < -120 || r.top > alto + 120) return
            const a = previo.get(el.dataset.fl!)
            if (a) {
                const dx = a.left - r.left, dy = a.top - r.top
                if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
                el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }], { duration: ms, easing, id: 'fl' })
            } else {
                el.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: DURACION.cruce, easing: CURVA.salida, id: 'fl' })
            }
        })
    }, [filas])

    /* ── Capas que se mueven con resorte ───────────────────── */
    // Detalle: la cuadrícula baja a .94 y se oscurece; el detalle aparece
    // PC: el velo desenfocado y la tarjeta aparecen; la galería queda quieta detrás
    const movDetalle = useMovil({ d: 0 }, () => (pc ? [
        [scrimRef.current, v => ({ opacity: String(entre01(v.d)) })],
        [dcardRef.current, v => ({ opacity: String(entre01(v.d * 1.4)) })],
    ] : [
        [baseRef.current, v => ({ transform: quieto() ? 'none' : mover(0, 0, 1 - 0.06 * entre01(v.d)), opacity: String(1 - 0.5 * entre01(v.d)) })],
        [detRef.current, v => ({ opacity: String(entre01(v.d)) })],
    ]))
    // Editar: entra por la derecha; el detalle se corre 30 % y se oscurece
    const movEditar = useMovil({ e: 0 }, () => {
        const q0 = quieto()
        if (pc) {
            // Dentro de la tarjeta: el detalle se corre 30 % y se apaga, Editar entra por la derecha
            const w = edlRef.current?.offsetWidth || 600
            return [
                [dvRef.current, v => ({ transform: q0 ? 'none' : mover(-0.3 * w * entre01(v.e)), opacity: String(1 - entre01(v.e)) })],
                [edlRef.current, v => (q0 ? { transform: 'none', opacity: String(entre01(v.e)) } : { transform: mover(w * (1 - v.e)), opacity: '1' })],
            ]
        }
        const w = window.innerWidth
        return [
            [detRef.current, v => ({ transform: q0 ? 'none' : mover(-0.3 * w * entre01(v.e)) })],
            [veloRef.current, v => ({ opacity: String(0.45 * entre01(v.e)) })],
            [edlRef.current, v => (q0 ? { transform: 'none', opacity: String(entre01(v.e)) } : { transform: mover(w * (1 - v.e)), opacity: '1' })],
        ]
    })
    // La copia que vuela entre la tarjeta y el hero
    const movMorph = useMovil<EstadoMorph>({ x: 0, y: 0, s: 1, cx: 0, cy: 0, r: 0, f: 1, g: 0, r2: 0 }, () => [
        [morphRef.current, v => pintarMorph(v)],
        [morphFigRef.current, v => ({ transform: `scale(${v.f})` })],
        [morphSombraRef.current, v => ({ opacity: String(entre01(v.g)) })],
    ])

    /** Tamaño del hero: en celular todo el ancho × 300; en PC la mitad izquierda de la tarjeta */
    const cajaHero = (): Caja => {
        if (!pc) return { left: 0, top: 0, width: window.innerWidth, height: ALTO_HERO }
        const r = heroRef.current!.getBoundingClientRect()
        return { left: r.left, top: r.top, width: r.width, height: r.height }
    }
    const base = () => { const c = cajaHero(); return { w: c.width, h: c.height } }
    const estadoTarjeta = (c: Caja): EstadoMorph => {
        const e = estadoFlip(c, base(), pc ? 26 : 24)
        return { ...e, f: FIGURA_TARJETA / (FIGURA_HERO * e.s), g: 0, r2: e.r }
    }
    const estadoHero = (c: Caja): EstadoMorph => {
        const e = estadoFlip(c, base(), pc ? 36 : 0)
        return { ...e, f: 1, g: pc ? 0 : 1, r2: 0 }
    }
    /** La copia que vuela mide lo mismo que el hero */
    const medirCopia = () => {
        const m = morphRef.current
        if (!m) return
        const b = base()
        m.style.width = `${b.w}px`; m.style.height = `${b.h}px`
    }
    /** Dónde queda la tarjeta cuando la cuadrícula vuelve a tamaño normal */
    const cajaFinal = (th: HTMLElement): Caja => {
        const c = th.getBoundingClientRect()
        const sc = quieto() || pc ? 1 : 1 - 0.06 * entre01(movDetalle.valor().d)
        const cx0 = window.innerWidth / 2, cy0 = window.innerHeight / 2
        return { left: cx0 + (c.left - cx0) / sc, top: cy0 + (c.top - cy0) / sc, width: c.width / sc, height: c.height / sc }
    }
    const mostrarCopia = (si: boolean) => { if (morphRef.current) morphRef.current.dataset.vivo = String(si) }
    const mostrarHero = (si: boolean) => { if (heroRef.current) heroRef.current.style.opacity = si ? '1' : '0' }
    /** Botones de vidrio y la categoría: aparecen cuando la foto ya llegó al hero */
    const llego = (si: boolean) => { if (detRef.current) detRef.current.dataset.llego = String(si) }
    const fantasma = (clave: string | null, si: boolean) => {
        const th = clave ? tarjetaDe(gridRef.current, clave) : null
        if (!th) return
        if (si) th.dataset.fantasma = ''
        else delete th.dataset.fantasma
    }

    const animarDetalle = async (entrar: boolean): Promise<boolean> => {
        const r = RESORTES.morph
        if (entrar) {
            const clave = origen.current?.clave ?? null
            const th = clave ? tarjetaDe(gridRef.current, clave) : null
            if (!clave || !th || quieto()) { llego(true); return movDetalle.ir({ d: 1 }, r) }
            llego(false)
            mostrarHero(false)
            if (enVuelo.current !== clave || !movMorph.moviendose) {
                // Otra tarjeta venía volviendo: se termina de una
                if (enVuelo.current && enVuelo.current !== clave) fantasma(enVuelo.current, false)
                const img = morphImgRef.current
                if (img?.decode) await Promise.race([img.decode().catch(() => {}), new Promise(res => setTimeout(res, 60))])
                medirCopia()
                movMorph.saltar(estadoTarjeta(th.getBoundingClientRect()))
            }
            enVuelo.current = clave
            mostrarCopia(true)
            fantasma(clave, true)
            const hero = cajaHero()
            const [aterrizo, abierto] = await Promise.all([movMorph.ir(estadoHero(hero), r), movDetalle.ir({ d: 1 }, r)])
            if (aterrizo) { mostrarHero(true); mostrarCopia(false); llego(true) }
            return abierto
        }
        const clave = enVuelo.current ?? origen.current?.clave ?? null
        const th = clave ? tarjetaDe(gridRef.current, clave) : null
        const hero = heroRef.current?.getBoundingClientRect()
        const volando = movMorph.moviendose && enVuelo.current === clave
        if (!clave || !th || quieto() || (!volando && (!hero || hero.bottom <= 80))) {
            mostrarCopia(false)
            if (clave) fantasma(clave, false)
            enVuelo.current = null
            return movDetalle.ir({ d: 0 }, r)
        }
        if (!volando && hero) {
            medirCopia()
            movMorph.saltar(estadoHero(hero))
            enVuelo.current = clave
            mostrarCopia(true)
            mostrarHero(false)
            llego(false)
        }
        fantasma(clave, true)
        const [volvio, cerrado] = await Promise.all([movMorph.ir(estadoTarjeta(cajaFinal(th)), r), movDetalle.ir({ d: 0 }, r)])
        if (volvio) { fantasma(clave, false); mostrarCopia(false); enVuelo.current = null }
        return cerrado
    }
    // Último recurso si algo dejó el detalle a mitad: queda del todo adentro o afuera
    const detVivo = useCapa(sel !== null, animarDetalle, entrar => {
        mostrarCopia(false)
        if (enVuelo.current) fantasma(enVuelo.current, false)
        enVuelo.current = null
        movDetalle.saltar({ d: entrar ? 1 : 0 })
    })

    const abrirEditar = useCallback(() => {
        entrar('editar', () => setEditando(false), undefined, () => { setVecesEditar(v => v + 1); setEditando(true) })
    }, [entrar])
    const cerrarEditar = useCallback(() => salir('editar', () => setEditando(false)), [salir])
    const cerrarEditarRef = useRef(cerrarEditar)
    useLayoutEffect(() => { cerrarEditarRef.current = cerrarEditar })

    const edVivo = useCapa(editando, entrar => {
        const v = velEditar.current
        velEditar.current = 0
        return movEditar.ir({ e: entrar ? 1 : 0 }, RESORTES.empuje, v ? { velocidad: { e: v } } : {})
    }, entrar => movEditar.saltar({ e: entrar ? 1 : 0 }))
    // Volver de Editar deslizando desde el borde izquierdo
    useArrastre(bordeRef, editando && !pc, {
        empezar: (dx, dy) => dx > 0 && Math.abs(dx) > Math.abs(dy),
        mover: dx => { movEditar.agarrar(); movEditar.saltar({ e: entre01(1 - dx / window.innerWidth) }) },
        soltar: (dx, _dy, vx) => {
            const w = window.innerWidth
            if (dx + proyectar(vx) > w / 2) { velEditar.current = -vx / w; cerrarEditarRef.current() }
            else movEditar.ir({ e: 1 }, RESORTES.empuje, { velocidad: { e: -vx / w } })
        },
    })
    useLayoutEffect(() => { bordeRef.current = edlRef.current?.querySelector<HTMLElement>(`.${s.borde}`) ?? null })

    // Al apoyar el dedo: respuesta en el mismo cuadro y la foto grande del detalle se empieza a bajar
    usePresion(`.${s.cat} button, .${s.cat} a`, el => {
        const clave = el.dataset.clave
        if (!clave) return
        const it = porClaveRef.current.get(clave)
        if (it) precargarHero(it.imagen, miniDe(it))
    })

    /* ── Abrir y cerrar ─────────────────────────────────────── */
    const abrir = useCallback((item: Item, e: MouseEvent<HTMLButtonElement>) => {
        const img = e.currentTarget.querySelector<HTMLImageElement>('[data-th] img')
        origen.current = { clave: item.clave }
        // Si otra tarjeta venía volviendo, su copia se cambia por esta
        const src = img?.currentSrc || null
        entrar('detalle', () => { setEditando(false); setSel(null) }, undefined, () => {
            setMorph(m => (m && m.item.clave === item.clave && enVuelo.current === item.clave ? m : { item, src }))
            setUltimo(item.clave); setSel(item.clave); setEditando(false)
        })
    }, [entrar])

    const cerrar = useCallback(() => salir('detalle', () => { setEditando(false); setSel(null) }), [salir])

    const detalle = (sel ?? ultimo) ? porClave.get((sel ?? ultimo)!) ?? null : null

    /* ── Acciones ──────────────────────────────────────────── */
    const cambiarTienda = useCallback(() => {
        if (!detalle) return
        const item = detalle, publico = !item.publico
        mutar(async () => { await cambiarEnTienda(item, publico); return undefined }, {
            optimisticData: d => aplicarEnTienda(d ?? datosRef.current, item, publico),
            rollbackOnError: true, populateCache: false, revalidate: true,
        }).then(() => avisar(publico ? 'Ya sale en tu tienda' : 'Ya no sale en tu tienda'),
            err => avisar(explainError(err, 'No se pudo cambiar.'), 'aviso'))
    }, [detalle, mutar, avisar])

    const esconder = useCallback(async () => {
        if (!detalle) return
        try {
            await cambiarActivo(detalle, false)
            await mutar()
            cerrar()
            avisar('Escondido · lo encuentras en Escondidos')
        } catch (err) { avisar(explainError(err, 'No se pudo esconder.'), 'aviso') }
    }, [detalle, mutar, avisar, cerrar])

    const mostrar = useCallback(async () => {
        if (!detalle) return
        try {
            await cambiarActivo(detalle, true)
            await mutar()
            setCat(TODOS)
            avisar('Volvió a Catálogo, POS e Inventario')
        } catch (err) { avisar(explainError(err, 'No se pudo volver a mostrar.'), 'aviso') }
    }, [detalle, mutar, avisar])

    // Guardar: el cambio se ve de una; si el servidor falla, se deshace con aviso.
    // La caja vuelve a pedir sus precios: si no, cobraría el de antes hasta 2 minutos
    const { mutate: mutarGlobal } = useSWRConfig()
    const guardarCambios = useCallback((item: Item, ed: Edicion) => {
        cerrarEditar()
        mutar(async () => { await guardarEdicion(storeId, item, ed); return undefined }, {
            optimisticData: d => aplicarEdicion(d ?? datosRef.current, item, ed),
            rollbackOnError: true, populateCache: false, revalidate: true,
        }).then(() => {
            avisar('Cambios guardados')
            void mutarGlobal(k => Array.isArray(k) && k[0] === '/api/pos-data')
        }, err => avisar(explainError(err, 'No se pudieron guardar los cambios.'), 'aviso'))
    }, [mutar, mutarGlobal, storeId, avisar, cerrarEditar])

    const abrirCrear = useCallback(() => {
        entrar('crear', () => setCreando(false), undefined, () => { setVecesCrear(v => v + 1); setCreando(true) })
    }, [entrar])
    const cerrarCrear = useCallback(() => salir('crear', () => setCreando(false)), [salir])

    /* Links de antes (/products/ID, /products/new…) llegan como ?producto=p:ID o
       ?nuevo: se abre eso encima de Catálogo, con su "atrás" a Catálogo. Se lee
       una vez y se marca usado solo al abrir (el efecto puede correr dos veces). */
    const pedidoLink = useRef<{ producto: string | null; nuevo: boolean } | undefined>(undefined)
    useEffect(() => {
        if (!activo) return
        if (pedidoLink.current === undefined) {
            const q = new URLSearchParams(window.location.search)
            pedidoLink.current = { producto: q.get('producto'), nuevo: q.has('nuevo') }
        }
        const { producto, nuevo: pideNuevo } = pedidoLink.current
        if (!producto && !pideNuevo) return
        limpiarNivel(window.location.pathname)
        const t = setTimeout(() => {
            pedidoLink.current = { producto: null, nuevo: false }
            if (pideNuevo) { abrirCrear(); return }
            const tarjeta = document.querySelector<HTMLButtonElement>(`button[data-clave="${CSS.escape(producto!)}"]`)
            if (tarjeta) { tarjeta.scrollIntoView({ block: 'center' }); tarjeta.click() }
        }, 60)
        return () => clearTimeout(t)
    }, [activo, abrirCrear])
    const creado = useCallback(async (clave: string) => {
        await mutar()
        cerrarCrear(); setNuevo(clave); setCat(TODOS); setOrden(0); setQ('')
        avisar('Producto creado')
    }, [mutar, avisar, cerrarCrear])
    const recargarCategorias = useCallback(() => { mutar() }, [mutar])

    const pedidos = tienda.pedidosNuevos
    const ordenar = useCallback(() => {
        const n = (orden + 1) % ORDENES.length
        capturar(); setOrden(n)
        if (!pc) avisar(ORDENES[n])
    }, [orden, capturar, pc, avisar])
    const elegirCat = useCallback((id: string) => { if (id !== catActual) { capturar(); setCat(id) } }, [catActual, capturar])

    /* PC: teclas (N nuevo, E editar, / buscar, Esc cierra la capa de arriba).
       Se escuchan antes que la barra lateral: aquí N es "Nuevo producto" */
    const estadoTeclas = useRef({ sel, editando, creando, detalle, ped: verPedidos || verTienda })
    useLayoutEffect(() => { estadoTeclas.current = { sel, editando, creando, detalle, ped: verPedidos || verTienda } })
    useEffect(() => {
        if (!pc || !activo) return
        const tecla = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return
            // Con Pedidos o Mi tienda encima, las teclas son de ellos
            if (estadoTeclas.current.ped) return
            const { sel: abierto, editando: ed, creando: cr, detalle: it } = estadoTeclas.current
            if (e.key === 'Escape') {
                if (cr) { e.preventDefault(); cerrarCrear() }
                else if (ed) { e.preventDefault(); cerrarEditar() }
                else if (abierto) { e.preventDefault(); cerrar() }
                return
            }
            if (escribiendo(e.target) || e.repeat) return
            const k = e.key.toLowerCase()
            if (k === 'n' && !abierto && !cr) { e.preventDefault(); e.stopImmediatePropagation(); abrirCrear() }
            else if (k === 'e' && abierto && !ed && !cr && it?.activo) { e.preventDefault(); abrirEditar() }
            else if (e.key === '/' && !abierto && !cr) { e.preventDefault(); buscarRef.current?.focus() }
        }
        window.addEventListener('keydown', tecla, { capture: true })
        return () => window.removeEventListener('keydown', tecla, { capture: true })
    }, [pc, activo, abrirCrear, abrirEditar, cerrarCrear, cerrarEditar, cerrar])

    // PC: con una ventana encima, la galería de atrás no se mueve con la rueda
    const capaPC = pc && (detVivo || creando)
    useEffect(() => {
        if (!capaPC) return
        const raiz = document.documentElement
        const antes = raiz.style.overflow
        raiz.style.overflow = 'hidden'
        return () => { raiz.style.overflow = antes }
    }, [capaPC])

    const morphCopia = (
        <div ref={morphRef} className={cx(s.cat, s.morph)} aria-hidden="true"
            style={{ width: '100vw', height: ALTO_HERO, background: morph?.src ? 'var(--toul-bg)' : morph ? fondoHero(tonoDe(morph.item.id)) : undefined }}>
            {morph && (morph.src
                // eslint-disable-next-line @next/next/no-img-element
                ? <img ref={morphImgRef} className={s.foto} src={morph.src} alt="" decoding="sync" draggable={false} />
                : <span ref={morphFigRef}><Figura forma={formaDe(morph.item)} tono={tonoDe(morph.item.id)} ancho={FIGURA_HERO} /></span>)}
            <span ref={morphSombraRef} className={s.heroSombra} />
        </div>
    )
    const toast = aviso && (
        <div key={aviso.id} className={cx(s.cat, s.toast)} role="status" aria-live="polite" data-tono={aviso.tono} data-sale={aviso.sale}>
            {aviso.tono === 'aviso' ? <IcoAlerta size={14} /> : <IcoCheck size={14} grosor={3} />}
            {aviso.texto}
        </div>
    )
    const avatarTienda = (
        <span className={s.store}>
            {tienda.logo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={tienda.logo} alt="" />
                : <span>{iniciales(tienda.nombre)}</span>}
            {tienda.publica && <i />}
        </span>
    )
    const aviso1 = pedidos.length > 0 && catActual !== ESCONDIDOS && (
        <>
            <span className={s.wa}><IcoWhatsapp /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 16, fontWeight: 700 }}>
                    {pedidos.length === 1 ? '1 pedido nuevo' : `${pedidos.length} pedidos nuevos`}
                </span>
                <span style={{ display: 'block', fontSize: 13, color: 'var(--c-t60)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {quienesPiden(pedidos.map(p => p.cliente))} · {haceCuanto(pedidos[0].creado)}
                </span>
            </span>
        </>
    )

    if (pc) return (
        <>
            <div ref={baseRef} className={cx(s.cat, s.basePC)} aria-hidden={!!sel} inert={!!sel}>
                <div className={s.cabezaPC}>
                    <h1 className={s.tituloPC}>Catálogo</h1>
                    <button className={cx(s.hb, s.pr)} onClick={abrirTienda}>{avatarTienda}Mi tienda</button>
                    <button className={cx(s.hb, s.hbVerde, s.pr)} onClick={abrirCrear}>
                        <span className={s.hbMas}><IcoMas size={18} grosor={2.6} /></span>Nuevo producto<span className={cx(s.kbd, s.kbdOscuro)}>N</span>
                    </button>
                </div>
                <div className={s.barraHerramientas}>
                    <label className={cx(s.field, s.buscarPC)}>
                        <span style={{ color: 'var(--c-t45)', display: 'flex' }}><IcoLupa /></span>
                        <input ref={buscarRef} aria-label="Buscar producto" placeholder="Buscar" value={q}
                            onChange={e => { capturar(); setQ(e.target.value) }}
                            onKeyDown={e => { if (e.key === 'Escape') { e.currentTarget.blur() } }} enterKeyHint="search" />
                        {!q && <span className={s.kbd}>/</span>}
                    </label>
                    <div className={s.chipsPC}>
                        {chips.map(c => (
                            <button key={c.id} className={s.chip} data-on={catActual === c.id} onClick={() => elegirCat(c.id)}>{c.nombre}</button>
                        ))}
                    </div>
                    <button className={cx(s.hb, s.pr, s.ordenPC)} onClick={ordenar} aria-label={`Ordenar. Ahora: ${ORDENES[orden]}`}>
                        <IcoOrdenar />{ORDENES[orden]}
                    </button>
                </div>
                {aviso1 && (
                    <div className={cx(s.ordb, s.ordbPC)} role="button" tabIndex={0} onClick={abrirPedidos}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirPedidos() } }}>
                        {aviso1}
                        <span className={s.verPedidos}>Ver pedidos<IcoDerecha size={18} /></span>
                    </div>
                )}
                <div ref={gridRef} className={s.gridPC}>
                    <Rejilla filas={filas} infos={infos} nuevo={nuevo} entrada={entrada} alAbrir={abrir} />
                </div>
                {filas.length === 0 && <div className={s.vacio}>No hay productos aquí</div>}
            </div>

            <DetallePC item={detalle} abierto={!!sel} vivo={detVivo} capaRef={detRef} scrimRef={scrimRef} tarjetaRef={dcardRef}
                heroRef={heroRef} dvRef={dvRef} edRef={edlRef} ventas={detalle ? ventas[detalle.clave] : undefined} buscar={buscar}
                categorias={tienda.categorias} alCerrar={cerrar} alEditar={abrirEditar} alCambiarTienda={cambiarTienda} alMostrar={mostrar}
                editar={edVivo && detalle ? <Formulario key={vecesEditar} item={detalle} categorias={tienda.categorias} items={items} buscar={buscar}
                    storeId={storeId} alCerrar={cerrarEditar} alGuardar={guardarCambios} alEsconder={esconder} avisar={avisar} /> : null} />

            {morphCopia}

            <CrearPC abierto={creando} veces={vecesCrear} storeId={storeId} categorias={tienda.categorias} items={items}
                buscar={buscar} alCerrar={cerrarCrear} alCreado={creado} alCategoria={recargarCategorias} avisar={avisar} />
            <Pedidos storeId={storeId} abierto={verPedidos} alCerrar={cerrarPedidos} items={items} alCambiar={recargar} avisar={avisar} />
            {tiendaMontada && <MiTienda storeId={storeId} abierto={verTienda} alVolver={cerrarTienda} atrasRef={baseRef}
                subInicial={subInicial} sinAnimar={sinAnimarTienda} />}
            {toast}
        </>
    )

    return (
        <>
            <div ref={baseRef} className={cx(s.cat, s.base)} aria-hidden={!!sel} inert={!!sel}>
                <div className={s.cabeza}>
                    <h1 className={s.titulo}>Catálogo</h1>
                    <div className={s.dosBotones}>
                        <button className={cx(s.hb, s.pr)} onClick={abrirTienda}>{avatarTienda}Mi tienda</button>
                        <button className={cx(s.hb, s.hbVerde, s.pr)} onClick={abrirCrear}>
                            <span className={s.hbMas}><IcoMas size={18} grosor={2.6} /></span>Nuevo producto
                        </button>
                    </div>
                    <div className={s.filaBuscar}>
                        <label className={s.field} style={{ flex: 1, minHeight: 50, borderRadius: 16 }}>
                            <span style={{ color: 'var(--c-t45)', display: 'flex' }}><IcoLupa /></span>
                            <input aria-label="Buscar producto" placeholder="Buscar producto o referencia" value={q}
                                onChange={e => { capturar(); setQ(e.target.value) }} enterKeyHint="search" />
                        </label>
                        <button className={cx(s.circ, s.pr)} style={{ width: 50, height: 50, borderRadius: 16 }} aria-label={`Ordenar. Ahora: ${ORDENES[orden]}`}
                            onClick={ordenar}>
                            <IcoOrdenar />
                        </button>
                    </div>
                    <div className={cx(s.sc, s.chips)}>
                        {chips.map(c => (
                            <button key={c.id} className={s.chip} data-on={catActual === c.id}
                                onClick={() => elegirCat(c.id)}>{c.nombre}</button>
                        ))}
                    </div>
                </div>

                <div className={cx(s.sc, s.lista)}>
                    {aviso1 && (
                        <button className={cx(s.ordb, s.pr)} onClick={abrirPedidos}>
                            {aviso1}
                            <span style={{ color: 'var(--c-t50)', display: 'flex' }}><IcoDerecha size={18} /></span>
                        </button>
                    )}
                    <div ref={gridRef} className={s.grid}>
                        <Rejilla filas={filas} infos={infos} nuevo={nuevo} entrada={entrada} alAbrir={abrir} />
                    </div>
                    {filas.length === 0 && <div className={s.vacio}>No hay productos aquí</div>}
                </div>
            </div>

            <Detalle item={detalle} abierto={!!sel} vivo={detVivo} capaRef={detRef} ventas={detalle ? ventas[detalle.clave] : undefined} buscar={buscar} categorias={tienda.categorias}
                heroRef={heroRef} scrollRef={detScrollRef} alVolver={cerrar} alEditar={abrirEditar}
                alCambiarTienda={cambiarTienda} alMostrar={mostrar} />

            {morphCopia}

            <div ref={veloRef} className={s.edVelo} data-vivo={edVivo} aria-hidden="true" />
            <Editar item={edVivo ? detalle : null} abierto={editando} vivo={edVivo} veces={vecesEditar} capaRef={edlRef}
                categorias={tienda.categorias} items={items} buscar={buscar} storeId={storeId} alCerrar={cerrarEditar}
                alGuardar={guardarCambios} alEsconder={esconder} avisar={avisar} />

            <Crear abierto={creando} veces={vecesCrear} fondoRef={baseRef} storeId={storeId} categorias={tienda.categorias} items={items}
                buscar={buscar} alCerrar={cerrarCrear} alCreado={creado} alCategoria={recargarCategorias} avisar={avisar} />
            <Pedidos storeId={storeId} abierto={verPedidos} alCerrar={cerrarPedidos} items={items} alCambiar={recargar} avisar={avisar} atrasRef={baseRef} />
            {tiendaMontada && <MiTienda storeId={storeId} abierto={verTienda} alVolver={cerrarTienda} atrasRef={baseRef}
                subInicial={subInicial} sinAnimar={sinAnimarTienda} />}

            {toast}
        </>
    )
}
