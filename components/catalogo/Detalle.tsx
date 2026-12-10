'use client'

import Link from 'next/link'
import { type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react'
import s from './catalogo.module.css'
import { IcoIzquierda } from '@/components/pos/ui/Iconos'
import { letrasSemana, type Categoria, type Item, type Ventas } from '@/lib/catalogo/datos'
import {
    costoCombo, infoTarjeta, plata, porSeparado, precioParte, puedesArmar,
    seAcabaPrimero, tonoDe, unidadesTexto, type Busqueda,
} from '@/lib/catalogo/formato'
import { plataEnProducto, stockDeProducto } from '@/lib/inventory/calculos'
import { Arte, cx, fondoDe, fondoHero, fondoMini } from './Tarjeta'
import { GaleriaHero } from './Fotos'

/* ══════════════════════════════════════════════════════════════
   El detalle (rediseño v2, SPEC §11): hero de 300 px que se funde
   con el fondo, botones de vidrio, título centrado y secciones
   abiertas sin cajas ni rayas. El morph vive en CatalogoCelular.
   Los bloques entran cada 50 ms; barras y la de ganancia crecen
   desde su base; todo quieto antes de 800 ms.
   ══════════════════════════════════════════════════════════════ */

const SIN_VENTAS: Ventas = { dias: Array(14).fill(0), plataDias: Array(14).fill(0), unidades: 0, plata: 0 }
const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties
const suma = (l: number[]) => l.reduce((a, b) => a + b, 0)

/* Íconos de las secciones (del prototipo) */
const Ico = ({ children }: { children: ReactNode }) => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const ICO = {
    ganas: <Ico><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></Ico>,
    dias: <Ico><path d="M6 20v-6M12 20V6M18 20v-10" /></Ico>,
    inventario: <Ico><path d="M21 8 12 3 3 8l9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8M12 13v8" /></Ico>,
    presentaciones: <Ico><path d="m12 3 9 5-9 5-9-5 9-5z" /><path d="m3 13 9 5 9-5" /></Ico>,
    trae: <Ico><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13" /><path d="M12 7c-2-4-7-4-6-1 .5 1.6 4 1.4 6 1zm0 0c2-4 7-4 6-1-.5 1.6-4 1.4-6 1z" /></Ico>,
    tienda: <Ico><path d="M3 9l1.5-5h15L21 9M3 9h18M3 9v1a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V9M5 13v7h14v-7" /></Ico>,
}

function Seccion({ icono, titulo, derecha }: { icono: ReactNode; titulo: string; derecha?: ReactNode }) {
    return (
        <div className={s.sh}>
            <span className={s.si}>{icono}</span>
            <span className={s.st2}>{titulo}</span>
            {derecha}
        </div>
    )
}

export const SIN_VENTAS_DETALLE = SIN_VENTAS

export function Detalle({ item, abierto, vivo, capaRef, ventas, buscar, categorias, heroRef, scrollRef, alVolver, alEditar, alCambiarTienda, alMostrar }: {
    item: Item | null
    abierto: boolean
    /** Visible (abierto o terminando de cerrar) */
    vivo: boolean
    capaRef: RefObject<HTMLElement | null>
    ventas: Ventas | undefined
    buscar: Busqueda
    categorias: Categoria[]
    heroRef: RefObject<HTMLDivElement | null>
    scrollRef: RefObject<HTMLDivElement | null>
    alVolver: (e: MouseEvent<HTMLButtonElement>) => void
    alEditar: () => void
    alCambiarTienda: () => void
    alMostrar: () => void
}) {
    return (
        <section ref={capaRef} className={cx(s.cat, s.det)} data-on={abierto} data-vivo={vivo} aria-hidden={!abierto} inert={!abierto} role="dialog" aria-modal="true" aria-label={item?.nombre ?? 'Detalle del producto'}>
            {item && vivo && <Contenido key={item.clave} item={item} ventas={ventas ?? SIN_VENTAS} buscar={buscar} categorias={categorias}
                heroRef={heroRef} scrollRef={scrollRef} alVolver={alVolver} alEditar={alEditar}
                alCambiarTienda={alCambiarTienda} alMostrar={alMostrar} />}
        </section>
    )
}

function Contenido({ item, ventas, buscar, categorias, heroRef, scrollRef, alVolver, alEditar, alCambiarTienda, alMostrar }: {
    item: Item
    ventas: Ventas
    buscar: Busqueda
    categorias: Categoria[]
    heroRef: RefObject<HTMLDivElement | null>
    scrollRef: RefObject<HTMLDivElement | null>
    alVolver: (e: MouseEvent<HTMLButtonElement>) => void
    alEditar: () => void
    alCambiarTienda: () => void
    alMostrar: () => void
}) {
    const vivo = item.activo
    return (
        <>
            <div ref={scrollRef} className={cx(s.sc, s.detScroll)} data-abajo={!item.activo}>
                <div ref={heroRef} className={s.hero} style={{ background: item.imagen ? 'var(--toul-bg)' : fondoHero(tonoDe(item.id)) }}>
                    <GaleriaHero key={item.clave} item={item} />
                    <span className={s.heroSombra} aria-hidden="true" />
                </div>
                <div className={s.cuerpo}>
                    <CuerpoDetalle item={item} ventas={ventas} buscar={buscar} categorias={categorias} alCambiarTienda={alCambiarTienda} />
                    {vivo && (
                        <Link className={cx(s.up, s.pr, s.invl)} style={d(400)} href={item.tipo === 'combo' ? '/inventory' : `/inventory/${item.id}`}>
                            Ver en inventario
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                        </Link>
                    )}
                </div>
            </div>

            <div className={cx(s.sombraArriba, s.tapa)} aria-hidden="true" />
            <button className={cx(s.circ, s.pr, s.volver, s.tapa)} onClick={alVolver} aria-label="Volver"><IcoIzquierda /></button>
            {vivo && (
                <button className={cx(s.circ, s.pr, s.fab, s.tapa)} onClick={alEditar} aria-label="Editar">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>
                </button>
            )}

            {!vivo && (
                <div className={cx(s.barraAbajo, s.up)} style={d(200)}>
                    <button className={s.go} onClick={alMostrar}>Volver a mostrar</button>
                </div>
            )}
        </>
    )
}

/** Lo de abajo del hero: nombre y precio, ganancia, 7 días, inventario,
    presentaciones o lo que trae, y "En tu tienda". En PC va a la derecha
    de la tarjeta centrada (la foto queda a la izquierda). */
export function CuerpoDetalle({ item, ventas, buscar, categorias, alCambiarTienda }: {
    item: Item
    ventas: Ventas
    buscar: Busqueda
    categorias: Categoria[]
    alCambiarTienda: () => void
}) {
    const info = infoTarjeta(item, buscar)
    const tono = tonoDe(item.id)
    const variantes = item.variantes ?? []
    const partes = item.combo ?? []
    const vivo = item.activo
    const categoria = categorias.find(c => c.id === item.categoriaId)?.nombre ?? (item.tipo === 'combo' ? 'Combos' : null)

    // Ganas por cada uno. Con precios distintos: la presentación con más unidades
    const ref = variantes.length ? variantes.reduce((a, b) => (b.stock > a.stock ? b : a), variantes[0]) : null
    const vende = item.tipo === 'combo' ? item.precio : ref ? ref.precio : item.precio
    const cuesta = item.tipo === 'combo' ? costoCombo(partes, buscar) : ref ? ref.costo : item.costo
    const gana = vende - cuesta
    const pct = vende ? Math.round(gana / vende * 100) : 0
    const precios = variantes.map(v => v.precio)
    const rango = variantes.length > 1 && Math.min(...precios) !== Math.max(...precios)
    const precioTexto = rango ? `${plata(Math.min(...precios))} – ${plata(Math.max(...precios))}` : plata(info.precio)

    // Últimos 7 días: las mismas cuentas de los 14 días, los últimos 7 (días de Colombia)
    const dias7 = ventas.dias.slice(-7)
    const vendidos7 = suma(dias7)
    const plata7 = suma(ventas.plataDias.slice(-7))
    const maximo = Math.max(...dias7) || 1
    const letras = letrasSemana()

    // Inventario: lo mismo que muestra Inventario para este producto
    let q1: string, v1: string, tono1: 'rojo' | 'ambar' | null, q2: string, v2: string, chico2 = false
    if (item.tipo === 'combo') {
        const armar = puedesArmar(partes, buscar)
        const primero = seAcabaPrimero(partes, buscar)
        q1 = 'Puedes armar'
        v1 = armar === 0 ? 'Agotado' : unidadesTexto(armar, 'combo', 'combos')
        tono1 = armar === 0 ? 'rojo' : armar <= 3 ? 'ambar' : null
        q2 = 'Se acaba primero'
        v2 = primero ? buscar(primero.productoId, primero.varianteId)?.item.nombre ?? 'Producto borrado' : '—'
        chico2 = true
    } else {
        const quedan = Math.max(0, stockDeProducto(variantes, item.stock))
        q1 = 'Te quedan'
        v1 = quedan === 0 ? 'Agotado' : unidadesTexto(quedan, 'unidad', 'unidades')
        tono1 = quedan === 0 ? 'rojo' : item.tipo === 'simple' && item.estado === 'pocas' ? 'ambar' : null
        q2 = 'Tienes guardado'
        v2 = plata(plataEnProducto(variantes.length ? variantes : [{ stock: item.stock, cpp: item.cpp }]))
    }
    const separado = porSeparado(partes, buscar)

    return (
        <>
                    <div className={cx(s.up, s.cabDet)} style={d(110)}>
                        {categoria && <span className={cx(s.pill2, s.tapa)}>{categoria}</span>}
                        <div className={s.nombreDet}>{item.nombre}</div>
                        <div className={s.precioDet}>{precioTexto}</div>
                    </div>
                    {!vivo && <div className={cx(s.up, s.escondidoAviso)} style={d(150)}>Está escondido. No sale en Catálogo, POS ni Inventario.</div>}

                    <div className={s.up} style={{ ...d(160), marginTop: 34 }}>
                        <Seccion icono={ICO.ganas} titulo={gana < 0 ? 'Pierdes por cada uno' : 'Ganas por cada uno'} derecha={<span className={s.lb} style={{ marginLeft: 'auto' }}>{rango && ref ? `En ${ref.nombre}` : ''}</span>} />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
                            <span className={cx(s.b2, gana < 0 && s.tonoRojo)}>{plata(Math.abs(gana))}</span>
                            {gana >= 0 && <span className={cx(s.spill, s.pct)}>{pct}%</span>}
                        </div>
                        <div className={s.sbar}>
                            <i style={{ width: `${vende ? Math.max(0, Math.min(100, 100 - pct)) : 0}%` }} />
                            <b style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
                        </div>
                        <div className={s.pie2}>
                            <span>Te cuesta <b>{plata(cuesta)}</b></span>
                            <span>Lo vendes <b>{plata(vende)}</b></span>
                        </div>
                    </div>

                    <div className={s.up} style={{ ...d(210), marginTop: 38 }}>
                        <Seccion icono={ICO.dias} titulo="Últimos 7 días" />
                        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginTop: 14 }}>
                            <span className={s.b2}>{unidadesTexto(vendidos7, 'vendido', 'vendidos')}</span>
                            <span className={s.plata7}>{plata(plata7)}</span>
                        </div>
                        <div className={s.bars}>
                            {dias7.map((v, k) => {
                                const hoy = k === 6
                                return (
                                    <span key={k} className={s.bc} data-hoy={hoy} data-vacio={v === 0}>
                                        <em className={s.cv}>{v ? Math.round(v) : ''}</em>
                                        <i style={{ height: v ? Math.max(20, Math.round(v / maximo * 76)) : 6, '--k': k } as CSSProperties} />
                                        <em>{hoy ? 'Hoy' : letras[k]}</em>
                                    </span>
                                )
                            })}
                        </div>
                    </div>

                    <div className={s.up} style={{ ...d(260), marginTop: 38 }}>
                        <Seccion icono={ICO.inventario} titulo="Inventario" />
                        <div className={s.dosCol} style={{ marginTop: 14 }}>
                            <div className={s.tile} data-tono={tono1 ?? undefined}>
                                <div className={s.tileL}>{q1}</div>
                                <div className={s.tileV} style={{ '--n': v1.length } as CSSProperties}>{v1}</div>
                            </div>
                            <div className={s.tile}>
                                <div className={s.tileL}>{q2}</div>
                                <div className={s.tileV} data-chico={chico2} style={{ '--n': v2.length } as CSSProperties}>{v2}</div>
                            </div>
                        </div>
                    </div>

                    {variantes.length > 0 && (
                        <div className={s.up} style={{ ...d(310), marginTop: 38 }}>
                            <Seccion icono={ICO.presentaciones} titulo="Presentaciones" />
                            <div className={s.caps}>
                                {variantes.map(v => {
                                    const [texto, clase] = !v.publica ? ['Escondida', s.tonoEscondida]
                                        : v.stock <= 0 ? ['Agotada', s.tonoRojo]
                                            : v.estado === 'pocas' ? [`Quedan ${Math.round(v.stock)}`, s.tonoAmbar]
                                                : [`${Math.round(v.stock)} und`, s.tonoTenue]
                                    return (
                                        <div key={v.id} className={s.cap} style={{ opacity: v.publica ? 1 : .4 }}>
                                            <span style={{ flex: 1, minWidth: 0 }}>
                                                <span className={s.capN}>{v.nombre}</span>
                                                <span className={clase} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginTop: 3 }}>
                                                    <i className={s.dt} />{texto}
                                                </span>
                                            </span>
                                            <span className={s.capP}>{plata(v.precio)}</span>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {item.tipo === 'combo' && (
                        <div className={s.up} style={{ ...d(310), marginTop: 38 }}>
                            <Seccion icono={ICO.trae} titulo="Qué trae" />
                            <div className={s.caps}>
                                {partes.map(p => {
                                    const r = buscar(p.productoId, p.varianteId)
                                    const base = r?.item
                                    return (
                                        <div key={`${p.productoId}-${p.varianteId}`} className={s.cap}>
                                            <span className={s.rt} style={{ width: 44, height: 44, borderRadius: 13, background: base ? fondoDe(base) : 'var(--c-s5)' }}>
                                                {base && <Arte item={base} ancho={24} tam="mini" />}
                                            </span>
                                            <span style={{ flex: 1, minWidth: 0 }}>
                                                <span className={s.n1}>{base?.nombre ?? 'Producto borrado'}</span>
                                                <span className={s.sm} style={{ display: 'block', marginTop: 1 }}>
                                                    {r?.variante ? `${r.variante.nombre} · ` : ''}{unidadesTexto(p.cantidad, 'unidad', 'unidades')}
                                                </span>
                                            </span>
                                            <span style={{ fontSize: 15, color: 'var(--c-t75)' }}>{plata(precioParte(p, buscar) * p.cantidad)}</span>
                                        </div>
                                    )
                                })}
                                <div className={s.cap} data-suave="true">
                                    <span style={{ flex: 1, fontSize: 15, color: 'var(--c-t60)' }}>Por separado</span>
                                    <span style={{ textAlign: 'right' }}>
                                        <span style={{ display: 'block', fontSize: 16, fontWeight: 600 }}>{plata(separado)}</span>
                                        <span className={separado > item.precio ? s.ahorro : s.tonoEscondida} style={{ display: 'block', fontSize: 12, marginTop: 2 }}>
                                            {separado > item.precio ? `Tu cliente ahorra ${plata(separado - item.precio)}` : 'No hay ahorro'}
                                        </span>
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className={s.up} style={{ ...d(360), marginTop: 38 }}>
                        <Seccion icono={ICO.tienda} titulo="En tu tienda" derecha={
                            <button className={s.tog} role="switch" aria-checked={item.publico} onClick={alCambiarTienda}
                                aria-label="Visible en tu tienda" style={{ marginLeft: 'auto' }}><i /></button>
                        } />
                        <div className={s.enTienda} style={{ opacity: item.publico ? 1 : .4 }}>
                            <div className={s.mini}>
                                <div className={s.miniA} style={{ background: item.imagen ? 'var(--c-crema-2)' : fondoMini(tono) }}>
                                    <Arte item={item} ancho={40} tam="mini" />
                                </div>
                                <div className={s.miniP}>{info.precioTexto}</div>
                                <div className={s.miniN}>{item.nombre}</div>
                            </div>
                            <div className={s.miniD}>{item.descripcion || 'Agrega una descripción en Editar'}</div>
                        </div>
                    </div>

        </>
    )
}
