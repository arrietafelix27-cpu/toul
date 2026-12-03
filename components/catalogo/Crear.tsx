'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from 'react'
import { RESORTES, caucho, proyectar, quieto } from '@/lib/motion/resorte'
import { mover } from '@/lib/motion/movil'
import { useArrastre, useCapa, useMovil } from '@/lib/motion/hooks'
import s from './catalogo.module.css'
import { IcoCerrar, IcoCheck, IcoDerecha, IcoIzquierda, IcoLupa, IcoMas } from '@/components/pos/ui/Iconos'
import { explainError } from '@/lib/errors'
import {
    crearCategoria, crearCombo, crearConPresentaciones, crearSimple, subirFoto,
    type Categoria, type Item, type ItemCombo, type NuevoBase,
} from '@/lib/catalogo/datos'
import { digitos, miles, plata, puedesArmar, type Busqueda } from '@/lib/catalogo/formato'
import { FilasElegir, notaCombo, type Avisar } from './Editar'
import { Arte, Figura, ICONO_ATRIBUTO, ICONO_PROPIO, IcoCamara, IcoTrazo, cx, fondoDe, fondoTono } from './Tarjeta'

/* ══════════════════════════════════════════════════════════════
   Crear: hoja de 4 pasos.
   0 ¿Qué vas a crear?  1 Foto y nombre  2 Precio  3 Así lo verán
   "Mostrar en mi tienda" arranca prendido (SPEC §10.5).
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
const EJEMPLOS: Record<string, string> = { 'Tamaño': '30 ml, 50 ml, 100 ml', 'Aroma': 'Coco, Vainilla', 'Color': 'Negro, Blanco', 'Talla': 'S, M, L, XL' }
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
    })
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
            <div ref={pan} className={s.pan} role="dialog" aria-modal="true">
                <span className={s.agarre} aria-hidden="true" />
                {montada && <Pasos key={veces} alCerrar={alCerrar} {...resto} />}
            </div>
        </section>
    )
}

function Pasos({ storeId, categorias, items, buscar, alCerrar, alCreado, alCategoria, avisar }: {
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
    const [foto, setFoto] = useState<File | null>(null)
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
    const [partes, setPartes] = useState<ItemCombo[]>([])
    const [cq, setCq] = useState('')
    const [publico, setPublico] = useState(true)
    const [conDescripcion, setConDescripcion] = useState(false)
    const [descripcion, setDescripcion] = useState('')
    const [referencia, setReferencia] = useState('')
    const [creando, setCreando] = useState(false)
    const archivo = useRef<HTMLInputElement>(null)

    // Vista previa de la foto (se sube al crear: cerrar la hoja no deja fotos sueltas)
    const vistaFoto = useMemo(() => (foto ? URL.createObjectURL(foto) : null), [foto])
    useEffect(() => () => { if (vistaFoto) URL.revokeObjectURL(vistaFoto) }, [vistaFoto])

    const todasCategorias = useMemo(() => {
        const vistos = new Set(categorias.map(c => c.id))
        return [...categorias, ...propias.filter(c => !vistos.has(c.id))]
    }, [categorias, propias])

    const elegirTipo = (i: number) => {
        setTipo(i); setPaso(1)
        setPrecio(0); setCosto(0); setUnidades(0); setAtributo(null); setValores([]); setPrecios({}); setMismo(false); setPartes([]); setCq('')
    }
    const atras = () => (paso === 0 ? alCerrar() : setPaso(p => p - 1))

    /* Margen en vivo (producto simple) */
    const margen = precio && costo ? Math.round((1 - costo / precio) * 100) : null
    const margenAmbar = margen !== null && margen < 20

    const todosAtributos = [...Object.keys(VALORES), ...atributosPropios]
    const valoresDe = atributo ? [...(VALORES[atributo] ?? []), ...(valoresPropios[atributo] ?? [])] : []
    const nota = notaCombo(partes, precio, buscar)

    const sinPrecio = tipo === 1
        ? (!atributo || valores.length === 0 || (mismo ? !precio : valores.some(v => !precios[v])))
        : tipo === 2 ? (partes.length < 2 || !precio) : !precio

    const precioVista = tipo === 1 && !mismo && valores.length
        ? `Desde ${plata(Math.min(...valores.map(v => precios[v] || 0)))}`
        : precio ? plata(precio) : '$0'

    const aparece = !publico ? 'Solo lo ves tú'
        : (tipo === 0 && !unidades) || tipo === 1 || (tipo === 2 && puedesArmar(partes, buscar) === 0)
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
            const imagen = foto ? await subirFoto(storeId, foto) : null
            const base: NuevoBase = { nombre, categoriaId, imagen, publico, descripcion, referencia }
            let clave: string
            if (tipo === 0) clave = `p:${await crearSimple(storeId, base, precio, costo, unidades)}`
            else if (tipo === 1) clave = `p:${await crearConPresentaciones(base, atributo ?? 'Presentación',
                valores.map(v => ({ nombre: v, precio: mismo ? precio : precios[v] || 0 })))}`
            else clave = `c:${await crearCombo(storeId, base, precio, partes)}`
            alCreado(clave)
        } catch (err) {
            avisar(explainError(err, 'No se pudo crear. Revisa el nombre y el precio.'), 'aviso')
        } finally { setCreando(false) }
    }

    const elegirFoto = (e: ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) setFoto(f)
    }

    const forma = TIPOS[tipo].forma
    const tonoNuevo = TIPOS[tipo].tono

    return (
        <>
                <div className={s.panCabeza}>
                    <button className={cx(s.circ, s.pr)} onClick={atras} aria-label={paso === 0 ? 'Cerrar' : 'Atrás'} style={{ width: 38, height: 38 }}>
                        {paso === 0 ? <IcoCerrar size={14} /> : <IcoIzquierda size={16} grosor={2.4} />}
                    </button>
                    <div className={s.prog}>{[0, 1, 2, 3].map(i => <span key={i} data-f={i <= paso}><i /></span>)}</div>
                </div>

                <div className={s.steps} style={{ transform: `translateX(${-25 * paso}%)` }}>
                    {/* 0 · ¿Qué vas a crear? */}
                    <div inert={paso !== 0}>
                        <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -.8, marginTop: 10 }}>¿Qué vas a crear?</div>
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

                    {/* 1 · Foto y nombre */}
                    <div inert={paso !== 1}>
                        <div className={cx(s.sc, s.pasoScroll)}>
                            <div style={{ fontSize: 14, color: 'var(--c-t50)', marginTop: 6 }}>{TIPOS[tipo].nombre}</div>
                            <button className={cx(s.fotoNueva, s.pr)} onClick={() => archivo.current?.click()}>
                                {vistaFoto
                                    // eslint-disable-next-line @next/next/no-img-element
                                    ? <img className={cx(s.foto, s.pop)} src={vistaFoto} alt="" />
                                    : <><IcoCamara />Toca para agregar fotos</>}
                            </button>
                            <input ref={archivo} className={s.oculto} type="file" accept="image/*" onChange={elegirFoto} />
                            <input className={s.big} aria-label="Nombre" placeholder="¿Cómo se llama?" value={nombre} onChange={e => setNombre(e.target.value)}
                                style={{ fontSize: 30, fontWeight: 700, letterSpacing: -.8, marginTop: 22 }} />
                            <div style={{ fontSize: 14, color: 'var(--c-t50)', marginTop: 22 }}>Categoría</div>
                            <div className={cx(s.sc, s.chips)} style={{ margin: '10px -20px 0', padding: '0 20px' }}>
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
                        </div>
                        <div className={s.pasoPie}><button className={s.go} disabled={!nombre.trim()} onClick={() => setPaso(2)}>Siguiente</button></div>
                    </div>

                    {/* 2 · Precio */}
                    <div inert={paso !== 2}>
                        <div className={cx(s.sc, s.pasoScroll)}>
                            {tipo === 0 && (
                                <>
                                    <div className={s.pregunta} style={{ marginTop: 8 }}>¿A cuánto lo vendes?</div>
                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
                                        <span style={{ fontSize: 34, fontWeight: 700, color: 'var(--c-t35)' }}>$</span>
                                        <input className={s.big} aria-label="Precio de venta" inputMode="numeric" placeholder="0" value={miles(precio)}
                                            onChange={e => setPrecio(digitos(e.target.value))} style={{ fontSize: 52, fontWeight: 700, letterSpacing: -2 }} />
                                    </div>
                                    <div className={s.pregunta} style={{ marginTop: 14 }}>¿Cuánto te costó cada uno?</div>
                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
                                        <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--c-t35)' }}>$</span>
                                        <input className={s.big} aria-label="Costo" inputMode="numeric" placeholder="Opcional" value={miles(costo)}
                                            onChange={e => setCosto(digitos(e.target.value))} style={{ fontSize: 30, fontWeight: 700, letterSpacing: -1 }} />
                                    </div>
                                    {margen !== null && margen > -100 && (
                                        <div className={s.pop} style={{ marginTop: 18 }}>
                                            <div className={s.mbar}>
                                                <i className={s.barCosto} style={{ width: `${Math.max(0, Math.min(100, 100 - margen))}%` }} />
                                                <i className={s.barGana} data-tono={margenAmbar ? 'ambar' : undefined} style={{ width: `${Math.max(0, margen)}%` }} />
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: 15 }}>
                                                <span style={{ color: 'var(--c-t55)' }}>Ganas por cada uno</span>
                                                <span className={margenAmbar ? s.tonoAmbar : undefined} style={{ fontWeight: 700, color: margenAmbar ? undefined : 'var(--toul-accent)' }}>
                                                    {plata(precio - costo)} · {margen}%
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                    {costo > 0 && (
                                        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                                            {[30, 40, 50].map(m => (
                                                <button key={m} className={s.chip} onClick={() => setPrecio(Math.round(costo / (1 - m / 100) / 1000) * 1000)}>Ganar {m}%</button>
                                            ))}
                                        </div>
                                    )}
                                    <div className={s.unidadesCaja}>
                                        <div style={{ flex: 1 }}>
                                            <div style={{ fontSize: 16, fontWeight: 500 }}>¿Cuántas tienes hoy?</div>
                                            <div style={{ fontSize: 13, color: 'var(--c-t50)', marginTop: 2 }}>Las sumamos a tu inventario</div>
                                        </div>
                                        <input aria-label="Unidades que tienes" inputMode="numeric" placeholder="0" value={unidades ? String(unidades) : ''}
                                            onChange={e => setUnidades(Math.min(100000, digitos(e.target.value)))} />
                                    </div>
                                </>
                            )}

                            {tipo === 1 && (
                                <>
                                    <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: -.6, marginTop: 4 }}>¿Qué cambia entre ellas?</div>
                                    <div className={s.dosCol} style={{ marginTop: 18 }}>
                                        {todosAtributos.map(a => (
                                            <button key={a} className={s.acard} data-on={atributo === a} onClick={() => { setAtributo(a); setValores([]); setNuevoValor(null) }}>
                                                <IcoTrazo d={ICONO_ATRIBUTO[a] ?? ICONO_PROPIO} />
                                                <span style={{ minWidth: 0 }}>
                                                    <span className={s.at}>{a}</span>
                                                    <span className={s.ax}>{EJEMPLOS[a] ?? 'Creado por ti'}</span>
                                                </span>
                                            </button>
                                        ))}
                                        {nuevoAtributo === null ? (
                                            <button className={cx(s.acard, s.acardOtro)} onClick={() => setNuevoAtributo('')}>
                                                <IcoMas size={22} grosor={2} />
                                                <span><span className={s.at}>Otro</span><span className={s.ax}>Escríbelo tú</span></span>
                                            </button>
                                        ) : (
                                            <div className={cx(s.acard, s.acardEscribe, s.pop)}>
                                                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <span className={s.ax} style={{ opacity: .6 }}>¿Qué cambia?</span>
                                                    <button className={s.okRedondo} onClick={agregarAtributo} aria-label="Agregar"><IcoCheck size={14} grosor={3} /></button>
                                                </span>
                                                <input autoFocus aria-label="Qué cambia" placeholder="Ej: Sabor" value={nuevoAtributo}
                                                    onChange={e => setNuevoAtributo(e.target.value)} onKeyDown={alEnter(agregarAtributo)} />
                                            </div>
                                        )}
                                    </div>
                                    {atributo && (
                                        <div className={s.pop}>
                                            <div className={s.pregunta} style={{ marginTop: 24 }}>Añade tus presentaciones</div>
                                            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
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
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 26 }}>
                                            <div style={{ flex: 1, fontSize: 16, fontWeight: 500 }}>Mismo precio para todas</div>
                                            <button className={s.tog} role="switch" aria-checked={mismo} onClick={() => setMismo(m => !m)} aria-label="Mismo precio para todas"><i /></button>
                                        </div>
                                    )}
                                    {valores.length > 0 && mismo && (
                                        <div className={s.pop} style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 12 }}>
                                            <span style={{ fontSize: 30, fontWeight: 700, color: 'var(--c-t35)' }}>$</span>
                                            <input className={s.big} aria-label="Precio de todas" inputMode="numeric" placeholder="Precio" value={miles(precio)}
                                                onChange={e => setPrecio(digitos(e.target.value))} style={{ fontSize: 44, fontWeight: 700, letterSpacing: -1.5 }} />
                                        </div>
                                    )}
                                    {valores.length > 0 && !mismo && (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
                                            {valores.map(v => (
                                                <div key={v} className={cx(s.vrow, s.pop)}>
                                                    <span className={s.vn}>{v}</span>
                                                    <span className={s.vp}>$<input aria-label={`Precio de ${v}`} inputMode="numeric" placeholder="0" value={miles(precios[v] ?? 0)}
                                                        onChange={e => setPrecios(p => ({ ...p, [v]: digitos(e.target.value) }))} /></span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}

                            {tipo === 2 && (
                                <>
                                    <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: -.6, marginTop: 4 }}>¿Qué trae?</div>
                                    {partes.length > 0 && (
                                        <div className={cx(s.sc, s.chips)} style={{ margin: '12px -20px 0', padding: '0 20px' }}>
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
                                    <label className={s.field} style={{ minHeight: 48, borderRadius: 16, marginTop: 14 }}>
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
                                            <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--c-t35)' }}>$</span>
                                            <input className={s.big} aria-label="Precio del combo" inputMode="numeric" placeholder="0" value={miles(precio)}
                                                onChange={e => setPrecio(digitos(e.target.value))} style={{ fontSize: 34, fontWeight: 700, letterSpacing: -1.2 }} />
                                        </span>
                                    </span>
                                    <span className={s.notaTexto} data-tono={nota.tono} style={{ maxWidth: 160, textAlign: 'right', fontSize: 13, fontWeight: 600 }}>{nota.texto}</span>
                                </div>
                            )}
                            <button className={s.go} disabled={sinPrecio} onClick={() => setPaso(3)}>Siguiente</button>
                        </div>
                    </div>

                    {/* 3 · Así lo verán */}
                    <div inert={paso !== 3}>
                        <div className={cx(s.sc, s.pasoScroll)}>
                            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -.8, marginTop: 6 }}>Así lo verán</div>
                            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
                                <div key={paso === 3 ? 'ver' : 'no'} className={cx(s.vista, paso === 3 && s.pop)}>
                                    <div className={s.vistaFoto}>
                                        {vistaFoto
                                            // eslint-disable-next-line @next/next/no-img-element
                                            ? <img className={s.foto} src={vistaFoto} alt="" />
                                            : <Figura forma={forma} tono={tonoNuevo} ancho={70} />}
                                    </div>
                                    <div className={s.vistaPrecio}>{precioVista}</div>
                                    <div className={s.vistaNombre}>{nombre || 'Tu producto'}</div>
                                </div>
                            </div>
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
}
