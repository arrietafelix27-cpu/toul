'use client'

/* ══════════════════════════════════════════════════════════════
   Ganchos de movimiento que comparten todas las pantallas:
   useMovil       un Movil que vive lo que vive el componente
   useCapa        montar → entrar al siguiente cuadro → salir → desmontar
   useArrastre    seguir el dedo (borde izquierdo para volver, hoja hacia abajo)
   usePresion     respuesta al tocar en el mismo cuadro
   estadoFlip     una tarjeta que se vuelve otra cosa (morph)
   ══════════════════════════════════════════════════════════════ */

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Movil, mover, type Estado, type Pintor } from './movil'
import { RESORTES, proyectar, quieto } from './resorte'

export function useMovil<T extends Estado>(inicial: T, pintores: () => Pintor<T>[]): Movil<T> {
    const [movil] = useState(() => new Movil(inicial, pintores))
    useLayoutEffect(() => { movil.cambiarPintores(pintores) })
    return movil
}

/**
 * Capa que entra y sale con movimiento. Lo que manda es `abierto` (sale del
 * historial), nunca un evento de fin de animación:
 *   - abierto → montada y va hacia adentro (un cuadro después de montar,
 *     así la pantalla ya está pintada cuando arranca)
 *   - cerrado → va hacia afuera y se desmonta al llegar. Si algo la
 *     interrumpe sin hacerse cargo, vuelve a cerrarse; al tercer intento
 *     `forzar(false)` la deja afuera de una. Nunca queda a mitad.
 * Si se vuelve a abrir a mitad de la salida, regresa desde donde va.
 */
export function useCapa(abierto: boolean, animar: (entrar: boolean) => Promise<boolean>, forzar?: (entrar: boolean) => void): boolean {
    const [montada, setMontada] = useState(abierto)
    const animarRef = useRef(animar)
    const forzarRef = useRef(forzar)
    useLayoutEffect(() => { animarRef.current = animar; forzarRef.current = forzar })

    if (abierto && !montada) setMontada(true)

    useLayoutEffect(() => {
        if (!montada) return
        let vivo = true
        if (abierto) {
            const id = requestAnimationFrame(() => { if (vivo) animarRef.current(true) })
            return () => { vivo = false; cancelAnimationFrame(id) }
        }
        let intentos = 0
        const cerrar = () => {
            animarRef.current(false).then(fin => {
                if (!vivo) return
                if (fin) { setMontada(false); return }
                if (++intentos < 3) requestAnimationFrame(() => { if (vivo) cerrar() })
                else { forzarRef.current?.(false); setMontada(false) }
            })
        }
        cerrar()
        return () => { vivo = false }
    }, [abierto, montada])

    return montada
}

/**
 * Antes de mover una pantalla: que sus fotos de arriba ya estén decodificadas
 * (así no se decodifican a mitad del movimiento). Espera como mucho `tope` ms
 * (2 cuadros): la respuesta al toque no puede pasar de ~100 ms.
 */
export function fotosListas(el: HTMLElement | null | undefined, tope = 32): Promise<void> {
    if (!el) return Promise.resolve()
    const alto = window.innerHeight
    // Solo las que ya bajaron (las que no, igual no se pueden decodificar: entran con su fundido)
    const fotos = [...el.querySelectorAll('img')].filter(i => i.complete && i.naturalWidth > 0 && i.offsetTop < alto * 1.2 && typeof i.decode === 'function')
    if (!fotos.length) return Promise.resolve()
    return Promise.race([
        Promise.all(fotos.map(i => i.decode().catch(() => undefined))).then(() => undefined),
        new Promise<void>(r => window.setTimeout(r, tope)),
    ])
}

/* ── Gestos ─────────────────────────────────────────────────── */

export interface Arrastre {
    /** Al empezar a moverse: ¿este gesto es mío? (dx, dy desde el toque) */
    empezar: (dx: number, dy: number, inicio: { x: number; y: number; objetivo: EventTarget | null }) => boolean
    /** Mientras se mueve (px desde el toque) */
    mover: (dx: number, dy: number) => void
    /** Al soltar, con la velocidad del dedo (px/s) */
    soltar: (dx: number, dy: number, vx: number, vy: number) => void
}

/**
 * Sigue el dedo (o el mouse). Con toque usa eventos táctiles para poder
 * frenar el scroll solo cuando el gesto es nuestro. La velocidad sale de
 * los últimos 80 ms de movimiento.
 */
export function useArrastre(ref: RefObject<HTMLElement | null>, activo: boolean, gesto: Arrastre) {
    const g = useRef(gesto)
    useLayoutEffect(() => { g.current = gesto })

    useEffect(() => {
        const el = ref.current
        if (!el || !activo) return
        let inicio: { x: number; y: number; objetivo: EventTarget | null } | null = null
        let mio: boolean | null = null
        let historia: { x: number; y: number; t: number }[] = []
        const SLOP = 8

        const arranca = (x: number, y: number, objetivo: EventTarget | null) => {
            inicio = { x, y, objetivo }; mio = null; historia = [{ x, y, t: performance.now() }]
        }
        const mueve = (x: number, y: number): boolean => {
            if (!inicio) return false
            const dx = x - inicio.x, dy = y - inicio.y
            if (mio === null) {
                if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return false
                mio = g.current.empezar(dx, dy, inicio)
                if (!mio) { inicio = null; return false }
            }
            const t = performance.now()
            historia.push({ x, y, t })
            while (historia.length > 2 && t - historia[0].t > 80) historia.shift()
            g.current.mover(dx, dy)
            return true
        }
        const termina = (x: number | null, y: number | null) => {
            if (!inicio) return
            if (mio) {
                const ult = historia[historia.length - 1]
                const fx = x ?? ult.x, fy = y ?? ult.y
                const pri = historia[0]
                const dt = Math.max(1, ult.t - pri.t) / 1000
                const quietoHace = performance.now() - ult.t > 100
                const vx = quietoHace ? 0 : (ult.x - pri.x) / dt
                const vy = quietoHace ? 0 : (ult.y - pri.y) / dt
                g.current.soltar(fx - inicio.x, fy - inicio.y, vx, vy)
            }
            inicio = null; mio = null
        }

        const ts = (e: TouchEvent) => { if (e.touches.length === 1) arranca(e.touches[0].clientX, e.touches[0].clientY, e.target); else termina(null, null) }
        const tm = (e: TouchEvent) => {
            const t = e.touches[0]
            if (t && mueve(t.clientX, t.clientY) && e.cancelable) e.preventDefault()
        }
        const te = (e: TouchEvent) => { const t = e.changedTouches[0]; termina(t ? t.clientX : null, t ? t.clientY : null) }
        const md = (e: PointerEvent) => { if (e.pointerType === 'mouse' && e.button === 0) arranca(e.clientX, e.clientY, e.target) }
        const mm = (e: PointerEvent) => { if (e.pointerType === 'mouse' && inicio) mueve(e.clientX, e.clientY) }
        const mu = (e: PointerEvent) => { if (e.pointerType === 'mouse') termina(e.clientX, e.clientY) }

        el.addEventListener('touchstart', ts, { passive: true })
        el.addEventListener('touchmove', tm, { passive: false })
        el.addEventListener('touchend', te, { passive: true })
        el.addEventListener('touchcancel', te, { passive: true })
        el.addEventListener('pointerdown', md)
        window.addEventListener('pointermove', mm)
        window.addEventListener('pointerup', mu)
        return () => {
            el.removeEventListener('touchstart', ts)
            el.removeEventListener('touchmove', tm)
            el.removeEventListener('touchend', te)
            el.removeEventListener('touchcancel', te)
            el.removeEventListener('pointerdown', md)
            window.removeEventListener('pointermove', mm)
            window.removeEventListener('pointerup', mu)
        }
    }, [ref, activo])
}

/**
 * Respuesta al tocar en el mismo cuadro: marca `data-pres` en el botón
 * apenas el dedo lo toca (el :active de iPhone llega tarde o no llega).
 * Si el dedo se va a hacer scroll, se suelta solo.
 */
export function usePresion(selector: string, alPresionar?: (el: HTMLElement) => void) {
    const cb = useRef(alPresionar)
    useLayoutEffect(() => { cb.current = alPresionar })
    useEffect(() => {
        let actual: HTMLElement | null = null
        const soltar = () => { if (actual) { delete actual.dataset.pres; actual = null } }
        const baja = (e: PointerEvent) => {
            if (e.button > 0) return
            const el = (e.target as Element | null)?.closest?.(selector) as HTMLElement | null
            if (!el || (el as HTMLButtonElement).disabled) return
            soltar()
            actual = el
            el.dataset.pres = ''
            cb.current?.(el)
        }
        document.addEventListener('pointerdown', baja, { capture: true, passive: true })
        document.addEventListener('pointerup', soltar, { capture: true, passive: true })
        document.addEventListener('pointercancel', soltar, { capture: true, passive: true })
        window.addEventListener('blur', soltar)
        return () => {
            soltar()
            document.removeEventListener('pointerdown', baja, { capture: true })
            document.removeEventListener('pointerup', soltar, { capture: true })
            document.removeEventListener('pointercancel', soltar, { capture: true })
            window.removeEventListener('blur', soltar)
        }
    }, [selector])
}

/* ── Morph (FLIP) ───────────────────────────────────────────── */

export type EstadoFlip = { x: number; y: number; s: number; cx: number; cy: number; r: number }
export interface Caja { left: number; top: number; width: number; height: number }

/**
 * Dónde y a qué escala va un elemento de tamaño `base` para cubrir la
 * caja `c` sin deformarse: escala pareja y lo que sobra se recorta con
 * clip-path, que también hace las esquinas.
 */
export function estadoFlip(c: Caja, base: { w: number; h: number }, radio: number): EstadoFlip {
    const s = Math.max(c.width / base.w, c.height / base.h)
    return {
        x: c.left + c.width / 2 - (base.w * s) / 2,
        y: c.top + c.height / 2 - (base.h * s) / 2,
        s,
        cx: Math.max(0, (base.w - c.width / s) / 2),
        cy: Math.max(0, (base.h - c.height / s) / 2),
        r: radio / s,
    }
}

export function pintarFlip(v: EstadoFlip): Keyframe {
    const r = Math.max(0, v.r)
    return {
        transform: `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.s})`,
        clipPath: `inset(${v.cy}px ${v.cx}px ${v.cy}px ${v.cx}px round ${r}px)`,
    }
}

/* ── Empuje (pantalla que entra por la derecha, como en iPhone) ── */

export interface OpcionesEmpuje {
    /** La pantalla que entra */
    capa: RefObject<HTMLElement | null>
    /** La de atrás: se corre 30 % hacia la izquierda */
    atras?: RefObject<HTMLElement | null>
    /** El velo que oscurece la de atrás */
    velo?: RefObject<HTMLElement | null>
    /** La franja del borde izquierdo para volver deslizando */
    borde?: RefObject<HTMLElement | null>
    /** El dedo la soltó lejos: hay que cerrarla (por el historial) */
    alCerrar: () => void
    /** Abrir sin movimiento (llegó por un link directo) */
    sinAnimar?: () => boolean
}

const entre01 = (n: number) => Math.max(0, Math.min(1, n))
function soltarTransform(el: HTMLElement | null | undefined) { if (el) el.style.transform = '' }

/**
 * Mi tienda, Personalizar, Pedidos…: entran por la derecha con el
 * resorte de Editar, la de atrás se corre y se oscurece, y se vuelve
 * con el gesto del borde. Se puede agarrar a mitad de camino.
 * Devuelve si la capa está montada (también mientras sale).
 */
export function useEmpuje(abierto: boolean, o: OpcionesEmpuje): boolean {
    const vel = useRef(0)
    const op = useRef(o)
    const abiertoRef = useRef(abierto)
    useLayoutEffect(() => { op.current = o; abiertoRef.current = abierto })
    // Cuánto hay que correrla para que quede fuera de la pantalla por la derecha
    const ancho = () => { const c = op.current.capa.current; return Math.max(1, window.innerWidth - (c?.offsetLeft ?? 0)) }
    const mov = useMovil({ e: 0 }, () => {
        const q0 = quieto()
        const w = ancho()
        return [
            [op.current.atras?.current, v => ({ transform: q0 ? 'none' : mover(-0.3 * w * entre01(v.e)) })],
            [op.current.velo?.current, v => ({ opacity: String(0.45 * entre01(v.e)) })],
            [op.current.capa.current, v => (q0 ? { transform: 'none', opacity: String(entre01(v.e)) } : { transform: mover(w * (1 - v.e)), opacity: '1' })],
        ]
    })
    const montada = useCapa(abierto, async entrar => {
        if (entrar && op.current.sinAnimar?.()) { mov.saltar({ e: 1 }); return true }
        // Entra ya pintada y con sus fotos listas (si se cerró mientras tanto, no entra)
        if (entrar && !mov.moviendose && mov.valor().e < 0.01) {
            await fotosListas(op.current.capa.current)
            if (!abiertoRef.current) return false
        }
        const v = vel.current
        vel.current = 0
        const fin = await mov.ir({ e: entrar ? 1 : 0 }, RESORTES.empuje, v ? { velocidad: { e: v } } : {})
        // Cerrada del todo: la de atrás queda sin transform (no atrapa lo fijo de adentro)
        if (fin && !entrar) soltarTransform(op.current.atras?.current)
        return fin
    }, entrar => {
        mov.saltar({ e: entrar ? 1 : 0 })
        if (!entrar) soltarTransform(op.current.atras?.current)
    })
    const sinBorde = useRef<HTMLElement | null>(null)
    useArrastre(o.borde ?? sinBorde, abierto && montada, {
        empezar: (dx, dy) => {
            const mio = dx > 0 && Math.abs(dx) > Math.abs(dy)
            if (mio) mov.agarrar()
            return mio
        },
        mover: dx => mov.saltar({ e: entre01(1 - dx / ancho()) }),
        soltar: (dx, _dy, vx) => {
            const w = ancho()
            if (dx + proyectar(vx) > w / 2) { vel.current = -vx / w; op.current.alCerrar() }
            else mov.ir({ e: 1 }, RESORTES.empuje, { velocidad: { e: -vx / w } })
        },
    })
    return montada
}
