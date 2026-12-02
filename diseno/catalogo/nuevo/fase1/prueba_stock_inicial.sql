-- =================================================================
-- Prueba: "¿Cuántas tienes hoy?" sube el stock con los triggers de siempre
-- Se corre en el SQL Editor de Supabase. NO guarda nada:
-- todo pasa dentro de un solo DO y termina con RAISE EXCEPTION,
-- así Postgres deshace todo y el resultado sale en el panel de error.
-- Solo toca "Tienda de perfumes". Si no la encuentra exacta, se detiene.
-- =================================================================
DO $$
DECLARE
    v_n         int;
    v_store     uuid;
    v_owner     uuid;
    v_prod      uuid;
    v_antes     numeric;
    v_despues   numeric;
    v_cpp       numeric;
    v_mov       record;
    v_movs      int;
BEGIN
    -- 1. La tienda de prueba, y solo esa
    SELECT count(*) INTO v_n FROM stores WHERE name = 'Tienda de perfumes';
    IF v_n <> 1 THEN
        RAISE EXCEPTION 'Esperaba 1 tienda "Tienda de perfumes" y hay %', v_n;
    END IF;
    SELECT id, owner_id INTO v_store, v_owner FROM stores WHERE name = 'Tienda de perfumes';

    -- 2. Hacerse pasar por el dueño, como lo haría la app
    PERFORM set_config('request.jwt.claims',
        json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
    PERFORM set_config('role', 'authenticated', true);
    IF auth.uid() IS DISTINCT FROM v_owner THEN
        RAISE EXCEPTION 'No pude hacerme pasar por el dueño (auth.uid = %)', auth.uid();
    END IF;

    -- 3. Producto de prueba, igual que lo crea el Catálogo nuevo
    INSERT INTO products (store_id, name, sale_price, cost_price, cpp, stock, is_active, is_public)
    VALUES (v_store, 'PRUEBA stock inicial (se deshace)', 1000, 500, 500, 0, true, true)
    RETURNING id INTO v_prod;
    SELECT stock INTO v_antes FROM products WHERE id = v_prod;

    -- 4. Las unidades iniciales: 3 a $500
    PERFORM toul_stock_inicial(v_prod, NULL, 3, 500);

    -- 5. Lo que quedó: stock (lo pone el trigger trg_sync_product_stock) y el movimiento
    SELECT stock, cpp INTO v_despues, v_cpp FROM products WHERE id = v_prod;
    SELECT count(*) INTO v_movs FROM inventory_adjustments WHERE product_id = v_prod;
    SELECT quantity, reason, unit_cost, notes INTO v_mov
      FROM inventory_adjustments WHERE product_id = v_prod LIMIT 1;

    -- 6. Mostrar y deshacer todo
    RAISE EXCEPTION 'RESULTADO: stock antes=%, después=%, costo promedio=%, movimiento=% und · %, costo %, "%" (movimientos: %)',
        v_antes, v_despues, v_cpp, v_mov.quantity, v_mov.reason, v_mov.unit_cost, v_mov.notes, v_movs;
END $$;

-- Esperado:
-- RESULTADO: stock antes=0, después=3, costo promedio=500.00, movimiento=3.00 und · initial, costo 500, "Inventario inicial" (movimientos: 1)
