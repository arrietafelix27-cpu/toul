import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { COOKIE_PERIODO_INICIO, periodoInicial } from '@/lib/periodos'
import InicioCliente from './InicioCliente'

/* Inicio abre en el periodo que el usuario dejó elegido, ya desde el
   servidor (nunca aparece "Hoy" para después cambiar). */
export default async function InicioPage() {
    const cookie = (await cookies()).get(COOKIE_PERIODO_INICIO)?.value ?? null
    let cuenta: string | null = null
    try {
        const supabase = await createClient()
        const { data } = await supabase.auth.getClaims()
        const uid = data?.claims?.sub
        if (uid) {
            const { data: fila } = await supabase.from('store_members').select('inicio_periodo').eq('user_id', uid).maybeSingle()
            cuenta = (fila as { inicio_periodo?: string } | null)?.inicio_periodo ?? null
        }
    } catch { /* sin la cuenta: queda la copia del equipo */ }
    return <InicioCliente periodoInicial={periodoInicial(cuenta, cookie)} />
}
