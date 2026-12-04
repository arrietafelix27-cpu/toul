'use client'

import { useStore } from '@/lib/hooks/useData'
import { MiTienda } from '@/components/tienda/MiTienda'

/* Mi tienda vive dentro de Catálogo: la barra deja Catálogo prendido */
export default function MiTiendaPage() {
    const { data: store } = useStore()
    return <MiTienda storeId={store?.id ?? null} />
}
