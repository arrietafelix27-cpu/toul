-- =================================================================
-- Fase 1.6 · Hasta 3 fotos por producto y por combo
-- Se corre una vez en el SQL Editor de Supabase. Deshacer: rollback_fotos.sql
--
-- Qué hace:
--   - Agrega la columna "photos" (lista ordenada de hasta 3 fotos) a
--     products y combos. Cada foto: {"url": grande, "mini": miniatura}.
--   - No toca ninguna fila: la columna nace vacía ('[]') sin reescribir
--     la tabla. Mientras esté vacía, la app usa image_url como foto 1.
--   - image_url sigue siendo la foto 1 (POS, tarjetas, tienda pública y
--     toul_public_catalog la siguen leyendo igual; esa no se toca).
--   - Un trigger mantiene las dos cosas iguales:
--       * si cambia la lista, image_url = foto 1 de la lista;
--       * si una pantalla vieja cambia solo image_url, se cambia la foto 1
--         y las otras quedan; si la quita, la lista queda vacía.
-- No cambia funciones existentes ni el storage.
-- =================================================================

ALTER TABLE products ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE combos   ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_photos_max_3;
ALTER TABLE products ADD CONSTRAINT products_photos_max_3
    CHECK (jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) <= 3);
ALTER TABLE combos DROP CONSTRAINT IF EXISTS combos_photos_max_3;
ALTER TABLE combos ADD CONSTRAINT combos_photos_max_3
    CHECK (jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) <= 3);

CREATE OR REPLACE FUNCTION public.toul_fotos_sync()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF jsonb_array_length(NEW.photos) > 0 THEN
            NEW.image_url := NEW.photos->0->>'url';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.photos IS DISTINCT FROM OLD.photos THEN
        -- La lista manda: la foto 1 es la principal
        NEW.image_url := NEW.photos->0->>'url';
    ELSIF NEW.image_url IS DISTINCT FROM OLD.image_url AND jsonb_array_length(NEW.photos) > 0 THEN
        -- Una pantalla vieja cambió solo la foto principal
        IF NEW.image_url IS NULL THEN
            NEW.photos := '[]'::jsonb;
        ELSE
            NEW.photos := jsonb_set(NEW.photos, '{0}', jsonb_build_object('url', NEW.image_url));
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fotos_sync ON products;
CREATE TRIGGER trg_fotos_sync BEFORE INSERT OR UPDATE OF photos, image_url ON products
    FOR EACH ROW EXECUTE FUNCTION toul_fotos_sync();
DROP TRIGGER IF EXISTS trg_fotos_sync ON combos;
CREATE TRIGGER trg_fotos_sync BEFORE INSERT OR UPDATE OF photos, image_url ON combos
    FOR EACH ROW EXECUTE FUNCTION toul_fotos_sync();

NOTIFY pgrst, 'reload schema';

-- Revisión después de correrlo (debe dar 0 y 0: ninguna fila cambió):
-- SELECT (SELECT count(*) FROM products WHERE photos <> '[]') AS productos,
--        (SELECT count(*) FROM combos   WHERE photos <> '[]') AS combos;
