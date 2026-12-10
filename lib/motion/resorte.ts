/* ══════════════════════════════════════════════════════════════
   TOUL · Movimiento (Fase 1.5 del Catálogo, reutilizable en toda la app)

   Resortes con la física de Apple: "respuesta" (qué tan rápido llega,
   en segundos) y "amortiguación" (1 = sin rebote; menos de 1 = rebota).
   Un resorte no tiene duración fija: se calcula cuándo queda quieto.

   Se dibujan con la Web Animations API y la función de CSS linear(),
   así corren en la tarjeta de video aunque la página esté ocupada.
   Sin linear() (navegadores viejos) se usan las curvas de siempre.
   ══════════════════════════════════════════════════════════════ */

export interface Resorte {
    /** Segundos hasta llegar (como en SwiftUI) */
    respuesta: number
    /** 1 = sin rebote. 0,7–0,85 = rebote leve (solo cosas pequeñas) */
    amortiguacion: number
}

/**
 * Los resortes de TOUL, afinados contra iOS (medido: "llega" = 98 % del camino).
 * Arranque rápido y final suave; nunca ease-in. Capas grandes sin rebote.
 *   toque      ~90 ms   (respuesta al dedo, < 100 ms)
 *   empuje     ~200 ms llega, ~370 ms quieto (pantalla desde la derecha, como iOS)
 *   hoja       ~250 ms llega, ~440 ms quieto (hoja desde abajo)
 *   morph      ~190 ms llega, ~380 ms quieto (tarjeta ↔ detalle)
 */
export const RESORTES = {
    /** Respuesta al tocar (botones, tarjetas) */
    toque: { respuesta: 0.1, amortiguacion: 1 },
    /** Algo pequeño que aparece o cambia (chips, contadores, interruptor) */
    pop: { respuesta: 0.26, amortiguacion: 0.75 },
    /** Pantalla que entra por la derecha (Editar, Mi tienda y sus pantallas) */
    empuje: { respuesta: 0.22, amortiguacion: 1 },
    /** Hoja que sube desde abajo (Crear) */
    hoja: { respuesta: 0.28, amortiguacion: 0.95 },
    /** Tarjeta que se vuelve detalle y vuelve a ser tarjeta */
    morph: { respuesta: 0.25, amortiguacion: 0.9 },
    /** Reacomodo de la cuadrícula al filtrar, buscar u ordenar */
    reacomodo: { respuesta: 0.24, amortiguacion: 1 },
} satisfies Record<string, Resorte>

/** Los resortes de capas grandes: mientras se mueven, sin vidrio (blur) para no trabar el iPhone */
export const PESADOS: ReadonlySet<Resorte> = new Set([RESORTES.empuje, RESORTES.hoja, RESORTES.morph])

/** Duraciones fijas (ms) para lo que no es resorte */
export const DURACION = { fade: 200, salida: 160, escalon: 24, bloque: 240, cruce: 200 }

/** Curvas de respaldo y para lo que no es resorte */
export const CURVA = {
    salida: 'cubic-bezier(.23, 1, .32, 1)',
    cajon: 'cubic-bezier(.32, .72, 0, 1)',
}

/* ── Física ─────────────────────────────────────────────────── */

/** Posición normalizada (0 → 1) de un resorte a los t segundos, con velocidad inicial v0 (unidades/s) */
export function posicion(r: Resorte, t: number, v0 = 0): number {
    const w = (2 * Math.PI) / r.respuesta
    const z = r.amortiguacion
    // y = x - 1, y(0) = -1, y'(0) = v0
    if (z < 1) {
        const wd = w * Math.sqrt(1 - z * z)
        const c2 = (v0 - z * w) / wd
        return 1 + Math.exp(-z * w * t) * (-Math.cos(wd * t) + c2 * Math.sin(wd * t))
    }
    if (z === 1) return 1 + Math.exp(-w * t) * (-1 + (v0 - w) * t)
    const s = Math.sqrt(z * z - 1)
    const r1 = -w * (z - s), r2 = -w * (z + s)
    const c2 = (v0 + r1) / (r2 - r1)
    return 1 + (-1 - c2) * Math.exp(r1 * t) + c2 * Math.exp(r2 * t)
}

export function velocidad(r: Resorte, t: number, v0 = 0): number {
    const h = 0.001
    return (posicion(r, t + h, v0) - posicion(r, Math.max(0, t - h), v0)) / (t > h ? 2 * h : h + t)
}

/** Segundos hasta que el resorte queda quieto (a menos de 1/1000 del final) */
export function duracion(r: Resorte, v0 = 0): number {
    const paso = 1 / 120
    let quieto = 0
    for (let t = 0; t < 3; t += paso) {
        if (Math.abs(posicion(r, t, v0) - 1) < 0.001 && Math.abs(velocidad(r, t, v0)) < 0.01) {
            quieto += paso
            if (quieto >= 0.05) return Math.max(0.05, t - 0.05)
        } else quieto = 0
    }
    return 3
}

const cache = new Map<string, { easing: string; ms: number }>()
let conLinear: boolean | null = null

function soportaLinear() {
    if (conLinear === null) conLinear = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)')
    return conLinear
}

/** La curva del resorte como easing de CSS y su duración en ms */
export function curvaDe(r: Resorte, v0 = 0): { easing: string; ms: number } {
    const v = Math.round(v0 * 10) / 10
    const llave = `${r.respuesta}|${r.amortiguacion}|${v}`
    const hecho = cache.get(llave)
    if (hecho) return hecho
    const seg = duracion(r, v)
    const ms = Math.round(seg * 1000)
    let easing: string
    if (soportaLinear()) {
        const n = Math.max(12, Math.min(80, Math.round(seg * 60)))
        const puntos: string[] = []
        for (let i = 0; i <= n; i++) {
            const x = i === n ? 1 : posicion(r, (seg * i) / n, v)
            puntos.push(String(Math.round(x * 10000) / 10000))
        }
        easing = `linear(${puntos.join(', ')})`
    } else {
        easing = r.amortiguacion < 0.9 ? 'cubic-bezier(.34, 1.4, .64, 1)' : CURVA.cajon
    }
    const res = { easing, ms }
    cache.set(llave, res)
    return res
}

/** Variables de CSS con los resortes, para transiciones y animaciones de CSS */
export function variablesMovimiento(): string {
    const lineas = Object.entries(RESORTES).map(([nombre, r]) => {
        const c = curvaDe(r)
        return `--m-${nombre}: ${c.easing}; --m-${nombre}-ms: ${c.ms}ms;`
    })
    return `:root { ${lineas.join(' ')} }`
}

/** El usuario pidió menos movimiento */
export function quieto(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Hacia dónde va un gesto soltado con esa velocidad (px/s): la fórmula de Apple */
export function proyectar(velocidadPx: number, desaceleracion = 0.998): number {
    return ((velocidadPx / 1000) * desaceleracion) / (1 - desaceleracion)
}

/** Resistencia al pasarse de un borde: entre más se pasa, menos se mueve */
export function caucho(exceso: number, dimension: number, constante = 0.55): number {
    return (exceso * dimension * constante) / (dimension + constante * Math.abs(exceso))
}
