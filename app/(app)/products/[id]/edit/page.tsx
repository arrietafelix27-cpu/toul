import { redirect } from 'next/navigation'

/* Pantalla vieja: se edita desde el detalle, encima de Catálogo */
export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params
    redirect(`/products?producto=p:${encodeURIComponent(id)}`)
}
