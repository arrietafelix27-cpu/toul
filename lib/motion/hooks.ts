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
import { Movil, type Estado, type Pintor } from './movil'

export function useMovil<T extends Estado>(inicial: T, pintores: () => Pintor<T>[]): Movil<T> {
    const [movil] = useState(() => new Movil(inicial, pintores))
    useLayoutEffect(() => { movil.cambiarPintores(pintores) })
    return movil
}

/**
 * Capa que entra y sale con movimiento. Mientras sale sigue montada;
 * si se vuelve a abrir a mitad de la salida, regresa desde donde va.
 * `animar(true)` corre un cuadro después de montar (así sí se ve la entrada).
 */
export function useCapa(abierto: boolean, animar: (entrar: boolean) => Promise<boolean>): boolean {
    const [montada, setMontada] = useState(abierto)
    const animarRef = useRef(animar)
    useLayoutEffect(() => { animarRef.current = animar })

    if (abierto && !montada) setMontada(true)

    useLayoutEffect(() => {
        if (!montada) return
        if (abierto) {
            const id = requestAnimationFrame(() => { animarRef.current(true) })
            return () => cancelAnimationFrame(id)
        }
        let vivo = true
        animarRef.current(false).then(fin => { if (fin && vivo) setMontada(false) })
        return () => { vivo = false }
    }, [abierto, montada])

    return montada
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
