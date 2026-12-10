-- =================================================================
-- Prueba de migracion_final.sql — NO GUARDA NADA
-- Se corre DESPUÉS de la migración. Solo usa "Tienda de perfumes".
-- Todo pasa dentro de un bloque que termina en error a propósito:
-- Postgres deshace todo (pedidos de prueba, ajustes de la tienda).
-- El resultado sale en el mensaje de error que empieza con RESULTADO.
-- =================================================================
DO $$
DECLARE
    v_store   stores%ROWTYPE;
    v_slug    text;
    r         jsonb;
    res       jsonb;
    t         text := '';
    v_err     text;
    n         int;
    p         record;
    cb        record;
    cc        record;
    v_items   jsonb;
    v_dir     jsonb := '{"nombre":"Prueba","entrega":"recojo","dispositivo":"prueba"}'::jsonb;
BEGIN
    SELECT * INTO v_store FROM stores WHERE name = 'Tienda de perfumes' LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'No encontré "Tienda de perfumes"'; END IF;
    IF v_store.name ILIKE '%scents%' THEN RAISE EXCEPTION 'Alto: esta no es la tienda de prueba'; END IF;

    -- Ajustes de prueba (se deshacen al final)
    v_slug := COALESCE(NULLIF(v_store.public_slug, ''), 'prueba-' || substr(md5(random()::text), 1, 8));
    UPDATE stores
       SET public_slug = v_slug, catalog_public = true, tienda_recibe_pedidos = true,
           tienda_mostrar_precios = true, tienda_destacados_modo = 'auto',
           catalog_whatsapp = COALESCE(NULLIF(trim(catalog_whatsapp), ''), '573000000000')
     WHERE id = v_store.id;

    -- ── 1. La tienda nueva ───────────────────────────────────────
    r := toul_tienda_publica(v_slug);
    v_items := r->'items';
    t := t || format(E'\n1. Tienda: %s productos, %s combos, %s categorías, %s en Lo más pedido',
        (SELECT count(*) FROM jsonb_array_elements(v_items) i WHERE i->>'tipo' = 'producto'),
        (SELECT count(*) FROM jsonb_array_elements(v_items) i WHERE i->>'tipo' = 'combo'),
        jsonb_array_length(r->'categorias'), jsonb_array_length(r->'destacados'));

    -- Nada sin stock se puede pedir
    SELECT count(*) INTO n FROM jsonb_array_elements(v_items) i
     WHERE (jsonb_array_length(i->'presentaciones') = 0 AND COALESCE((i->>'max')::int, 0) < 1)
        OR (jsonb_array_length(i->'presentaciones') > 0
            AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(i->'presentaciones') x WHERE NOT (x->>'agotada')::boolean));
    t := t || format(E'\n2. Sin stock que se pueda pedir: %s (debe ser 0)', n);

    -- Comparado contra el inventario real
    SELECT count(*) INTO n
      FROM products pr
     WHERE pr.store_id = v_store.id AND pr.is_active AND pr.is_public
       AND CASE WHEN EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = pr.id AND v.is_active)
                THEN EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = pr.id AND v.is_active AND v.is_public AND v.stock >= 1)
                ELSE pr.stock >= 1 END;
    t := t || format(E'\n3. Productos visibles con stock en la base: %s (debe ser igual al punto 1)', n);

    -- Presentaciones escondidas: no salen
    SELECT count(*) INTO n
      FROM jsonb_array_elements(v_items) i, jsonb_array_elements(i->'presentaciones') x
      JOIN product_variants v ON v.id = (x->>'id')::uuid
     WHERE NOT v.is_public OR NOT v.is_active;
    t := t || format(E'\n4. Presentaciones escondidas que salen: %s (debe ser 0)', n);

    -- Ni costos ni nada de otra tienda
    t := t || format(E'\n5. Trae costos: %s (debe ser no)',
        CASE WHEN r::text ~* '"(cpp|cost|cost_price|unit_cost)"' THEN 'SÍ' ELSE 'no' END);

    -- Lo más pedido: solo lo que sale en la tienda
    SELECT count(*) INTO n FROM jsonb_array_elements(r->'destacados') d
     WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_items) i WHERE i->>'id' = d->>'id');
    t := t || format(E'\n6. Lo más pedido sin stock: %s (debe ser 0)', n);

    -- ── 2. Pedidos: nunca más de lo que hay ──────────────────────
    SELECT pr.id, pr.name, floor(pr.stock)::int AS s, round(pr.sale_price) AS precio INTO p
      FROM products pr
     WHERE pr.store_id = v_store.id AND pr.is_active AND pr.is_public
       AND pr.stock BETWEEN 1 AND 98
       AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = pr.id AND v.is_active)
     ORDER BY pr.stock LIMIT 1;
    IF p.id IS NULL THEN
        t := t || E'\n7. (sin producto simple con 1 a 98 unidades para probar)';
    ELSE
        BEGIN
            PERFORM toul_crear_pedido(v_slug, v_dir || jsonb_build_object('items',
                jsonb_build_array(jsonb_build_object('kind', 'producto', 'id', p.id, 'cantidad', p.s + 1))));
            v_err := 'lo dejó pasar';
        EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
        END;
        t := t || format(E'\n7. Pedir %s de %s (hay %s): %s', p.s + 1, p.name, p.s, v_err);

        res := toul_crear_pedido(v_slug, v_dir || jsonb_build_object('items',
            jsonb_build_array(jsonb_build_object('kind', 'producto', 'id', p.id, 'cantidad', 1))));
        t := t || format(E'\n8. Pedir 1: código #%s, total %s (precio %s)', res->>'codigo', res->>'total', p.precio);
    END IF;

    -- Combo + uno de sus componentes suelto: se suman
    SELECT c.id, c.name INTO cb FROM jsonb_array_elements(v_items) i JOIN combos c ON c.id = (i->>'id')::uuid
     WHERE i->>'tipo' = 'combo' LIMIT 1;
    IF cb.id IS NULL THEN
        t := t || E'\n9. (sin combo visible para probar)';
    ELSE
        SELECT ci.variant_id, COALESCE(ci.product_id, v.product_id) AS product_id,
               floor(COALESCE(v.stock, pr.stock))::int AS s, ci.quantity AS pide,
               pr.name || COALESCE(' ' || v.name, '') AS nombre
          INTO cc
          FROM combo_items ci
          LEFT JOIN product_variants v ON v.id = ci.variant_id
          LEFT JOIN products pr ON pr.id = COALESCE(ci.product_id, v.product_id)
         WHERE ci.combo_id = cb.id
           AND pr.is_active AND pr.is_public
           AND CASE WHEN ci.variant_id IS NOT NULL THEN v.is_active AND v.is_public
                    ELSE NOT EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = pr.id AND x.is_active) END
           AND floor(COALESCE(v.stock, pr.stock)) - ci.quantity + 1 BETWEEN 1 AND 99
         LIMIT 1;
        IF cc.product_id IS NULL THEN
            t := t || format(E'\n9. (los componentes de %s no se pueden pedir sueltos o tienen mucho stock)', cb.name);
        ELSE
            BEGIN
                PERFORM toul_crear_pedido(v_slug, v_dir || jsonb_build_object('items', jsonb_build_array(
                    jsonb_build_object('kind', 'combo', 'id', cb.id, 'cantidad', 1),
                    jsonb_build_object('kind', CASE WHEN cc.variant_id IS NULL THEN 'producto' ELSE 'presentacion' END,
                                       'id', COALESCE(cc.variant_id, cc.product_id),
                                       'cantidad', cc.s - cc.pide + 1))));
                v_err := 'lo dejó pasar';
            EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
            END;
            t := t || format(E'\n9. %s + %s sueltos de %s (hay %s): %s', cb.name, cc.s - cc.pide + 1, cc.nombre, cc.s, v_err);
        END IF;
    END IF;

    -- Presentación escondida: no se puede pedir
    SELECT v.id, v.name INTO p FROM product_variants v JOIN products pr ON pr.id = v.product_id
     WHERE pr.store_id = v_store.id AND v.is_active AND NOT v.is_public AND v.stock > 0 LIMIT 1;
    IF p.id IS NOT NULL THEN
        BEGIN
            PERFORM toul_crear_pedido(v_slug, v_dir || jsonb_build_object('items',
                jsonb_build_array(jsonb_build_object('kind', 'presentacion', 'id', p.id, 'cantidad', 1))));
            v_err := 'lo dejó pasar';
        EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
        END;
        t := t || format(E'\n10. Pedir una presentación escondida: %s', v_err);
    END IF;

    -- ── 3. Precios escondidos ────────────────────────────────────
    UPDATE stores SET tienda_mostrar_precios = false WHERE id = v_store.id;
    r := toul_tienda_publica(v_slug);
    t := t || format(E'\n11. Precios escondidos: %s',
        CASE WHEN r::text ~ '"(precio|precio_max|por_separado)": [0-9]' THEN 'SALEN (falla)' ELSE 'no sale ninguno' END);

    -- ── 4. Lo de siempre ─────────────────────────────────────────
    t := t || format(E'\n12. "Nuevos visibles" quitado: %s',
        CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_name = 'stores' AND column_name = 'tienda_nuevos_visibles') THEN 'NO' ELSE 'sí' END);
    t := t || format(E'\n13. Link actual (toul_public_catalog) sigue: %s',
        CASE WHEN toul_public_catalog(v_slug) IS NOT NULL THEN 'sí' ELSE 'NO' END);

    RAISE EXCEPTION 'RESULTADO (nada se guardó):%', t;
END;
$$;
