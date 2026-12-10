-- =================================================================
-- Deshace migracion_final.sql
--   · Vuelve "Nuevos visibles" (encendido, como estaba) y el color
--     por defecto #1d1d1f.
--   · Borra la lectura de la tienda nueva (el link actual no depende
--     de ella y sigue igual).
--   · toul_crear_pedido vuelve a la versión de la Fase 0.
--   · Quita el trigger de venta anulada (los pedidos ya cambiados se
--     quedan como están).
-- No toca ventas, inventario ni ningún número.
-- =================================================================

ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_nuevos_visibles boolean NOT NULL DEFAULT true;
ALTER TABLE stores ALTER COLUMN tienda_color SET DEFAULT '#1d1d1f';

DROP FUNCTION IF EXISTS public.toul_tienda_publica(text);
DROP FUNCTION IF EXISTS public.toul_fotos_tienda(jsonb, text);

DROP TRIGGER IF EXISTS trg_pedido_venta_anulada ON pedidos;
DROP FUNCTION IF EXISTS public.toul_pedido_venta_anulada();

-- toul_crear_pedido de la Fase 0, tal cual
CREATE OR REPLACE FUNCTION public.toul_crear_pedido(p_slug text, p_pedido jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_store     stores%ROWTYPE;
    v_nombre    text := left(trim(COALESCE(p_pedido->>'nombre', '')), 60);
    v_entrega   text := COALESCE(p_pedido->>'entrega', 'recojo');
    v_dir       text := NULLIF(left(trim(COALESCE(p_pedido->>'direccion', '')), 160), '');
    v_nota      text := NULLIF(left(trim(COALESCE(p_pedido->>'nota', '')), 200), '');
    v_items     jsonb := COALESCE(p_pedido->'items', '[]'::jsonb);
    v_ip        text;
    v_origen    text;
    v_pedido    uuid;
    v_codigo    text;
    v_total     numeric := 0;
    v_it        jsonb;
    v_kind      text;
    v_id        uuid;
    v_cant      int;
    v_nom       text;
    v_pres      text;
    v_precio    numeric;
    v_prod      uuid;
    v_stock     numeric;
    v_letras    text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_lineas    jsonb := '[]'::jsonb;
BEGIN
    SELECT * INTO v_store FROM stores
     WHERE lower(public_slug) = lower(trim(p_slug)) AND catalog_public LIMIT 1;
    IF NOT FOUND OR NOT v_store.tienda_recibe_pedidos THEN
        RAISE EXCEPTION 'Esta tienda no está recibiendo pedidos';
    END IF;

    IF v_nombre = '' THEN RAISE EXCEPTION 'Escribe tu nombre'; END IF;
    IF v_entrega NOT IN ('envio', 'recojo') THEN RAISE EXCEPTION 'Elige cómo lo recibes'; END IF;
    IF v_entrega = 'envio' AND v_dir IS NULL THEN RAISE EXCEPTION 'Escribe la dirección'; END IF;
    IF jsonb_array_length(v_items) = 0 THEN RAISE EXCEPTION 'Tu pedido está vacío'; END IF;
    IF jsonb_array_length(v_items) > 30 THEN RAISE EXCEPTION 'Tu pedido tiene demasiados productos'; END IF;

    -- ── Anti-spam ────────────────────────────────────────────────
    -- Por persona (IP + dispositivo): 3 pedidos en 10 minutos y 10 al día.
    -- Por tienda: 60 pedidos por hora.
    v_ip := split_part(COALESCE(
                current_setting('request.headers', true)::json->>'cf-connecting-ip',
                current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1);
    v_origen := md5(v_store.id::text || '|' || trim(v_ip) || '|' || COALESCE(p_pedido->>'dispositivo', ''));

    IF (SELECT count(*) FROM pedidos WHERE store_id = v_store.id AND origen_hash = v_origen
          AND created_at > now() - interval '10 minutes') >= 3
       OR (SELECT count(*) FROM pedidos WHERE store_id = v_store.id AND origen_hash = v_origen
          AND created_at > now() - interval '1 day') >= 10
       OR (SELECT count(*) FROM pedidos WHERE store_id = v_store.id
          AND created_at > now() - interval '1 hour') >= 60 THEN
        RAISE EXCEPTION 'Recibimos muchos pedidos seguidos. Intenta en unos minutos';
    END IF;

    -- ── Precios de este momento ──────────────────────────────────
    FOR v_it IN SELECT * FROM jsonb_array_elements(v_items) LOOP
        v_kind := v_it->>'kind';
        v_id   := (v_it->>'id')::uuid;
        v_cant := (v_it->>'cantidad')::int;
        v_pres := NULL; v_prod := NULL; v_nom := NULL; v_precio := NULL;
        IF v_cant IS NULL OR v_cant < 1 OR v_cant > 99 THEN
            RAISE EXCEPTION 'Revisa las cantidades';
        END IF;

        IF v_kind = 'presentacion' THEN
            SELECT p.id, p.name, v.name, v.sale_price, v.stock
              INTO v_prod, v_nom, v_pres, v_precio, v_stock
              FROM product_variants v JOIN products p ON p.id = v.product_id
             WHERE v.id = v_id AND p.store_id = v_store.id
               AND v.is_active AND v.is_public AND p.is_active AND p.is_public;
        ELSIF v_kind = 'producto' THEN
            SELECT p.id, p.name, p.sale_price, p.stock
              INTO v_prod, v_nom, v_precio, v_stock
              FROM products p
             WHERE p.id = v_id AND p.store_id = v_store.id AND p.is_active AND p.is_public
               AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active);
        ELSIF v_kind = 'combo' THEN
            SELECT c.name, c.sale_price,
                   (SELECT min(floor(COALESCE(v.stock, p.stock, 0) / GREATEST(ci.quantity, 1)))
                      FROM combo_items ci
                      LEFT JOIN product_variants v ON v.id = ci.variant_id
                      LEFT JOIN products p ON p.id = ci.product_id
                     WHERE ci.combo_id = c.id)
              INTO v_nom, v_precio, v_stock
              FROM combos c
             WHERE c.id = v_id AND c.store_id = v_store.id AND c.is_active AND c.is_public;
        END IF;

        IF v_nom IS NULL THEN RAISE EXCEPTION 'Un producto de tu pedido ya no está disponible'; END IF;
        IF COALESCE(v_stock, 0) <= 0 THEN
            RAISE EXCEPTION '% está agotado', v_nom || COALESCE(' ' || v_pres, '');
        END IF;

        v_precio := round(v_precio);
        v_total  := v_total + v_precio * v_cant;
        v_lineas := v_lineas || jsonb_build_object(
            'product_id', v_prod,
            'variant_id', CASE WHEN v_kind = 'presentacion' THEN v_id END,
            'combo_id',   CASE WHEN v_kind = 'combo' THEN v_id END,
            'nombre', v_nom, 'presentacion', v_pres,
            'cantidad', v_cant, 'precio', v_precio, 'subtotal', v_precio * v_cant);
    END LOOP;

    -- ── Código corto (#A7K2), único en la tienda ─────────────────
    LOOP
        v_codigo := '';
        FOR i IN 1..4 LOOP
            v_codigo := v_codigo || substr(v_letras, 1 + floor(random() * length(v_letras))::int, 1);
        END LOOP;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM pedidos WHERE store_id = v_store.id AND codigo = v_codigo);
    END LOOP;

    INSERT INTO pedidos (store_id, codigo, cliente_nombre, entrega, direccion, nota, total, origen_hash)
    VALUES (v_store.id, v_codigo, v_nombre, v_entrega,
            CASE WHEN v_entrega = 'envio' THEN v_dir END, v_nota, v_total, v_origen)
    RETURNING id INTO v_pedido;

    INSERT INTO pedido_items (pedido_id, store_id, product_id, variant_id, combo_id,
                              nombre, presentacion, cantidad, precio, subtotal)
    SELECT v_pedido, v_store.id,
           NULLIF(l->>'product_id', '')::uuid, NULLIF(l->>'variant_id', '')::uuid,
           NULLIF(l->>'combo_id', '')::uuid,
           l->>'nombre', l->>'presentacion', (l->>'cantidad')::int,
           (l->>'precio')::numeric, (l->>'subtotal')::numeric
      FROM jsonb_array_elements(v_lineas) l;

    -- Lo que el cliente ve y manda por WhatsApp sale de aquí
    RETURN jsonb_build_object(
        'codigo', v_codigo,
        'total', v_total,
        'whatsapp', v_store.catalog_whatsapp,
        'lineas', v_lineas
    );
END;
$$;
REVOKE ALL ON FUNCTION public.toul_crear_pedido(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toul_crear_pedido(text, jsonb) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
