-- =================================================================
-- Prueba: el costo que escribes al crear queda como costo promedio
-- (Fase 1.6 · unidades iniciales siempre con costo)
--
-- Se corre en el SQL Editor de Supabase. NO guarda nada:
-- todo pasa dentro de un solo DO y termina con RAISE EXCEPTION,
-- así Postgres deshace todo y el resultado sale en el panel de error.
-- Solo toca "Tienda de perfumes". Si algo no cuadra, se detiene antes.
-- No cambia ninguna función: usa las mismas que llama la app.
-- =================================================================
DO $$
DECLARE
    v_n       int;
    v_store   uuid;
    v_owner   uuid;
    v_primera uuid;
    v_res     jsonb;
    v_prod    uuid;
    v_simple  uuid;
    v_prom    numeric;
    v_txt     text := '';
    r         record;
BEGIN
    -- 1. La tienda de prueba, y solo esa
    SELECT count(*) INTO v_n FROM stores WHERE name = 'Tienda de perfumes';
    IF v_n <> 1 THEN
        RAISE EXCEPTION 'Esperaba 1 tienda "Tienda de perfumes" y hay %', v_n;
    END IF;
    SELECT id, owner_id INTO v_store, v_owner FROM stores WHERE name = 'Tienda de perfumes';

    -- toul_create_variant_product crea en la primera tienda del dueño:
    -- si no es "Tienda de perfumes", se detiene sin tocar nada
    SELECT id INTO v_primera FROM stores WHERE owner_id = v_owner ORDER BY created_at LIMIT 1;
    IF v_primera IS DISTINCT FROM v_store THEN
        RAISE EXCEPTION 'Me detengo: la función crearía en otra tienda del mismo dueño';
    END IF;

    -- 2. Hacerse pasar por el dueño, como lo haría la app
    PERFORM set_config('request.jwt.claims',
        json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
    PERFORM set_config('role', 'authenticated', true);
    IF auth.uid() IS DISTINCT FROM v_owner THEN
        RAISE EXCEPTION 'No pude hacerme pasar por el dueño (auth.uid = %)', auth.uid();
    END IF;

    -- 3. Con presentaciones, igual que lo manda Nuevo producto:
    --    50 ml: 3 und a $35.000 · 100 ml: 2 und a $52.000 · 200 ml: 0 und (no se pide costo)
    v_res := toul_create_variant_product(jsonb_build_object(
        'name', 'PRUEBA costo inicial (se deshace)',
        'isPublic', false,
        'attributes', jsonb_build_array('Tamaño'),
        'variants', jsonb_build_array(
            jsonb_build_object('name', '50 ml',  'price', 60000,  'cost', 35000, 'stock', 3),
            jsonb_build_object('name', '100 ml', 'price', 100000, 'cost', 52000, 'stock', 2),
            jsonb_build_object('name', '200 ml', 'price', 150000, 'cost', 0,     'stock', 0))));
    v_prod := (v_res->>'productId')::uuid;

    FOR r IN
        SELECT v.name, v.stock, v.cpp,
               (SELECT string_agg(a.quantity::int || ' und a ' || a.unit_cost::int || ' (' || a.reason || ')', ', ')
                  FROM inventory_adjustments a WHERE a.variant_id = v.id) AS mov
          FROM product_variants v
         WHERE v.product_id = v_prod
         ORDER BY v.sale_price
    LOOP
        v_txt := v_txt || format(' | %s: stock %s, costo promedio %s, movimiento %s',
                                 r.name, r.stock, r.cpp::int, COALESCE(r.mov, 'ninguno'));
    END LOOP;

    -- Costo promedio del producto, igual que Inventario: Σ(stock × costo) ÷ Σ stock
    SELECT round(sum(stock * cpp) / NULLIF(sum(stock), 0)) INTO v_prom
      FROM product_variants WHERE product_id = v_prod;

    -- 4. Producto simple, igual que lo manda Nuevo producto: 4 und a $20.000
    INSERT INTO products (store_id, name, sale_price, cost_price, cpp, stock, is_active, is_public)
    VALUES (v_store, 'PRUEBA costo inicial simple (se deshace)', 30000, 20000, 20000, 0, true, false)
    RETURNING id INTO v_simple;
    PERFORM toul_stock_inicial(v_simple, NULL, 4, 20000);

    SELECT p.stock, p.cpp,
           (SELECT string_agg(a.quantity::int || ' und a ' || a.unit_cost::int || ' (' || a.reason || ')', ', ')
              FROM inventory_adjustments a WHERE a.product_id = v_simple) AS mov
      INTO r FROM products p WHERE p.id = v_simple;

    -- 5. Mostrar y deshacer todo
    RAISE EXCEPTION 'RESULTADO · con presentaciones%  | producto: costo promedio % · simple: stock %, costo promedio %, movimiento %',
        v_txt, v_prom, r.stock, r.cpp::int, r.mov;
END $$;

-- Esperado (una sola línea en el panel de error):
-- RESULTADO · con presentaciones | 50 ml: stock 3, costo promedio 35000, movimiento 3 und a 35000 (initial)
--   | 100 ml: stock 2, costo promedio 52000, movimiento 2 und a 52000 (initial)
--   | 200 ml: stock 0, costo promedio 0, movimiento ninguno
--   | producto: costo promedio 41800 · simple: stock 4, costo promedio 20000, movimiento 4 und a 20000 (initial)
-- (41.800 = (3 × 35.000 + 2 × 52.000) ÷ 5)
