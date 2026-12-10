'use client'

/* ══════════════════════════════════════════════════════════════
   "Atrás" que siempre vuelve a la pantalla anterior.

   Cada capa que se abre encima (Mi tienda, Personalizar, Pedidos,
   el detalle, Editar…) deja una entrada en el historial. Así el
   botón ‹ de la app, el gesto del borde, el atrás del celular y el
   del navegador hacen lo mismo: cierran solo la capa de arriba.

   Las capas se cierran siempre desde el historial (popstate): el
   botón ‹ hace history.back() y el cierre llega por el mismo camino.

   Toques rápidos: mientras el navegador no confirma un "atrás"
   (popstate), lo siguiente (otro ‹, abrir otra pantalla) espera en
   fila. Así dos toques nunca retroceden de más ni dejan la pila y el
   historial desparejos.
   ══════════════════════════════════════════════════════════════ */

interface Capa { id: string; cerrar: () => void }

let pila: Capa[] = []
let escuchando = false
/** Atrás pedidos al navegador que todavía no llegan */
let enCamino = 0
let fila: (() => void)[] = []
let reloj = 0

function vaciarFila() {
    window.clearTimeout(reloj)
    const f = fila
    fila = []
    for (const paso of f) paso()
}

/** Pide al navegador moverse `n` entradas; lo demás espera la respuesta */
function irHistorial(n: number) {
    enCamino++
    window.clearTimeout(reloj)
    // Por si el navegador nunca responde: la fila no se queda trabada
    reloj = window.setTimeout(() => { enCamino = 0; vaciarFila() }, 600)
    window.history.go(n)
}

const nivel = (): number => {
    const n = (window.history.state as { toulCapa?: unknown } | null)?.toulCapa
    return typeof n === 'number' ? n : 0
}

function alVolver() {
    if (enCamino > 0) enCamino--
    const n = nivel()
    while (pila.length > n) pila.pop()!.cerrar()
    // "Adelante" hacia una capa que ya se cerró: se vuelve al nivel real
    if (n > pila.length) { irHistorial(pila.length - n); return }
    if (!enCamino) vaciarFila()
}

function escuchar() {
    if (escuchando || typeof window === 'undefined') return
    window.addEventListener('popstate', alVolver)
    escuchando = true
}

/** URL de la pantalla con `?tienda` (o `?tienda=personalizar`), sin tocar lo demás */
export function urlCon(param: string | null, valor: string | null): string {
    const u = new URL(window.location.href)
    for (const k of ['tienda']) u.searchParams.delete(k)
    if (param) u.searchParams.set(param, valor ?? '')
    return u.pathname + (u.search ? u.search.replace(/=(&|$)/, '$1') : '') + u.hash
}

/**
 * Una capa se abrió: queda una entrada en el historial para poder
 * volver. `url` cambia la dirección (para Mi tienda y sus pantallas).
 *
 * `abrir` muestra la capa y corre cuando de verdad le toca: si un "atrás"
 * viene en camino (p. ej. esa misma capa cerrándose), espera a que llegue;
 * así el cierre viejo nunca tapa la apertura nueva. Si devuelve false
 * (lo de abajo ya no está), no se abre ni deja entrada.
 */
export function entrarCapa(id: string, cerrar: () => void, url?: string, abrir?: () => boolean | void) {
    if (typeof window === 'undefined') return
    escuchar()
    if (enCamino) { fila.push(() => entrarCapa(id, cerrar, url, abrir)); return }
    if (abrir && abrir() === false) return
    const ya = pila.findIndex(c => c.id === id)
    if (ya >= 0) { pila[ya].cerrar = cerrar; return }
    pila.push({ id, cerrar })
    window.history.pushState({ ...(window.history.state ?? {}), toulCapa: pila.length }, '', url ?? window.location.href)
}

/**
 * La capa ya tiene su entrada en el historial (recarga, o el efecto que la
 * armó corrió dos veces): se vuelve a anotar en la pila sin crear otra.
 */
export function retomarCapa(id: string, cerrar: () => void): boolean {
    if (typeof window === 'undefined') return false
    escuchar()
    if (pila.some(c => c.id === id)) return true
    if (nivel() !== pila.length + 1) return false
    pila.push({ id, cerrar })
    return true
}

/**
 * Cerrar una capa desde la app (botón ‹, gesto, Esc, guardar).
 * Devuelve false si la capa no estaba en la pila: entonces quien
 * llama la cierra directo.
 */
export function salirCapa(id: string): boolean {
    if (typeof window === 'undefined') return false
    if (enCamino) {
        if (!pila.some(c => c.id === id)) return false
        fila.push(() => { salirCapa(id) })
        return true
    }
    const i = pila.findIndex(c => c.id === id)
    if (i < 0) return false
    irHistorial(-(pila.length - i))
    return true
}

export function hayCapa(id: string): boolean {
    return pila.some(c => c.id === id)
}

/**
 * La pantalla se va (se navega a otra página): sus capas se olvidan.
 * Si al volver el historial quedó marcado con capas que ya no existen,
 * se deja en el nivel 0 para que "atrás" no quede mudo.
 */
export function olvidarCapas() {
    pila = []
    fila = []
    enCamino = 0
    if (typeof window !== 'undefined') window.clearTimeout(reloj)
}
export function limpiarNivel(url?: string) {
    if (typeof window === 'undefined') return
    escuchar()
    if (nivel() !== 0 || url) window.history.replaceState({ ...(window.history.state ?? {}), toulCapa: 0 }, '', url ?? window.location.href)
}
