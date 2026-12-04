'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'
import { explainError } from '@/lib/errors'
import { SinInternet } from '@/components/ui/SinInternet'
import { aplicarEnTienda, cambiarEnTienda, subirFoto, useCatalogo, type Item } from '@/lib/catalogo/datos'
import { plata, tonoDe, type Forma } from '@/lib/catalogo/formato'
import { usePresion } from '@/lib/motion/hooks'
import { DURACION, variablesMovimiento } from '@/lib/motion/resorte'
import { Arte, Figura, IcoCamara, IcoWhatsapp, cx, fondoDe, fondoTono } from '@/components/catalogo/Tarjeta'
import { IcoCheck, IcoDerecha, IcoIzquierda, IcoLupa } from '@/components/pos/ui/Iconos'
import cat from '@/components/catalogo/catalogo.module.css'
import {
    COLORES, MANDARINA, acentoDe, mismoColor, plataTienda, slugDe, telefonoBonito,
    type DatosTienda, type Estilo, type Fondo, type ItemTienda,
} from '@/lib/tienda/tipos'
import { FUENTES_TIENDA } from './fuentes'
import { Tienda } from './Tienda'
import t from './tienda.module.css'
import s from './miTienda.module.css'

/* ══════════════════════════════════════════════════════════════
   Mi tienda (SPEC §5): cómo se ve la tienda del cliente.
   Cada cambio se ve de una en la vista previa (la tienda de verdad,
   achicada) y se guarda solo, sin botón de Guardar.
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

/* ── Vista previa: la tienda de verdad, achicada ─────────────── */

function Previa({ datos, ancho, alto, k, quieta, pc = false }: {
    datos: DatosTienda | null; ancho: number; alto: number; k: number; quieta: boolean; pc?: boolean
}) {
    return (
        <div className={cx(s.marco, pc && s.marcoPC, quieta && s.marcoQuieto)} style={{ width: Math.round(ancho * k), height: Math.round(alto * k) }}
            aria-hidden={quieta || undefined} inert={quieta || undefined}>
            <div className={s.lienzo} style={{ width: ancho, height: alto, zoom: k }}>
                {datos ? <Tienda datos={datos} vistaPrevia /> : <div className={s.previaVacia} />}
            </div>
        </div>
    )
}

/* ── Pantalla ────────────────────────────────────────────────── */

export function MiTienda({ storeId }: { storeId: string | null }) {
    const ajustesSWR = useSWR(storeId ? ['mi-tienda', storeId] : null, ([, id]) => cargarAjustes(id as string), { revalidateOnFocus: false })
    const catalogo = useCatalogo(storeId, true, undefined)
    const [a, setA] = useState<Ajustes | null>(null)
    const aRef = useRef<Ajustes | null>(null)
    aRef.current = a

    // Los ajustes guardados llegan una vez; después manda lo que se toca aquí
    useEffect(() => { if (ajustesSWR.data && !aRef.current) setA(ajustesSWR.data) }, [ajustesSWR.data])

    // Sin link todavía: se crea con el nombre de la tienda
    const creandoLink = useRef(false)
    useEffect(() => {
        if (!storeId || !a || a.slug || creandoLink.current) return
        creandoLink.current = true
        crearLink(storeId, a.nombre)
            .then(slug => setA(x => (x ? { ...x, slug } : x)))
            .catch(err => avisar(explainError(err, 'No se pudo crear el link de tu tienda.'), 'aviso'))
            .finally(() => { creandoLink.current = false })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storeId, a?.slug, a?.nombre])

    const previaSWR = useSWR(a?.slug ? ['tienda-previa', a.slug] : null, ([, slug]) => cargarPrevia(slug as string), {
        revalidateOnFocus: true, keepPreviousData: true,
    })
    const base = previaSWR.data ?? null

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
        previaSWR.mutate()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storeId, avisar])
    const guardarRef = useRef(guardar)
    guardarRef.current = guardar

    const cambiar = useCallback((patch: Partial<Ajustes>, ya = false) => {
        setA(x => (x ? { ...x, ...patch } : x))
        for (const [k, v] of Object.entries(patch)) pendiente.current[COLUMNA[k as keyof typeof COLUMNA]] = v
        if (reloj.current) clearTimeout(reloj.current)
        reloj.current = setTimeout(() => { void guardarRef.current() }, ya ? 0 : 500)
    }, [])

    // Al salir de la pantalla o cerrar la app, se manda lo pendiente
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
    usePresion(`.${s.pagina} button, .${s.hoja} button`)

    /* ── La vista previa con lo que se está tocando ── */
    const previa = useMemo<DatosTienda | null>(() => {
        if (!base || !a) return base
        const items = new Map(base.items.map(i => [i.id, i]))
        return {
            ...base,
            tienda: {
                ...base.tienda, nombre: a.nombre, estilo: a.estilo, portada: a.portada, frase: a.frase || null,
                logo: a.logo, color: a.color, fondo: a.fondo, aviso: a.avisoOn && a.aviso.trim() ? a.aviso.trim() : null,
                // La vista previa muestra el pedido si lo tiene prendido (sin número, Mi tienda lo marca)
                recibe_pedidos: a.pedidos,
            },
            destacados: a.modo === 'manual'
                ? a.destacados.filter(id => items.has(id)).map(id => ({ tipo: items.get(id)!.tipo, id }))
                : base.destacados,
        }
    }, [base, a])

    /* ── Link ── */
    const [origen, setOrigen] = useState('')
    useEffect(() => { setOrigen(window.location.origin) }, [])
    const url = a?.slug ? `${origen}/t/${a.slug}` : ''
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
    const abrirComoCliente = useCallback(() => { if (url) window.open(url, '_blank', 'noopener') }, [url])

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
    const [editNum, setEditNum] = useState(false)
    const [num, setNum] = useState('')
    const guardarNumero = useCallback(() => {
        const d = num.replace(/\D/g, '')
        if (d && d.length < 10) { avisar('Escribe el número completo', 'aviso'); return }
        cambiar({ whatsapp: d }, true)
        setEditNum(false)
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

    /* ── Elegir productos ── */
    const [eligiendo, setEligiendo] = useState(false)
    const [q, setQ] = useState('')
    const enTienda = useMemo(() => new Set((base?.items ?? []).map(i => i.id)), [base])
    const activos = useMemo(() => (catalogo.data?.items ?? []).filter(i => i.activo)
        .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')), [catalogo.data])
    const filas = useMemo(() => {
        const texto = q.trim().toLowerCase()
        return texto ? activos.filter(i => i.nombre.toLowerCase().includes(texto)) : activos
    }, [activos, q])
    const cambiarProducto = useCallback((item: Item) => {
        const publico = !item.publico
        catalogo.mutate(async () => { await cambiarEnTienda(item, publico); return undefined }, {
            optimisticData: d => aplicarEnTienda(d!, item, publico),
            rollbackOnError: true, populateCache: false, revalidate: true,
        }).then(() => previaSWR.mutate(), err => avisar(explainError(err, 'No se pudo cambiar.'), 'aviso'))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [catalogo.mutate, avisar])
    useEffect(() => {
        if (!eligiendo) return
        const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setEligiendo(false) }
        window.addEventListener('keydown', tecla)
        return () => window.removeEventListener('keydown', tecla)
    }, [eligiendo])

    /* ── Vista previa en PC: Celular o Computador ── */
    const [verPC, setVerPC] = useState(false)
    const [esPC, setEsPC] = useState(false)
    useEffect(() => {
        const mq = window.matchMedia('(min-width: 1100px)')
        const ver = () => setEsPC(mq.matches)
        ver(); mq.addEventListener('change', ver)
        return () => mq.removeEventListener('change', ver)
    }, [])
    const escenario = useRef<HTMLDivElement>(null)
    const cargado = a !== null
    const [caja, setCaja] = useState({ w: 0, h: 0 })
    useEffect(() => {
        const el = escenario.current
        if (!el) return
        const ro = new ResizeObserver(([e]) => setCaja({ w: e.contentRect.width, h: e.contentRect.height }))
        ro.observe(el)
        return () => ro.disconnect()
    }, [cargado, esPC])

    /* ── Carga ── */
    if (!a) {
        if (ajustesSWR.error) return <div className={cx(cat.cat, s.pagina)}><div style={{ paddingTop: 80 }}><SinInternet onRetry={() => ajustesSWR.mutate()} que="tu tienda" /></div></div>
        return (
            <div className={cx(cat.cat, s.pagina)}>
                <div className={s.dentro}>
                    <div className={s.cabeza}><span className={cx(cat.circ, s.volver)} /><span className={s.titulo}>Mi tienda</span></div>
                    <div className="skeleton" style={{ height: 400, borderRadius: 26, marginTop: 22 }} />
                </div>
            </div>
        )
    }

    const acento = acentoDe(a.color, a.estilo)
    const host = origen.replace(/^https?:\/\//, '')
    const linkFila = (
        <div className={s.link}>
            <span className={s.linkTexto}>{host}/t/<b>{a.slug ?? '…'}</b></span>
            <button className={cx(s.copiar, cat.pr)} onClick={copiar} disabled={!url}>Copiar</button>
            <button className={cx(s.compartir, cat.pr)} onClick={compartir} disabled={!url}>Compartir</button>
        </div>
    )
    const mostrados = base?.items ?? []
    const ejemplo = mostrados.slice(0, 2)
    const totalEjemplo = ejemplo.reduce((n, i) => n + (i.precio ?? 0), 0)

    // Medidas de la vista previa
    const celK = esPC ? Math.min(0.62, Math.max(0.4, (caja.h - 8) / 800)) : 0.5
    const pcK = caja.w ? Math.min(0.5, (caja.w - 8) / 1280) : 0.4

    let d = 120
    const paso = () => ({ '--d': `${(d += 30)}ms` } as CSSProperties)

    const seccion = (titulo: string, hijos: ReactNode) => (
        <><div className={cx(s.sec, s.in)} style={paso()}>{titulo}</div>{hijos}</>
    )

    return (
        <div className={cx(cat.cat, s.pagina, FUENTES_TIENDA)}>
            <div className={s.dentro}>
                <div className={s.cabeza}>
                    <Link href="/products" className={cx(cat.circ, cat.pr, s.volver)} aria-label="Volver"><IcoIzquierda /></Link>
                    <h1 className={s.titulo}>Mi tienda</h1>
                    <button className={cx(s.ver, cat.pr)} onClick={abrirComoCliente} disabled={!url}>Ver</button>
                    {esPC && linkFila}
                </div>

                <div className={s.cuerpo}>
                    {/* Vista previa */}
                    <div className={s.previaCol}>
                        {esPC ? (
                            <>
                                <div className={s.dseg} role="radiogroup" aria-label="Vista previa">
                                    <span className={s.pill} style={{ transform: `translateX(${verPC ? 100 : 0}%)` }} />
                                    <button role="radio" aria-checked={!verPC} onClick={() => setVerPC(false)}>Celular</button>
                                    <button role="radio" aria-checked={verPC} onClick={() => setVerPC(true)}>Computador</button>
                                </div>
                                <div ref={escenario} className={s.escenario}>
                                    {caja.w > 0 && (verPC
                                        ? <div key="pc" className={s.aparece}><Previa datos={previa} ancho={1280} alto={Math.round(Math.min(1300, (caja.h - 8) / pcK))} k={pcK} quieta={false} pc /></div>
                                        : <div key="cel" className={s.aparece}><Previa datos={previa} ancho={390} alto={800} k={celK} quieta={false} /></div>)}
                                </div>
                                <button className={cx(s.abrir, cat.pr)} onClick={abrirComoCliente} disabled={!url}>Abrir como cliente</button>
                            </>
                        ) : (
                            <div className={s.in} style={{ '--d': '60ms' } as CSSProperties}>
                                <Previa datos={previa} ancho={390} alto={800} k={0.5} quieta />
                            </div>
                        )}
                    </div>

                    <div className={s.ajustes}>
                        {!esPC && <div className={s.in} style={{ '--d': '100ms' } as CSSProperties}>{linkFila}</div>}

                        <div className={s.primera}>
                            {/* Estilo */}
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

                            {/* Portada */}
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
                                </>
                            ))}

                            {/* Marca */}
                            {seccion('Marca', (
                                <>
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
                                    <div className={s.in} style={{ ...paso(), padding: '16px 0', borderBottom: '1px solid var(--c-s7)' }}>
                                        <div style={{ fontSize: 16, marginBottom: 14 }}>Color</div>
                                        <div className={s.colores} role="radiogroup" aria-label="Color">
                                            {COLORES.map(([nombre, hex], i) => {
                                                const mandarina = a.estilo === 'vibrante' && i === 0
                                                return (
                                                    <button key={hex} className={s.sw} role="radio" aria-checked={mismoColor(a.color, hex)}
                                                        aria-label={mandarina ? 'Mandarina' : nombre} title={mandarina ? 'Mandarina' : nombre}
                                                        style={{ background: mandarina ? MANDARINA : hex }} onClick={() => cambiar({ color: hex })} />
                                                )
                                            })}
                                        </div>
                                    </div>
                                    <div className={s.in} style={{ ...paso(), padding: '16px 0' }}>
                                        <div style={{ fontSize: 16, marginBottom: 14 }}>Fondo</div>
                                        <div className={s.fondos} role="radiogroup" aria-label="Fondo">
                                            {FONDOS.map(f => (
                                                <button key={f.id} className={cx(s.fd, f.clase)} role="radio" aria-checked={a.fondo === f.id} onClick={() => cambiar({ fondo: f.id })}>{f.nombre}</button>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            ))}

                            {/* Aviso arriba */}
                            {seccion('Aviso arriba', (
                                <div className={s.in} style={{ ...paso(), marginTop: 8 }}>
                                    <div className={s.fila} style={{ borderBottom: 'none', paddingBottom: 6 }}>
                                        <span className={s.filaTexto}>Mostrar aviso</span>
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

                            {/* Lo más pedido */}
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

                            {/* Pedidos */}
                            {seccion('Pedidos', (
                                <div className={cx(s.pedidos, s.in)} style={paso()} data-on={a.pedidos}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                                        <span className={s.wa}><IcoWhatsapp size={26} /></span>
                                        <span className={s.pedTitulo}>Recibir pedidos</span>
                                        <button className={cat.tog} role="switch" aria-checked={a.pedidos} aria-label="Recibir pedidos" onClick={() => cambiar({ pedidos: !a.pedidos })}><i /></button>
                                    </div>
                                    <div className={s.ex} data-on={a.pedidos}>
                                        <div>
                                            {ejemplo.length > 0 && (
                                                <div className={cx(s.bub, t.burbuja)}>
                                                    <div className={s.bubNombre}>Laura Martínez</div>
                                                    <div style={{ opacity: .85 }}>Hola, quiero hacer este pedido:</div>
                                                    {ejemplo.map(i => (
                                                        <div key={i.id} className={s.bubFila}><span>1 × {i.nombre}</span>{a.precios && i.precio != null && <span>{plataTienda(i.precio)}</span>}</div>
                                                    ))}
                                                    {a.precios && totalEjemplo > 0 && <div className={s.bubTotal}><span>Total</span><span>{plataTienda(totalEjemplo)}</span></div>}
                                                    <div className={s.bubHora}>Pedido #A7K2 · 10:42</div>
                                                </div>
                                            )}
                                            <div className={s.llegan}>
                                                <span className={s.lleganTexto}>Llegan a tu WhatsApp</span>
                                                {!editNum && (
                                                    <button className={cx(s.numero, cat.pr)} data-falta={!a.whatsapp} tabIndex={a.pedidos ? 0 : -1}
                                                        onClick={() => { setNum(telefonoBonito(a.whatsapp)); setEditNum(true) }}>
                                                        {a.whatsapp ? telefonoBonito(a.whatsapp) : 'Agregar número'}
                                                    </button>
                                                )}
                                            </div>
                                            <Link href="/products" className={cx(s.verPedidos, cat.pr)} onClick={() => { try { sessionStorage.setItem('toul-abrir-pedidos', '1') } catch { /* nada */ } }}>Ver pedidos<IcoDerecha size={16} /></Link>
                                            {editNum && (
                                                <form className={s.numeroCampo} onSubmit={e => { e.preventDefault(); guardarNumero() }}>
                                                    <input className={s.campo} type="tel" inputMode="numeric" autoComplete="tel" autoFocus value={num}
                                                        placeholder="300 412 7781" aria-label="Número de WhatsApp" enterKeyHint="done"
                                                        onChange={e => setNum(e.target.value.replace(/[^\d ]/g, '').slice(0, 16))}
                                                        onKeyDown={e => { if (e.key === 'Escape') setEditNum(false) }} />
                                                    <button type="submit" className={cx(s.guardarNum, cat.pr)}>Guardar</button>
                                                </form>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}

                            {/* Qué ven tus clientes */}
                            {seccion('Qué ven tus clientes', (
                                <>
                                    <div className={cx(s.tarjeta, s.in)} style={paso()}>
                                        <span className={s.tarjetaTexto}>Mostrar precios</span>
                                        <button className={cat.tog} role="switch" aria-checked={a.precios} aria-label="Mostrar precios" onClick={() => cambiar({ precios: !a.precios })}><i /></button>
                                    </div>
                                    <button className={cx(s.tarjeta, s.elegir, s.in)} style={paso()} onClick={() => { setQ(''); setEligiendo(true) }}>
                                        <span className={s.pila}>
                                            {mostrados.slice(0, 4).map(item => (
                                                <span key={item.id} className={s.stk} style={{ background: fondoTienda(item) }}><ArteTienda item={item} ancho={13} /></span>
                                            ))}
                                        </span>
                                        <span style={{ flex: 1, minWidth: 0 }}>
                                            <span className={s.tarjetaTexto} style={{ display: 'block' }}>Elegir productos</span>
                                            <span className={s.elegirSub}>{catalogo.data ? `${mostrados.length} de ${activos.length} visibles` : ' '}</span>
                                        </span>
                                        <span className={s.chev}><IcoDerecha /></span>
                                    </button>
                                </>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Elegir productos */}
            <div className={s.hoja} data-on={eligiendo} inert={!eligiendo} aria-hidden={!eligiendo}>
                <div className={s.velo} onClick={() => setEligiendo(false)} />
                <div className={s.panel} role="dialog" aria-modal="true" aria-label="Elegir productos">
                    <span className={s.agarre} />
                    <div className={s.panelCabeza}>
                        <h2 className={s.panelTitulo}>Elegir productos</h2>
                        <button className={cx(s.listo, cat.pr)} onClick={() => setEligiendo(false)}>Listo</button>
                    </div>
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
                        {catalogo.data && !filas.length && <div className={s.vacio}>{q ? 'No hay productos con ese nombre' : 'Todavía no tienes productos'}</div>}
                    </div>
                </div>
            </div>

            {aviso && (
                <div className={cat.toast} data-tono={aviso.tono} data-sale={aviso.sale} role="status" style={{ bottom: 'calc(32px + var(--c-seguro-abajo))' }}>
                    {aviso.tono === 'ok' && <IcoCheck size={13} />}{aviso.texto}
                </div>
            )}
        </div>
    )
}

/** Precio de la fila: el del producto, o "Desde" el más barato de sus presentaciones */
function precioFila(item: Item): string {
    if (item.tipo !== 'variantes' || !item.variantes?.length) return plata(item.precio)
    const precios = item.variantes.map(v => v.precio)
    const min = Math.min(...precios), max = Math.max(...precios)
    return (min !== max ? 'Desde ' : '') + plata(min)
}
