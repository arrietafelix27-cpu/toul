/* ══════════════════════════════════════════════════════════════
   Movil: mueve uno o varios elementos con un resorte.

   El estado es un grupo de números (x, escala, progreso...). Cada
   elemento dice cómo se pinta con esos números (solo transform y
   opacity, o clip-path para las esquinas). Todos se mueven con la
   misma curva, así que van juntos.

   Se puede cambiar de destino a mitad de camino: arranca desde donde
   está en ese instante y conserva su velocidad (nada de saltos).
   Un gesto puede mover el estado con `saltar` y al soltar entregar
   su velocidad a `ir`.
   ══════════════════════════════════════════════════════════════ */

import { PESADOS, curvaDe, posicion, quieto, velocidad, type Resorte } from './resorte'

/* Mientras una capa grande se mueve, <html data-moviendo>: el CSS quita el
   vidrio (backdrop-filter) y pone un fondo sólido; vuelve al quedar quieto.
   El blur sobre algo que se mueve es lo que más traba Safari en iPhone. */
let pesadas = 0
let quitarVidrio = 0
function moviendo(si: boolean) {
    if (typeof document === 'undefined') return
    if (si) {
        pesadas++
        window.clearTimeout(quitarVidrio)
        document.documentElement.dataset.moviendo = ''
        return
    }
    pesadas = Math.max(0, pesadas - 1)
    if (!pesadas) quitarVidrio = window.setTimeout(() => { if (!pesadas) delete document.documentElement.dataset.moviendo }, 80)
}

export type Estado = Record<string, number>
export type Pintor<T extends Estado> = [Element | null | undefined, (v: T) => Keyframe]

function aplicar(el: Element, kf: Keyframe) {
    const st = (el as HTMLElement).style
    for (const [k, v] of Object.entries(kf)) {
        if (k === 'offset' || k === 'easing' || k === 'composite') continue
        ;(st as unknown as Record<string, string>)[k] = v == null ? '' : String(v)
    }
}

export class Movil<T extends Estado> {
    private desde: T
    private hasta: T
    private resorte: Resorte | null = null
    private v0 = 0
    private ms = 0
    private inicio = 0
    private anims: Animation[] = []
    private turno = 0
    private pintores: () => Pintor<T>[]
    private pesado = false
    private soltarPesado = 0

    constructor(inicial: T, pintores: () => Pintor<T>[]) {
        this.desde = { ...inicial }
        this.hasta = { ...inicial }
        this.pintores = pintores
    }

    cambiarPintores(p: () => Pintor<T>[]) { this.pintores = p }

    /** Segundos desde que arrancó el movimiento actual */
    private transcurrido(): number {
        const a = this.anims[0]
        const t = a && typeof a.currentTime === 'number' ? a.currentTime : performance.now() - this.inicio
        return Math.max(0, Math.min(this.ms, t)) / 1000
    }

    get moviendose(): boolean { return this.anims.length > 0 }

    /** Dónde está ahora mismo (también a mitad de camino) */
    valor(): T {
        if (!this.resorte || !this.anims.length) return { ...this.hasta }
        const p = posicion(this.resorte, this.transcurrido(), this.v0)
        const v = {} as Record<string, number>
        for (const k in this.hasta) v[k] = this.desde[k] + (this.hasta[k] - this.desde[k]) * p
        return v as T
    }

    /** Velocidad actual de cada número (unidades por segundo) */
    rapidez(): T {
        const v = {} as Record<string, number>
        const dp = this.resorte && this.anims.length ? velocidad(this.resorte, this.transcurrido(), this.v0) : 0
        for (const k in this.hasta) v[k] = (this.hasta[k] - this.desde[k]) * dp
        return v as T
    }

    get destino(): T { return { ...this.hasta } }

    /** Marca "en movimiento" (sin vidrio) hasta que quede quieto */
    private marcar(si: boolean) {
        window.clearTimeout(this.soltarPesado)
        if (si && !this.pesado) { this.pesado = true; moviendo(true) }
        if (!si && this.pesado) { this.pesado = false; moviendo(false) }
    }

    private detener() {
        this.turno++
        const anims = this.anims
        this.anims = []
        return anims
    }

    /** Pone el estado sin animar (gestos que siguen el dedo) */
    saltar(v: T) {
        const viejas = this.detener()
        this.desde = { ...v }
        this.hasta = { ...v }
        this.resorte = null
        for (const [el, pintar] of this.pintores()) if (el) aplicar(el, pintar(v))
        for (const a of viejas) a.cancel()
        // Un gesto llama esto en cada cuadro: el vidrio vuelve si deja de llamarse
        if (this.pesado) {
            window.clearTimeout(this.soltarPesado)
            this.soltarPesado = window.setTimeout(() => { if (!this.anims.length) this.marcar(false) }, 160)
        }
    }

    /** Un gesto con el dedo empieza: capa grande en movimiento (sin vidrio) */
    agarrar() { this.marcar(true) }

    /**
     * Va hacia `destino` con el resorte. Devuelve true si llegó, false si
     * otro movimiento lo interrumpió. `velocidad` (unidades/s) es la del
     * dedo al soltar; si no viene, conserva la que traía.
     */
    ir(destino: T, resorte: Resorte, opciones: { velocidad?: Partial<T> } = {}): Promise<boolean> {
        const actual = this.valor()
        const traia = opciones.velocidad ?? this.rapidez()
        const viejas = this.detener()
        const turno = this.turno

        // Velocidad normalizada: lo que traía, proyectado sobre el nuevo recorrido
        let num = 0, den = 0
        for (const k in destino) {
            const d = destino[k] - actual[k]
            num += (traia[k] ?? 0) * d
            den += d * d
        }
        const v0 = den > 1e-6 ? Math.max(-40, Math.min(40, num / den)) : 0

        this.desde = { ...actual }
        this.hasta = { ...destino }
        this.resorte = resorte
        this.v0 = v0

        const pintores = this.pintores()
        // Deja puesto donde está para que cancelar lo viejo no haga saltar nada
        for (const [el, pintar] of pintores) if (el) aplicar(el, pintar(actual))
        for (const a of viejas) a.cancel()

        if (den <= 1e-6) {
            for (const [el, pintar] of pintores) if (el) aplicar(el, pintar(destino))
            this.resorte = null
            if (this.pesado) this.marcar(false)
            return Promise.resolve(true)
        }
        if (PESADOS.has(resorte)) this.marcar(true)

        const suave = quieto()
        const curva = suave ? { easing: 'ease-out', ms: 200 } : curvaDe(resorte, v0)
        this.ms = curva.ms
        this.inicio = performance.now()
        this.anims = pintores.filter(([el]) => el).map(([el, pintar]) =>
            (el as Element).animate([pintar(actual), pintar(destino)], { duration: curva.ms, easing: curva.easing, fill: 'both' }))

        const primera = this.anims[0]
        if (!primera) { this.marcar(false); return Promise.resolve(true) }
        /* Llega al final siempre: por el evento de la animación o, si el
           navegador no lo manda (pestaña oculta, elemento sin pintar), por
           reloj. Nada queda a mitad de camino esperando un evento. */
        return new Promise<boolean>(listo => {
            let hecho = false
            const terminar = (llego: boolean) => {
                if (hecho) return
                hecho = true
                window.clearTimeout(reloj)
                if (turno !== this.turno) { listo(false); return }
                const anims = this.detener()
                for (const [el, pintar] of pintores) if (el) aplicar(el, pintar(destino))
                for (const a of anims) a.cancel()
                this.resorte = null
                this.marcar(false)
                listo(llego)
            }
            const reloj = window.setTimeout(() => terminar(true), curva.ms + 120)
            primera.finished.then(() => terminar(true), () => { if (turno !== this.turno) { hecho = true; window.clearTimeout(reloj); listo(false) } })
        })
    }
}

/* ── Atajos para pintar ─────────────────────────────────────── */

/** translate3d + escala (uniforme o por eje) */
export function mover(x = 0, y = 0, s = 1, sy?: number): string {
    return `translate3d(${x}px, ${y}px, 0) scale(${s}${sy === undefined ? '' : `, ${sy}`})`
}
