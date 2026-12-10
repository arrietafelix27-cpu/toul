import { redirect } from 'next/navigation'

/* Pantalla vieja: las presentaciones están en el detalle del producto */
export default async function Pagina({ params }: { params: Promise<{ id: string; variantId: string }> }) {
    const { id } = await params
    redirect(`/products?producto=p:${encodeURIComponent(id)}`)
}
