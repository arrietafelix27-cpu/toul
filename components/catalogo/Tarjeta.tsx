'use client'

import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { getImageProps } from 'next/image'
import s from './catalogo.module.css'
import type { Foto, Item } from '@/lib/catalogo/datos'
import { formaDe, tonoDe, type Forma, type InfoTarjeta } from '@/lib/catalogo/formato'

/* ══════════════════════════════════════════════════════════════
   La tarjeta del Catálogo y la figura de los productos sin foto
   (tubo, frasco o caja, como en el prototipo), en el tono del producto.
   ══════════════════════════════════════════════════════════════ */

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Fondo de la foto cuando no hay foto (mismo degradado del prototipo) */
export const fondoTono = (tono: string) =>
    `radial-gradient(120% 100% at 50% 30%, color-mix(in srgb, ${tono} 40%, transparent), color-mix(in srgb, ${tono} 12%, transparent) 75%)`
export const fondoHero = (tono: string) =>
    `radial-gradient(120% 90% at 50% 35%, color-mix(in srgb, ${tono} 44%, transparent), color-mix(in srgb, ${tono} 8%, transparent) 72%), var(--toul-bg)`
/** La foto de la tarjetica clara de "En tu tienda" */
export const fondoMini = (tono: string) =>
    `radial-gradient(120% 90% at 50% 35%, color-mix(in srgb, ${tono} 33%, transparent), color-mix(in srgb, ${tono} 9%, transparent) 72%), var(--c-crema-2)`

export function Figura({ forma, tono, ancho }: { forma: Forma; tono: string; ancho: number }) {
    const alto = Math.round(ancho * 1.39)
    const tapa = `color-mix(in srgb, ${tono} 30%, var(--toul-bg))`
    const brillo = 'var(--toul-text)'
    if (forma === 'frasco') return (
        <svg viewBox="0 0 100 140" width={ancho} height={alto} aria-hidden="true">
            <rect x="40" y="4" width="20" height="17" rx="3" fill={tapa} />
            <rect x="44" y="19" width="12" height="11" fill={tono} opacity=".75" />
            <rect x="18" y="28" width="64" height="106" rx="20" fill={tono} />
            <rect x="27" y="40" width="9" height="82" rx="4.5" fill={brillo} opacity=".3" />
            <rect x="36" y="72" width="30" height="22" rx="3" fill={brillo} opacity=".88" />
        </svg>
    )
    if (forma === 'tubo') return (
        <svg viewBox="0 0 100 140" width={ancho} height={alto} aria-hidden="true">
            <rect x="36" y="4" width="28" height="16" rx="3" fill={tapa} />
            <path d="M30 20h40l10 114H20z" fill={tono} />
            <rect x="31" y="30" width="7" height="90" rx="3.5" fill={brillo} opacity=".28" />
            <rect x="38" y="66" width="26" height="30" rx="3" fill={brillo} opacity=".85" />
        </svg>
    )
    return (
        <svg viewBox="0 0 100 140" width={ancho} height={alto} aria-hidden="true">
            <rect x="12" y="40" width="76" height="84" rx="12" fill={tono} />
            <rect x="46" y="40" width="8" height="84" fill={brillo} opacity=".6" />
            <rect x="12" y="70" width="76" height="8" fill={brillo} opacity=".6" />
            <path d="M50 40c-9-16-26-16-23-5 2 8 16 6 23 5zm0 0c9-16 26-16 23-5-2 8-16 6-23 5z" fill={brillo} opacity=".8" />
        </svg>
    )
}

/** Fotos que no cargaron (link roto): se muestra la figura en su lugar */
const rotas = new Set<string>()

/* Las fotos se piden al tamaño en que se ven (Next las achica y las guarda):
   una tarjeta baja ~50 KB y no la foto original de hasta 2 MB */
export type Tam = 'tarjeta' | 'hero' | 'mini'
const SIZES: Record<Tam, string> = { tarjeta: '(max-width: 767px) 46vw, 260px', hero: '100vw', mini: '128px' }

export function fotoProps(url: string, tam: Tam, mini?: string | null) {
    // Fotos nuevas: ya se subieron achicadas (grande + miniatura), se piden tal cual sin pasar por Vercel
    if (mini) return { src: tam === 'hero' ? url : mini }
    // Fotos locales (vista previa) o de otro lado: tal cual
    if (!url.startsWith('https://ufrfpxpdbxqdmjuzkhgw.supabase.co/')) return { src: url }
    const { props } = getImageProps({ src: url, alt: '', fill: true, sizes: SIZES[tam] })
    return { src: props.src, srcSet: props.srcSet, sizes: props.sizes }
}

/** Deja lista (descargada y decodificada) la foto grande del detalle */
export function precargarHero(url: string | null, mini?: string | null) {
    if (!url || rotas.has(url) || typeof Image === 'undefined') return
    const img = new Image()
    const p = fotoProps(url, 'hero', mini)
    if (p.sizes) img.sizes = p.sizes
    if (p.srcSet) img.srcset = p.srcSet
    img.src = p.src
    img.decode?.().catch(() => {})
}

type ConFoto = Pick<Item, 'id' | 'tipo' | 'imagen' | 'nombre'> & { fotos?: Foto[] }

/** La miniatura de la foto principal, si la tiene (solo las fotos nuevas) */
export const miniDe = (item: ConFoto) => (item.fotos?.[0]?.url === item.imagen ? item.fotos?.[0]?.mini ?? null : null)

/** Foto del producto o su figura en tono. Llena el contenedor */
export function Arte({ item, ancho, tam = 'tarjeta', prioridad = false }: { item: ConFoto; ancho: number; tam?: Tam; prioridad?: boolean }) {
    const [, repintar] = useState(0)
    if (item.imagen && !rotas.has(item.imagen)) {
        const url = item.imagen
        // eslint-disable-next-line @next/next/no-img-element
        return <img className={s.foto} {...fotoProps(url, tam, miniDe(item))} alt="" loading={prioridad ? 'eager' : 'lazy'} decoding="async"
            fetchPriority={prioridad ? 'high' : undefined} draggable={false}
            onError={() => { rotas.add(url); repintar(n => n + 1) }} />
    }
    return <Figura forma={formaDe(item)} tono={tonoDe(item.id)} ancho={ancho} />
}

/** Ancho de la figura (producto sin foto) en el hero del detalle */
export const FIGURA_HERO = 150

/**
 * Foto del detalle: debajo la de la tarjeta (ya está cargada, así no hay
 * hueco), encima la grande, que aparece cuando ya está decodificada.
 */
export function ArteHero({ item }: { item: ConFoto }) {
    const ref = useRef<HTMLImageElement>(null)
    const [lista, setLista] = useState(false)
    useLayoutEffect(() => {
        const img = ref.current
        if (!img) return
        let vivo = true
        const listo = () => { if (vivo) setLista(true) }
        if (img.complete && img.naturalWidth) img.decode().then(listo, listo)
        else img.addEventListener('load', () => img.decode().then(listo, listo), { once: true })
        return () => { vivo = false }
    }, [])
    if (!item.imagen || rotas.has(item.imagen)) return <Figura forma={formaDe(item)} tono={tonoDe(item.id)} ancho={FIGURA_HERO} />
    return (
        <>
            <Arte item={item} ancho={FIGURA_HERO} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={ref} className={cx(s.foto, s.fotoHD)} data-lista={lista} {...fotoProps(item.imagen, 'hero', miniDe(item))} alt="" decoding="async" draggable={false} />
        </>
    )
}

export const fondoDe = (item: Pick<Item, 'id' | 'imagen'>) => (item.imagen && !rotas.has(item.imagen) ? 'var(--c-s5)' : fondoTono(tonoDe(item.id)))

export const IcoOjoTachado = ({ size = 15 }: { size?: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M3 3l18 18M10.6 6.1A9 9 0 0 1 21 12a13 13 0 0 1-2.2 3M6.6 6.6A13 13 0 0 0 3 12s3.5 6 9 6a8.7 8.7 0 0 0 4-1" />
    </svg>
)

/* Íconos del prototipo que la caja no tiene (los demás vienen de components/pos/ui) */
const Linea = ({ size, grosor = 1.9, children }: { size: number; grosor?: number; children: React.ReactNode }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
export const IcoOjo = ({ size = 20 }: { size?: number }) => (
    <Linea size={size}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Linea>
)
export const IcoTienda = ({ size = 20 }: { size?: number }) => (
    <Linea size={size}><path d="M3 9l1.5-5h15L21 9M3 9h18M3 9v1a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V9M5 13v7h14v-7" /></Linea>
)
export const IcoCamara = ({ size = 30 }: { size?: number }) => (
    <Linea size={size} grosor={1.8}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Linea>
)
export const IcoWhatsapp = ({ size = 24 }: { size?: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" />
    </svg>
)

export const Tarjeta = memo(function Tarjeta({ item, info, entrada, nuevo, prioridad, alAbrir }: {
    item: Item
    info: InfoTarjeta
    /** Turno en la cascada de entrada (solo la primera vez y solo 8 tarjetas) */
    entrada: number | null
    nuevo: boolean
    prioridad: boolean
    alAbrir: (item: Item, e: MouseEvent<HTMLButtonElement>) => void
}) {
    return (
        <div className={s.depth}>
            <div className={cx(s.mueve, nuevo ? s.pop : entrada !== null && s.entra)} data-fl={item.clave}
                style={entrada !== null ? { '--i': entrada } as CSSProperties : undefined}>
                <button className={s.card} data-clave={item.clave} onClick={e => alAbrir(item, e)}>
                    <span className={s.th} data-th="" style={{ background: fondoDe(item) }}>
                        <Arte item={item} ancho={64} prioridad={prioridad} />
                        {info.etiqueta && (
                            <span className={s.bdg} data-tono={info.tono ?? undefined}><i />{info.etiqueta}</span>
                        )}
                        {!item.publico && item.activo && (
                            <span className={s.eye} role="img" aria-label="No sale en tu tienda"><IcoOjoTachado /></span>
                        )}
                    </span>
                    <span className={s.nm}>{item.nombre}</span>
                    <span className={s.pl}><b>{info.precioTexto.startsWith('Desde ') ? <><small>Desde</small>{' '}{info.precioTexto.slice(6)}</> : info.precioTexto}</b><span>{Math.round(info.stock)} und</span></span>
                </button>
            </div>
        </div>
    )
})
