# Miniaturas para las fotos viejas — PROPUESTA (no se ha corrido nada)

**Qué arregla:** las fotos subidas antes de la Fase 1.5 no tienen miniatura (`mini = null`).
La cuadrícula de la tienda las pide grandes (por el achicador de Vercel), y por eso cargan lento.

**Qué hace (3 pasos, los corre Félix):**

1. `node diseno/catalogo/nuevo/fase-final/miniaturas/miniaturas.mjs`
   - Lee `products` y `combos` (solo lectura) y junta las fotos sin miniatura.
   - Por cada foto: la baja, crea una WebP de ~400 px (lado corto) y la sube como
     **archivo nuevo** `…/<nombre>-mini.webp` en la misma carpeta del bucket
     (`upsert: false`: si ya existe, no la pisa). Caché de 1 año.
   - **No toca la base ni las fotos originales.** Escribe `_tmp/minis_valores.sql`
     (lista foto → miniatura; queda fuera del repo porque trae datos reales).
   - Variables: `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (en tu terminal, nunca en el repo).
   - Opcional: `--prueba` hace todo menos subir (solo cuenta).
2. En el SQL Editor de Supabase: pegar `_tmp/minis_valores.sql` y luego `miniaturas.sql`.
   - Guarda una copia de `photos` de cada fila que va a cambiar (`toul_respaldo_minis`).
   - Solo llena `mini` donde hoy está vacío y la URL coincide. Nada más.
   - Filas con `photos = []` y solo `image_url`: quedan como `[{url: image_url, mini}]`
     (la tienda y el catálogo ya las leen así hoy, la foto mostrada es la misma).
3. Revisar la tienda de prueba. Si algo no cuadra: `rollback_miniaturas.sql`
   (devuelve `photos` exactamente como estaba). Los archivos `-mini` quedan en el bucket
   sin uso; se pueden borrar después si quieres.

**No cambia:** precios, stock, ventas, cifras, `image_url`, ni ningún archivo existente.
