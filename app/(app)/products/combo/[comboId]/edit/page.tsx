import { redirect } from 'next/navigation'

/* Pantalla vieja: el combo se edita desde su detalle, encima de Catálogo */
export default async function Pagina({ params }: { params: Promise<{ comboId: string }> }) {
    const { comboId } = await params
    redirect(`/products?producto=c:${encodeURIComponent(comboId)}`)
}
