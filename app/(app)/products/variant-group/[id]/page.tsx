import { redirect } from 'next/navigation'

/* Pantalla vieja: el producto con presentaciones se abre encima de Catálogo */
export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params
    redirect(`/products?producto=p:${encodeURIComponent(id)}`)
}
