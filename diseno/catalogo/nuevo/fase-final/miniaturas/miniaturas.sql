-- =================================================================
-- Miniaturas para fotos viejas — SOLO llena el campo "mini"
-- Antes: pegar _tmp/minis_valores.sql (crea y llena toul_minis)
-- Deshacer: rollback_miniaturas.sql
-- =================================================================
BEGIN;

-- 1. Copia de lo que va a cambiar (para deshacer al peso)
CREATE TABLE IF NOT EXISTS public.toul_respaldo_minis (
    tabla text NOT NULL, id uuid NOT NULL, photos jsonb NOT NULL,
    guardado timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tabla, id)
);

INSERT INTO public.toul_respaldo_minis (tabla, id, photos)
SELECT 'products', p.id, p.photos FROM public.products p
 WHERE EXISTS (SELECT 1 FROM public.toul_minis m
                WHERE m.url = p.image_url
                   OR m.url IN (SELECT f->>'url' FROM jsonb_array_elements(p.photos) f))
ON CONFLICT DO NOTHING;
INSERT INTO public.toul_respaldo_minis (tabla, id, photos)
SELECT 'combos', c.id, c.photos FROM public.combos c
 WHERE EXISTS (SELECT 1 FROM public.toul_minis m
                WHERE m.url = c.image_url
                   OR m.url IN (SELECT f->>'url' FROM jsonb_array_elements(c.photos) f))
ON CONFLICT DO NOTHING;

-- 2. Llena "mini" solo donde está vacío (mismo orden, misma URL)
CREATE OR REPLACE FUNCTION pg_temp.con_minis(p_photos jsonb, p_image_url text) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT CASE
        WHEN jsonb_array_length(p_photos) > 0 THEN (
            SELECT jsonb_agg(CASE WHEN COALESCE(f->>'mini', '') = '' AND m.mini IS NOT NULL
                                  THEN f || jsonb_build_object('mini', m.mini) ELSE f END ORDER BY n)
              FROM jsonb_array_elements(p_photos) WITH ORDINALITY t(f, n)
              LEFT JOIN public.toul_minis m ON m.url = f->>'url')
        ELSE (SELECT jsonb_build_array(jsonb_build_object('url', p_image_url, 'mini', m.mini))
                FROM public.toul_minis m WHERE m.url = p_image_url)
    END $$;

UPDATE public.products p SET photos = pg_temp.con_minis(p.photos, p.image_url)
  FROM public.toul_respaldo_minis r WHERE r.tabla = 'products' AND r.id = p.id;
UPDATE public.combos c SET photos = pg_temp.con_minis(c.photos, c.image_url)
  FROM public.toul_respaldo_minis r WHERE r.tabla = 'combos' AND r.id = c.id;

-- 3. Revisión: cuántas fotos quedaron con miniatura (debe ser = filas de toul_minis usadas)
SELECT 'products' AS tabla, count(*) AS fotos_con_mini
  FROM public.products p, jsonb_array_elements(p.photos) f
 WHERE f->>'mini' IN (SELECT mini FROM public.toul_minis)
UNION ALL
SELECT 'combos', count(*) FROM public.combos c, jsonb_array_elements(c.photos) f
 WHERE f->>'mini' IN (SELECT mini FROM public.toul_minis);

COMMIT;
