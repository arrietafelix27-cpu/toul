import { redirect } from 'next/navigation'

/* "Catálogo por link" ahora es Mi tienda, dentro de Catálogo */
export default function CatalogoPorLink() {
    redirect('/products/tienda')
}
