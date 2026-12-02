-- =================================================================
-- TOUL — Catálogo nuevo: lo que falta en la base de datos (PROPUESTA)
-- =================================================================
-- NO SE HA CORRIDO. Lo corre Félix en el SQL Editor cuando lo apruebe.
-- Reversa completa en rollback_catalogo.sql.
--
-- Qué hace, en simple:
--   1. Mi tienda: guarda el estilo, la portada, el color, el fondo, el
--      aviso, "Lo más pedido", precios visibles, nuevos visibles y
--      "Recibir pedidos" de cada tienda.
--   2. Presentaciones escondidas en la tienda: cada presentación puede
--      no mostrarse en el link sin dejar de venderse en la caja.
--   3. Combos con descripción y referencia, y un guardado que incluye
--      si se ven en la tienda.
--   4. Unidades iniciales al crear un producto ("¿Cuántas tienes hoy?"):
--      entran al inventario con su costo, sin tocar la plata ni Ganaste.
--   5. Crear producto con presentaciones: nace visible (o no, según el
--      interruptor) y con sus unidades iniciales, todo junto.
--   6. Pedidos: tabla de pedidos y sus renglones, con el precio de ese
--      momento, estados Nuevo / Vendido / Cancelado y anti-spam.
--
-- No cambia: process_sale, ventas, compras, reportes, auditoría ni
-- ningún número que ya existe. Ningún dato viejo se modifica.
-- Se puede correr más de una vez sin dañar nada.
-- =================================================================


-- =================================================================
-- 1. Mi tienda
-- =================================================================
-- Se reusan: catalog_public (tienda visible), public_slug (link),
-- catalog_note (Frase de la portada), catalog_whatsapp (a dónde llegan
-- los pedidos), logo_url (Logo) y catalog_in_stock_only (Agotados:
-- Se esconden / Se muestran).
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_estilo text NOT NULL DEFAULT 'toul';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_portada_url text;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_color text NOT NULL DEFAULT '#1d1d1f';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_fondo text NOT NULL DEFAULT 'claro';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_aviso_on boolean NOT NULL DEFAULT false;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_aviso text NOT NULL DEFAULT 'Envíos a todo el país';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_destacados_modo text NOT NULL DEFAULT 'auto';
-- Hasta 5 productos o combos, en el orden que el emprendedor tocó
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_destacados uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_mostrar_precios boolean NOT NULL DEFAULT true;
-- Nuevos: "Salen solos" (true) / "Tú eliges" (false)
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_nuevos_visibles boolean NOT NULL DEFAULT true;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tienda_recibe_pedidos boolean NOT NULL DEFAULT true;

DO $$ BEGIN
    ALTER TABLE stores ADD CONSTRAINT stores_tienda_estilo_ck
        CHECK (tienda_estilo IN ('boutique', 'toul', 'vibrante'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE stores ADD CONSTRAINT stores_tienda_fondo_ck
        CHECK (tienda_fondo IN ('claro', 'crema', 'oscuro'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE stores ADD CONSTRAINT stores_tienda_color_ck
        CHECK (tienda_color ~ '^#[0-9a-fA-F]{6}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE stores ADD CONSTRAINT stores_tienda_aviso_ck
        CHECK (char_length(tienda_aviso) <= 60);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE stores ADD CONSTRAINT stores_tienda_destacados_ck
        CHECK (tienda_destacados_modo IN ('auto', 'manual') AND cardinality(tienda_destacados) <= 5);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;


-- =================================================================
-- 2. Presentaciones escondidas en la tienda
-- =================================================================
-- is_active (ya existe) = la presentación existe en TOUL.
-- is_public (nueva)     = se ve en el link. Escondida solo en la tienda;
--                         en la caja e inventario sigue igual.
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT true;


-- =================================================================
-- 3. Combos: descripción, referencia y guardado completo
-- =================================================================
ALTER TABLE combos ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE combos ADD COLUMN IF NOT EXISTS reference text;

-- Nombre nuevo para no chocar con toul_save_combo (que se queda igual
-- mientras la pantalla vieja exista). Todo o nada.
-- payload: { comboId, name, categoryId|null, price, imageUrl,
--            description, reference, isPublic,
--            items: [{ productId, variantId|null, quantity }] }
CREATE OR REPLACE FUNCTION public.toul_guardar_combo(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_combo   uuid := NULLIF(payload->>'comboId', '')::uuid;
    v_store   uuid;
    v_items   jsonb := COALESCE(payload->'items', '[]'::jsonb);
    v_name    text := trim(COALESCE(payload->>'name', ''));
BEGIN
    SELECT store_id INTO v_store FROM combos WHERE id = v_combo;
    IF v_store IS NULL THEN RAISE EXCEPTION 'Ese combo no existe'; END IF;
    IF v_name = '' THEN RAISE EXCEPTION 'El combo necesita un nombre'; END IF;
    IF jsonb_array_length(v_items) < 2 THEN
        RAISE EXCEPTION 'Agrega al menos 2 productos';
    END IF;

    UPDATE combos
       SET name        = v_name,
           category_id = NULLIF(payload->>'categoryId', '')::uuid,
           sale_price  = round(GREATEST(COALESCE((payload->>'price')::numeric, 0), 0)),
           image_url   = NULLIF(payload->>'imageUrl', ''),
           description = NULLIF(trim(COALESCE(payload->>'description', '')), ''),
           reference   = NULLIF(trim(COALESCE(payload->>'reference', '')), ''),
           is_public   = COALESCE((payload->>'isPublic')::boolean, is_public)
     WHERE id = v_combo;

    DELETE FROM combo_items WHERE combo_id = v_combo;
    INSERT INTO combo_items (combo_id, product_id, variant_id, quantity)
    SELECT v_combo,
           CASE WHEN NULLIF(i->>'variantId', '') IS NULL THEN (i->>'productId')::uuid END,
           NULLIF(i->>'variantId', '')::uuid,
           GREATEST((i->>'quantity')::int, 1)
      FROM jsonb_array_elements(v_items) i;

    RETURN jsonb_build_object('success', true, 'comboId', v_combo);
END;
$$;
GRANT EXECUTE ON FUNCTION public.toul_guardar_combo(jsonb) TO authenticated;

-- Esconder / volver a mostrar un combo (archivarlo). Sus ventas siguen
-- contando en todos los reportes.
CREATE OR REPLACE FUNCTION public.toul_set_combo_active(p_combo_id uuid, p_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE v_nombre text;
BEGIN
    UPDATE combos SET is_active = p_active WHERE id = p_combo_id RETURNING name INTO v_nombre;
    IF v_nombre IS NULL THEN RAISE EXCEPTION 'Ese combo no existe'; END IF;
    RETURN jsonb_build_object('success', true, 'name', v_nombre, 'active', p_active);
END;
$$;
GRANT EXECUTE ON FUNCTION public.toul_set_combo_active(uuid, boolean) TO authenticated;


-- =================================================================
-- 4. Unidades iniciales ("¿Cuántas tienes hoy?")
-- =================================================================
-- Solo para un producto o presentación que todavía no tiene ningún
-- movimiento. Entra como "Inventario inicial" (reason 'initial', el
-- mismo que usó la migración v5) con su costo:
--   - Stock y Plata en mercancía suben (stock × costo).
--   - El costo promedio queda exactamente en ese costo.
--   - No es una compra: no sale en "Mercancía que pagaste", no mueve la
--     caja, ni Ganaste, ni "Mercancía recuperada" (esa solo cuenta
--     conteos, encontrados y regalos).
-- Solo el administrador (el trigger trg_inventario_solo_por_funciones
-- ya lo exige).
CREATE OR REPLACE FUNCTION public.toul_stock_inicial(
    p_product_id uuid, p_variant_id uuid, p_cantidad numeric, p_costo numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_store uuid;
    v_cant  numeric := round(COALESCE(p_cantidad, 0));
    v_costo numeric := round(GREATEST(COALESCE(p_costo, 0), 0));
BEGIN
    IF v_cant <= 0 THEN RETURN jsonb_build_object('success', true, 'skipped', true); END IF;
    IF v_cant > 100000 THEN RAISE EXCEPTION 'Esa cantidad es muy grande'; END IF;

    SELECT store_id INTO v_store FROM products WHERE id = p_product_id;
    IF v_store IS NULL THEN RAISE EXCEPTION 'Ese producto no existe'; END IF;
    IF p_variant_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM product_variants WHERE id = p_variant_id AND product_id = p_product_id) THEN
        RAISE EXCEPTION 'Esa presentación no es de este producto';
    END IF;

    IF EXISTS (SELECT 1 FROM inventory_adjustments
                WHERE product_id = p_product_id
                  AND variant_id IS NOT DISTINCT FROM p_variant_id) THEN
        RAISE EXCEPTION 'Este producto ya tiene movimientos: usa Comprar o Ajustar';
    END IF;

    INSERT INTO inventory_adjustments (store_id, product_id, variant_id, quantity, reason, notes, unit_cost)
    VALUES (v_store, p_product_id, p_variant_id, v_cant, 'initial', 'Inventario inicial', v_costo);

    IF p_variant_id IS NOT NULL THEN
        UPDATE product_variants SET cpp = v_costo, cost_price = v_costo WHERE id = p_variant_id;
    ELSE
        UPDATE products SET cpp = v_costo, cost_price = v_costo WHERE id = p_product_id;
    END IF;

    RETURN jsonb_build_object('success', true, 'cantidad', v_cant);
END;
$$;
GRANT EXECUTE ON FUNCTION public.toul_stock_inicial(uuid, uuid, numeric, numeric) TO authenticated;


-- =================================================================
-- 5. Crear producto con presentaciones (reemplaza la de
--    deploy_guardado_atomico.sql; igual + visible + unidades iniciales)
-- =================================================================
-- payload: { name, reference, categoryId, imageUrl, description,
--            isPublic (default true), attributes: ["Sabor", ...],
--            variants: [{ name, price, cost, stock }] }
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
    v_var     JSONB;
    v_var_id  UUID;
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

    INSERT INTO products (store_id, name, reference, description, category_id, sale_price,
                          cost_price, cpp, stock, image_url, is_active, is_public)
    VALUES (v_store, v_name, v_ref,
            NULLIF(trim(COALESCE(payload->>'description', '')), ''),
            NULLIF(payload->>'categoryId', '')::uuid,
            0, 0, 0, 0,
            NULLIF(payload->>'imageUrl', ''), true,
            COALESCE((payload->>'isPublic')::boolean, true))
    RETURNING id INTO v_product;

    IF jsonb_array_length(v_attrs) > 0 THEN
        INSERT INTO product_variant_attributes (product_id, name)
        SELECT v_product, trim(a#>>'{}')
          FROM jsonb_array_elements(v_attrs) a
         WHERE trim(a#>>'{}') <> '';
    END IF;

    FOR v_var IN SELECT * FROM jsonb_array_elements(v_vars) LOOP
        CONTINUE WHEN trim(COALESCE(v_var->>'name', '')) = '';
        INSERT INTO product_variants (store_id, product_id, name, sale_price, cost_price, cpp, is_active)
        VALUES (v_store, v_product,
                trim(v_var->>'name'),
                COALESCE((v_var->>'price')::numeric, 0),
                COALESCE((v_var->>'cost')::numeric, 0),
                COALESCE((v_var->>'cost')::numeric, 0),
                true)
        RETURNING id INTO v_var_id;

        IF COALESCE((v_var->>'stock')::numeric, 0) > 0 THEN
            PERFORM toul_stock_inicial(v_product, v_var_id,
                                       (v_var->>'stock')::numeric,
                                       COALESCE((v_var->>'cost')::numeric, 0));
        END IF;
    END LOOP;

    RETURN jsonb_build_object('success', true, 'productId', v_product);
END;
$$;
GRANT EXECUTE ON FUNCTION toul_create_variant_product(JSONB) TO authenticated;


-- =================================================================
-- 6. Pedidos
-- =================================================================
-- Estados: nuevo, vendido, cancelado. "Archivado" no es un estado
-- guardado: un pedido Nuevo con más de 3 días se trata como archivado
-- (no sale en el aviso ni en la lista). Así no hace falta un reloj
-- (cron) que lo cambie.
-- No aparta stock: el inventario solo se mueve cuando se vuelve venta.
CREATE TABLE IF NOT EXISTS pedidos (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id        uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    codigo          text NOT NULL,
    estado          text NOT NULL DEFAULT 'nuevo'
                    CHECK (estado IN ('nuevo', 'vendido', 'cancelado')),
    cliente_nombre  text NOT NULL CHECK (char_length(cliente_nombre) BETWEEN 1 AND 60),
    entrega         text NOT NULL CHECK (entrega IN ('envio', 'recojo')),
    direccion       text CHECK (char_length(direccion) <= 160),
    nota            text CHECK (char_length(nota) <= 200),
    total           numeric(12,2) NOT NULL CHECK (total >= 0),
    sale_id         uuid REFERENCES sales(id) ON DELETE SET NULL,
    customer_id     uuid REFERENCES customers(id) ON DELETE SET NULL,
    origen_hash     text,           -- md5 de IP + dispositivo, para el anti-spam
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (store_id, codigo)
);
CREATE INDEX IF NOT EXISTS idx_pedidos_store_estado ON pedidos(store_id, estado, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pedidos_origen ON pedidos(store_id, origen_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS pedido_items (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pedido_id     uuid NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    store_id      uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id    uuid REFERENCES products(id) ON DELETE SET NULL,
    variant_id    uuid REFERENCES product_variants(id) ON DELETE SET NULL,
    combo_id      uuid REFERENCES combos(id) ON DELETE SET NULL,
    nombre        text NOT NULL,      -- foto del nombre en ese momento
    presentacion  text,
    cantidad      integer NOT NULL CHECK (cantidad BETWEEN 1 AND 99),
    precio        numeric(12,2) NOT NULL CHECK (precio >= 0),   -- precio de ese momento
    subtotal      numeric(12,2) NOT NULL CHECK (subtotal >= 0)
);
CREATE INDEX IF NOT EXISTS idx_pedido_items_pedido ON pedido_items(pedido_id);

-- Leer y cambiar: el dueño y su equipo. Crear: solo con
-- toul_crear_pedido (nadie escribe directo). Borrar: nadie.
ALTER TABLE pedidos      ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedido_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pedidos, pedido_items FROM anon;
GRANT SELECT ON pedidos, pedido_items TO authenticated;
DROP POLICY IF EXISTS pedidos_select ON pedidos;
CREATE POLICY pedidos_select ON pedidos FOR SELECT
    USING (store_id = toul_current_store_id());
DROP POLICY IF EXISTS pedido_items_select ON pedido_items;
CREATE POLICY pedido_items_select ON pedido_items FOR SELECT
    USING (store_id = toul_current_store_id());

-- El cliente (sin cuenta) arma el pedido. Los precios salen de la base
-- de datos, nunca del celular del cliente.
-- p_pedido: { nombre, entrega: 'envio'|'recojo', direccion, nota,
--             dispositivo, items: [{ kind: 'producto'|'presentacion'|'combo',
--                                    id, cantidad }] }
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

-- Cambiar el estado: solo de Nuevo a Vendido (con su venta) o a Cancelado
CREATE OR REPLACE FUNCTION public.toul_pedido_estado(
    p_pedido uuid, p_estado text, p_sale_id uuid DEFAULT NULL, p_customer_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_store uuid := toul_current_store_id();
    v_actual text;
BEGIN
    SELECT estado INTO v_actual FROM pedidos WHERE id = p_pedido AND store_id = v_store FOR UPDATE;
    IF v_actual IS NULL THEN RAISE EXCEPTION 'Ese pedido no existe'; END IF;
    IF v_actual <> 'nuevo' THEN RAISE EXCEPTION 'Ese pedido ya está %', v_actual; END IF;
    IF p_estado NOT IN ('vendido', 'cancelado') THEN RAISE EXCEPTION 'Estado no válido'; END IF;

    IF p_estado = 'vendido' THEN
        IF p_sale_id IS NULL OR NOT EXISTS (SELECT 1 FROM sales WHERE id = p_sale_id AND store_id = v_store) THEN
            RAISE EXCEPTION 'Falta la venta de este pedido';
        END IF;
        IF p_customer_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND store_id = v_store) THEN
            RAISE EXCEPTION 'Ese cliente no es de tu tienda';
        END IF;
    END IF;

    UPDATE pedidos
       SET estado = p_estado,
           sale_id = CASE WHEN p_estado = 'vendido' THEN p_sale_id END,
           customer_id = CASE WHEN p_estado = 'vendido' THEN p_customer_id END,
           updated_at = now()
     WHERE id = p_pedido;

    RETURN jsonb_build_object('success', true, 'estado', p_estado);
END;
$$;
REVOKE ALL ON FUNCTION public.toul_pedido_estado(uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toul_pedido_estado(uuid, text, uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Pendiente para la Fase 4 (se mostrará aparte, con su reversa):
-- toul_tienda_publica(slug), la lectura de la tienda del cliente con
-- presentaciones agotadas, combos con lo que traen y sus precios,
-- "Lo más pedido" y los ajustes de Mi tienda. La actual
-- toul_public_catalog no se toca hasta que la nueva esté lista.
