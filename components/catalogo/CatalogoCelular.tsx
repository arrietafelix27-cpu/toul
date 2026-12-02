'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import s from './catalogo.module.css'
import { IcoAlerta, IcoCheck, IcoDerecha, IcoLupa, IcoMas, IcoOrdenar } from '@/components/pos/ui/Iconos'
import { SinInternet } from '@/components/ui/SinInternet'
import { explainError } from '@/lib/errors'
import { cambiarActivo, cambiarEnTienda, useCatalogo, type DatosCatalogo, type Item, type Variante } from '@/lib/catalogo/datos'
import { ORDENES, infoTarjeta, tonoDe, formaDe, type Busqueda } from '@/lib/catalogo/formato'
import { Arte, Figura, IcoWhatsapp, Tarjeta, cx, fondoHero } from './Tarjeta'
import { Detalle } from './Detalle'
import { Editar } from './Editar'
import { Crear } from './Crear'

/* ══════════════════════════════════════════════════════════════
   Catálogo · celular (prototipos/catalogo-celular.html)
   Base (cuadrícula) → detalle con morph de ida y vuelta → editar
   por la derecha. Crear es una hoja de 4 pasos.
   ══════════════════════════════════════════════════════════════ */

type Morph = { item: Item; x: number; y: number; w: number; h: number; r: number; s: number; hacia?: { x: number; y: number; w: number; h: number } }
type Aviso = { id: number; texto: string; tono: 'ok' | 'aviso' } | null

const TODOS = 'todos', COMBOS = 'combos', ESCONDIDOS = 'escondidos'
const DURA_MORPH = 620

function haceCuanto(iso: string) {
    const min = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
    if (min < 60) return `hace ${min} min`
    const h = Math.round(min / 60)
    if (h < 24) return `hace ${h} h`
    const d = Math.round(h / 24)
    return d === 1 ? 'ayer' : `hace ${d} días`
}

const iniciales = (nombre: string) => nombre.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()

export function CatalogoCelular({ storeId, activo }: { storeId: string | null; activo: boolean }) {
    const { data, error, mutate } = useCatalogo(storeId, activo)

    if (error && !data) return <div className={cx(s.cat, s.base)}><div style={{ paddingTop: 80 }}><SinInternet onRetry={() => mutate()} que="tu catálogo" /></div></div>
    if (!data || !storeId) return <Esqueleto />
    return <Pantalla datos={data} storeId={storeId} recargar={mutate} />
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

function Pantalla({ datos, storeId, recargar }: {
    datos: DatosCatalogo
    storeId: string
    recargar: () => Promise<unknown>
}) {
    const { tienda, items, ventas } = datos

    const [cat, setCat] = useState(TODOS)
    const [q, setQ] = useState('')
    const [orden, setOrden] = useState(0)
    const [sel, setSel] = useState<string | null>(null)
    const [ultimo, setUltimo] = useState<string | null>(null)
    const [fantasma, setFantasma] = useState<string | null>(null)
    const [morph, setMorph] = useState<Morph | null>(null)
    const [editando, setEditando] = useState(false)
    const [vecesEditar, setVecesEditar] = useState(0)
    const [creando, setCreando] = useState(false)
    const [vecesCrear, setVecesCrear] = useState(0)
    const [nuevo, setNuevo] = useState<string | null>(null)
    const [aviso, setAviso] = useState<Aviso>(null)
    const heroRef = useRef<HTMLDivElement>(null)
    const detScrollRef = useRef<HTMLDivElement>(null)
    const relojes = useRef<ReturnType<typeof setTimeout>[]>([])
    const relojAviso = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    useEffect(() => () => { relojes.current.forEach(clearTimeout); clearTimeout(relojAviso.current) }, [])
    const luego = (fn: () => void, ms: number) => { relojes.current.push(setTimeout(fn, ms)) }

    const avisar = useCallback((texto: string, tono: 'ok' | 'aviso' = 'ok') => {
        setAviso({ id: Date.now(), texto, tono })
        clearTimeout(relojAviso.current)
        relojAviso.current = setTimeout(() => setAviso(null), 2700)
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
    const infos = useMemo(() => new Map(items.map(i => [i.clave, infoTarjeta(i, buscar)])), [items, buscar])

    /* Chips: Todos, las categorías que tienen algo, Combos y Escondidos */
    const vivos = items.filter(i => i.activo)
    const escondidos = items.filter(i => !i.activo)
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

    /* ── Abrir y cerrar con morph ─────────────────────────── */
    const abrir = useCallback((item: Item, e: MouseEvent<HTMLButtonElement>) => {
        relojes.current.forEach(clearTimeout); relojes.current = []
        const th = e.currentTarget.querySelector('[data-th]')
        if (detScrollRef.current) detScrollRef.current.scrollTop = 0
        setUltimo(item.clave); setSel(item.clave); setEditando(false)
        const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (!th || quieto) { setMorph(null); setFantasma(null); return }
        const r = th.getBoundingClientRect()
        const m: Morph = { item, x: r.left, y: r.top, w: r.width, h: r.height, r: 24, s: 1 }
        setFantasma(item.clave); setMorph(m)
        luego(() => setMorph({ ...m, x: 0, y: 0, w: window.innerWidth, h: 380, r: 0, s: 2.8 }), 30)
        luego(() => { setMorph(null); setFantasma(null) }, DURA_MORPH)
    }, [])

    const cerrar = useCallback(() => {
        relojes.current.forEach(clearTimeout); relojes.current = []
        const clave = sel
        const item = clave ? porClave.get(clave) : null
        const hero = heroRef.current?.getBoundingClientRect()
        const card = clave ? document.querySelector(`[data-clave="${clave}"] [data-th]`) : null
        const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        setEditando(false)
        if (!item || !hero || !card || hero.bottom <= 80 || quieto) {
            setSel(null); setFantasma(null); setMorph(null); return
        }
        // La cuadrícula está achicada a .94 desde el centro: se compensa
        const c = card.getBoundingClientRect(), sc = 0.94
        const cx0 = window.innerWidth / 2, cy0 = window.innerHeight / 2
        const L = cx0 + (c.left - cx0) / sc, T = cy0 + (c.top - cy0) / sc
        const m: Morph = { item, x: hero.left, y: hero.top, w: hero.width, h: hero.height, r: 0, s: 2.8, hacia: { x: L, y: T, w: c.width / sc, h: c.height / sc } }
        setMorph(m); setSel(null); setFantasma(clave)
        luego(() => setMorph({ ...m, ...m.hacia!, r: 24, s: 1 }), 30)
        luego(() => { setMorph(null); setFantasma(null) }, DURA_MORPH)
    }, [sel, porClave])

    const detalle = (sel ?? ultimo) ? porClave.get((sel ?? ultimo)!) ?? null : null

    /* ── Acciones ──────────────────────────────────────────── */
    const cambiarTienda = useCallback(async () => {
        if (!detalle) return
        const publico = !detalle.publico
        try {
            await cambiarEnTienda(detalle, publico)
            await recargar()
            avisar(publico ? 'Ya sale en tu tienda' : 'Ya no sale en tu tienda')
        } catch (err) { avisar(explainError(err, 'No se pudo cambiar.'), 'aviso') }
    }, [detalle, recargar, avisar])

    const esconder = useCallback(async () => {
        if (!detalle) return
        try {
            await cambiarActivo(detalle, false)
            await recargar()
            setEditando(false); setSel(null); setFantasma(null); setMorph(null)
            avisar('Escondido · lo encuentras en Escondidos')
        } catch (err) { avisar(explainError(err, 'No se pudo esconder.'), 'aviso') }
    }, [detalle, recargar, avisar])

    const mostrar = useCallback(async () => {
        if (!detalle) return
        try {
            await cambiarActivo(detalle, true)
            await recargar()
            setCat(TODOS)
            avisar('Volvió a Catálogo, POS e Inventario')
        } catch (err) { avisar(explainError(err, 'No se pudo volver a mostrar.'), 'aviso') }
    }, [detalle, recargar, avisar])

    const abrirEditar = useCallback(() => { setVecesEditar(v => v + 1); setEditando(true) }, [])
    const cerrarEditar = useCallback(() => setEditando(false), [])
    const guardado = useCallback(() => { setEditando(false); recargar() }, [recargar])
    const abrirCrear = useCallback(() => { setVecesCrear(v => v + 1); setCreando(true) }, [])
    const cerrarCrear = useCallback(() => setCreando(false), [])
    const creado = useCallback(async (clave: string) => {
        await recargar()
        setCreando(false); setNuevo(clave); setCat(TODOS); setOrden(0); setQ('')
        avisar('Producto creado')
    }, [recargar, avisar])
    const recargarCategorias = useCallback(() => { recargar() }, [recargar])

    const pedidos = tienda.pedidosNuevos
    const m = morph

    return (
        <>
            <div className={cx(s.cat, s.base)} data-fuera={!!sel} aria-hidden={!!sel} inert={!!sel}>
                <div className={s.cabeza}>
                    <h1 className={s.titulo}>Catálogo</h1>
                    <div className={s.dosBotones}>
                        <Link href="/settings/catalogo" className={cx(s.hb, s.pr)}>
                            <span className={s.store}>
                                {tienda.logo
                                    // eslint-disable-next-line @next/next/no-img-element
                                    ? <img src={tienda.logo} alt="" />
                                    : <span>{iniciales(tienda.nombre)}</span>}
                                {tienda.publica && <i />}
                            </span>
                            Mi tienda
                        </Link>
                        <button className={cx(s.hb, s.hbVerde, s.pr)} onClick={abrirCrear}>
                            <span className={s.hbMas}><IcoMas size={18} grosor={2.6} /></span>Nuevo producto
                        </button>
                    </div>
                    <div className={s.filaBuscar}>
                        <label className={s.field} style={{ flex: 1, minHeight: 50, borderRadius: 16 }}>
                            <span style={{ color: 'var(--c-t45)', display: 'flex' }}><IcoLupa /></span>
                            <input aria-label="Buscar producto" placeholder="Buscar producto o referencia" value={q} onChange={e => setQ(e.target.value)} enterKeyHint="search" />
                        </label>
                        <button className={cx(s.circ, s.pr)} style={{ width: 50, height: 50, borderRadius: 16 }} aria-label={`Ordenar. Ahora: ${ORDENES[orden]}`}
                            onClick={() => { const n = (orden + 1) % ORDENES.length; setOrden(n); avisar(ORDENES[n]) }}>
                            <IcoOrdenar />
                        </button>
                    </div>
                    <div className={cx(s.sc, s.chips)}>
                        {chips.map(c => <button key={c.id} className={s.chip} data-on={catActual === c.id} onClick={() => setCat(c.id)}>{c.nombre}</button>)}
                    </div>
                </div>

                <div className={cx(s.sc, s.lista)}>
                    {pedidos.length > 0 && catActual !== ESCONDIDOS && (
                        <div className={s.ordb}>
                            <span className={s.wa}><IcoWhatsapp /></span>
                            <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 16, fontWeight: 700 }}>
                                    {pedidos.length === 1 ? '1 pedido nuevo' : `${pedidos.length} pedidos nuevos`}
                                </span>
                                <span style={{ display: 'block', fontSize: 13, color: 'var(--c-t60)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {pedidos.slice(0, 2).map(p => p.cliente.split(' ')[0]).join(' y ')}{pedidos.length > 2 ? ` y ${pedidos.length - 2} más` : ''} · {haceCuanto(pedidos[0].creado)}
                                </span>
                            </span>
                            <span style={{ color: 'var(--c-t50)', display: 'flex' }}><IcoDerecha size={18} /></span>
                        </div>
                    )}
                    <div className={s.grid}>
                        {filas.map((item, i) => (
                            <Tarjeta key={item.clave} item={item} info={infos.get(item.clave)!} indice={i}
                                nuevo={item.clave === nuevo} oculta={fantasma === item.clave} alAbrir={abrir} />
                        ))}
                    </div>
                    {filas.length === 0 && <div className={s.vacio}>No hay productos aquí</div>}
                </div>
            </div>

            <Detalle item={detalle} abierto={!!sel} ventas={detalle ? ventas[detalle.clave] : undefined} buscar={buscar}
                ocultarHero={!!m} heroRef={heroRef} scrollRef={detScrollRef} alVolver={cerrar} alEditar={abrirEditar}
                alCambiarTienda={cambiarTienda} alMostrar={mostrar} />

            {m && (
                <div className={cx(s.cat, s.morph)} aria-hidden="true"
                    style={{ left: m.x, top: m.y, width: m.w, height: m.h, borderRadius: m.r, background: m.item.imagen ? 'var(--toul-bg)' : fondoHero(tonoDe(m.item.id)) }}>
                    {m.item.imagen
                        ? <Arte item={m.item} ancho={64} />
                        : <span style={{ transform: `scale(${m.s})` }}><Figura forma={formaDe(m.item)} tono={tonoDe(m.item.id)} ancho={64} /></span>}
                </div>
            )}

            <Editar key={`ed-${vecesEditar}`} item={editando || vecesEditar ? detalle : null} abierto={editando} categorias={tienda.categorias}
                items={items} buscar={buscar} storeId={storeId} alCerrar={cerrarEditar} alGuardado={guardado}
                alEsconder={esconder} avisar={avisar} />

            <Crear key={`cr-${vecesCrear}`} abierto={creando} storeId={storeId} categorias={tienda.categorias} items={items}
                buscar={buscar} alCerrar={cerrarCrear} alCreado={creado} alCategoria={recargarCategorias} avisar={avisar} />

            {aviso && (
                <div key={aviso.id} className={cx(s.cat, s.toast)} role="status" aria-live="polite" data-tono={aviso.tono}>
                    {aviso.tono === 'aviso' ? <IcoAlerta size={14} /> : <IcoCheck size={14} grosor={3} />}
                    {aviso.texto}
                </div>
            )}
        </>
    )
}
