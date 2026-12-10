-- Deshace miniaturas.sql: "photos" vuelve exactamente a como estaba
BEGIN;
UPDATE public.products p SET photos = r.photos
  FROM public.toul_respaldo_minis r WHERE r.tabla = 'products' AND r.id = p.id;
UPDATE public.combos c SET photos = r.photos
  FROM public.toul_respaldo_minis r WHERE r.tabla = 'combos' AND r.id = c.id;
DROP TABLE public.toul_respaldo_minis;
DROP TABLE IF EXISTS public.toul_minis;
COMMIT;
