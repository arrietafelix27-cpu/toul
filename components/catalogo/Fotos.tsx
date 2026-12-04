'use client'

/* ══════════════════════════════════════════════════════════════
   Fotos de un producto o combo (hasta 3; la 1 es la principal)
   FotosEditor  las tres casillas de Nuevo producto y Editar, con el
                menú Hacer principal / Cambiar / Quitar
   GaleriaHero  el hero del detalle: con más de una foto se pasa con
                el dedo y abajo van los puntos (la 1 es la del morph)
   ══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import s from './catalogo.module.css'
import { IcoMas } from '@/components/pos/ui/Iconos'
import { MAX_FOTOS, type Foto, type Item } from '@/lib/catalogo/datos'
import { RESORTES, caucho, proyectar } from '@/lib/motion/resorte'
import { mover } from '@/lib/motion/movil'
import { useArrastre, useMovil } from '@/lib/motion/hooks'
import { ArteHero, IcoCamara, cx, fotoProps } from './Tarjeta'

/** Una casilla: la foto ya subida y/o la vista previa local mientras sube (o hasta crear) */
export interface FotoEd { clave: string; foto: Foto | null; vista: string | null }

export function FotosEditor({ fotos, ocupado = false, alElegir, alPrincipal, alQuitar }: {
    fotos: FotoEd[]
    ocupado?: boolean
    /** posicion null = agregar al final; un número = cambiar esa foto */
    alElegir: (file: File, posicion: number | null) => void
    alPrincipal: (i: number) => void
    alQuitar: (i: number) => void
}) {
    const archivo = useRef<HTMLInputElement>(null)
    const destino = useRef<number | null>(null)
    const [menu, setMenu] = useState<{ i: number; sale: boolean } | null>(null)
    const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    useEffect(() => () => clearTimeout(reloj.current), [])

    const elegir = (posicion: number | null) => { destino.current = posicion; archivo.current?.click() }
    const alArchivo = (e: ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) alElegir(f, destino.current)
    }
    const cerrar = (luego?: () => void) => {
        setMenu(m => (m ? { ...m, sale: true } : m))
        clearTimeout(reloj.current)
        reloj.current = setTimeout(() => { setMenu(null); luego?.() }, 160)
    }

    return (
        <>
            <div className={s.fotosGrid}>
                {Array.from({ length: MAX_FOTOS }, (_, i) => {
                    const f = fotos[i]
                    const principal = i === 0
                    return (
                        <button key={f?.clave ?? `vacia-${i}`} className={cx(principal ? s.fotoMain : s.fotoSlot, s.pr)} disabled={ocupado}
                            onClick={() => (f ? setMenu({ i, sale: false }) : elegir(null))}
                            aria-label={f ? (principal ? 'Foto principal' : `Foto ${i + 1}`) : 'Agregar foto'}>
                            {f
                                // eslint-disable-next-line @next/next/no-img-element
                                ? <img className={cx(s.foto, f.vista && s.pop)} alt="" draggable={false}
                                    {...(f.vista ? { src: f.vista } : fotoProps(f.foto!.url, principal ? 'tarjeta' : 'mini', f.foto!.mini))} />
                                : principal ? <><IcoCamara size={26} />Agregar fotos</> : <IcoMas size={18} grosor={2.2} />}
                            {f && principal && <span className={s.principal}>Principal</span>}
                        </button>
                    )
                })}
            </div>
            <input ref={archivo} className={s.oculto} type="file" accept="image/*" onChange={alArchivo} />

            {menu && (
                <div className={cx(s.ask, s.askFija)} data-sale={menu.sale} onClick={() => cerrar()}>
                    <div onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={menu.i === 0 ? 'Foto principal' : `Foto ${menu.i + 1}`}>
                        <div className={s.menuFotos}>
                            {menu.i > 0 && <button className={s.btn2} onClick={() => cerrar(() => alPrincipal(menu.i))}>Hacer principal</button>}
                            <button className={s.btn2} onClick={() => cerrar(() => elegir(menu.i))}>Cambiar</button>
                            <button className={cx(s.btn2, s.btnQuitar)} onClick={() => cerrar(() => alQuitar(menu.i))}>Quitar</button>
                            <button className={cx(s.btn2, s.btnSuave)} onClick={() => cerrar()}>Cancelar</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
}

/** Mover una foto al primer lugar (la principal) */
export const hacerPrincipal = <T,>(lista: T[], i: number): T[] => [lista[i], ...lista.filter((_, j) => j !== i)]

/** Hero del detalle: con varias fotos se pasan con el dedo (solo transform, resorte interrumpible) */
export function GaleriaHero({ item }: { item: Item }) {
    const fotos = item.fotos
    const varias = fotos.length > 1
    const marco = useRef<HTMLDivElement>(null)
    const pista = useRef<HTMLDivElement>(null)
    const actualRef = useRef(0)
    const [actual, setActual] = useState(0)
    const mov = useMovil({ x: 0 }, () => [[pista.current, v => ({ transform: mover(v.x) })]])
    const ancho = () => marco.current?.clientWidth || window.innerWidth

    useArrastre(marco, varias, {
        empezar: (dx, dy) => Math.abs(dx) > Math.abs(dy) * 1.2,
        mover: dx => {
            const w = ancho(), i = actualRef.current
            const borde = (i === 0 && dx > 0) || (i === fotos.length - 1 && dx < 0)
            mov.saltar({ x: -i * w + (borde ? Math.sign(dx) * caucho(Math.abs(dx), w) : dx) })
        },
        soltar: (dx, _dy, vx) => {
            const w = ancho(), i = actualRef.current
            const p = dx + proyectar(vx)
            const sig = Math.max(0, Math.min(fotos.length - 1, i + (p < -w / 2 ? 1 : p > w / 2 ? -1 : 0)))
            actualRef.current = sig
            setActual(sig)
            mov.ir({ x: -sig * w }, RESORTES.empuje, { velocidad: { x: vx } })
        },
    })

    useEffect(() => {
        if (!varias) return
        const ajustar = () => mov.saltar({ x: -actualRef.current * ancho() })
        window.addEventListener('resize', ajustar)
        return () => window.removeEventListener('resize', ajustar)
    }, [varias, mov])

    if (!varias) return <ArteHero item={item} />
    return (
        <>
            <div ref={marco} className={s.galeria} aria-roledescription="carrusel" aria-label={`Foto ${actual + 1} de ${fotos.length}`}>
                <div ref={pista} className={s.pista}>
                    {fotos.map((f, i) => (
                        <div key={f.url} className={s.diapo}>
                            {i === 0
                                ? <ArteHero item={item} />
                                // eslint-disable-next-line @next/next/no-img-element
                                : <img className={s.foto} {...fotoProps(f.url, 'hero', f.mini)} alt="" loading="lazy" decoding="async" draggable={false} />}
                        </div>
                    ))}
                </div>
            </div>
            <div className={s.puntos} aria-hidden="true">
                {fotos.map((f, i) => <i key={f.url} data-on={i === actual} />)}
            </div>
        </>
    )
}
