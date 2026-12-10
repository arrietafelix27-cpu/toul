'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { explainError } from '@/lib/errors'
import { normalizar } from '@/lib/pos/clientes'
import { plata, tonoDe } from '@/lib/catalogo/formato'
import type { Item } from '@/lib/catalogo/datos'
import {
    cajaOcupada, cancelarPedido, carritoDe, faltantes, llevarACaja, usePedidos, type PedidoDB,
} from '@/lib/pedidos/datos'
import { useEmpuje, usePresion } from '@/lib/motion/hooks'
import { entrarCapa, salirCapa } from '@/lib/catalogo/atras'
import { IcoIzquierda } from '@/components/pos/ui/Iconos'
import { Arte, Figura, IcoWhatsapp, cx, fondoDe, fondoTono } from './Tarjeta'
import s from './catalogo.module.css'
import p from './pedidos.module.css'

/* ══════════════════════════════════════════════════════════════
   Pedidos (SPEC §4): Nuevos de los últimos 3 días y los anteriores.
   El detalle deja cancelar o convertir en venta: la caja abre con el
   carrito listo y la venta sale por el flujo normal.
   ══════════════════════════════════════════════════════════════ */

const supabase = createClient()
const ZONA = 'America/Bogota'
const hora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit' })
const dia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' })
const fecha = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short' })

function cuando(iso: string): string {
    const t = new Date(iso)
    const min = Math.max(1, Math.round((Date.now() - t.getTime()) / 60000))
    if (min < 60) return `Hace ${min} min`
    const hoy = dia.format(new Date()), ese = dia.format(t), ayer = dia.format(new Date(Date.now() - 86_400_000))
    if (ese === hoy) return `Hoy ${hora.format(t)}`
    if (ese === ayer) return `Ayer ${hora.format(t)}`
    return fecha.format(t).replace('.', '')
}
const iniciales = (nombre: string) => nombre.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
const ESTADO = { nuevo: 'Nuevo', vendido: 'Vendido', cancelado: 'Cancelado' } as const
const resumen = (o: PedidoDB) => {
    const n = o.lineas.reduce((t, l) => t + l.cantidad, 0)
    return `${n} ${n === 1 ? 'producto' : 'productos'} · ${o.entrega === 'envio' ? 'Envío' : 'Recoge'}`
}

type Pregunta =
    | { tipo: 'cancelar' }
    | { tipo: 'ocupada' }
    | { tipo: 'es'; id: string; nombre: string }

export function Pedidos({ storeId, abierto, alCerrar, items, alCambiar, avisar, atrasRef, recibir }: {
    storeId: string | null
    abierto: boolean
    alCerrar: () => void
    /** El catálogo: fotos de las líneas y el stock de hoy */
    items: Item[]
    /** Algo cambió (el aviso de Catálogo vuelve a contar) */
    alCambiar: () => void
    avisar: (texto: string, tono?: 'ok' | 'aviso') => void
    /** La pantalla de atrás (en celular se corre y se oscurece) */
    atrasRef?: RefObject<HTMLElement | null>
    /** Desde Mi tienda: el interruptor "Recibir pedidos" va arriba */
    recibir?: { on: boolean; cambiar: () => void }
}) {
    const router = useRouter()
    /* Entra por la derecha con el resorte de Editar y se vuelve con el borde.
       En PC es el panel de la derecha: la pantalla de atrás no se corre */
    const panelRef = useRef<HTMLDivElement>(null)
    const veloRef = useRef<HTMLDivElement>(null)
    const bordeRef = useRef<HTMLSpanElement>(null)
    const atras = useMemo<RefObject<HTMLElement | null>>(() => ({
        get current() { return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches ? null : atrasRef?.current ?? null },
    }), [atrasRef])
    const montada = useEmpuje(abierto, { capa: panelRef, atras, velo: veloRef, borde: bordeRef, alCerrar })
    const { data, error, mutate } = usePedidos(storeId, abierto)
    const [selId, setSelId] = useState<string | null>(null)
    const [guardarCliente, setGuardarCliente] = useState(false)
    const [preg, setPreg] = useState<Pregunta | null>(null)
    const [ocupado, setOcupado] = useState(false)
    const raizRef = useRef<HTMLDivElement>(null)
    usePresion(`.${p.raiz} button`)

    const lista = useMemo(() => data ?? [], [data])
    const nuevos = useMemo(() => lista.filter(o => o.estado === 'nuevo'), [lista])
    const anteriores = useMemo(() => lista.filter(o => o.estado !== 'nuevo'), [lista])
    // El detalle sigue visible mientras sale (se guarda el último)
    const [ultimo, setUltimo] = useState<PedidoDB | null>(null)
    const sel = lista.find(o => o.id === selId) ?? null
    if (sel && sel !== ultimo) setUltimo(sel)
    const o = sel ?? ultimo

    const porId = useMemo(() => new Map(items.map(i => [i.id, i])), [items])

    // El detalle del pedido también deja su "atrás"
    const abrir = useCallback((id: string) => {
        setSelId(id); setGuardarCliente(false); setPreg(null)
        entrarCapa('pedido', () => { setSelId(null); setPreg(null) })
    }, [])
    const volver = useCallback(() => { if (!salirCapa('pedido')) { setSelId(null); setPreg(null) } }, [])

    // Al cerrar Pedidos, la próxima vez abre en la lista
    useEffect(() => { if (!abierto) { setSelId(null); setPreg(null) } }, [abierto])

    // Esc: la pregunta, el detalle y después Pedidos
    useEffect(() => {
        if (!abierto) return
        const tecla = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            if (preg) setPreg(null)
            else if (selId) volver()
            else alCerrar()
        }
        window.addEventListener('keydown', tecla)
        return () => window.removeEventListener('keydown', tecla)
    }, [abierto, preg, selId, volver, alCerrar])

    /* ── Cancelar ── */
    const cancelar = useCallback(async () => {
        if (!o) return
        setOcupado(true)
        try {
            await cancelarPedido(o.id)
            await mutate()
            alCambiar()
            setPreg(null)
            avisar('Pedido cancelado')
        } catch (err) {
            avisar(explainError(err, 'No se pudo cancelar.'), 'aviso')
        } finally { setOcupado(false) }
    }, [o, mutate, alCambiar, avisar])

    /* ── Convertir en venta ── */
    const irACaja = useCallback((clienteId: string | null) => {
        if (!o) return
        const carrito = carritoDe(o)
        if (!carrito) { avisar('Este pedido tiene un producto que ya no existe', 'aviso'); return }
        llevarACaja(o, carrito, clienteId)
        router.push('/caja')
    }, [o, router, avisar])

    const crearCliente = useCallback(async (nombre: string): Promise<string | null> => {
        const res = await fetch('/api/customers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nombre }) })
        const json = await res.json().catch(() => ({}))
        if (res.ok && json?.customer?.id) return json.customer.id as string
        throw new Error(json?.error || 'No se pudo guardar el cliente.')
    }, [])

    const convertir = useCallback(async (yaPregunto = false) => {
        if (!o || ocupado) return
        const falta = faltantes(o, items)
        if (falta.length) { avisar(`No alcanza: ${falta.slice(0, 2).join(', ')}${falta.length > 2 ? '…' : ''}`, 'aviso'); return }
        if (!yaPregunto && cajaOcupada()) { setPreg({ tipo: 'ocupada' }); return }
        if (!guardarCliente) { irACaja(null); return }
        setOcupado(true)
        try {
            // ¿Ya hay un cliente con ese nombre? Solo se une si el vendedor dice que sí
            const { data: clientes, error: e } = await supabase.from('customers').select('id, name')
                .eq('store_id', storeId!).eq('is_active', true)
            if (e) throw e
            const clave = normalizar(o.cliente)
            const mismo = (clientes ?? []).find(c => normalizar(c.name) === clave)
            if (mismo) { setPreg({ tipo: 'es', id: mismo.id, nombre: mismo.name }); return }
            irACaja(await crearCliente(o.cliente.trim()))
        } catch (err) {
            avisar(explainError(err, 'No se pudo guardar el cliente.'), 'aviso')
        } finally { setOcupado(false) }
    }, [o, ocupado, items, guardarCliente, storeId, irACaja, crearCliente, avisar])

    const miniatura = (productoId: string | null, comboId: string | null, nombre: string, ancho: number) => {
        const it = porId.get(comboId ?? productoId ?? '')
        return it
            ? <span className={s.rt} style={{ background: fondoDe(it), width: '100%', height: '100%', borderRadius: 'inherit' }}><Arte item={it} ancho={ancho} tam="mini" /></span>
            : <span className={s.rt} style={{ background: fondoTono(tonoDe(nombre)), width: '100%', height: '100%', borderRadius: 'inherit' }}><Figura forma={comboId ? 'caja' : 'frasco'} tono={tonoDe(nombre)} ancho={ancho} /></span>
    }

    const tarjeta = (od: PedidoDB) => {
        const viejo = od.estado !== 'nuevo'
        return (
            <button key={od.id} className={p.oc} data-viejo={viejo} onClick={() => abrir(od.id)}>
                <span className={p.ocArriba}>
                    {!viejo && <i className={p.dt} />}
                    <span className={p.ocNombre}>{od.cliente}</span>
                    {viejo ? <span className={p.spill} data-estado={od.estado}>{ESTADO[od.estado]}</span> : <span className={p.lb}>{cuando(od.creado)}</span>}
                </span>
                <span className={p.ocAbajo}>
                    {!viejo && (
                        <span className={p.pila}>
                            {od.lineas.slice(0, 3).map(l => <span key={l.id} className={p.stk}>{miniatura(l.productoId, l.comboId, l.nombre, 13)}</span>)}
                        </span>
                    )}
                    <span className={p.ocSub}>{viejo ? `${cuando(od.creado)} · ` : ''}{resumen(od)}</span>
                    <span className={p.ocTotal}>{plata(od.total)}</span>
                </span>
            </button>
        )
    }

    return (
        <div ref={raizRef} className={cx(s.cat, p.raiz)} data-on={abierto} data-vivo={montada} aria-hidden={!abierto} inert={!abierto}>
            <div className={p.velo} onClick={alCerrar} />
            <div ref={veloRef} className={p.veloEmpuje} aria-hidden="true" />
            <div ref={panelRef} className={p.panel} role="dialog" aria-modal="true" aria-label="Pedidos">
                <span ref={bordeRef} className={s.borde} aria-hidden="true" />
                {/* Lista */}
                <section className={cx(p.vista, p.lista)} data-atras={!!selId} inert={!!selId}>
                    <div className={p.cabeza}>
                        <button className={cx(s.circ, s.pr)} onClick={alCerrar} aria-label="Volver"><IcoIzquierda /></button>
                        <h2 className={p.titulo}>Pedidos</h2>
                    </div>
                    <div className={p.scroll}>
                        {recibir && (
                            <div className={cx(p.crd, p.recibir)} data-on={recibir.on}>
                                <span className={p.recibirIco}><IcoWhatsapp size={22} /></span>
                                <span style={{ flex: 1, minWidth: 0 }}>
                                    <span className={p.guardarTexto} style={{ display: 'block' }}>Recibir pedidos</span>
                                    <span className={s.sm} style={{ display: 'block' }}>{recibir.on ? 'Tus clientes pueden pedir desde la tienda' : 'Tu tienda solo muestra los productos'}</span>
                                </span>
                                <button className={s.tog} role="switch" aria-checked={recibir.on} aria-label="Recibir pedidos" onClick={recibir.cambiar}><i /></button>
                            </div>
                        )}
                        {!data && error ? (
                            <div className={p.vacio}>No se pudieron traer los pedidos.<br /><button className={cx(s.btn2, s.pr)} style={{ height: 44, padding: '0 18px', margin: '16px auto 0' }} onClick={() => mutate()}>Reintentar</button></div>
                        ) : !data ? (
                            <div className={p.tarjetas}>{[0, 1].map(i => <div key={i} className="skeleton" style={{ height: 112, borderRadius: 24 }} />)}</div>
                        ) : !lista.length ? (
                            <div className={p.vacio}>Todavía no tienes pedidos</div>
                        ) : (
                            <>
                                {nuevos.length > 0 && (
                                    <>
                                        <div className={p.grupo}><span className={p.h3}>Nuevos</span><span className={p.lb}>{nuevos.length}</span></div>
                                        <div className={p.tarjetas}>{nuevos.map(tarjeta)}</div>
                                    </>
                                )}
                                {anteriores.length > 0 && (
                                    <>
                                        <div className={p.grupo} style={{ marginTop: nuevos.length ? 28 : 0 }}><span className={p.h3}>Anteriores</span></div>
                                        <div className={p.tarjetas}>{anteriores.map(tarjeta)}</div>
                                    </>
                                )}
                            </>
                        )}
                    </div>
                </section>

                {/* Detalle */}
                <section className={cx(p.vista, p.detalle)} data-on={!!selId} inert={!selId} aria-label={o ? `Pedido #${o.codigo}` : undefined}>
                    {o && (
                        <>
                            <div className={p.cabeza}>
                                <button className={cx(s.circ, s.pr)} onClick={volver} aria-label="Volver a pedidos"><IcoIzquierda /></button>
                                <h2 className={p.tituloDet}>Pedido #{o.codigo}</h2>
                                <span className={p.spill} data-estado={o.estado}>{ESTADO[o.estado]}</span>
                            </div>
                            <div className={cx(p.scroll, o.estado === 'nuevo' && p.scrollDet)}>
                                <div className={p.quien}>
                                    <span className={p.av}>{iniciales(o.cliente)}</span>
                                    <span style={{ flex: 1, minWidth: 0 }}>
                                        <span className={p.nombre}>{o.cliente}</span>
                                        <span className={p.cuando}>{cuando(o.creado)}</span>
                                    </span>
                                </div>
                                <div className={cx(p.crd, p.datos)}>
                                    <div className={p.dato}>
                                        <IcoEntrega envio={o.entrega === 'envio'} />
                                        <span>
                                            <span className={p.datoFuerte}>{o.entrega === 'envio' ? 'Envío a domicilio' : 'Recoge en la tienda'}</span>
                                            {o.entrega === 'envio' && o.direccion && <span className={s.sm} style={{ display: 'block' }}>{o.direccion}</span>}
                                        </span>
                                    </div>
                                    {o.nota && (
                                        <div className={p.dato}><IcoNota /><span className={p.datoNota}>“{o.nota}”</span></div>
                                    )}
                                    <div className={p.dato}>
                                        <span className={p.icono}><IcoWhatsapp size={18} /></span>
                                        <span className={p.datoWa}>Te escribió por WhatsApp con el código <b>#{o.codigo}</b></span>
                                    </div>
                                </div>

                                <div className={p.h3} style={{ marginTop: 26 }}>Lo que pidió</div>
                                <div className={p.lineas}>
                                    {o.lineas.map(l => (
                                        <div key={l.id} className={p.linea}>
                                            <span style={{ width: 50, height: 50, borderRadius: 16, overflow: 'hidden', flexShrink: 0, display: 'flex' }}>{miniatura(l.productoId, l.comboId, l.nombre, 26)}</span>
                                            <span style={{ flex: 1, minWidth: 0 }}>
                                                <span className={s.n1}>{l.nombre}</span>
                                                <span className={s.sm} style={{ display: 'block' }}>{l.presentacion ? `${l.presentacion} · ` : ''}{l.cantidad} × {plata(l.precio)}</span>
                                            </span>
                                            <span className={p.lineaPrecio}>{plata(l.subtotal)}</span>
                                        </div>
                                    ))}
                                </div>
                                <div className={p.total}><span className={p.totalTexto}>Total</span><span className={p.totalCifra}>{plata(o.total)}</span></div>

                                {o.estado === 'nuevo' && (
                                    <div className={cx(p.crd, p.guardar)}>
                                        <span className={p.guardarTexto}>Guardar como cliente</span>
                                        <button className={s.tog} role="switch" aria-checked={guardarCliente} aria-label="Guardar como cliente" onClick={() => setGuardarCliente(v => !v)}><i /></button>
                                    </div>
                                )}
                            </div>
                            {o.estado === 'nuevo' && (
                                <div className={p.barra}>
                                    <button className={cx(s.btn2, s.pr)} onClick={() => setPreg({ tipo: 'cancelar' })} disabled={ocupado}>Cancelar</button>
                                    <button className={s.go} onClick={() => void convertir()} disabled={ocupado}>{ocupado ? 'Preparando…' : 'Convertir en venta'}</button>
                                </div>
                            )}
                        </>
                    )}

                    {o && preg && (
                        <div className={p.preg} onClick={() => setPreg(null)}>
                            <div className={p.pregCaja} onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true">
                                {preg.tipo === 'cancelar' && (
                                    <>
                                        <div className={p.pregTitulo}>¿Cancelar el pedido de {o.cliente.split(' ')[0]}?</div>
                                        <div className={p.pregBotones}>
                                            <button className={cx(s.btn2, s.pr)} onClick={() => setPreg(null)}>Volver</button>
                                            <button className={cx(s.btn2, s.pr, p.rojo)} onClick={() => void cancelar()} disabled={ocupado}>Cancelar pedido</button>
                                        </div>
                                    </>
                                )}
                                {preg.tipo === 'ocupada' && (
                                    <>
                                        <div className={p.pregTitulo}>Tienes una venta empezada</div>
                                        <div className={p.pregTexto}>Si sigues, la caja abre solo con este pedido.</div>
                                        <div className={p.pregBotones}>
                                            <button className={cx(s.btn2, s.pr)} onClick={() => setPreg(null)}>Volver</button>
                                            <button className={cx(s.go, s.pr)} style={{ height: 56 }} onClick={() => { setPreg(null); void convertir(true) }}>Seguir</button>
                                        </div>
                                    </>
                                )}
                                {preg.tipo === 'es' && (
                                    <>
                                        <div className={p.pregTitulo}>¿Es {preg.nombre}?</div>
                                        <div className={p.pregTexto}>Ya tienes un cliente con ese nombre.</div>
                                        <div className={p.pregBotones}>
                                            <button className={cx(s.btn2, s.pr)} onClick={() => { setPreg(null); irACaja(null) }}>No, es otra persona</button>
                                            <button className={cx(s.go, s.pr)} style={{ height: 56 }} onClick={() => { const id = preg.id; setPreg(null); irACaja(id) }}>Sí, es {preg.nombre.split(' ')[0]}</button>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </section>
            </div>
        </div>
    )
}

const IcoEntrega = ({ envio }: { envio: boolean }) => envio ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" />
    </svg>
) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 10 5.5 4h13L20 10M4 10h16v10H4zM9 20v-5h6v5" />
    </svg>
)
const IcoNota = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
)
