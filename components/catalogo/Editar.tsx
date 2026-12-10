'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import s from './catalogo.module.css'
import { IcoCheck, IcoIzquierda, IcoLupa, IcoMas, IcoMenos } from '@/components/pos/ui/Iconos'
import { explainError } from '@/lib/errors'
import { MAX_FOTOS, subirFoto, type Categoria, type Edicion, type Item, type ItemCombo } from '@/lib/catalogo/datos'
import { campoPlata, digitos, plata, porSeparado, type Busqueda } from '@/lib/catalogo/formato'
import { costoDeProducto } from '@/lib/inventory/calculos'
import { Arte, IcoOjo, IcoOjoTachado, cx, fondoDe } from './Tarjeta'
import { FotosEditor, hacerPrincipal, type FotoEd } from './Fotos'

/* ══════════════════════════════════════════════════════════════
   Editar: entra por la derecha encima del detalle (el resorte y el
   gesto de volver viven en CatalogoCelular). "Guardar cambios" está
   gris hasta que algo cambia; al tocarlo el cambio se ve de una.
   ══════════════════════════════════════════════════════════════ */

export type Avisar = (texto: string, tono?: 'ok' | 'aviso') => void

/** La nota del precio del combo (igual en crear y editar) */
export function notaCombo(partes: ItemCombo[], precio: number, buscar: Busqueda): { texto: string; tono: 'tenue' | 'neutro' | 'ambar' | 'verde' } {
    const separado = porSeparado(partes, buscar)
    if (partes.length < 2) return { texto: 'Agrega al menos 2 productos', tono: 'tenue' }
    if (!precio) return { texto: `Por separado cuesta ${plata(separado)}`, tono: 'neutro' }
    if (precio > separado) return { texto: `Ojo: sale ${plata(precio - separado)} más caro que por separado`, tono: 'ambar' }
    return { texto: `Tu cliente ahorra ${plata(separado - precio)}`, tono: 'verde' }
}

/** Filas para elegir lo que trae un combo (con buscador) */
export function FilasElegir({ items, partes, busqueda, alCambiar }: {
    items: Item[]
    partes: ItemCombo[]
    busqueda: string
    alCambiar: (partes: ItemCombo[]) => void
}) {
    const q = busqueda.trim().toLowerCase()
    const filas: { item: Item; varianteId: string | null; nombreVar: string | null; precio: number; stock: number }[] = []
    for (const it of items) {
        if (it.tipo === 'combo' || !it.activo) continue
        const opciones = it.variantes?.length
            ? it.variantes.map(v => ({ varianteId: v.id as string | null, nombreVar: v.nombre as string | null, precio: v.precio, stock: v.stock }))
            : [{ varianteId: null, nombreVar: null, precio: it.precio, stock: it.stock }]
        for (const o of opciones) {
            const etiqueta = it.nombre + (o.nombreVar ? ` ${o.nombreVar}` : '')
            if (q && !etiqueta.toLowerCase().includes(q)) continue
            filas.push({ item: it, ...o })
        }
    }
    const igual = (p: ItemCombo, it: Item, v: string | null) => p.productoId === it.id && (p.varianteId ?? null) === v
    return (
        <>
            {filas.map(f => {
                const actual = partes.find(p => igual(p, f.item, f.varianteId))
                const cambiar = (cantidad: number) => alCambiar(
                    cantidad <= 0 ? partes.filter(p => p !== actual)
                        : actual ? partes.map(p => (p === actual ? { ...p, cantidad } : p))
                            : [...partes, { productoId: f.item.id, varianteId: f.varianteId, cantidad }],
                )
                return (
                    <div key={`${f.item.id}-${f.varianteId}`} className={s.prow2}>
                        <span className={s.rt} style={{ background: fondoDe(f.item) }}><Arte item={f.item} ancho={26} tam="mini" /></span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                            <span className={s.n1}>{f.item.nombre}</span>
                            <span className={s.sm} style={{ display: 'block' }}>
                                {f.nombreVar ? `${f.nombreVar} · ` : ''}{plata(f.precio)}{f.stock <= 0 ? ' · Agotado' : ''}
                            </span>
                        </span>
                        {actual ? (
                            <span className={s.step}>
                                <button className={s.sb} onClick={() => cambiar(actual.cantidad - 1)} aria-label="Quitar uno"><IcoMenos size={14} grosor={2.8} /></button>
                                <span key={actual.cantidad} className={s.q}>{actual.cantidad}</span>
                                <button className={s.sb} onClick={() => cambiar(actual.cantidad + 1)} aria-label="Agregar uno"><IcoMas size={14} grosor={2.8} /></button>
                            </span>
                        ) : (
                            <button className={s.addb} onClick={() => cambiar(1)} aria-label={`Agregar ${f.item.nombre}${f.nombreVar ? ` ${f.nombreVar}` : ''}`}><IcoMas /></button>
                        )}
                    </div>
                )
            })}
        </>
    )
}

export function Editar({ item, abierto, vivo, veces, capaRef, categorias, items, buscar, storeId, alCerrar, alGuardar, alEsconder, avisar }: {
    item: Item | null
    abierto: boolean
    /** Montado (abierto o terminando de salir) */
    vivo: boolean
    /** Cada vez que se abre, el formulario arranca de cero */
    veces: number
    capaRef: RefObject<HTMLElement | null>
    categorias: Categoria[]
    items: Item[]
    buscar: Busqueda
    storeId: string
    alCerrar: () => void
    alGuardar: (item: Item, ed: Edicion) => void
    alEsconder: () => Promise<void>
    avisar: Avisar
}) {
    return (
        <section ref={capaRef} className={cx(s.cat, s.edl)} data-on={abierto} data-vivo={vivo} aria-hidden={!abierto} inert={!abierto} aria-label="Editar producto">
            {item && vivo && <Formulario key={veces} item={item} categorias={categorias} items={items} buscar={buscar} storeId={storeId}
                alCerrar={alCerrar} alGuardar={alGuardar} alEsconder={alEsconder} avisar={avisar} />}
            <div className={s.borde} aria-hidden="true" />
        </section>
    )
}

export function Formulario({ item, categorias, items, buscar, storeId, alCerrar, alGuardar, alEsconder, avisar }: {
    item: Item
    categorias: Categoria[]
    items: Item[]
    buscar: Busqueda
    storeId: string
    alCerrar: () => void
    alGuardar: (item: Item, ed: Edicion) => void
    alEsconder: () => Promise<void>
    avisar: Avisar
}) {
    const [ed, setEd] = useState<Edicion>(() => ({
        nombre: item.nombre,
        precio: item.precio,
        categoriaId: item.categoriaId,
        descripcion: item.descripcion,
        referencia: item.referencia,
        fotos: item.fotos.map(f => ({ ...f })),
        variantes: item.variantes ? item.variantes.map(v => ({ id: v.id, nombre: v.nombre, precio: v.precio, publica: v.publica })) : null,
        partes: item.combo ? item.combo.map(p => ({ ...p })) : null,
    }))
    const [sucio, setSucio] = useState(false)
    const [elegir, setElegir] = useState(false)
    const [pq, setPq] = useState('')
    const [preguntar, setPreguntar] = useState<'si' | 'saliendo' | null>(null)
    const [ocupado, setOcupado] = useState(false)
    const [hecho, setHecho] = useState(false)
    // Mientras sube, se ve la foto elegida (no se espera al servidor) y se sigue viendo la local después
    const [subiendo, setSubiendo] = useState<{ posicion: number | null; vista: string } | null>(null)
    const [vistas, setVistas] = useState<Record<string, string>>({})
    const vistasRef = useRef(vistas)
    useEffect(() => { vistasRef.current = vistas })
    const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    useEffect(() => () => { clearTimeout(reloj.current); Object.values(vistasRef.current).forEach(v => URL.revokeObjectURL(v)) }, [])

    const cambiar = (o: Partial<Edicion>) => { setEd(e => ({ ...e, ...o })); setSucio(true) }
    const cambiarVariante = (i: number, o: Partial<NonNullable<Edicion['variantes']>[number]>) =>
        cambiar({ variantes: (ed.variantes ?? []).map((v, j) => (j === i ? { ...v, ...o } : v)) })

    const nota = ed.partes ? notaCombo(ed.partes, ed.precio, buscar) : null
    // El mismo "Te cuesta" del detalle de Inventario (con presentaciones, el promedio de lo guardado)
    const costoTexto = plata(costoDeProducto(item.variantes ?? [], item.cpp))
    // Precio por debajo del costo: no se bloquea, la fila del costo lo dice en rojo
    const costoSimple = Math.round(item.cpp || item.costo || 0)
    const pierdeSimple = item.tipo === 'simple' && ed.precio > 0 && costoSimple > ed.precio ? costoSimple - ed.precio : 0
    const pierdeVariante = (ed.variantes ?? []).reduce<{ nombre: string; pierde: number } | null>((peor, v) => {
        const c = Math.round(item.variantes?.find(x => x.id === v.id)?.costo ?? 0)
        const pierde = v.precio > 0 && c > v.precio ? c - v.precio : 0
        return pierde > (peor?.pierde ?? 0) ? { nombre: v.nombre, pierde } : peor
    }, null)
    const fotosEd = useMemo<FotoEd[]>(() => {
        const lista: FotoEd[] = ed.fotos.map(f => ({ clave: f.url, foto: f, vista: vistas[f.url] ?? null }))
        if (!subiendo) return lista
        if (subiendo.posicion === null) return [...lista, { clave: 'subiendo', foto: null, vista: subiendo.vista }]
        return lista.map((f, i) => (i === subiendo.posicion ? { ...f, vista: subiendo.vista } : f))
    }, [ed.fotos, vistas, subiendo])

    const puedeGuardar = sucio && !ocupado && ed.nombre.trim().length > 0
        && (item.tipo !== 'combo' || ((ed.partes?.length ?? 0) >= 2 && ed.precio > 0))

    const subir = useCallback(async (file: File, posicion: number | null) => {
        const vista = URL.createObjectURL(file)
        setSubiendo({ posicion, vista })
        setOcupado(true)
        try {
            const foto = await subirFoto(storeId, file)
            setVistas(v => ({ ...v, [foto.url]: vista }))
            setEd(e => ({ ...e, fotos: posicion === null ? [...e.fotos, foto].slice(0, MAX_FOTOS) : e.fotos.map((f, i) => (i === posicion ? foto : f)) }))
            setSucio(true)
        } catch (err) {
            URL.revokeObjectURL(vista)
            avisar(explainError(err, 'No se pudo subir la foto.'), 'aviso')
        } finally { setSubiendo(null); setOcupado(false) }
    }, [storeId, avisar])
    const principalFoto = useCallback((i: number) => { setEd(e => ({ ...e, fotos: hacerPrincipal(e.fotos, i) })); setSucio(true) }, [])
    const quitarFoto = useCallback((i: number) => { setEd(e => ({ ...e, fotos: e.fotos.filter((_, j) => j !== i) })); setSucio(true) }, [])

    /* El botón confirma con un check y la pantalla vuelve al detalle con el
       cambio puesto; el servidor guarda detrás y, si falla, se deshace con aviso */
    function guardar() {
        if (!puedeGuardar || hecho) return
        setHecho(true)
        reloj.current = setTimeout(() => alGuardar(item, ed), 220)
    }

    const cerrarPregunta = () => {
        setPreguntar('saliendo')
        clearTimeout(reloj.current)
        reloj.current = setTimeout(() => setPreguntar(null), 160)
    }

    async function esconder() {
        setOcupado(true)
        try {
            await alEsconder()
            setPreguntar(null)
        } finally { setOcupado(false) }
    }

    return (
        <>
            <div className={s.edCabeza}>
                <button className={cx(s.circ, s.pr)} onClick={alCerrar} aria-label="Salir sin guardar"><IcoIzquierda /></button>
                <span style={{ flex: 1, fontSize: 22, fontWeight: 700 }}>Editar</span>
                <button className={cx(s.hideb, s.pr)} onClick={() => setPreguntar('si')}><IcoOjoTachado size={16} />Esconder</button>
            </div>

            <div className={cx(s.sc, s.edScroll)}>
                <FotosEditor fotos={fotosEd} ocupado={ocupado} alElegir={subir} alPrincipal={principalFoto} alQuitar={quitarFoto} />

                <div className={s.grp} style={{ marginTop: 12 }}>
                    <div className={s.gr}>
                        <input className={s.gin} aria-label="Nombre" placeholder="Nombre" value={ed.nombre} onChange={e => cambiar({ nombre: e.target.value })} />
                    </div>
                    <div className={s.gr}>
                        <input className={cx(s.gin, s.ginSuave)} aria-label="Referencia" placeholder="Referencia (opcional)" value={ed.referencia}
                            onChange={e => cambiar({ referencia: e.target.value })} />
                    </div>
                </div>

                <div className={s.sec}>Categoría</div>
                <div className={cx(s.sc, s.chips)} style={{ margin: '0 -20px', padding: '0 20px' }}>
                    {categorias.map(c => (
                        <button key={c.id} className={s.chip} data-on={ed.categoriaId === c.id}
                            onClick={() => cambiar({ categoriaId: ed.categoriaId === c.id ? null : c.id })}>{c.nombre}</button>
                    ))}
                </div>

                {item.tipo === 'simple' && (
                    <>
                        <div className={s.sec}>Precio</div>
                        <div className={s.grp}>
                            <div className={s.gr}>
                                <span className={s.fl}>Lo vendes a</span>
                                <span className={s.fi}>
                                    <input aria-label="Precio" inputMode="numeric" placeholder="$0" value={campoPlata(ed.precio)} onChange={e => cambiar({ precio: digitos(e.target.value) })} />
                                </span>
                            </div>
                            <div className={s.gr}>
                                <span className={cx(s.fl, pierdeSimple > 0 && s.tonoRojo)}>{pierdeSimple > 0 ? `Pierdes ${plata(pierdeSimple)} por cada uno` : 'Costo promedio'}</span>
                                <span className={cx(s.fi, s.fiTenue)}>{costoTexto}</span>
                            </div>
                        </div>
                    </>
                )}

                {item.tipo === 'variantes' && (
                    <>
                        <div className={s.sec}>Presentaciones</div>
                        <div className={s.caps} style={{ marginTop: 0 }}>
                            {(ed.variantes ?? []).map((v, i) => (
                                <div key={v.id ?? `nueva-${i}`} className={s.cap} style={{ opacity: v.publica ? 1 : .45, padding: '8px 6px 8px 16px' }}>
                                    <input className={s.gin} aria-label="Nombre de la presentación" placeholder="Ej: 30 ml" value={v.nombre} style={{ fontSize: 16 }}
                                        onChange={e => cambiarVariante(i, { nombre: e.target.value })} />
                                    <span className={s.fi}>
                                        <input aria-label={`Precio de ${v.nombre}`} inputMode="numeric" placeholder="$0" value={campoPlata(v.precio)} style={{ width: 104, fontSize: 17 }}
                                            onChange={e => cambiarVariante(i, { precio: digitos(e.target.value) })} />
                                    </span>
                                    <button className={s.eyeb} data-escondida={!v.publica} onClick={() => cambiarVariante(i, { publica: !v.publica })}
                                        aria-label={v.publica ? `Esconder ${v.nombre}` : `Mostrar ${v.nombre}`}>
                                        <span key={v.publica ? 'si' : 'no'} className={s.icoPop}>{v.publica ? <IcoOjo /> : <IcoOjoTachado size={20} />}</span>
                                    </button>
                                </div>
                            ))}
                        </div>
                        <button className={cx(s.addl, s.pr)} style={{ marginLeft: 4 }}
                            onClick={() => cambiar({ variantes: [...(ed.variantes ?? []), { id: null, nombre: '', precio: 0, publica: true }] })}>
                            + Agregar presentación
                        </button>
                        <div className={s.grp} style={{ marginTop: 14 }}>
                            <div className={s.gr}>
                                <span className={cx(s.fl, pierdeVariante && s.tonoRojo)}>{pierdeVariante ? `Pierdes ${plata(pierdeVariante.pierde)} por cada uno en ${pierdeVariante.nombre}` : 'Costo promedio'}</span>
                                <span className={cx(s.fi, s.fiTenue)}>{costoTexto}</span>
                            </div>
                        </div>
                    </>
                )}

                {item.tipo === 'combo' && (
                    <>
                        <div className={s.sec}>Qué trae</div>
                        <div className={s.caps} style={{ marginTop: 0 }}>
                            {(ed.partes ?? []).map((p, i) => {
                                const r = buscar(p.productoId, p.varianteId)
                                const mover = (cantidad: number) => cambiar({
                                    partes: cantidad <= 0 ? (ed.partes ?? []).filter((_, j) => j !== i)
                                        : (ed.partes ?? []).map((x, j) => (j === i ? { ...x, cantidad } : x)),
                                })
                                return (
                                    <div key={`${p.productoId}-${p.varianteId}`} className={s.cap} style={{ padding: '10px 10px 10px 12px' }}>
                                        <span className={s.rt} style={{ background: r ? fondoDe(r.item) : 'var(--c-s5)' }}>{r && <Arte item={r.item} ancho={26} tam="mini" />}</span>
                                        <span style={{ flex: 1, minWidth: 0 }}>
                                            <span className={s.n1}>{r?.item.nombre ?? 'Producto borrado'}</span>
                                            <span className={s.sm} style={{ display: 'block' }}>
                                                {r?.variante ? `${r.variante.nombre} · ` : ''}{plata(r ? (r.variante ? r.variante.precio : r.item.precio) : 0)}
                                            </span>
                                        </span>
                                        <span className={s.step}>
                                            <button className={s.sb} onClick={() => mover(p.cantidad - 1)} aria-label="Quitar uno"><IcoMenos size={14} grosor={2.8} /></button>
                                            <span key={p.cantidad} className={s.q}>{p.cantidad}</span>
                                            <button className={s.sb} onClick={() => mover(p.cantidad + 1)} aria-label="Agregar uno"><IcoMas size={14} grosor={2.8} /></button>
                                        </span>
                                    </div>
                                )
                            })}
                        </div>
                        <button className={cx(s.addl, s.pr)} style={{ marginLeft: 4 }} onClick={() => { setElegir(v => !v); setPq('') }}>{elegir ? 'Listo' : '+ Agregar producto'}</button>
                        {elegir && (
                            <div className={s.pop}>
                                <label className={s.field} style={{ minHeight: 48, borderRadius: 16 }}>
                                    <span style={{ color: 'var(--c-t45)', display: 'flex' }}><IcoLupa size={17} /></span>
                                    <input aria-label="Buscar producto" placeholder="Buscar producto" value={pq} onChange={e => setPq(e.target.value)} />
                                </label>
                                <div style={{ marginTop: 6 }}>
                                    <FilasElegir items={items} partes={ed.partes ?? []} busqueda={pq} alCambiar={partes => cambiar({ partes })} />
                                </div>
                            </div>
                        )}
                        <div className={s.grp} style={{ marginTop: 14 }}>
                            <div className={s.gr}>
                                <span className={s.fl}>Precio del combo</span>
                                <span className={s.fi}>
                                    <input aria-label="Precio del combo" inputMode="numeric" placeholder="$0" value={campoPlata(ed.precio)} onChange={e => cambiar({ precio: digitos(e.target.value) })} />
                                </span>
                            </div>
                            {nota && <div className={cx(s.grNota, s.notaTexto)} data-tono={nota.tono}>{nota.texto}</div>}
                        </div>
                    </>
                )}

                <div className={s.sec}>Descripción</div>
                <div className={s.grp}>
                    <textarea className={s.grTexto} aria-label="Descripción" rows={3} placeholder="Cuéntale a tu cliente cómo es" value={ed.descripcion}
                        onChange={e => cambiar({ descripcion: e.target.value })} />
                </div>
            </div>

            <div className={s.savebar}>
                <button key={sucio ? 'si' : 'no'} className={cx(s.go, sucio && s.pop)} disabled={!puedeGuardar && !hecho} onClick={guardar}>
                    {hecho ? <span><IcoCheck size={22} grosor={3} /></span> : 'Guardar cambios'}
                </button>
            </div>

            {preguntar && (
                <div className={s.ask} data-sale={preguntar === 'saliendo'} onClick={() => !ocupado && cerrarPregunta()}>
                    <div onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`¿Esconder ${item.nombre}?`}>
                        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: -.4 }}>¿Esconder {item.nombre}?</div>
                        <div style={{ fontSize: 15, lineHeight: 1.5, color: 'var(--c-t60)', marginTop: 8 }}>
                            Sale de Catálogo, POS e Inventario. Sus ventas siguen contando y lo puedes volver a mostrar cuando quieras.
                        </div>
                        <div className={s.dosCol} style={{ marginTop: 20 }}>
                            <button className={s.btn2} onClick={cerrarPregunta} disabled={ocupado}>Cancelar</button>
                            <button className={cx(s.btn2, s.btnRojo)} onClick={esconder} disabled={ocupado}>Esconder</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
}
