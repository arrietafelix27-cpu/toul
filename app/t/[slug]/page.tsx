import type { Metadata, Viewport } from 'next'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { Tienda, TiendaEnMarco } from '@/components/tienda/Tienda'
import { StoreClosed } from '@/components/public/StoreClosed'
import type { DatosTienda } from '@/lib/tienda/tipos'

/* ══════════════════════════════════════════════════════════════
   La tienda pública. Se abre sin cuenta.
   Todo sale de una sola función de la base de datos que entrega solo
   lo que se puede pedir: nunca costos, nunca el stock real.
   ══════════════════════════════════════════════════════════════ */

const cargar = cache(async (slug: string): Promise<DatosTienda | null> => {
    const supabase = await createClient()
    const { data } = await supabase.rpc('toul_tienda_publica', { p_slug: slug })
    return (data as DatosTienda | null) ?? null
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params
    const datos = await cargar(slug)
    if (!datos) return { title: 'Tienda no disponible' }
    const { tienda, items } = datos
    const title = tienda.nombre
    const description = tienda.frase || `Mira la tienda de ${tienda.nombre}.`
    const image = tienda.portada || tienda.logo || items.find(i => i.fotos.length)?.fotos[0].url || undefined
    return {
        title,
        description,
        openGraph: { title, description, type: 'website', images: image ? [image] : undefined },
        twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
    }
}

export async function generateViewport({ params }: { params: Promise<{ slug: string }> }): Promise<Viewport> {
    const { slug } = await params
    const datos = await cargar(slug)
    const fondo = datos?.tienda.fondo
    return { themeColor: fondo === 'oscuro' ? '#0e0d0c' : fondo === 'crema' ? '#f7f4ef' : datos?.tienda.estilo === 'toul' ? '#f5f5f7' : '#ffffff' }
}

export default async function TiendaPage({ params, searchParams }: {
    params: Promise<{ slug: string }>
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const { slug } = await params
    const datos = await cargar(slug)
    // ?previa: la misma página dentro de la vista previa de Mi tienda; recibe
    // lo que el dueño está cambiando antes de que se guarde
    if ('previa' in (await searchParams)) return <TiendaEnMarco inicial={datos} />
    if (!datos) return <StoreClosed />
    return (
        <main style={{ height: '100dvh' }}>
            <Tienda datos={datos} />
        </main>
    )
}
