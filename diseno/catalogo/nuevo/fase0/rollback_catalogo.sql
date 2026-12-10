-- =================================================================
-- TOUL — Catálogo nuevo: REVERSA de migracion_catalogo.sql
-- =================================================================
-- Deja la base de datos como estaba antes. Borra los pedidos que se
-- hayan recibido y los ajustes de Mi tienda (no toca ventas, compras,
-- inventario ni clientes). Los "Inventario inicial" que ya entraron se
-- quedan: son unidades reales con su costo.
-- =================================================================

DROP FUNCTION IF EXISTS public.toul_pedido_estado(uuid, text, uuid, uuid);
DROP FUNCTION IF EXISTS public.toul_crear_pedido(text, jsonb);
DROP TABLE IF EXISTS pedido_items;
DROP TABLE IF EXISTS pedidos;

DROP FUNCTION IF EXISTS public.toul_stock_inicial(uuid, uuid, numeric, numeric);
DROP FUNCTION IF EXISTS public.toul_set_combo_active(uuid, boolean);
DROP FUNCTION IF EXISTS public.toul_guardar_combo(jsonb);

ALTER TABLE combos DROP COLUMN IF EXISTS description;
ALTER TABLE combos DROP COLUMN IF EXISTS reference;
ALTER TABLE product_variants DROP COLUMN IF EXISTS is_public;

ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_tienda_estilo_ck;
ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_tienda_fondo_ck;
ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_tienda_color_ck;
ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_tienda_aviso_ck;
ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_tienda_destacados_ck;
ALTER TABLE stores
    DROP COLUMN IF EXISTS tienda_estilo,
    DROP COLUMN IF EXISTS tienda_portada_url,
    DROP COLUMN IF EXISTS tienda_color,
    DROP COLUMN IF EXISTS tienda_fondo,
    DROP COLUMN IF EXISTS tienda_aviso_on,
    DROP COLUMN IF EXISTS tienda_aviso,
    DROP COLUMN IF EXISTS tienda_destacados_modo,
    DROP COLUMN IF EXISTS tienda_destacados,
    DROP COLUMN IF EXISTS tienda_mostrar_precios,
    DROP COLUMN IF EXISTS tienda_nuevos_visibles,
    DROP COLUMN IF EXISTS tienda_recibe_pedidos;

-- toul_create_variant_product vuelve a ser la de deploy_guardado_atomico.sql
-- ── 2. Crear un producto con presentaciones ──────────────────────
-- payload: { name, reference, categoryId, imageUrl,
--            attributes: ["Tamaño", ...],
--            variants: [{ name, price, cost }] }
CREATE OR REPLACE FUNCTION toul_create_variant_product(payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_store   UUID;
    v_product UUID;
    v_name    TEXT := trim(COALESCE(payload->>'name', ''));
    v_ref     TEXT := NULLIF(trim(COALESCE(payload->>'reference', '')), '');
    v_vars    JSONB := COALESCE(payload->'variants', '[]'::jsonb);
    v_attrs   JSONB := COALESCE(payload->'attributes', '[]'::jsonb);
BEGIN
    SELECT id INTO v_store FROM stores WHERE owner_id = auth.uid() ORDER BY created_at LIMIT 1;
    IF v_store IS NULL THEN
        RAISE EXCEPTION 'No encontramos tu tienda';
    END IF;

    IF v_name = '' THEN
        RAISE EXCEPTION 'El producto necesita un nombre';
    END IF;
    IF jsonb_array_length(v_vars) = 0 THEN
        RAISE EXCEPTION 'El producto necesita al menos una presentación';
    END IF;

    INSERT INTO products (store_id, name, reference, category_id, sale_price,
                          cost_price, cpp, stock, image_url, is_active)
    VALUES (v_store, v_name, v_ref,
            NULLIF(payload->>'categoryId', '')::uuid,
            0, 0, 0, 0,
            NULLIF(payload->>'imageUrl', ''), true)
    RETURNING id INTO v_product;

    IF jsonb_array_length(v_attrs) > 0 THEN
        INSERT INTO product_variant_attributes (product_id, name)
        SELECT v_product, trim(a#>>'{}')
          FROM jsonb_array_elements(v_attrs) a
         WHERE trim(a#>>'{}') <> '';
    END IF;

    INSERT INTO product_variants (store_id, product_id, name, sale_price, cost_price, cpp, is_active)
    SELECT v_store, v_product,
           trim(v->>'name'),
           COALESCE((v->>'price')::numeric, 0),
           COALESCE((v->>'cost')::numeric, 0),
           COALESCE((v->>'cost')::numeric, 0),
           true
      FROM jsonb_array_elements(v_vars) v
     WHERE trim(COALESCE(v->>'name', '')) <> '';

    RETURN jsonb_build_object('success', true, 'productId', v_product);
END;
$$;

GRANT EXECUTE ON FUNCTION toul_create_variant_product(JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
