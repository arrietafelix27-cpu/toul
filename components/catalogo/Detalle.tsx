'use client'

import Link from 'next/link'
import { type CSSProperties, type MouseEvent, type RefObject } from 'react'
import s from './catalogo.module.css'
import { IcoIzquierda } from '@/components/pos/ui/Iconos'
import type { Item, Ventas } from '@/lib/catalogo/datos'
import {
    curva, costoCombo, infoTarjeta, plata, porSeparado, precioParte, puedesArmar,
    seAcabaPrimero, nombreParte, tonoDe, unidadesTexto, type Busqueda,
} from '@/lib/catalogo/formato'
import { Arte, ArteHero, IcoTienda, cx, fondoDe, fondoHero } from './Tarjeta'

/* ══════════════════════════════════════════════════════════════
   El detalle: se abre desde la tarjeta (el morph vive en
   CatalogoCelular). Sin línea de tipo arriba del nombre ni rayas.
   El contenido entra rápido: desde 120 ms, 30 ms entre bloques,
   350 ms cada uno; barra y curva listas a los ~600 ms.
   ══════════════════════════════════════════════════════════════ */

const SIN_VENTAS: Ventas = { dias: Array(14).fill(0), unidades: 0, plata: 0 }
const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

export function Detalle({ item, abierto, vivo, capaRef, ventas, buscar, heroRef, scrollRef, alVolver, alEditar, alCambiarTienda, alMostrar }: {
    item: Item | null
    abierto: boolean
    /** Visible (abierto o terminando de cerrar) */
    vivo: boolean
    capaRef: RefObject<HTMLElement | null>
    ventas: Ventas | undefined
    buscar: Busqueda
    heroRef: RefObject<HTMLDivElement | null>
    scrollRef: RefObject<HTMLDivElement | null>
    alVolver: (e: MouseEvent<HTMLButtonElement>) => void
    alEditar: () => void
    alCambiarTienda: () => void
    alMostrar: () => void
}) {
    return (
        <section ref={capaRef} className={cx(s.cat, s.det)} data-on={abierto} data-vivo={vivo} aria-hidden={!abierto} inert={!abierto} aria-label="Detalle del producto">
            {item && vivo && <Contenido key={item.clave} item={item} ventas={ventas ?? SIN_VENTAS} buscar={buscar}
                heroRef={heroRef} scrollRef={scrollRef} alVolver={alVolver} alEditar={alEditar}
                alCambiarTienda={alCambiarTienda} alMostrar={alMostrar} />}
        </section>
    )
}

function Contenido({ item, ventas, buscar, heroRef, scrollRef, alVolver, alEditar, alCambiarTienda, alMostrar }: {
    item: Item
    ventas: Ventas
    buscar: Busqueda
    heroRef: RefObject<HTMLDivElement | null>
    scrollRef: RefObject<HTMLDivElement | null>
    alVolver: (e: MouseEvent<HTMLButtonElement>) => void
    alEditar: () => void
    alCambiarTienda: () => void
    alMostrar: () => void
}) {
    const info = infoTarjeta(item, buscar)
    const tono = tonoDe(item.id)
    const variantes = item.variantes ?? []
    const partes = item.combo ?? []

    // La presentación de referencia: la que más unidades tiene
    const ref = variantes.length ? variantes.reduce((a, b) => (b.stock > a.stock ? b : a), variantes[0]) : null
    const vende = item.tipo === 'combo' ? item.precio : ref ? ref.precio : item.precio
    const cuesta = item.tipo === 'combo' ? costoCombo(partes, buscar) : ref ? ref.costo : item.costo
    const gana = vende - cuesta
    const pct = vende ? Math.round(gana / vende * 100) : 0

    const precios = variantes.map(v => v.precio)
    const rango = variantes.length > 1 && Math.min(...precios) !== Math.max(...precios)
    const precioTexto = rango ? `${plata(Math.min(...precios))} – ${plata(Math.max(...precios))}` : plata(info.precio)

    let t1l: string, t1v: string, t1s = '', t1Tono: string | null = null, t2l: string, t2v: string, t2s = ''
    if (item.tipo === 'combo') {
        const armar = puedesArmar(partes, buscar)
        const primero = seAcabaPrimero(partes, buscar)
        const separado = porSeparado(partes, buscar)
        t1l = 'Puedes armar'; t1v = String(armar)
        t1Tono = armar === 0 ? s.tonoRojo : armar <= 3 ? s.tonoAmbar : null
        t1s = primero ? `${nombreParte(primero, buscar)} se acaba primero` : ''
        t2l = 'Por separado'; t2v = plata(separado)
        t2s = separado > item.precio ? `Tu cliente ahorra ${plata(separado - item.precio)}` : 'No hay ahorro'
    } else if (item.tipo === 'variantes') {
        const total = variantes.reduce((a, v) => a + Math.max(0, v.stock), 0)
        t1l = 'Stock'; t1v = String(Math.round(total)); t1Tono = total === 0 ? s.tonoRojo : null
        t2l = 'Valor guardado'; t2v = plata(variantes.reduce((a, v) => a + Math.max(0, v.stock) * v.costo, 0))
    } else {
        const stock = Math.max(0, item.stock)
        t1l = 'Stock'; t1v = String(Math.round(stock))
        t1Tono = stock === 0 ? s.tonoRojo : item.estado === 'pocas' ? s.tonoAmbar : null
        t2l = 'Valor guardado'; t2v = plata(stock * item.costo)
    }

    const { linea, area } = curva(ventas.dias)
    const vivo = item.activo

    return (
        <>
            <div ref={scrollRef} className={cx(s.sc, s.detScroll)}>
                <div ref={heroRef} className={s.hero} style={{ background: item.imagen ? 'var(--toul-bg)' : fondoHero(tono) }}>
                    <ArteHero item={item} />
                </div>
                <div className={s.cuerpo} style={{ background: `radial-gradient(100% 280px at 50% 0%, color-mix(in srgb, ${tono} 19%, transparent), color-mix(in srgb, var(--toul-bg) 0%, transparent) 75%), var(--toul-bg)` }}>
                    <div className={cx(s.up, s.nombreDet)} style={d(120)}>{item.nombre}</div>
                    <div className={cx(s.up, s.precioDet)} style={{ ...d(150), fontSize: rango ? 34 : 46 }}>{precioTexto}</div>
                    {!vivo && <div className={cx(s.up, s.crd, s.escondidoAviso)} style={d(165)}>Está escondido. No sale en Catálogo, POS ni Inventario.</div>}

                    <div className={cx(s.up, s.crd)} style={{ ...d(180), marginTop: 22 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span className={s.lb}>Ganas por cada uno</span>
                            <span className={s.lb}>{rango && ref ? `En ${ref.nombre}` : ''}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                            <span style={{ fontSize: 34, fontWeight: 700, letterSpacing: -1.2 }}>{plata(gana)}</span>
                            <span className={cx(s.spill, s.pct)}>{pct}%</span>
                        </div>
                        <div className={s.gbar}>
                            <span>
                                <i className={s.barCosto} style={{ width: `${vende ? Math.max(0, Math.min(100, 100 - pct)) : 0}%` }} />
                                <i className={s.barGana} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
                            </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }} className={s.lb}>
                            <span>Te cuesta <b style={{ color: 'var(--toul-text)', fontWeight: 600 }}>{plata(cuesta)}</b></span>
                            <span>Lo vendes <b style={{ color: 'var(--toul-text)', fontWeight: 600 }}>{plata(vende)}</b></span>
                        </div>
                    </div>

                    <div className={cx(s.up, s.dosCol)} style={{ ...d(210), marginTop: 10 }}>
                        <div className={s.crd}>
                            <div className={s.lb}>{t1l}</div>
                            <div className={t1Tono ?? undefined} style={{ fontSize: 30, fontWeight: 700, letterSpacing: -1, marginTop: 6 }}>{t1v}</div>
                            {t1s && <div className={s.sm}>{t1s}</div>}
                        </div>
                        <div className={s.crd}>
                            <div className={s.lb}>{t2l}</div>
                            <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: -.6, marginTop: 12 }}>{t2v}</div>
                            {t2s && <div className={s.sm}>{t2s}</div>}
                        </div>
                    </div>

                    <div className={cx(s.up, s.crd)} style={{ ...d(240), marginTop: 10, paddingBottom: 0, overflow: 'hidden' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span className={s.lb}>Últimos 14 días</span>
                            <span className={s.lb}>{plata(ventas.plata)}</span>
                        </div>
                        <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -1, marginTop: 6 }}>
                            {unidadesTexto(ventas.unidades, 'vendido', 'vendidos')}
                        </div>
                        <svg className={s.curva} viewBox="0 0 350 84" preserveAspectRatio="none" aria-hidden="true"
                            style={{ display: 'block', width: 'calc(100% + 32px)', height: 84, margin: '6px -16px 0' }}>
                            <defs>
                                <linearGradient id={`sg-${item.id}`} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0" stopColor="var(--toul-accent)" stopOpacity="0.32" />
                                    <stop offset="1" stopColor="var(--toul-accent)" stopOpacity="0" />
                                </linearGradient>
                            </defs>
                            <path className={s.sa} d={area} fill={`url(#sg-${item.id})`} />
                            <path d={linea} fill="none" stroke="var(--toul-accent)" strokeWidth="2.5"
                                strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </div>

                    {variantes.length > 0 && (
                        <div className={s.up} style={{ ...d(270), marginTop: 26 }}>
                            <div className={s.h3}>Presentaciones</div>
                            <div className={s.dosCol} style={{ marginTop: 12 }}>
                                {variantes.map(v => {
                                    const [texto, clase] = !v.publica ? ['Escondida', s.tonoEscondida]
                                        : v.stock <= 0 ? ['Agotada', s.tonoRojo]
                                            : v.estado === 'pocas' ? [`Quedan ${Math.round(v.stock)}`, s.tonoAmbar]
                                                : [`${Math.round(v.stock)} und`, s.tonoTenue]
                                    return (
                                        <div key={v.id} className={s.crd} style={{ opacity: v.publica ? 1 : .4 }}>
                                            <div style={{ fontSize: 16, fontWeight: 600 }}>{v.nombre}</div>
                                            <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: -.5, marginTop: 10 }}>{plata(v.precio)}</div>
                                            <div className={clase} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginTop: 4 }}>
                                                <i className={s.dt} />{texto}
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {item.tipo === 'combo' && (
                        <div className={s.up} style={{ ...d(270), marginTop: 26 }}>
                            <div className={s.h3}>Qué trae</div>
                            <div className={s.crd} style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                                {partes.map(p => {
                                    const r = buscar(p.productoId, p.varianteId)
                                    const base = r?.item
                                    return (
                                        <div key={`${p.productoId}-${p.varianteId}`} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                            <span className={s.rt} style={{ background: base ? fondoDe(base) : 'var(--c-s5)' }}>
                                                {base && <Arte item={base} ancho={28} tam="mini" />}
                                            </span>
                                            <span style={{ flex: 1, minWidth: 0 }}>
                                                <span className={s.n1}>{base?.nombre ?? 'Producto borrado'}</span>
                                                <span className={s.sm} style={{ display: 'block' }}>
                                                    {r?.variante ? `${r.variante.nombre} · ` : ''}{unidadesTexto(p.cantidad, 'unidad', 'unidades')}
                                                </span>
                                            </span>
                                            <span style={{ fontSize: 15, color: 'var(--c-t70)' }}>{plata(precioParte(p, buscar) * p.cantidad)}</span>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {vivo && (
                        <div className={cx(s.up, s.crd)} style={{ ...d(300), marginTop: 26, display: 'flex', alignItems: 'center', gap: 14 }}>
                            <span className={s.cajita}><IcoTienda /></span>
                            <div style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>En tu tienda</div>
                            <button className={s.tog} role="switch" aria-checked={item.publico} onClick={alCambiarTienda} aria-label="Visible en tu tienda"><i /></button>
                        </div>
                    )}
                </div>
            </div>

            <button className={cx(s.circ, s.pr, s.volver)} onClick={alVolver} aria-label="Volver"><IcoIzquierda /></button>

            <div className={cx(s.barraAbajo, s.up)} style={d(200)}>
                {vivo ? (
                    <div className={s.dosCol}>
                        <Link className={s.btn2} href={item.tipo === 'combo' ? '/inventory' : `/inventory/${item.id}`}>Ver en inventario</Link>
                        <button className={s.go} onClick={alEditar}>Editar</button>
                    </div>
                ) : (
                    <button className={s.go} onClick={alMostrar}>Volver a mostrar</button>
                )}
            </div>
        </>
    )
}

