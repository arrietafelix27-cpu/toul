-- =================================================================
-- Deshace migracion_fotos.sql
-- image_url (la foto 1) no se toca: la app y la tienda siguen con su foto.
-- Se pierden solo las fotos 2 y 3 que se hayan agregado (los archivos
-- quedan en el storage, sin borrarse).
-- =================================================================

DROP TRIGGER IF EXISTS trg_fotos_sync ON products;
DROP TRIGGER IF EXISTS trg_fotos_sync ON combos;
DROP FUNCTION IF EXISTS public.toul_fotos_sync();

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_photos_max_3;
ALTER TABLE combos   DROP CONSTRAINT IF EXISTS combos_photos_max_3;
ALTER TABLE products DROP COLUMN IF EXISTS photos;
ALTER TABLE combos   DROP COLUMN IF EXISTS photos;

NOTIFY pgrst, 'reload schema';
