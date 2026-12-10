import { redirect } from 'next/navigation'

/* Pantalla vieja: "Nuevo producto" ahora se abre encima de Catálogo */
export default function Pagina() {
    redirect('/products?nuevo')
}
