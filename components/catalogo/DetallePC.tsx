'use client'

import Link from 'next/link'
import { type ReactNode, type RefObject } from 'react'
import s from './catalogo.module.css'
import { IcoCerrar } from '@/components/pos/ui/Iconos'
import type { Categoria, Item, Ventas } from '@/lib/catalogo/datos'
import { tonoDe, type Busqueda } from '@/lib/catalogo/formato'
import { CuerpoDetalle, SIN_VENTAS_DETALLE } from './Detalle'
import { GaleriaHero } from './Fotos'
import { cx, fondoHero } from './Tarjeta'

/* ══════════════════════════════════════════════════════════════
   Detalle en PC (prototipos/catalogo-pc.html, contenido v2 §11):
   una tarjeta centrada encima de la galería desenfocada. A la
   izquierda la foto (440 px, a ella vuela la de la tarjeta); a la
   derecha el detalle, y Editar entra por la derecha dentro de la
   misma tarjeta (el detalle se corre 30 % y se apaga).
   Los resortes viven en CatalogoCelular, que comparte toda la lógica.
   ══════════════════════════════════════════════════════════════ */

export function DetallePC({ item, abierto, vivo, capaRef, scrimRef, tarjetaRef, heroRef, dvRef, edRef, ventas, buscar, categorias,
    editar, alCerrar, alEditar, alCambiarTienda, alMostrar }: {
    item: Item | null
    abierto: boolean
    vivo: boolean
    capaRef: RefObject<HTMLElement | null>
    scrimRef: RefObject<HTMLDivElement | null>
    tarjetaRef: RefObject<HTMLDivElement | null>
    heroRef: RefObject<HTMLDivElement | null>
    dvRef: RefObject<HTMLDivElement | null>
    edRef: RefObject<HTMLElement | null>
    ventas: Ventas | undefined
    buscar: Busqueda
    categorias: Categoria[]
    /** El formulario de Editar (montado solo mientras se ve) */
    editar: ReactNode
    alCerrar: () => void
    alEditar: () => void
    alCambiarTienda: () => void
    alMostrar: () => void
}) {
    const tono = item ? tonoDe(item.id) : null
    return (
        <section ref={capaRef} className={cx(s.cat, s.dov)} data-on={abierto} data-vivo={vivo} aria-hidden={!abierto} inert={!abierto}>
            <div ref={scrimRef} className={s.scrPC} onClick={alCerrar} />
            <div ref={tarjetaRef} className={s.dcard} role="dialog" aria-modal="true" aria-label={item?.nombre ?? 'Detalle del producto'}>
                <div ref={heroRef} className={s.dleft} style={{ background: !item ? undefined : item.imagen ? 'var(--c-s4)' : fondoHero(tono!) }}>
                    {item && vivo && <GaleriaHero key={item.clave} item={item} />}
                </div>
                <button className={cx(s.circ, s.pr, s.cerrarPC, s.tapa)} onClick={alCerrar} aria-label="Cerrar"><IcoCerrar size={14} /></button>

                <div className={s.dp}>
                    <div ref={dvRef} className={s.dv}>
                        {item && vivo && (
                            <>
                                <div className={cx(s.sc, s.dvScroll)} key={item.clave}>
                                    <CuerpoDetalle item={item} ventas={ventas ?? SIN_VENTAS_DETALLE} buscar={buscar} categorias={categorias} alCambiarTienda={alCambiarTienda} />
                                </div>
                                <div className={cx(s.barraPC, s.up)} style={{ '--d': '200ms' } as React.CSSProperties}>
                                    {item.activo ? (
                                        <>
                                            <Link className={cx(s.btn2, s.pr)} href={item.tipo === 'combo' ? '/inventory' : `/inventory/${item.id}`}>Ver en inventario</Link>
                                            <button className={cx(s.go, s.pr)} onClick={alEditar}>Editar<span className={cx(s.kbd, s.kbdOscuro)}>E</span></button>
                                        </>
                                    ) : (
                                        <button className={s.go} style={{ gridColumn: 'span 2' }} onClick={alMostrar}>Volver a mostrar</button>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                    <section ref={edRef} className={s.ev} aria-label="Editar producto">{editar}</section>
                </div>
            </div>
        </section>
    )
}
