'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { RESORTES, caucho, proyectar, quieto } from '@/lib/motion/resorte'
import { mover } from '@/lib/motion/movil'
import { useArrastre, useCapa, useMovil } from '@/lib/motion/hooks'
import s from './catalogo.module.css'
import { IcoCerrar, IcoCheck, IcoDerecha, IcoIzquierda, IcoLupa } from '@/components/pos/ui/Iconos'
import { explainError } from '@/lib/errors'
import {
    crearCategoria, crearCombo, crearConPresentaciones, crearSimple, subirFoto, MAX_FOTOS,
    type Categoria, type Item, type ItemCombo, type NuevoBase,
} from '@/lib/catalogo/datos'
import { campoPlata, digitos, miles, plata, puedesArmar, type Busqueda } from '@/lib/catalogo/formato'
import { FilasElegir, notaCombo, type Avisar } from './Editar'
import { Arte, Figura, cx, fondoDe, fondoTono } from './Tarjeta'
import { FotosEditor, hacerPrincipal, type FotoEd } from './Fotos'

/* ══════════════════════════════════════════════════════════════
   Crear: hoja de 3 pasos.
   0 ¿Qué vas a crear?  1 Todo en una pantalla  2 Así lo verán
   "Mostrar en mi tienda" arranca prendido (SPEC §10.5).
   Las unidades de hoy entran como Inventario inicial, también por
   presentación (SPEC §11).
   La hoja sube con resorte y el fondo se achica un poco (como iOS).
   Se cierra arrastrándola hacia abajo desde arriba o cuando lo de
   adentro ya está arriba del todo.
   ══════════════════════════════════════════════════════════════ */

const TIPOS = [
    { nombre: 'Producto', sub: 'Un solo precio', tono: 'var(--toul-error)', forma: 'tubo' as const },
    { nombre: 'Con presentaciones', sub: 'Tamaños, aromas o colores', tono: 'var(--toul-secondary)', forma: 'frasco' as const },
    { nombre: 'Combo', sub: 'Varios productos, un precio', tono: 'var(--toul-warning)', forma: 'caja' as const },
]
const VALORES: Record<string, string[]> = {
    'Tamaño': ['30 ml', '50 ml', '100 ml', '200 ml'],
    'Aroma': ['Coco', 'Vainilla', 'Frutos rojos', 'Lavanda'],
    'Color': ['Negro', 'Blanco', 'Rosado', 'Azul'],
    'Talla': ['S', 'M', 'L', 'XL'],
}
const OTRA: Record<string, string> = { 'Tamaño': 'Ej: 75 ml', 'Aroma': 'Ej: Menta', 'Color': 'Ej: Verde', 'Talla': 'Ej: XXL' }

type PropsPasos = {
    storeId: string
    categorias: Categoria[]
    items: Item[]
    buscar: Busqueda
    alCerrar: () => void
    alCreado: (clave: string) => void
    alCategoria: () => void
    avisar: Avisar
}

/** Enter en el teclado pasa al siguiente campo (Nombre → Precio → Costo → Unidades) y en el último lo cierra */
function alSiguiente(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const campos = [...(e.currentTarget.closest('[role="dialog"]')?.querySelectorAll<HTMLInputElement>('input[data-sig]') ?? [])]
    const sig = campos[campos.indexOf(e.currentTarget) + 1]
    if (sig) sig.focus()
    else e.currentTarget.blur()
}

export function Crear({ abierto, veces, fondoRef, alCerrar, ...resto }: PropsPasos & {
    abierto: boolean
    /** Cada vez que se abre, los pasos arrancan de cero */
    veces: number
    /** La pantalla de atrás, que se achica mientras la hoja está arriba */
    fondoRef: RefObject<HTMLElement | null>
}) {
    const capa = useRef<HTMLElement>(null)
    const pan = useRef<HTMLDivElement>(null)
    const scr = useRef<HTMLDivElement>(null)
    const alto = useRef(800)
    const velSalida = useRef(0)
    const movil = useMovil({ p: 0 }, () => {
        // Con "reducir movimiento" la hoja aparece sin desplazarse
        const q0 = quieto()
        return [
            [pan.current, v => (q0 ? { transform: 'none', opacity: String(Math.max(0, Math.min(1, v.p))) } : { transform: mover(0, alto.current * (1 - v.p)), opacity: '1' })],
            [scr.current, v => ({ opacity: String(Math.max(0, Math.min(1, v.p))) })],
            [fondoRef.current, v => ({ transform: q0 ? 'none' : mover(0, 0, 1 - 0.06 * Math.max(0, Math.min(1, v.p))) })],
        ]
    })
    const montada = useCapa(abierto, entrar => {
        const v = velSalida.current
        velSalida.current = 0
        return movil.ir({ p: entrar ? 1 : 0 }, RESORTES.hoja, v ? { velocidad: { p: v } } : {})
    }, entrar => movil.saltar({ p: entrar ? 1 : 0 }))
    // Montada cerrada: abajo, sin velo
    useLayoutEffect(() => {
        if (!montada || !pan.current) return
        alto.current = pan.current.getBoundingClientRect().height || 800
        if (!movil.moviendose && movil.destino.p === 0) movil.saltar({ p: 0 })
    }, [montada, movil])

    useArrastre(pan, abierto, {
        empezar: (dx, dy, inicio) => {
            if (Math.abs(dy) < Math.abs(dx)) return false
            const desdeArriba = inicio.y - (pan.current?.getBoundingClientRect().top ?? 0) < 64
            if (desdeArriba) return true
            if (dy <= 0) return false
            const scroll = (inicio.objetivo as Element | null)?.closest?.(`.${s.sc}`) as HTMLElement | null
            return !scroll || scroll.scrollTop <= 0
        },
        mover: (_dx, dy) => {
            movil.agarrar()
            const h = alto.current
            const y = dy >= 0 ? dy : -caucho(-dy, h)
            movil.saltar({ p: 1 - y / h })
        },
        soltar: (_dx, dy, _vx, vy) => {
            const h = alto.current
            const va = -vy / h
            if (dy + proyectar(vy) > h * 0.35) { velSalida.current = va; alCerrar() }
            else movil.ir({ p: 1 }, RESORTES.hoja, { velocidad: { p: va } })
        },
    })

    return (
        <section ref={capa} className={cx(s.cat, s.sheet)} data-on={abierto} data-vivo={montada} aria-hidden={!abierto} inert={!abierto} aria-label="Nuevo producto">
            <div ref={scr} className={s.scr} onClick={alCerrar} />
            <div ref={pan} className={s.pan} role="dialog" aria-modal="true" aria-label="Nuevo producto">
                <span className={s.agarre} aria-hidden="true" />
                {montada && <Pasos key={veces} alCerrar={alCerrar} {...resto} />}
            </div>
        </section>
    )
}

/** PC: ventana centrada de 1080 × 760 (izquierda la vista en vivo, derecha los pasos).
    Entra subiendo 30 px desde .96 y el fondo se desenfoca */
export function CrearPC({ abierto, veces, alCerrar, ...resto }: PropsPasos & { abierto: boolean; veces: number }) {
    const mod = useRef<HTMLDivElement>(null)
    const scr = useRef<HTMLDivElement>(null)
    const entre = (n: number) => String(Math.max(0, Math.min(1, n)))
    const movil = useMovil({ p: 0 }, () => {
        const q0 = quieto()
        return [
            [mod.current, v => ({ transform: q0 ? 'none' : mover(0, 30 * (1 - v.p), 0.96 + 0.04 * v.p), opacity: entre(v.p * 1.6) })],
            [scr.current, v => ({ opacity: entre(v.p) })],
        ]
    })
    const montada = useCapa(abierto, entrar => movil.ir({ p: entrar ? 1 : 0 }, RESORTES.hoja), entrar => movil.saltar({ p: entrar ? 1 : 0 }))
    useLayoutEffect(() => {
        if (montada && !movil.moviendose && movil.destino.p === 0) movil.saltar({ p: 0 })
    }, [montada, movil])

    return (
        <section className={cx(s.cat, s.sheet)} data-on={abierto} data-vivo={montada} aria-hidden={!abierto} inert={!abierto} aria-label="Nuevo producto">
            <div ref={scr} className={cx(s.scr, s.scrPC)} onClick={alCerrar} />
            <div ref={mod} className={s.mod} role="dialog" aria-modal="true" aria-label="Nuevo producto">
                {montada && <Pasos key={veces} pc alCerrar={alCerrar} {...resto} />}
            </div>
        </section>
    )
}

export function Pasos({ storeId, categorias, items, buscar, alCerrar, alCreado, alCategoria, avisar, pc = false }: {
    /** En PC: a la izquierda la tarjeta de la tienda en vivo; aquí solo los pasos */
    pc?: boolean
    storeId: string
    categorias: Categoria[]
    items: Item[]
    buscar: Busqueda
    alCerrar: () => void
    alCreado: (clave: string) => void
    alCategoria: () => void
    avisar: Avisar
}) {
    const [paso, setPaso] = useState(0)
    const [tipo, setTipo] = useState(0)
    const [nombre, setNombre] = useState('')
    const [fotos, setFotos] = useState<{ clave: string; archivo: File; vista: string }[]>([])
    const [categoriaId, setCategoriaId] = useState<string | null>(null)
    const [propias, setPropias] = useState<Categoria[]>([])
    const [nuevaCat, setNuevaCat] = useState<string | null>(null)
    const [precio, setPrecio] = useState(0)
    const [costo, setCosto] = useState(0)
    const [unidades, setUnidades] = useState(0)
    const [atributo, setAtributo] = useState<string | null>(null)
    const [atributosPropios, setAtributosPropios] = useState<string[]>([])
    const [nuevoAtributo, setNuevoAtributo] = useState<string | null>(null)
    const [valores, setValores] = useState<string[]>([])
    const [valoresPropios, setValoresPropios] = useState<Record<string, string[]>>({})
    const [nuevoValor, setNuevoValor] = useState<string | null>(null)
    const [mismo, setMismo] = useState(false)
    const [precios, setPrecios] = useState<Record<string, number>>({})
    const [unidadesDe, setUnidadesDe] = useState<Record<string, number>>({})
    const [costosDe, setCostosDe] = useState<Record<string, number>>({})
    const [partes, setPartes] = useState<ItemCombo[]>([])
    const [cq, setCq] = useState('')
    const [publico, setPublico] = useState(true)
    const [conDescripcion, setConDescripcion] = useState(false)
    const [descripcion, setDescripcion] = useState('')
    const [referencia, setReferencia] = useState('')
    const [creando, setCreando] = useState(false)
    const pantalla = useRef<HTMLDivElement>(null)

    // Vistas previas de las fotos (se suben al crear: cerrar la hoja no deja fotos sueltas)
    const fotosRef = useRef(fotos)
    useEffect(() => { fotosRef.current = fotos })
    useEffect(() => () => fotosRef.current.forEach(f => URL.revokeObjectURL(f.vista)), [])
    const vistaFoto = fotos[0]?.vista ?? null
    const fotosEd = useMemo<FotoEd[]>(() => fotos.map(f => ({ clave: f.clave, foto: null, vista: f.vista })), [fotos])
    const elegirFoto = useCallback((archivo: File, posicion: number | null) => {
        const nueva = { clave: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, archivo, vista: URL.createObjectURL(archivo) }
        const vieja = posicion === null ? null : fotosRef.current[posicion]
        if (vieja) URL.revokeObjectURL(vieja.vista)
        setFotos(l => (posicion === null
            ? (l.length >= MAX_FOTOS ? l : [...l, nueva])
            : l.map((f, i) => (i === posicion ? nueva : f))))
    }, [])
    const principalFoto = useCallback((i: number) => setFotos(l => hacerPrincipal(l, i)), [])
    const quitarFoto = useCallback((i: number) => {
        const f = fotosRef.current[i]
        if (f) URL.revokeObjectURL(f.vista)
        setFotos(l => l.filter((_, j) => j !== i))
    }, [])

    const todasCategorias = useMemo(() => {
        const vistos = new Set(categorias.map(c => c.id))
        return [...categorias, ...propias.filter(c => !vistos.has(c.id))]
    }, [categorias, propias])

    const elegirTipo = (i: number) => {
        setTipo(i); setPaso(1)
        // Otro tipo arranca arriba, no donde quedó el anterior
        if (pantalla.current) pantalla.current.scrollTop = 0
        setPrecio(0); setCosto(0); setUnidades(0); setAtributo(null); setValores([]); setPrecios({}); setUnidadesDe({}); setCostosDe({}); setMismo(false); setPartes([]); setCq(''); setNuevoAtributo(null); setNuevoValor(null)
    }
    const atras = () => (paso === 0 ? alCerrar() : setPaso(p => p - 1))

    /* Margen en vivo (producto simple) */
    const margen = precio && costo ? Math.round((1 - costo / precio) * 100) : null
    const margenAmbar = margen !== null && margen < 20
    // Precio por debajo del costo: no se bloquea, la línea del margen lo dice en rojo
    const pierde = margen !== null && costo > precio

    const todosAtributos = [...Object.keys(VALORES), ...atributosPropios]
    const valoresDe = atributo ? [...(VALORES[atributo] ?? []), ...(valoresPropios[atributo] ?? [])] : []
    const nota = notaCombo(partes, precio, buscar)

    // Unidades sin costo bajan el costo promedio e inflan Ganaste: si hay unidades, el costo es obligatorio
    const incompleto = !nombre.trim() || (tipo === 1
        ? (!atributo || valores.length === 0 || (mismo ? !precio : valores.some(v => !precios[v]))
            || valores.some(v => (unidadesDe[v] || 0) > 0 && !costosDe[v]))
        : tipo === 2 ? (partes.length < 2 || !precio) : (!precio || (unidades > 0 && !costo)))
    const unidadesVar = valores.reduce((suma, v) => suma + (unidadesDe[v] || 0), 0)

    const precioVista = tipo === 1 && !mismo && valores.length
        ? `Desde ${plata(Math.min(...valores.map(v => precios[v] || 0)))}`
        : precio ? plata(precio) : '$0'

    const aparece = !publico ? 'Solo lo ves tú'
        : (tipo === 0 && !unidades) || (tipo === 1 && !unidadesVar) || (tipo === 2 && puedesArmar(partes, buscar) === 0)
            ? 'Aparece cuando tengas unidades' : 'Aparece en tu tienda al crearlo'

    function agregarAtributo() {
        const a = (nuevoAtributo ?? '').trim()
        setNuevoAtributo(null)
        if (!a) return
        const bonito = a.charAt(0).toUpperCase() + a.slice(1)
        if (!todosAtributos.includes(bonito)) setAtributosPropios(l => [...l, bonito])
        setAtributo(bonito); setValores([])
    }
    function agregarValor() {
        const v = (nuevoValor ?? '').trim()
        setNuevoValor(null)
        if (!v || !atributo) return
        if (!valoresDe.includes(v)) setValoresPropios(m => ({ ...m, [atributo]: [...(m[atributo] ?? []), v] }))
        setValores(l => (l.includes(v) ? l : [...l, v]))
    }
    async function agregarCategoria() {
        const n = (nuevaCat ?? '').trim()
        setNuevaCat(null)
        if (!n) return
        const existe = todasCategorias.find(c => c.nombre.toLowerCase() === n.toLowerCase())
        if (existe) { setCategoriaId(existe.id); return }
        try {
            const c = await crearCategoria(storeId, n)
            setPropias(l => [...l, c]); setCategoriaId(c.id); alCategoria()
        } catch (err) {
            avisar(explainError(err, 'No se pudo crear la categoría.'), 'aviso')
        }
    }
    const alEnter = (fn: () => void) => (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); fn() } }

    async function crear() {
        if (creando) return
        setCreando(true)
        try {
            const subidas = await Promise.all(fotos.map(f => subirFoto(storeId, f.archivo)))
            const base: NuevoBase = { nombre, categoriaId, fotos: subidas, publico, descripcion, referencia }
            let clave: string
            if (tipo === 0) clave = `p:${await crearSimple(storeId, base, precio, costo, unidades)}`
            else if (tipo === 1) clave = `p:${await crearConPresentaciones(base, atributo ?? 'Presentación',
                valores.map(v => {
                    const u = unidadesDe[v] || 0
                    return { nombre: v, precio: mismo ? precio : precios[v] || 0, unidades: u, costo: u > 0 ? costosDe[v] || 0 : 0 }
                }))}`
            else clave = `c:${await crearCombo(storeId, base, precio, partes)}`
            alCreado(clave)
        } catch (err) {
            avisar(explainError(err, 'No se pudo crear. Revisa el nombre y el precio.'), 'aviso')
        } finally { setCreando(false) }
    }

    const forma = TIPOS[tipo].forma
    const tonoNuevo = TIPOS[tipo].tono

    const pasos = (
        <>
            <div className={s.panCabeza}>
                <button className={cx(s.circ, s.pr)} onClick={atras} aria-label={paso === 0 ? 'Cerrar' : 'Atrás'} style={{ width: 38, height: 38 }}>
                    {paso === 0 ? <IcoCerrar size={14} /> : <IcoIzquierda size={16} grosor={2.4} />}
                </button>
                <div className={s.prog}>{[0, 1, 2].map(i => <span key={i} data-f={i <= paso}><i /></span>)}</div>
            </div>

            <div className={s.steps} style={{ transform: `translateX(${-33.3333 * paso}%)` }}>
                {/* 0 · ¿Qué vas a crear? */}
                <div inert={paso !== 0}>
                    <div className={s.tituloPaso} style={{ marginTop: 10 }}>¿Qué vas a crear?</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 22 }}>
                        {TIPOS.map((t, i) => (
                            <button key={t.nombre} className={s.opt} onClick={() => elegirTipo(i)}>
                                <span className={s.optIcono} style={{ background: fondoTono(t.tono) }}><Figura forma={t.forma} tono={t.tono} ancho={32} /></span>
                                <span style={{ flex: 1 }}>
                                    <span style={{ display: 'block', fontSize: 18, fontWeight: 600 }}>{t.nombre}</span>
                                    <span style={{ display: 'block', fontSize: 14, color: 'var(--c-t50)', marginTop: 3 }}>{t.sub}</span>
                                </span>
                                <span style={{ color: 'var(--c-t35)', display: 'flex' }}><IcoDerecha size={18} /></span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* 1 · Todo en una pantalla */}
                <div inert={paso !== 1}>
                    <div ref={pantalla} className={cx(s.sc, s.pasoScroll)}>
                        <div className={s.tituloPaso} style={{ marginTop: 4 }}>{TIPOS[tipo].nombre}</div>
                        <div style={{ marginTop: 16 }}>
                            <FotosEditor fotos={fotosEd} alElegir={elegirFoto} alPrincipal={principalFoto} alQuitar={quitarFoto} />
                        </div>
                        <div className={s.grp} style={{ marginTop: 12 }}>
                            <div className={s.gr}>
                                <input className={s.gin} aria-label="Nombre" placeholder="Nombre" value={nombre} onChange={e => setNombre(e.target.value)} data-sig enterKeyHint="next" onKeyDown={alSiguiente} />
                            </div>
                        </div>

                        <div className={s.sec} style={{ marginTop: 24 }}>Categoría</div>
                        <div className={cx(s.sc, s.chips)} style={{ margin: '0 -20px', padding: '0 20px' }}>
                            {todasCategorias.map(c => (
                                <button key={c.id} className={s.chip} data-on={categoriaId === c.id}
                                    onClick={() => setCategoriaId(categoriaId === c.id ? null : c.id)}>{c.nombre}</button>
                            ))}
                            {nuevaCat === null ? (
                                <button className={cx(s.chip, s.chipVerde)} onClick={() => setNuevaCat('')}>+ Nueva</button>
                            ) : (
                                <span className={s.chipin}>
                                    <input autoFocus aria-label="Nueva categoría" placeholder="Ej: Perfumes" value={nuevaCat}
                                        onChange={e => setNuevaCat(e.target.value)} onKeyDown={alEnter(agregarCategoria)} />
                                    <button className={s.okRedondo} onClick={agregarCategoria} aria-label="Agregar"><IcoCheck size={14} grosor={3} /></button>
                                </span>
                            )}
                        </div>

                        {tipo === 0 && (
                            <>
                                <div className={s.sec}>Precio</div>
                                <div className={s.grp}>
                                    <div className={s.gr}>
                                        <span className={s.fl}>Lo vendes a</span>
                                        <span className={s.fi}>
                                            <input aria-label="Precio de venta" inputMode="numeric" placeholder="$0" value={campoPlata(precio)} onChange={e => setPrecio(digitos(e.target.value))} data-sig enterKeyHint="next" onKeyDown={alSiguiente} />
                                        </span>
                                    </div>
                                    <div className={s.gr}>
                                        <span className={s.fl}>Te costó cada uno</span>
                                        <span className={s.fi}>
                                            <input aria-label="Costo" inputMode="numeric" placeholder={unidades > 0 ? '$0' : 'Opcional'} value={campoPlata(costo)} onChange={e => setCosto(digitos(e.target.value))} data-sig enterKeyHint="next" onKeyDown={alSiguiente} />
                                        </span>
                                    </div>
                                    {margen !== null && (
                                        <div className={cx(s.margen, s.pop)}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, marginBottom: 10 }}>
                                                {pierde
                                                    ? <span className={s.tonoRojo} style={{ fontWeight: 700 }}>Pierdes {plata(costo - precio)} por cada uno</span>
                                                    : <span style={{ color: 'var(--c-t60)' }}>Ganas por cada uno</span>}
                                                {!pierde && (
                                                    <span className={margenAmbar ? s.tonoAmbar : undefined} style={{ fontWeight: 700, color: margenAmbar ? undefined : 'var(--toul-accent)' }}>
                                                        {plata(precio - costo)} · {margen}%
                                                    </span>
                                                )}
                                            </div>
                                            <div className={s.mbar}>
                                                <i className={s.barCosto} data-tono={pierde ? 'rojo' : undefined} style={{ width: `${Math.max(0, Math.min(100, 100 - margen))}%` }} />
                                                <i className={s.barGana} data-tono={margenAmbar ? 'ambar' : undefined} style={{ width: `${Math.max(0, margen)}%` }} />
                                            </div>
                                        </div>
                                    )}
                                </div>
                                {costo > 0 && (
                                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                                        {[30, 40, 50].map(m => (
                                            <button key={m} className={s.chip} onClick={() => setPrecio(Math.round(costo / (1 - m / 100) / 1000) * 1000)}>Ganar {m}%</button>
                                        ))}
                                    </div>
                                )}
                                <div className={s.grp} style={{ marginTop: 14 }}>
                                    <div className={s.gr}>
                                        <span className={s.fl}>¿Cuántas tienes hoy?</span>
                                        <span className={s.fi}>
                                            <input aria-label="Unidades que tienes" inputMode="numeric" placeholder="0" value={unidades ? String(unidades) : ''} style={{ width: 64 }} data-sig enterKeyHint="done" onKeyDown={alSiguiente}
                                                onChange={e => setUnidades(Math.min(100000, digitos(e.target.value)))} />
                                            <span>und</span>
                                        </span>
                                    </div>
                                </div>
                            </>
                        )}

                        {tipo === 1 && (
                            <>
                                <div className={s.sec}>Presentaciones</div>
                                <div className={s.secSub}>¿Qué cambia entre ellas?</div>
                                <div className={cx(s.sc, s.chips)} style={{ margin: '0 -20px', padding: '0 20px' }}>
                                    {todosAtributos.map(a => (
                                        <button key={a} className={s.chip} data-on={atributo === a} onClick={() => { setAtributo(a); setValores([]); setNuevoValor(null) }}>{a}</button>
                                    ))}
                                    {nuevoAtributo === null ? (
                                        <button className={cx(s.chip, s.chipVerde)} onClick={() => setNuevoAtributo('')}>+ Otro</button>
                                    ) : (
                                        <span className={s.chipin}>
                                            <input autoFocus aria-label="Qué cambia" placeholder="Ej: Sabor" value={nuevoAtributo}
                                                onChange={e => setNuevoAtributo(e.target.value)} onKeyDown={alEnter(agregarAtributo)} />
                                            <button className={s.okRedondo} onClick={agregarAtributo} aria-label="Agregar"><IcoCheck size={14} grosor={3} /></button>
                                        </span>
                                    )}
                                </div>
                                {atributo && (
                                    <div key={atributo} className={s.pop}>
                                        <div className={s.sec} style={{ marginTop: 24 }}>Añade tus presentaciones</div>
                                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                            {valoresDe.map(v => (
                                                <button key={v} className={s.chip} data-on={valores.includes(v)}
                                                    onClick={() => setValores(l => (l.includes(v) ? l.filter(x => x !== v) : [...l, v]))}>{v}</button>
                                            ))}
                                            {nuevoValor === null ? (
                                                <button className={cx(s.chip, s.chipVerde)} onClick={() => setNuevoValor('')}>+ Otra</button>
                                            ) : (
                                                <span className={s.chipin}>
                                                    <input autoFocus aria-label="Nueva presentación" placeholder={OTRA[atributo] ?? 'Escríbela'} value={nuevoValor}
                                                        onChange={e => setNuevoValor(e.target.value)} onKeyDown={alEnter(agregarValor)} />
                                                    <button className={s.okRedondo} onClick={agregarValor} aria-label="Agregar"><IcoCheck size={14} grosor={3} /></button>
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )}
                                {valores.length > 0 && (
                                    <div className={cx(s.grp, s.pop)} style={{ marginTop: 18 }}>
                                        <div className={s.gr}>
                                            <span className={s.fl}>Mismo precio para todas</span>
                                            <button className={s.tog} role="switch" aria-checked={mismo} onClick={() => setMismo(m => !m)} aria-label="Mismo precio para todas"><i /></button>
                                        </div>
                                        {mismo && (
                                            <div className={cx(s.gr, s.pop)}>
                                                <span className={s.fl}>Precio</span>
                                                <span className={s.fi}>
                                                    <input aria-label="Precio de todas" inputMode="numeric" placeholder="$0" value={campoPlata(precio)} onChange={e => setPrecio(digitos(e.target.value))} />
                                                </span>
                                            </div>
                                        )}
                                        {valores.map(v => (
                                            <Fragment key={v}>
                                            <div className={cx(s.gr, s.pop)}>
                                                <span className={cx(s.fl, s.flFuerte)}>{v}</span>
                                                {!mismo && (
                                                    <span className={s.fi}>
                                                        <input aria-label={`Precio de ${v}`} inputMode="numeric" placeholder="Precio" value={campoPlata(precios[v] ?? 0)} style={{ width: 100 }}
                                                            onChange={e => setPrecios(p => ({ ...p, [v]: digitos(e.target.value) }))} />
                                                    </span>
                                                )}
                                                <span className={s.fi} style={{ marginLeft: 6 }}>
                                                    <input aria-label={`Unidades de ${v}`} inputMode="numeric" placeholder="0" value={unidadesDe[v] ? String(unidadesDe[v]) : ''} style={{ width: 34 }}
                                                        onChange={e => setUnidadesDe(u => ({ ...u, [v]: Math.min(100000, digitos(e.target.value)) }))} />
                                                    <span style={{ fontSize: 14 }}>und</span>
                                                </span>
                                            </div>
                                            {(unidadesDe[v] || 0) > 0 && (
                                                <div className={s.bajaLinea}>
                                                    <div>
                                                        <div className={s.gr}>
                                                            {(() => { const pv = mismo ? precio : precios[v] || 0; const c = costosDe[v] || 0; return pv > 0 && c > pv
                                                                ? <span className={cx(s.fl, s.tonoRojo)}>Pierdes {plata(c - pv)} por cada uno</span>
                                                                : <span className={s.fl}>Te costó cada una</span> })()}
                                                            <span className={s.fi}>
                                                                <input aria-label={`Costo de ${v}`} inputMode="numeric" placeholder="$0" value={campoPlata(costosDe[v] ?? 0)} style={{ width: 100 }}
                                                                    onChange={e => setCostosDe(c => ({ ...c, [v]: digitos(e.target.value) }))} />
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                            </Fragment>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}

                        {tipo === 2 && (
                            <>
                                <div className={s.sec}>Qué trae</div>
                                {partes.length > 0 && (
                                    <div className={cx(s.sc, s.chips)} style={{ margin: '0 -20px 12px', padding: '0 20px' }}>
                                        {partes.map(p => {
                                            const r = buscar(p.productoId, p.varianteId)
                                            return (
                                                <span key={`${p.productoId}-${p.varianteId}`} className={cx(s.bandeja, s.pop)}>
                                                    <span className={s.bandejaFoto} style={{ background: r ? fondoDe(r.item) : 'var(--c-s5)' }}>{r && <Arte item={r.item} ancho={20} tam="mini" />}</span>
                                                    <span style={{ fontSize: 14, fontWeight: 600 }}>{r ? r.item.nombre + (r.variante ? ` ${r.variante.nombre}` : '') : ''}</span>
                                                    <span key={p.cantidad} className={s.q} style={{ fontSize: 14, color: 'var(--toul-accent-claro)', minWidth: 0 }}>×{p.cantidad}</span>
                                                </span>
                                            )
                                        })}
                                    </div>
                                )}
                                <label className={s.field} style={{ minHeight: 48, borderRadius: 16 }}>
                                    <span style={{ color: 'var(--c-t45)', display: 'flex' }}><IcoLupa size={17} /></span>
                                    <input aria-label="Buscar producto" placeholder="Buscar producto" value={cq} onChange={e => setCq(e.target.value)} />
                                </label>
                                <div style={{ marginTop: 6 }}>
                                    <FilasElegir items={items} partes={partes} busqueda={cq} alCambiar={setPartes} />
                                </div>
                            </>
                        )}
                    </div>
                    <div className={s.pasoPie} style={{ paddingTop: 10 }}>
                        {tipo === 2 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0 12px' }}>
                                <span style={{ flex: 1 }}>
                                    <span style={{ display: 'block', fontSize: 13, color: 'var(--c-t50)' }}>Precio del combo</span>
                                    <span style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                                        <span style={{ fontSize: 18, fontWeight: 600, color: 'var(--c-t35)' }}>$</span>
                                        <input className={s.big} aria-label="Precio del combo" inputMode="numeric" placeholder="0" value={miles(precio)}
                                            onChange={e => setPrecio(digitos(e.target.value))} style={{ fontSize: 24, fontWeight: 700, letterSpacing: -.5, fontVariantNumeric: 'tabular-nums' }} />
                                    </span>
                                </span>
                                <span className={s.notaTexto} data-tono={nota.tono} style={{ maxWidth: 160, textAlign: 'right', fontSize: 13, fontWeight: 600 }}>{nota.texto}</span>
                            </div>
                        )}
                        <button className={s.go} disabled={incompleto} onClick={() => setPaso(2)}>Siguiente</button>
                    </div>
                </div>

                {/* 2 · Así lo verán */}
                <div inert={paso !== 2}>
                    <div className={cx(s.sc, s.pasoScroll)}>
                        <div className={s.tituloPaso} style={{ marginTop: 6 }}>Así lo verán</div>
                        {!pc && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
                            <div key={paso === 2 ? 'ver' : 'no'} className={cx(s.vista, paso === 2 && s.pop)}>
                                <div className={s.vistaFoto}>
                                    {vistaFoto
                                        // eslint-disable-next-line @next/next/no-img-element
                                        ? <img className={s.foto} src={vistaFoto} alt="" />
                                        : <Figura forma={forma} tono={tonoNuevo} ancho={70} />}
                                </div>
                                <div className={s.vistaPrecio}>{precioVista}</div>
                                <div className={s.vistaNombre}>{nombre || 'Tu producto'}</div>
                            </div>
                        </div>}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 26 }}>
                            <div style={{ flex: 1 }}>
                                <div style={{ fontSize: 16, fontWeight: 500 }}>Mostrar en mi tienda</div>
                                <div style={{ fontSize: 14, color: 'var(--c-t50)', marginTop: 2 }}>{aparece}</div>
                            </div>
                            <button className={s.tog} role="switch" aria-checked={publico} onClick={() => setPublico(v => !v)} aria-label="Mostrar en mi tienda"><i /></button>
                        </div>
                        {!conDescripcion ? (
                            <button className={cx(s.addl, s.pr)} onClick={() => setConDescripcion(true)}>+ Descripción y referencia</button>
                        ) : (
                            <div className={s.pop}>
                                <div className={s.lbl}>Descripción</div>
                                <label className={s.field}>
                                    <textarea aria-label="Descripción" placeholder="Cuéntale a tu cliente cómo es" rows={2} value={descripcion} onChange={e => setDescripcion(e.target.value)} />
                                </label>
                                <div className={s.lbl}>Referencia</div>
                                <label className={s.field}>
                                    <input aria-label="Referencia" placeholder="Ej: CRN-100 (opcional)" value={referencia} onChange={e => setReferencia(e.target.value)} />
                                </label>
                            </div>
                        )}
                    </div>
                    <div className={s.pasoPie}><button className={s.go} disabled={creando} onClick={crear}>Crear producto</button></div>
                </div>
            </div>
        </>
    )
    if (!pc) return pasos
    return (
        <>
            <VistaEnVivo nombre={nombre} precio={precioVista} foto={vistaFoto} forma={forma} tono={tonoNuevo}
                chips={tipo === 1 ? valores : tipo === 2 ? partes.map(p => {
                    const r = buscar(p.productoId, p.varianteId)
                    return r ? `${p.cantidad > 1 ? `${p.cantidad} × ` : ''}${r.item.nombre}${r.variante ? ` ${r.variante.nombre}` : ''}` : ''
                }).filter(Boolean) : []} />
            <div className={s.modDer}>{pasos}</div>
        </>
    )
}

/** PC: la tarjeta como la verá el cliente, mientras se llena el formulario */
function VistaEnVivo({ nombre, precio, foto, forma, tono, chips }: {
    nombre: string; precio: string; foto: string | null; forma: 'tubo' | 'frasco' | 'caja'; tono: string; chips: string[]
}) {
    return (
        <aside className={s.lp} aria-label="Así la verá tu cliente">
            <div className={s.lpc}>
                <div className={s.lpFoto} style={{ background: foto ? undefined : fondoClaro(tono) }}>
                    {foto
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img key={foto} className={cx(s.foto, s.pop)} src={foto} alt="" />
                        : <Figura forma={forma} tono={tono} ancho={84} />}
                </div>
                <div key={precio} className={cx(s.lpPrecio, s.cambia)}>{precio}</div>
                <div className={s.lpNombre}>{nombre || 'Tu producto'}</div>
                {chips.length > 0 && (
                    <div className={s.lpv}>{chips.map(c => <span key={c}>{c}</span>)}</div>
                )}
            </div>
        </aside>
    )
}

const fondoClaro = (tono: string) =>
    `radial-gradient(120% 100% at 50% 30%, color-mix(in srgb, ${tono} 26%, var(--toul-text)), color-mix(in srgb, ${tono} 12%, var(--toul-text)) 75%)`
