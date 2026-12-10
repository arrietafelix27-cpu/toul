import { redirect } from 'next/navigation'

/* Mi tienda vive encima de Catálogo (entra por la derecha y vuelve con atrás) */
export default function MiTiendaPage() {
    redirect('/products?tienda')
}
