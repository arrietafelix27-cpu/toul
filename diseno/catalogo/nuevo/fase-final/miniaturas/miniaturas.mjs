// Crea miniaturas (~400 px, WebP) para las fotos viejas. NO toca la base ni los originales:
// sube archivos NUEVOS "<nombre>-mini.webp" y escribe _tmp/minis_valores.sql para que
// Félix lo pegue junto con miniaturas.sql. Uso:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node diseno/catalogo/nuevo/fase-final/miniaturas/miniaturas.mjs [--prueba]
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const URL_BASE = process.env.SUPABASE_URL, LLAVE = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!URL_BASE || !LLAVE) { console.error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY'); process.exit(1) }
const prueba = process.argv.includes('--prueba')
const sb = createClient(URL_BASE, LLAVE, { auth: { persistSession: false } })
const BUCKET = 'product-images', LADO = 400
const PREFIJO = `${URL_BASE}/storage/v1/object/public/${BUCKET}/`

/** Las fotos sin miniatura de una tabla (lectura) */
async function sinMini(tabla) {
    const urls = []
    for (let p = 0; ; p++) {
        const { data, error } = await sb.from(tabla).select('id, image_url, photos').range(p * 1000, p * 1000 + 999)
        if (error) throw error
        for (const f of data) {
            const lista = Array.isArray(f.photos) && f.photos.length ? f.photos : (f.image_url ? [{ url: f.image_url, mini: null }] : [])
            for (const x of lista) if (x?.url && !x.mini) urls.push(x.url)
        }
        if (data.length < 1000) return urls
    }
}

const todas = [...new Set([...(await sinMini('products')), ...(await sinMini('combos'))])]
const nuestras = todas.filter(u => u.startsWith(PREFIJO))
console.log(`Fotos sin miniatura: ${todas.length} (de nuestro bucket: ${nuestras.length})`)
if (prueba) process.exit(0)

const hechas = []
for (const url of nuestras) {
    try {
        const ruta = decodeURIComponent(url.slice(PREFIJO.length))
        const destino = ruta.replace(/\.[a-z0-9]+$/i, '') + '-mini.webp'
        const r = await fetch(url)
        if (!r.ok) throw new Error(`descarga ${r.status}`)
        const mini = await sharp(Buffer.from(await r.arrayBuffer())).rotate()
            .resize({ width: LADO, height: LADO, fit: 'outside', withoutEnlargement: true })
            .webp({ quality: 78 }).toBuffer()
        const { error } = await sb.storage.from(BUCKET).upload(destino, mini, { upsert: false, contentType: 'image/webp', cacheControl: '31536000' })
        if (error && !/exists|Duplicate/i.test(error.message)) throw error
        hechas.push([url, PREFIJO + destino])
        console.log('ok', destino)
    } catch (e) { console.log('se salta', url.slice(-40), e.message) }
}

const q = s => `'${s.replace(/'/g, "''")}'`
const sql = `CREATE TABLE IF NOT EXISTS public.toul_minis (url text PRIMARY KEY, mini text NOT NULL);\n` +
    (hechas.length ? `INSERT INTO public.toul_minis (url, mini) VALUES\n${hechas.map(([u, m]) => `  (${q(u)}, ${q(m)})`).join(',\n')}\nON CONFLICT (url) DO NOTHING;\n` : '')
const salida = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '_tmp', 'minis_valores.sql')
mkdirSync(dirname(salida), { recursive: true })
writeFileSync(salida, sql)
console.log(`Listo: ${hechas.length} miniaturas. Pega ${salida} y luego miniaturas.sql`)
