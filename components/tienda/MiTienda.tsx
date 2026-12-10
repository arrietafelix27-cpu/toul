'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'
import { explainError } from '@/lib/errors'
import { SinInternet } from '@/components/ui/SinInternet'
import { aplicarEnTienda, cambiarEnTienda, inicioDias, subirFoto, useCatalogo, type Item } from '@/lib/catalogo/datos'
import { plata, tonoDe, type Forma } from '@/lib/catalogo/formato'
import { useEmpuje, usePresion } from '@/lib/motion/hooks'
import { entrarCapa, hayCapa, salirCapa, urlCon } from '@/lib/catalogo/atras'
import { Pedidos } from '@/components/catalogo/Pedidos'
import { DURACION, variablesMovimiento } from '@/lib/motion/resorte'
import { Arte, Figura, IcoCamara, IcoOjo, cx, fondoDe, fondoTono } from '@/components/catalogo/Tarjeta'
import { IcoCheck, IcoDerecha, IcoIzquierda, IcoLupa } from '@/components/pos/ui/Iconos'
import cat from '@/components/catalogo/catalogo.module.css'
import {
    COLORES, MANDARINA, acentoDe, mismoColor, plataTienda, slugDe, telefonoBonito,
    type DatosTienda, type Estilo, type Fondo, type ItemTienda,
} from '@/lib/tienda/tipos'
import { FUENTES_TIENDA } from './fuentes'
import t from './tienda.module.css'
import s from './miTienda.module.css'

/* ══════════════════════════════════════════════════════════════
   Mi tienda (SPEC §5). La pantalla de todos los días tiene el link,
   la vista previa y cuatro filas; cada fila abre su pantalla encima
   (Personalizar, Productos en tu tienda, Pedidos, WhatsApp).
   Cada cambio se ve de una en la vista previa y se guarda solo.
   ══════════════════════════════════════════════════════════════ */

const supabase = createClient()

interface Ajustes {
    nombre: string
    slug: string | null
    publica: boolean
    estilo: Estilo
    portada: string | null
    frase: string
    logo: string | null
    color: string
    fondo: Fondo
    avisoOn: boolean
    aviso: string
    modo: 'auto' | 'manual'
    destacados: string[]
    precios: boolean
    pedidos: boolean
    whatsapp: string
}

/** Columna de stores de cada ajuste */
const COLUMNA: Record<keyof Omit<Ajustes, 'nombre'>, string> = {
    slug: 'public_slug', publica: 'catalog_public', estilo: 'tienda_estilo', portada: 'tienda_portada_url',
    frase: 'catalog_note', logo: 'logo_url', color: 'tienda_color', fondo: 'tienda_fondo',
    avisoOn: 'tienda_aviso_on', aviso: 'tienda_aviso', modo: 'tienda_destacados_modo',
    destacados: 'tienda_destacados', precios: 'tienda_mostrar_precios', pedidos: 'tienda_recibe_pedidos',
    whatsapp: 'catalog_whatsapp',
}

async function cargarAjustes(storeId: string): Promise<Ajustes> {
    const { data, error } = await supabase.from('stores')
        .select('name, public_slug, catalog_public, catalog_note, catalog_whatsapp, logo_url, tienda_estilo, tienda_portada_url, tienda_color, tienda_fondo, tienda_aviso_on, tienda_aviso, tienda_destacados_modo, tienda_destacados, tienda_mostrar_precios, tienda_recibe_pedidos')
        .eq('id', storeId).single()
    if (error) throw error
    return {
        nombre: data.name, slug: data.public_slug, publica: !!data.catalog_public,
        estilo: (data.tienda_estilo ?? 'toul') as Estilo, portada: data.tienda_portada_url,
        frase: data.catalog_note ?? '', logo: data.logo_url, color: data.tienda_color ?? '#111111',
        fondo: (data.tienda_fondo ?? 'claro') as Fondo, avisoOn: !!data.tienda_aviso_on,
        aviso: data.tienda_aviso ?? 'Envíos a todo el país',
        modo: data.tienda_destacados_modo === 'manual' ? 'manual' : 'auto',
        destacados: (data.tienda_destacados ?? []) as string[],
        precios: data.tienda_mostrar_precios !== false, pedidos: data.tienda_recibe_pedidos !== false,
        whatsapp: data.catalog_whatsapp ?? '',
    }
}

async function cargarPrevia(slug: string): Promise<DatosTienda | null> {
    const { data, error } = await supabase.rpc('toul_tienda_publica', { p_slug: slug })
    if (error) throw error
    return (data as DatosTienda | null) ?? null
}

/** Últimos 7 días (Colombia, hoy incluido): pedidos que llegaron y lo que se
    vendió por la tienda (ventas que salieron de un pedido). Una venta anulada
    se borra, así que no cuenta; su pedido vuelve a Nuevo. */
interface Semana { pedidos: number; vendiste: number }
async function cargarSemana(storeId: string): Promise<Semana> {
    const desde = inicioDias(7).toISOString()
    const [pedidosR, ventasR] = await Promise.all([
        supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('store_id', storeId).gte('created_at', desde),
        supabase.from('sales').select('id, total, pedidos!inner(id)').eq('store_id', storeId).gte('created_at', desde),
    ])
    if (pedidosR.error) throw pedidosR.error
    if (ventasR.error) throw ventasR.error
    const vendiste = (ventasR.data ?? []).reduce((n, v) => n + Number(v.total ?? 0), 0)
    return { pedidos: pedidosR.count ?? 0, vendiste: Math.round(vendiste) }
}

/** Primer link libre a partir del nombre ("tienda-de-perfumes", "-2", "-3"…) */
async function crearLink(storeId: string, nombre: string): Promise<string> {
    const base = slugDe(nombre)
    for (let n = 1; n <= 9; n++) {
        const slug = n === 1 ? base : `${base.slice(0, 29)}-${n}`
        const { error } = await supabase.from('stores').update({ public_slug: slug }).eq('id', storeId)
        if (!error) return slug
        if (error.code !== '23505') throw error
    }
    throw new Error('No se pudo crear el link de tu tienda.')
}

const ESTILOS: { id: Estilo; nombre: string; sub: string; muestra: string; letra: string }[] = [
    { id: 'boutique', nombre: 'Boutique', sub: 'Elegante', muestra: t.muestraBoutique, letra: t.letraBoutique },
    { id: 'toul', nombre: 'TOUL', sub: 'Minimalista', muestra: t.muestraToul, letra: t.letraToul },
    { id: 'vibrante', nombre: 'Vibrante', sub: 'Alegre', muestra: t.muestraVibrante, letra: t.letraVibrante },
]
const FONDOS: { id: Fondo; nombre: string; clase: string }[] = [
    { id: 'claro', nombre: 'Claro', clase: t.fondoClaro },
    { id: 'crema', nombre: 'Crema', clase: t.fondoCrema },
    { id: 'oscuro', nombre: 'Oscuro', clase: t.fondoOscuro },
]
const MAX_DESTACADOS = 5
const formaTienda = (item: ItemTienda): Forma => (item.tipo === 'combo' ? 'caja' : item.presentaciones.length ? 'frasco' : 'tubo')

/** Foto o figura de un producto de la tienda; llena el contenedor */
function ArteTienda({ item, ancho }: { item: ItemTienda; ancho: number }) {
    const foto = item.fotos[0]
    // eslint-disable-next-line @next/next/no-img-element
    if (foto) return <img className={cat.foto} src={foto.mini ?? foto.url} alt="" loading="lazy" decoding="async" draggable={false} />
    return <Figura forma={formaTienda(item)} tono={tonoDe(item.id)} ancho={ancho} />
}
const fondoTienda = (item: ItemTienda) => (item.fotos[0] ? 'var(--c-s5)' : fondoTono(tonoDe(item.id)))

/* ── Vista previa: la página pública de verdad, achicada ───────
   Un iframe de la misma página que abre el cliente (/t/slug), pintado a
   390×844 (celular) o 1440×900 (computador) y achicado entero con
   transform: scale(). Es idéntica por definición y nunca recorta. Mi tienda
   le manda lo que el dueño está cambiando para verlo antes de guardar.
   La usan el inicio de Mi tienda y Personalizar. */

/** Dominio que ve y comparte el dueño (nunca el del preview de Vercel) */
const SITIO = (process.env.NEXT_PUBLIC_SITE_URL || 'https://toul.app').replace(/\/$/, '')
const SITIO_HOST = SITIO.replace(/^https?:\/\//, '')

const CEL = { w: 390, h: 844, k: 0.62 } as const
const PC = { w: 1440, h: 900 } as const

function MarcoTienda({ slug, datos, pc = false, enlace, k }: {
    slug: string; datos: DatosTienda | null; pc?: boolean
    /** A dónde lleva tocarla (la tienda como cliente, en otra pestaña) */
    enlace?: string
    /** Solo PC: escala = ancho del marco / 1440 */
    k?: number
}) {
    const marco = useRef<HTMLIFrameElement>(null)
    const [cargo, setCargo] = useState(false)
    const datosRef = useRef(datos)
    useLayoutEffect(() => { datosRef.current = datos })
    const mandar = useCallback(() => {
        const w = marco.current?.contentWindow
        if (w && datosRef.current) w.postMessage({ tipo: 'toul-previa', datos: datosRef.current }, window.location.origin)
    }, [])
    // La página avisa cuando está lista; se le manda lo último
    useEffect(() => {
        const oir = (e: MessageEvent) => {
            if (e.origin === window.location.origin && e.source === marco.current?.contentWindow && e.data?.tipo === 'toul-previa-lista') mandar()
        }
        window.addEventListener('message', oir)
        return () => window.removeEventListener('message', oir)
    }, [mandar])
    useEffect(() => { mandar() }, [datos, mandar])
    const w = pc ? PC.w : CEL.w, h = pc ? PC.h : CEL.h
    const escala = pc ? (k ?? 0) : CEL.k
    return (
        <div className={cx(s.marcoTienda, pc ? s.marcoPC : s.marcoCel)}>
            <iframe ref={marco} src={`/t/${slug}?previa`} title="Vista previa de tu tienda" tabIndex={-1} aria-hidden="true"
                className={s.marcoIframe} style={{ width: w, height: h, transform: `scale(${escala})`, opacity: cargo ? 1 : 0 }}
                onLoad={() => { setCargo(true); mandar() }} />
            {!cargo && <div className={cx('skeleton', s.marcoCarga)} aria-hidden="true" />}
            {enlace && <a className={s.marcoBoton} href={enlace} target="_blank" rel="noopener" aria-label="Ver como cliente" />}
        </div>
    )
}

/** PC: la ventana de navegador; la tienda llena su ancho (escala = ancho / 1440) */
function VentanaTienda({ slug, datos, enlace, ancho }: { slug: string; datos: DatosTienda | null; enlace?: string; ancho?: number }) {
    const caja = useRef<HTMLDivElement>(null)
    const [w, setW] = useState(0)
    useLayoutEffect(() => {
        const el = caja.current
        if (!el) return
        const leer = () => setW(el.clientWidth)
        leer()
        const ro = new ResizeObserver(leer)
        ro.observe(el)
        return () => ro.disconnect()
    }, [])
    return (
        <div className={s.ventana} style={ancho ? { width: ancho } : undefined}>
            <div className={s.ventanaBarra} aria-hidden="true">
                <i /><i /><i />
                <span className={s.ventanaUrl}><span>{SITIO_HOST}/t/{slug}</span></span>
                <span className={s.ventanaEspacio} />
            </div>
            <div ref={caja} className={s.ventanaTienda}>
                {w > 0 && <MarcoTienda slug={slug} datos={datos} pc k={w / PC.w} enlace={enlace} />}
            </div>
        </div>
    )
}

const Trazo = ({ size, grosor = 2.1, children }: { size: number; grosor?: number; children: ReactNode }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const IcoCopiar = () => <Trazo size={20}><rect x="8" y="8" width="12" height="12" rx="3" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></Trazo>
const IcoSubir = () => <Trazo size={21} grosor={2.2}><path d="M12 3v12" /><path d="m7 8 5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></Trazo>
const IcoTendencia = () => <Trazo size={15}><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></Trazo>
const IcoBolsita = () => <Trazo size={15}><path d="M5 8h14l-1 12H6z" /><path d="M9 8a3 3 0 0 1 6 0" /></Trazo>
const IcoCuadros = () => <Trazo size={18}><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></Trazo>
const IcoGlobo = () => <Trazo size={18}><path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z" /></Trazo>

/* ── Personalizar en celular: la vista previa que se pliega ─────────
   Arriba se ve completo el comienzo de la tienda (portada, nombre, aviso
   y los primeros productos), escalado para caber sin recortes. Al bajar
   se encoge suave hasta una vista compacta que queda fija arriba, como
   el título grande de iOS. Solo se mueve con transform (nada de layout).

   El truco: la caja es "sticky" con top negativo, así se queda pegada
   mostrando solo su franja de abajo (alto compacto); por dentro, la
   vista previa se corre y se achica en la misma proporción. */

const ALTO_COMPACTO = 200

function PreviaPlegable({ slug, datos }: { slug: string; datos: DatosTienda | null }) {
    const caja = useRef<HTMLDivElement>(null)
    const mueve = useRef<HTMLDivElement>(null)
    const marcoAlto = Math.round(CEL.h * CEL.k)
    const PAD = 14
    const H = marcoAlto + PAD * 2
    const compacto = Math.min(H, ALTO_COMPACTO)
    const recorrido = Math.max(1, H - compacto)
    const escalaFin = (compacto - PAD * 2) / marcoAlto

    useEffect(() => {
        const el = caja.current, adentro = mueve.current
        const scroller = el?.closest('section') as HTMLElement | null
        if (!el || !adentro || !scroller) return
        let pedido = 0
        const pintar = () => {
            pedido = 0
            const y = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top
            const p = Math.max(0, Math.min(1, -y / recorrido))
            const corre = Math.max(0, -y)
            const esc = 1 - p * (1 - escalaFin)
            adentro.style.transform = `translate3d(0, ${corre}px, 0) scale(${esc})`
            el.dataset.plegada = p > 0.98 ? 'true' : 'false'
        }
        const alMover = () => { if (!pedido) pedido = requestAnimationFrame(pintar) }
        pintar()
        scroller.addEventListener('scroll', alMover, { passive: true })
        return () => { scroller.removeEventListener('scroll', alMover); cancelAnimationFrame(pedido) }
    }, [recorrido, escalaFin])

    return (
        <div ref={caja} className={s.plegable} style={{ height: `calc(${H}px + var(--c-seguro-arriba))`, top: -recorrido, paddingTop: `calc(${PAD}px + var(--c-seguro-arriba))` } as CSSProperties}>
            <div ref={mueve} className={s.plegableIn}>
                <MarcoTienda slug={slug} datos={datos} />
            </div>
        </div>
    )
}

/* ── Una pantalla que entra por la derecha ─────────────────────── */

export type Sub = 'personalizar' | 'productos' | 'pedidos' | 'whatsapp'
const SUBS: Sub[] = ['personalizar', 'productos', 'pedidos', 'whatsapp']
export const esSub = (v: string | null): v is Sub => !!v && (SUBS as string[]).includes(v)

function Empujada({ abierto, titulo, alVolver, atrasRef, dentroRef, nivel, ancha = false, claseDentro, sinAnimar, accion, children }: {
    abierto: boolean
    titulo: string
    alVolver: () => void
    /** La pantalla de atrás (se corre y se oscurece) */
    atrasRef?: RefObject<HTMLElement | null>
    /** El contenido de esta pantalla: es lo que se corre cuando otra entra encima
        (la página misma solo la mueve su propio resorte: un dueño por elemento) */
    dentroRef?: RefObject<HTMLDivElement | null>
    /** 1 = Mi tienda, 2 = sus pantallas */
    nivel: 1 | 2
    /** En PC usa todo el ancho (dos columnas) */
    ancha?: boolean
    claseDentro?: string
    sinAnimar?: () => boolean
    accion?: ReactNode
    children: () => ReactNode
}) {
    const capa = useRef<HTMLElement | null>(null)
    const velo = useRef<HTMLDivElement>(null)
    const borde = useRef<HTMLSpanElement>(null)
    const montada = useEmpuje(abierto, { capa, atras: atrasRef, velo, borde, alCerrar: alVolver, sinAnimar })
    return (
        <>
            <div ref={velo} className={s.veloEmpuje} data-vivo={montada} data-nivel={nivel} aria-hidden="true" />
            {/* PC: la de atrás se corre debajo de la barra lateral (que es de vidrio); esto la tapa */}
            {nivel === 1 && <div className={s.tapa} data-vivo={montada} aria-hidden="true" />}
            <section ref={capa as RefObject<HTMLElement>} className={cx(cat.cat, s.pagina, FUENTES_TIENDA)} data-vivo={montada} data-nivel={nivel}
                aria-hidden={!abierto} inert={!abierto} aria-label={titulo}>
                <span ref={borde} className={s.borde} aria-hidden="true" />
                {montada && (
                    <div ref={dentroRef} className={cx(s.dentro, ancha && s.dentroAncho, claseDentro)}>
                        <div className={s.cabeza}>
                            <button className={cx(cat.circ, cat.pr, s.volver)} onClick={alVolver} aria-label="Volver"><IcoIzquierda /></button>
                            <h1 className={s.titulo}>{titulo}</h1>
                            {accion}
                        </div>
                        {children()}
                    </div>
                )}
            </section>
        </>
    )
}

/* ── Pantalla ────────────────────────────────────────────────── */

export function MiTienda({ storeId, abierto, alVolver, atrasRef, subInicial = null, sinAnimar }: {
    storeId: string | null
    abierto: boolean
    alVolver: () => void
    /** Catálogo, que queda atrás */
    atrasRef: RefObject<HTMLElement | null>
    /** Llegó con ?tienda=pedidos: abre esa pantalla encima */
    subInicial?: Sub | null
    sinAnimar?: () => boolean
}) {
    const ajustesSWR = useSWR(storeId ? ['mi-tienda', storeId] : null, ([, id]) => cargarAjustes(id as string), { revalidateOnFocus: false })
    const catalogo = useCatalogo(storeId, true, undefined)
    const semanaSWR = useSWR(storeId ? ['mi-tienda-semana', storeId] : null, ([, id]) => cargarSemana(id as string), { revalidateOnFocus: false })
    const semana = semanaSWR.data
    const mutarSemana = semanaSWR.mutate
    const [a, setA] = useState<Ajustes | null>(null)
    const aRef = useRef<Ajustes | null>(null)
    useLayoutEffect(() => { aRef.current = a })

    // Los ajustes guardados llegan una vez; después manda lo que se toca aquí
    if (ajustesSWR.data && !a) setA(ajustesSWR.data)

    /* ── Aviso ── */
    const [aviso, setAviso] = useState<{ id: number; texto: string; tono: 'ok' | 'aviso'; sale: boolean } | null>(null)
    const relojAviso = useRef<ReturnType<typeof setTimeout>[]>([])
    const avisar = useCallback((texto: string, tono: 'ok' | 'aviso' = 'ok') => {
        relojAviso.current.forEach(clearTimeout)
        const id = Date.now()
        setAviso({ id, texto, tono, sale: false })
        relojAviso.current = [
            setTimeout(() => setAviso(x => (x && x.id === id ? { ...x, sale: true } : x)), 2400),
            setTimeout(() => setAviso(x => (x && x.id === id ? null : x)), 2400 + DURACION.salida),
        ]
    }, [])

    // Sin link todavía: se crea con el nombre de la tienda
    const creandoLink = useRef(false)
    useEffect(() => {
        if (!storeId || !a || a.slug || creandoLink.current) return
        creandoLink.current = true
        crearLink(storeId, a.nombre)
            .then(slug => setA(x => (x ? { ...x, slug } : x)))
            .catch(err => avisar(explainError(err, 'No se pudo crear el link de tu tienda.'), 'aviso'))
            .finally(() => { creandoLink.current = false })
    }, [storeId, a, avisar])

    const previaSWR = useSWR(a?.slug ? ['tienda-previa', a.slug] : null, ([, slug]) => cargarPrevia(slug as string), {
        revalidateOnFocus: true, keepPreviousData: true,
    })
    const base = previaSWR.data ?? null
    const mutarPrevia = previaSWR.mutate

    /* ── Guardado solo: junta los cambios y los manda medio segundo después ── */
    const pendiente = useRef<Record<string, unknown>>({})
    const reloj = useRef<ReturnType<typeof setTimeout> | null>(null)
    const guardar = useCallback(async () => {
        if (reloj.current) { clearTimeout(reloj.current); reloj.current = null }
        const cambios = pendiente.current
        if (!storeId || !Object.keys(cambios).length) return
        pendiente.current = {}
        const { error } = await supabase.from('stores').update(cambios).eq('id', storeId)
        if (error) {
            // Lo que no se guardó vuelve a la fila (sin pisar lo más nuevo)
            pendiente.current = { ...cambios, ...pendiente.current }
            avisar(explainError(error, 'No se guardó. Revisa tu conexión.'), 'aviso')
            return
        }
        void mutarPrevia()
    }, [storeId, avisar, mutarPrevia])
    const guardarRef = useRef(guardar)
    useLayoutEffect(() => { guardarRef.current = guardar })

    const cambiar = useCallback((patch: Partial<Ajustes>, ya = false) => {
        setA(x => (x ? { ...x, ...patch } : x))
        for (const [k, v] of Object.entries(patch)) pendiente.current[COLUMNA[k as keyof typeof COLUMNA]] = v
        if (reloj.current) clearTimeout(reloj.current)
        reloj.current = setTimeout(() => { void guardarRef.current() }, ya ? 0 : 500)
    }, [])

    // Cada vez que se abre, las cifras de los 7 días se ponen al día detrás
    useEffect(() => { if (abierto) void mutarSemana() }, [abierto, mutarSemana])

    // Al cerrar Mi tienda, salir de la pantalla o cerrar la app, se manda lo pendiente
    useEffect(() => { if (!abierto) void guardarRef.current() }, [abierto])
    useEffect(() => {
        const salir = () => { void guardarRef.current() }
        window.addEventListener('pagehide', salir)
        return () => { window.removeEventListener('pagehide', salir); salir() }
    }, [])

    /* ── Movimiento: resortes de la app y respuesta al tocar ── */
    useEffect(() => {
        if (document.getElementById('toul-movimiento')) return
        const st = document.createElement('style')
        st.id = 'toul-movimiento'
        st.textContent = variablesMovimiento()
        document.head.appendChild(st)
    }, [])
    usePresion(`.${s.pagina} button, .${s.pagina} [role="button"]`)

    /* ── Las pantallas de encima (cada una deja su "atrás") ── */
    const [sub, setSub] = useState<Sub | null>(null)
    const abiertoRef = useRef(abierto)
    useLayoutEffect(() => { abiertoRef.current = abierto })
    const abrirSub = useCallback((x: Sub) => {
        // Solo encima de Mi tienda abierta (un toque sobre Mi tienda que se va no deja entradas sueltas)
        if (!abiertoRef.current || !hayCapa('tienda')) return
        // Se muestra cuando le toca (si esa misma pantalla venía cerrándose, después)
        entrarCapa(`tienda-${x}`, () => setSub(y => (y === x ? null : y)), urlCon('tienda', x), () => {
            if (!hayCapa('tienda')) return false
            setSub(x)
        })
    }, [])
    const volverSub = useCallback(() => {
        const x = sub
        if (!x || !salirCapa(`tienda-${x}`)) setSub(null)
    }, [sub])
    const yaInicial = useRef(false)
    useEffect(() => {
        if (!abierto || yaInicial.current) return
        yaInicial.current = true
        if (subInicial) abrirSub(subInicial)
    }, [abierto, subInicial, abrirSub])
    // Al cerrar Mi tienda no queda ninguna pantalla encima
    if (!abierto && sub) setSub(null)

    // Esc (PC): cierra la pantalla de arriba. Pedidos maneja su propio Esc
    useEffect(() => {
        if (!abierto || sub === 'pedidos') return
        const tecla = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return
            const t = e.target as HTMLElement | null
            if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) { t.blur(); return }
            e.preventDefault(); e.stopImmediatePropagation()
            if (sub) volverSub(); else alVolver()
        }
        window.addEventListener('keydown', tecla, { capture: true })
        return () => window.removeEventListener('keydown', tecla, { capture: true })
    }, [abierto, sub, volverSub, alVolver])

    /* ── La vista previa con lo que se está tocando ── */
    const previa = useMemo<DatosTienda | null>(() => {
        if (!base || !a) return base
        const items = new Map(base.items.map(i => [i.id, i]))
        return {
            ...base,
            tienda: {
                ...base.tienda, nombre: a.nombre, estilo: a.estilo, portada: a.portada, frase: a.frase || null,
                logo: a.logo, color: a.color, fondo: a.fondo, aviso: a.avisoOn && a.aviso.trim() ? a.aviso.trim() : null,
                mostrar_precios: a.precios,
                // La vista previa muestra el pedido si lo tiene prendido (sin número, Mi tienda lo marca)
                recibe_pedidos: a.pedidos,
            },
            destacados: a.modo === 'manual'
                ? a.destacados.filter(id => items.has(id)).map(id => ({ tipo: items.get(id)!.tipo, id }))
                : base.destacados,
        }
    }, [base, a])

    /* ── Link ── */
    // Se copia y comparte siempre el dominio de TOUL; "Ver como cliente" abre esta misma app
    const url = a?.slug ? `${SITIO}/t/${a.slug}` : ''
    const publicar = useCallback(() => { if (aRef.current && !aRef.current.publica) cambiar({ publica: true }, true) }, [cambiar])
    const copiar = useCallback(async () => {
        if (!url) return
        try { await navigator.clipboard.writeText(url); avisar('Link copiado') } catch { avisar('No se pudo copiar el link', 'aviso') }
        publicar()
    }, [url, avisar, publicar])
    const compartir = useCallback(async () => {
        if (!url) return
        publicar()
        if (navigator.share) {
            try { await navigator.share({ title: aRef.current?.nombre, url }) } catch { /* lo cerró */ }
            return
        }
        void copiar()
    }, [url, publicar, copiar])
    // "Ver como cliente": un link de verdad (sirve en iOS y en la app instalada).
    // En producción va a toul.app; en localhost y previews de Vercel, a este mismo sitio.
    const [enPrueba, setEnPrueba] = useState(false)
    useEffect(() => {
        const h = window.location.hostname
        setEnPrueba(h !== SITIO_HOST && h !== 'toul.vercel.app')
    }, [])
    const enlaceCliente = a?.slug ? (enPrueba ? `/t/${a.slug}` : url) : undefined

    /* ── Fotos (portada y logo) ── */
    const [subiendo, setSubiendo] = useState<'portada' | 'logo' | null>(null)
    const archivoPortada = useRef<HTMLInputElement>(null)
    const archivoLogo = useRef<HTMLInputElement>(null)
    const subir = useCallback(async (cual: 'portada' | 'logo', file: File | undefined) => {
        if (!file || !storeId) return
        setSubiendo(cual)
        try {
            const foto = await subirFoto(storeId, file)
            cambiar(cual === 'portada' ? { portada: foto.url } : { logo: foto.url }, true)
        } catch (err) {
            avisar(explainError(err, 'No se pudo subir la foto.'), 'aviso')
        } finally { setSubiendo(null) }
    }, [storeId, cambiar, avisar])

    /* ── WhatsApp ── */
    const [num, setNum] = useState('')
    const [numVisto, setNumVisto] = useState<string | null>(null)
    // Al abrir WhatsApp, el campo arranca con el número guardado
    if (sub === 'whatsapp' && a && numVisto !== a.whatsapp) { setNumVisto(a.whatsapp); setNum(telefonoBonito(a.whatsapp)) }
    const guardarNumero = useCallback(() => {
        const d = num.replace(/\D/g, '')
        if (d && d.length < 10) { avisar('Escribe el número completo', 'aviso'); return }
        cambiar({ whatsapp: d }, true)
        avisar(d ? 'Número guardado' : 'Número quitado')
    }, [num, cambiar, avisar])

    /* ── Lo más pedido: Yo elijo ── */
    const tocarDestacado = useCallback((id: string) => {
        const x = aRef.current
        if (!x) return
        const k = x.destacados.indexOf(id)
        if (k >= 0) { cambiar({ destacados: x.destacados.filter(d => d !== id) }); return }
        if (x.destacados.length >= MAX_DESTACADOS) { avisar('Máximo 5 productos', 'aviso'); return }
        cambiar({ destacados: [...x.destacados, id] })
    }, [cambiar, avisar])

    /* ── Productos en tu tienda ── */
    const [q, setQ] = useState('')
    const enTienda = useMemo(() => new Set((base?.items ?? []).map(i => i.id)), [base])
    const activos = useMemo(() => (catalogo.data?.items ?? []).filter(i => i.activo)
        .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')), [catalogo.data])
    const publicos = useMemo(() => activos.filter(i => i.publico).length, [activos])
    const filas = useMemo(() => {
        const texto = q.trim().toLowerCase()
        return texto ? activos.filter(i => i.nombre.toLowerCase().includes(texto)) : activos
    }, [activos, q])
    const mutarCatalogo = catalogo.mutate
    const cambiarProducto = useCallback((item: Item) => {
        const publico = !item.publico
        mutarCatalogo(async () => { await cambiarEnTienda(item, publico); return undefined }, {
            optimisticData: d => aplicarEnTienda(d!, item, publico),
            rollbackOnError: true, populateCache: false, revalidate: true,
        }).then(() => mutarPrevia(), err => avisar(explainError(err, 'No se pudo cambiar.'), 'aviso'))
    }, [mutarCatalogo, mutarPrevia, avisar])
    const recargarCatalogo = useCallback(() => { void mutarCatalogo(); void mutarSemana() }, [mutarCatalogo, mutarSemana])

    /* ── Vista previa en PC: Celular o Computador ── */
    const [verPC, setVerPC] = useState(false)
    const [esPC, setEsPC] = useState(false)
    useEffect(() => {
        const mq = window.matchMedia('(min-width: 1100px)')
        const ver = () => setEsPC(mq.matches)
        ver(); mq.addEventListener('change', ver)
        return () => mq.removeEventListener('change', ver)
    }, [])

    const dentroRef = useRef<HTMLDivElement | null>(null)
    const pedidosNuevos = catalogo.data?.tienda.pedidosNuevos.length ?? 0
    const toast = aviso && (
        <div className={cx(cat.cat, cat.toast)} data-tono={aviso.tono} data-sale={aviso.sale} role="status" style={{ bottom: 'calc(32px + var(--c-seguro-abajo))' }}>
            {aviso.tono === 'ok' && <IcoCheck size={13} />}{aviso.texto}
        </div>
    )

    /* ── Mi tienda (la de todos los días): prototipos/mi-tienda-inicio-*.html ── */
    // Cómo está la tienda para el cliente (lo primero que mira el dueño)
    const estado = !a ? null
        : !a.publica ? { tono: 'pausa', texto: 'Sin publicar · comparte tu link' }
        : !a.pedidos ? { tono: 'pausa', texto: 'Pedidos pausados' }
        : !a.whatsapp ? { tono: 'aviso', texto: 'Sin WhatsApp · no recibe pedidos' }
        : { tono: 'ok', texto: 'Abierta · recibiendo pedidos' }
    const lineaEstado = estado && (
        <span className={s.estado} data-tono={estado.tono}><i className={s.dot} />{estado.texto}</span>
    )
    const principal = () => {
        if (!a) {
            if (ajustesSWR.error) return <div style={{ paddingTop: 60 }}><SinInternet onRetry={() => ajustesSWR.mutate()} que="tu tienda" /></div>
            return <div className="skeleton" style={{ height: 340, borderRadius: 30, marginTop: 22 }} />
        }
        const estilo = ESTILOS.find(e => e.id === a.estilo)?.nombre ?? 'TOUL'
        const iColor = COLORES.findIndex(([, hex]) => mismoColor(a.color, hex))
        const color = iColor === 0 && a.estilo === 'vibrante' ? 'Mandarina' : iColor >= 0 ? COLORES[iColor][0] : 'Tu color'
        const acento = acentoDe(a.color, a.estilo)
        const parte = activos.length ? publicos / activos.length : 0
        const cifra = (n: number | undefined, plataSi = false) => semanaSWR.error && n === undefined
            ? <button className={s.reintentar} onClick={() => { void mutarSemana() }}>Reintentar</button>
            : n === undefined ? <span className={cx(s.b2, s.cargando)}>—</span>
            : <span className={cx(s.b2, plataSi && s.verde)}>{plataSi ? plata(n) : Math.round(n)}</span>
        return (
            <div className={s.inicio}>
                <div className={cx(s.heroCol, s.in)} style={{ '--d': '60ms', '--acc': acento } as CSSProperties}>
                    <div className={s.glow} aria-hidden="true" />
                    {a.slug && (esPC
                        ? <VentanaTienda slug={a.slug} datos={previa} enlace={enlaceCliente} />
                        : <div className={s.heroCel}><MarcoTienda slug={a.slug} datos={previa} enlace={enlaceCliente} /></div>)}
                </div>
                <div className={s.panel}>
                    <div className={cx(s.estadoCel, s.in)} style={{ '--d': '120ms' } as CSSProperties}>{lineaEstado}</div>
                    <div className={cx(s.linkBloque, s.in)} style={{ '--d': '150ms' } as CSSProperties}>
                        <span className={s.tuLink}>Tu link</span>
                        <span className={s.linkGrande} title={url}>{SITIO_HOST}/t/<span className={s.verde}>{a.slug ?? '…'}</span></span>
                    </div>
                    <div className={cx(s.acciones, s.in)} style={{ '--d': '190ms' } as CSSProperties}>
                        <button className={s.accion} onClick={copiar} disabled={!url}><span className={s.accionB}><IcoCopiar /></span>Copiar link</button>
                        <button className={cx(s.accion, s.accionMain)} onClick={compartir} disabled={!url}><span className={s.accionB}><IcoSubir /></span>Compartir</button>
                        <a className={s.accion} href={enlaceCliente} target="_blank" rel="noopener" aria-disabled={!enlaceCliente || undefined}><span className={s.accionB}><IcoOjo size={20} /></span>Ver como cliente</a>
                    </div>

                    <div className={cx(s.bloque, s.in)} style={{ '--d': '240ms' } as CSSProperties}>
                        <div className={s.sh}><span className={s.si}><IcoTendencia /></span><span className={s.st2}>Últimos 7 días</span></div>
                        <div className={s.dos}>
                            <button className={s.tile} onClick={() => abrirSub('pedidos')}>
                                <span className={s.lb}>Pedidos</span>
                                <span className={s.cifraFila}>
                                    {cifra(semana?.pedidos)}
                                    {pedidosNuevos > 0 && <span className={s.nuevos}>{pedidosNuevos === 1 ? '1 nuevo' : `${pedidosNuevos} nuevos`}</span>}
                                </span>
                            </button>
                            <div className={s.tile}>
                                <span className={s.lb}>Vendiste por tu tienda</span>
                                <span className={s.cifraFila}>{cifra(semana?.vendiste, true)}</span>
                            </div>
                        </div>
                    </div>

                    <div className={cx(s.bloque, s.in)} style={{ '--d': '290ms' } as CSSProperties}>
                        <div className={s.sh}><span className={s.si}><IcoBolsita /></span><span className={s.st2}>Tu tienda</span></div>
                        <button className={s.pers} onClick={() => abrirSub('personalizar')}>
                            <span className={s.sty} aria-hidden="true">
                                {ESTILOS.map(e => (
                                    <i key={e.id} className={cx(t.muestra, e.muestra, a.estilo === e.id && s.styOn)}
                                        style={a.estilo === e.id ? { '--arriba': acento } as CSSProperties : undefined} />
                                ))}
                            </span>
                            <span className={s.persTexto}>
                                <span className={s.persTitulo}>Personalizar</span>
                                <span className={s.lb}>{estilo} · {color}</span>
                            </span>
                            <span className={s.chev}><IcoDerecha /></span>
                        </button>
                        <div className={cx(s.dos, s.dosJuntos)}>
                            <button className={s.tile} onClick={() => abrirSub('productos')}>
                                <span className={s.tileIcos}><IcoCuadros /><span className={s.chev}><IcoDerecha /></span></span>
                                <span className={s.tileTitulo}>Productos</span>
                                <span className={s.lb}>{catalogo.data ? `${publicos} de ${activos.length} en tu tienda` : '\u00a0'}</span>
                                <span className={s.barra}><i style={{ transform: `scaleX(${parte})` }} /></span>
                            </button>
                            <button className={s.tile} onClick={() => abrirSub('whatsapp')}>
                                <span className={s.tileIcos}><IcoGlobo /><span className={s.chev}><IcoDerecha /></span></span>
                                <span className={s.tileTitulo}>WhatsApp</span>
                                {a.whatsapp ? <span className={s.lb}>{telefonoBonito(a.whatsapp)}</span> : <span className={s.falta}>Agrega tu número</span>}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    /* ── Personalizar: todo lo que se ve ── */
    const personalizar = () => {
        if (!a) return null
        const acento = acentoDe(a.color, a.estilo)
        const mostrados = base?.items ?? []
        let d = 80
        const paso = () => ({ '--d': `${(d += 30)}ms` } as CSSProperties)
        const seccion = (titulo: string, hijos: ReactNode) => (
            <><div className={cx(s.sec, s.in)} style={paso()}>{titulo}</div>{hijos}</>
        )
        return (
            <div className={cx(s.cuerpo, s.cuerpoPersonalizar)}>
                <div className={s.previaCol}>
                    {esPC && a.slug && <PreviaViva slug={a.slug} previa={previa} verPC={verPC} setVerPC={setVerPC} enlace={enlaceCliente} />}
                </div>
                {!esPC && a.slug && <PreviaPlegable slug={a.slug} datos={previa} />}
                <div className={s.ajustes}>
                    <div className={s.primera}>
                        {seccion('Estilo', (
                            <div className={cx(s.estilos, s.in)} style={paso()} role="radiogroup" aria-label="Estilo">
                                {ESTILOS.map(e => (
                                    <button key={e.id} className={s.estilo} role="radio" aria-checked={a.estilo === e.id} onClick={() => cambiar({ estilo: e.id })}>
                                        <span className={cx(s.smp, t.muestra, e.muestra)}>
                                            <span className={cx(s.aa, e.letra)}>Aa</span>
                                            <span className={cx(s.punto, t.muestraPunto)} />
                                            <span className={s.ck}><IcoCheck size={12} /></span>
                                        </span>
                                        <span className={s.estiloNombre}>{e.nombre}</span>
                                        <span className={s.estiloSub}>{e.sub}</span>
                                    </button>
                                ))}
                            </div>
                        ))}

                        {seccion('Color', (
                            <div className={cx(s.colores, s.in)} style={{ ...paso(), marginTop: 14 }} role="radiogroup" aria-label="Color">
                                {COLORES.map(([nombre, hex], i) => {
                                    const mandarina = a.estilo === 'vibrante' && i === 0
                                    return (
                                        <button key={hex} className={s.sw} role="radio" aria-checked={mismoColor(a.color, hex)}
                                            aria-label={mandarina ? 'Mandarina' : nombre} title={mandarina ? 'Mandarina' : nombre}
                                            style={{ background: mandarina ? MANDARINA : hex }} onClick={() => cambiar({ color: hex })} />
                                    )
                                })}
                            </div>
                        ))}

                        {seccion('Fondo', (
                            <div className={cx(s.fondos, s.in)} style={{ ...paso(), marginTop: 12 }} role="radiogroup" aria-label="Fondo">
                                {FONDOS.map(f => (
                                    <button key={f.id} className={cx(s.fd, f.clase)} role="radio" aria-checked={a.fondo === f.id} onClick={() => cambiar({ fondo: f.id })}>{f.nombre}</button>
                                ))}
                            </div>
                        ))}

                        {seccion('Portada', (
                            <>
                                <div className={cx(s.portada, s.in)} style={{ ...paso(), '--acc': acento } as CSSProperties}>
                                    {a.portada ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img key={a.portada} className={s.portadaFoto} src={a.portada} alt="" />
                                    ) : (
                                        <div className={s.flotan}>
                                            {mostrados.slice(0, 3).map((item, i) => (
                                                <span key={item.id} className={s.flota} style={{ background: fondoTienda(item), transform: `scale(${[0.86, 1.1, 0.95][i]})` }}>
                                                    <ArteTienda item={item} ancho={22} />
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    <div className={s.portadaAcciones}>
                                        <button className={cx(s.claro, cat.pr)} onClick={() => archivoPortada.current?.click()} disabled={subiendo === 'portada'}>
                                            <IcoCamara size={16} />{subiendo === 'portada' ? 'Subiendo…' : a.portada ? 'Cambiar foto' : 'Subir foto'}
                                        </button>
                                        {a.portada && <button className={cx(s.vidrio, cat.pr)} onClick={() => cambiar({ portada: null }, true)}>Quitar</button>}
                                    </div>
                                </div>
                                <input ref={archivoPortada} type="file" accept="image/*" hidden onChange={e => { void subir('portada', e.target.files?.[0]); e.target.value = '' }} />
                                <label className={cx(s.in)} style={{ ...paso(), display: 'block' }}>
                                    <span className={s.etiqueta}><span>Frase</span><span>{a.frase.length}/60</span></span>
                                    <input className={s.campo} maxLength={60} value={a.frase} placeholder="Fragancias originales para cada momento"
                                        onChange={e => cambiar({ frase: e.target.value })} aria-label="Frase de la portada" enterKeyHint="done" />
                                </label>
                                <div className={cx(s.fila, s.in)} style={paso()}>
                                    {a.logo && (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <span key={a.logo} className={s.logoMini}><img src={a.logo} alt="" /></span>
                                    )}
                                    <span className={s.filaTexto}>Logo</span>
                                    <button className={cx(s.boton, cat.pr)} onClick={() => archivoLogo.current?.click()} disabled={subiendo === 'logo'}>
                                        {subiendo === 'logo' ? 'Subiendo…' : a.logo ? 'Cambiar' : 'Subir logo'}
                                    </button>
                                    <input ref={archivoLogo} type="file" accept="image/*" hidden onChange={e => { void subir('logo', e.target.files?.[0]); e.target.value = '' }} />
                                </div>
                            </>
                        ))}

                        {seccion('Aviso', (
                            <div className={s.in} style={{ ...paso(), marginTop: 8 }}>
                                <div className={s.fila} style={{ borderBottom: 'none', paddingBottom: 6 }}>
                                    <span className={s.filaTexto}>Mostrar aviso arriba</span>
                                    <button className={cat.tog} role="switch" aria-checked={a.avisoOn} aria-label="Mostrar aviso" onClick={() => cambiar({ avisoOn: !a.avisoOn })}><i /></button>
                                </div>
                                <div className={s.ex} data-on={a.avisoOn}>
                                    <div>
                                        <input className={s.campo} style={{ marginTop: 4 }} maxLength={60} value={a.aviso} aria-label="Texto del aviso"
                                            placeholder="Envíos a todo el país" onChange={e => cambiar({ aviso: e.target.value })} tabIndex={a.avisoOn ? 0 : -1} enterKeyHint="done" />
                                    </div>
                                </div>
                            </div>
                        ))}

                        {seccion('Lo más pedido', (
                            <div className={s.in} style={paso()}>
                                <div className={s.seg} role="radiogroup" aria-label="Lo más pedido">
                                    <span className={s.pill} style={{ transform: `translateX(${a.modo === 'manual' ? 100 : 0}%)` }} />
                                    <button role="radio" aria-checked={a.modo === 'auto'} onClick={() => cambiar({ modo: 'auto' })}>Automático</button>
                                    <button role="radio" aria-checked={a.modo === 'manual'} onClick={() => cambiar({ modo: 'manual' })}>Yo elijo</button>
                                </div>
                                <div className={s.ex} data-on={a.modo === 'manual'}>
                                    <div>
                                        {mostrados.length ? (
                                            <div className={s.picks}>
                                                {mostrados.map(item => {
                                                    const n = a.destacados.indexOf(item.id)
                                                    return (
                                                        <button key={item.id} className={s.fp} aria-pressed={n >= 0} aria-label={item.nombre}
                                                            data-lleno={a.destacados.length >= MAX_DESTACADOS} tabIndex={a.modo === 'manual' ? 0 : -1}
                                                            style={{ background: fondoTienda(item) }} onClick={() => tocarDestacado(item.id)}>
                                                            <span className={s.fpArte}><ArteTienda item={item} ancho={30} /></span>
                                                            <span className={s.fpNombre}>{item.nombre}</span>
                                                            <span className={s.nb}>{n >= 0 ? n + 1 : ''}</span>
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        ) : <div className={s.vacio}>Cuando tengas productos con unidades, aparecen aquí.</div>}
                                    </div>
                                </div>
                            </div>
                        ))}

                        <div className={cx(s.tarjeta, s.in)} style={{ ...paso(), marginTop: 30 }}>
                            <span className={s.tarjetaTexto}>Mostrar precios</span>
                            <button className={cat.tog} role="switch" aria-checked={a.precios} aria-label="Mostrar precios" onClick={() => cambiar({ precios: !a.precios })}><i /></button>
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    /* ── Productos en tu tienda ── */
    const productos = () => (
        <div className={s.angosto}>
            <label className={s.buscar}>
                <IcoLupa />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar producto" enterKeyHint="search" />
            </label>
            <div className={s.lista}>
                {filas.map(item => {
                    const sale = enTienda.has(item.id)
                    return (
                        <div key={item.clave} className={s.filaProd}>
                            <span className={cat.rt} style={{ background: fondoDe(item) }}><Arte item={item} ancho={26} tam="mini" /></span>
                            <span className={s.filaInfo}>
                                <span className={cat.n1}>{item.nombre}</span>
                                <span className={cat.sm} style={{ display: 'block' }}>
                                    {item.tipo === 'combo' ? 'Combo · ' : ''}{precioFila(item)}
                                    {item.publico && !sale && base && <span className={s.agotado}> · Agotado</span>}
                                </span>
                            </span>
                            <button className={cat.tog} role="switch" aria-checked={item.publico} aria-label={`${item.nombre} en tu tienda`}
                                onClick={() => cambiarProducto(item)}><i /></button>
                        </div>
                    )
                })}
                {!catalogo.data && [0, 1, 2].map(i => <div key={i} className="skeleton" style={{ height: 56, borderRadius: 16, marginTop: 8 }} />)}
                {catalogo.data && !filas.length && <div className={s.vacio}>{q ? 'No hay productos con ese nombre' : 'Todavía no tienes productos'}</div>}
            </div>
        </div>
    )

    /* ── WhatsApp ── */
    const whatsapp = () => {
        if (!a) return null
        const ejemplo = (base?.items ?? []).slice(0, 2)
        const totalEjemplo = ejemplo.reduce((n, i) => n + (i.precio ?? 0), 0)
        return (
            <div className={s.angosto}>
                <p className={s.explica}>Los pedidos de tu tienda llegan a este número. Sin número no te llegan pedidos.</p>
                <form className={s.numeroCampo} onSubmit={e => { e.preventDefault(); guardarNumero() }}>
                    <input className={s.campo} type="tel" inputMode="numeric" autoComplete="tel" value={num}
                        placeholder="300 412 7781" aria-label="Número de WhatsApp" enterKeyHint="done"
                        onChange={e => setNum(e.target.value.replace(/[^\d ]/g, '').slice(0, 16))} />
                    <button type="submit" className={cx(s.guardarNum, cat.pr)} disabled={num.replace(/\D/g, '') === a.whatsapp}>Guardar</button>
                </form>
                {ejemplo.length > 0 && (
                    <>
                        <div className={s.sec}>Así te llega un pedido</div>
                        <div className={cx(s.bub, t.burbuja)}>
                            <div className={s.bubNombre}>Laura Martínez</div>
                            <div style={{ opacity: .85 }}>Hola, quiero hacer este pedido:</div>
                            {ejemplo.map(i => (
                                <div key={i.id} className={s.bubFila}><span>1 × {i.nombre}</span>{a.precios && i.precio != null && <span>{plataTienda(i.precio)}</span>}</div>
                            ))}
                            {a.precios && totalEjemplo > 0 && <div className={s.bubTotal}><span>Total</span><span>{plataTienda(totalEjemplo)}</span></div>}
                            <div className={s.bubHora}>Pedido #A7K2 · 10:42</div>
                        </div>
                    </>
                )}
            </div>
        )
    }

    return (
        <>
            <Empujada abierto={abierto} titulo="Mi tienda" alVolver={alVolver} atrasRef={atrasRef} dentroRef={dentroRef} nivel={1} ancha
                claseDentro={s.dentroInicio} sinAnimar={sinAnimar} accion={<span className={s.estadoPC}>{lineaEstado}</span>}>
                {principal}
            </Empujada>
            <Empujada abierto={abierto && sub === 'personalizar'} titulo="Personalizar" alVolver={volverSub} atrasRef={dentroRef} nivel={2} ancha>
                {personalizar}
            </Empujada>
            <Empujada abierto={abierto && sub === 'productos'} titulo="Productos en tu tienda" alVolver={volverSub} atrasRef={dentroRef} nivel={2}>
                {productos}
            </Empujada>
            <Empujada abierto={abierto && sub === 'whatsapp'} titulo="WhatsApp" alVolver={volverSub} atrasRef={dentroRef} nivel={2}>
                {whatsapp}
            </Empujada>
            <Pedidos storeId={storeId} abierto={abierto && sub === 'pedidos'} alCerrar={volverSub} items={catalogo.data?.items ?? []}
                alCambiar={recargarCatalogo} avisar={avisar} atrasRef={dentroRef}
                recibir={a ? { on: a.pedidos, cambiar: () => cambiar({ pedidos: !a.pedidos }, true) } : undefined} />
            {toast}
        </>
    )
}

/** Personalizar en PC: Celular / Computador; tocarla abre la tienda como cliente */
function PreviaViva({ slug, previa, verPC, setVerPC, enlace }: {
    slug: string; previa: DatosTienda | null; verPC: boolean; setVerPC: (v: boolean) => void; enlace?: string
}) {
    const escenario = useRef<HTMLDivElement>(null)
    const [caja, setCaja] = useState({ w: 0, h: 0 })
    useEffect(() => {
        const el = escenario.current
        if (!el) return
        const ro = new ResizeObserver(([e]) => setCaja({ w: e.contentRect.width, h: e.contentRect.height }))
        ro.observe(el)
        return () => ro.disconnect()
    }, [])
    // La ventana cabe entera en el escenario (barra de 40 px + 1440×900)
    const anchoPC = Math.floor(Math.min(caja.w, Math.max(0, caja.h - 40) * (PC.w / PC.h)))
    return (
        <>
            <div className={s.dseg} role="radiogroup" aria-label="Vista previa">
                <span className={s.pill} style={{ transform: `translateX(${verPC ? 100 : 0}%)` }} />
                <button role="radio" aria-checked={!verPC} onClick={() => setVerPC(false)}>Celular</button>
                <button role="radio" aria-checked={verPC} onClick={() => setVerPC(true)}>Computador</button>
            </div>
            <div ref={escenario} className={s.escenario}>
                {verPC
                    ? (anchoPC > 0 && <div key="pc" className={s.aparece}><VentanaTienda slug={slug} datos={previa} enlace={enlace} ancho={anchoPC} /></div>)
                    : <div key="cel" className={s.aparece}><MarcoTienda slug={slug} datos={previa} enlace={enlace} /></div>}
            </div>
        </>
    )
}

/** Precio de la fila: el del producto, o "Desde" el más barato de sus presentaciones */
function precioFila(item: Item): string {
    if (item.tipo !== 'variantes' || !item.variantes?.length) return plata(item.precio)
    const precios = item.variantes.map(v => v.precio)
    const min = Math.min(...precios), max = Math.max(...precios)
    return (min !== max ? 'Desde ' : '') + plata(min)
}
