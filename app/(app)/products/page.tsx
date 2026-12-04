'use client'

import { useSyncExternalStore } from 'react'
import { useStore } from '@/lib/hooks/useData'
import { CatalogoCelular } from '@/components/catalogo/CatalogoCelular'
import cat from '@/components/catalogo/catalogo.module.css'

/* ── Página ─────────────────────────────────────────────────
   El mismo Catálogo en celular y en PC; cambia el diseño, no la lógica.
   Cuál se ve lo decide el CSS desde el primer cuadro (sin parpadeo).
   Solo la vista que está en pantalla pide datos, así nada se carga
   dos veces. */

const PC = '(min-width: 768px)'
function suscribirPantalla(avisar: () => void) {
    const mq = window.matchMedia(PC)
    mq.addEventListener('change', avisar)
    return () => mq.removeEventListener('change', avisar)
}
/** null mientras no se sabe (en el servidor): entonces no se pide nada */
function usePantallaPC(): boolean | null {
    return useSyncExternalStore(suscribirPantalla, () => window.matchMedia(PC).matches, () => null)
}

export default function ProductsPage() {
    const { data: store } = useStore()
    const esPC = usePantallaPC()
    const storeId = store?.id ?? null
    return (
        <>
            <div className={cat.soloCelular}>
                {esPC !== true && <CatalogoCelular storeId={storeId} activo={esPC === false} />}
            </div>
            <div className={cat.soloPC}>
                {esPC !== false && <CatalogoCelular storeId={storeId} activo={esPC === true} pc />}
            </div>
        </>
    )
}
