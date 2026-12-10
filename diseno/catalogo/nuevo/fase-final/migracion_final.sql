-- =================================================================
-- TOUL — Catálogo: todo el SQL que falta (Fases 3, 4 y 5)
-- =================================================================
-- Lo corre Félix una vez en el SQL Editor de Supabase.
-- Deshacer: rollback_final.sql · Probar sin guardar: prueba_final.sql
--
-- Qué hace, en simple:
--   1. Mi tienda: quita "Nuevos visibles" (ya no se usa) y el color
--      por defecto pasa a ser el Negro de las muestras (#111111).
--      No cambia ninguna tienda que ya existe.
--   2. La tienda del cliente: una lectura nueva, toul_tienda_publica,
--      con solo lo que tiene stock, presentaciones agotadas tachadas,
--      combos con lo que traen, "Lo más pedido", los ajustes de Mi
--      tienda y hasta 3 fotos por producto con su miniatura.
--      La lectura de hoy (toul_public_catalog) NO se toca: el link
--      actual sigue igual hasta que la tienda nueva salga.
--   3. Pedidos: nunca se puede pedir más de lo que hay. Se suma todo el
--      carrito (también lo que va dentro de los combos) contra el stock.
--      Si la tienda esconde los precios, la respuesta tampoco los trae.
--   4. Si una venta que vino de un pedido se anula, el pedido vuelve a
--      Nuevo (no queda "Vendido" sin venta).
--
-- No cambia: process_sale, ventas, compras, inventario, reportes,
-- auditoría ni ningún número. No aparta stock. Ningún dato se modifica.
-- Se puede correr más de una vez sin dañar nada.
-- =================================================================


-- =================================================================
-- 1. Mi tienda (Fase 3)
-- =================================================================
ALTER TABLE stores DROP COLUMN IF EXISTS tienda_nuevos_visibles;
ALTER TABLE stores ALTER COLUMN tienda_color SET DEFAULT '#111111';


-- =================================================================
-- 2. Fotos para la tienda: la lista nueva o, en lo viejo, image_url
-- =================================================================
CREATE OR REPLACE FUNCTION public.toul_fotos_tienda(p_photos jsonb, p_image_url text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_catalog
AS $$
    SELECT CASE
        WHEN jsonb_typeof(p_photos) = 'array' AND jsonb_array_length(p_photos) > 0 THEN
            (SELECT jsonb_agg(jsonb_build_object('url', f->>'url', 'mini', f->>'mini') ORDER BY n)
               FROM jsonb_array_elements(p_photos) WITH ORDINALITY AS t(f, n)
              WHERE COALESCE(f->>'url', '') <> '')
        WHEN COALESCE(p_image_url, '') <> '' THEN
            jsonb_build_array(jsonb_build_object('url', p_image_url, 'mini', NULL))
        ELSE '[]'::jsonb
    END
$$;


-- =================================================================
-- 3. La tienda del cliente (Fase 4)
-- =================================================================
-- Devuelve NULL si el link no existe o la tienda no está visible
-- (el dueño y su equipo sí la ven, para la vista previa de Mi tienda).
--
-- Reglas (SPEC §6 y §10.5):
--   · Producto sin presentaciones: sale si tiene stock.
--   · Producto con presentaciones: sale si al menos una presentación
--     visible tiene stock. Las visibles en 0 salen tachadas
--     ("agotada": true, max 0). Las escondidas no salen.
--   · Combo: sale si se puede armar al menos una vez (si un componente
--     va en dos filas se suma lo que pide, igual que la venta).
--   · "max": hasta cuántas se pueden pedir (el stock, con tope de 20,
--     para no mostrar inventarios grandes). La base de datos vuelve a
--     revisar todo al crear el pedido.
--   · Precios: null si la tienda los esconde.
--   · Nunca entrega costos.
CREATE OR REPLACE FUNCTION public.toul_tienda_publica(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_store   stores%ROWTYPE;
    v_precios boolean;
    v_items   jsonb;
    v_cats    jsonb;
    v_dest    jsonb;
BEGIN
    SELECT * INTO v_store
      FROM stores
     WHERE lower(public_slug) = lower(trim(p_slug))
       AND (catalog_public OR id = toul_current_store_id())
     LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;

    v_precios := v_store.tienda_mostrar_precios;

    -- ── Todo lo que sale: productos y combos ─────────────────────
    WITH pres AS (
        -- Presentaciones visibles (las escondidas no salen)
        SELECT v.product_id, v.id, v.name, v.sale_price,
               GREATEST(floor(COALESCE(v.stock, 0)), 0) AS stock
          FROM product_variants v
          JOIN products p ON p.id = v.product_id
         WHERE p.store_id = v_store.id AND v.is_active AND v.is_public
    ),
    prod AS (
        SELECT p.*,
               EXISTS (SELECT 1 FROM product_variants v
                        WHERE v.product_id = p.id AND v.is_active) AS con_pres,
               GREATEST(floor(COALESCE(p.stock, 0)), 0) AS unidades
          FROM products p
         WHERE p.store_id = v_store.id AND p.is_active AND p.is_public
    ),
    comp AS (
        -- Lo que pide cada combo, sumado si un componente va en dos filas
        SELECT ci.combo_id, ci.product_id, ci.variant_id, SUM(ci.quantity)::int AS pide
          FROM combo_items ci
          JOIN combos cb ON cb.id = ci.combo_id
         WHERE cb.store_id = v_store.id
         GROUP BY ci.combo_id, ci.product_id, ci.variant_id
    ),
    comp_det AS (
        SELECT c.combo_id, c.pide,
               pr.name AS nombre, v.name AS presentacion,
               GREATEST(floor(COALESCE(CASE WHEN c.variant_id IS NOT NULL THEN v.stock ELSE pr.stock END, 0)), 0) AS stock,
               round(COALESCE(CASE WHEN c.variant_id IS NOT NULL THEN v.sale_price ELSE pr.sale_price END, 0)) AS precio,
               toul_fotos_tienda(pr.photos, pr.image_url)->0 AS foto
          FROM comp c
          LEFT JOIN product_variants v ON v.id = c.variant_id
          LEFT JOIN products pr ON pr.id = COALESCE(c.product_id, v.product_id)
    ),
    combo AS (
        SELECT cb.*,
               (SELECT min(floor(d.stock / GREATEST(d.pide, 1))) FROM comp_det d WHERE d.combo_id = cb.id) AS arma
          FROM combos cb
         WHERE cb.store_id = v_store.id AND cb.is_active AND cb.is_public
    ),
    todo AS (
        SELECT p.created_at AS creado,
               jsonb_build_object(
                   'tipo', 'producto',
                   'id', p.id,
                   'nombre', p.name,
                   'descripcion', p.description,
                   'categoria', p.category_id,
                   'creado', p.created_at,
                   'fotos', toul_fotos_tienda(p.photos, p.image_url),
                   'precio', CASE WHEN NOT v_precios THEN NULL
                                  WHEN p.con_pres THEN (SELECT round(min(x.sale_price)) FROM pres x
                                                         WHERE x.product_id = p.id AND x.stock > 0)
                                  ELSE round(p.sale_price) END,
                   'precio_max', CASE WHEN NOT v_precios THEN NULL
                                      WHEN p.con_pres THEN (SELECT round(max(x.sale_price)) FROM pres x
                                                             WHERE x.product_id = p.id AND x.stock > 0)
                                      ELSE round(p.sale_price) END,
                   'max', CASE WHEN p.con_pres THEN NULL ELSE LEAST(p.unidades, 20) END,
                   'presentaciones', CASE WHEN NOT p.con_pres THEN '[]'::jsonb ELSE
                       (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                                   'id', x.id,
                                   'nombre', x.name,
                                   'precio', CASE WHEN v_precios THEN round(x.sale_price) END,
                                   'agotada', x.stock <= 0,
                                   'max', LEAST(x.stock, 20)
                               ) ORDER BY x.sale_price, x.name), '[]'::jsonb)
                          FROM pres x WHERE x.product_id = p.id) END,
                   'incluye', '[]'::jsonb
               ) AS item
          FROM prod p
         WHERE CASE WHEN p.con_pres
                    THEN EXISTS (SELECT 1 FROM pres x WHERE x.product_id = p.id AND x.stock > 0)
                    ELSE p.unidades > 0 END

        UNION ALL

        SELECT cb.created_at,
               jsonb_build_object(
                   'tipo', 'combo',
                   'id', cb.id,
                   'nombre', cb.name,
                   'descripcion', cb.description,
                   'categoria', cb.category_id,   -- null = chip "Combos"
                   'creado', cb.created_at,
                   'fotos', toul_fotos_tienda(cb.photos, cb.image_url),
                   'precio', CASE WHEN v_precios THEN round(cb.sale_price) END,
                   'precio_max', CASE WHEN v_precios THEN round(cb.sale_price) END,
                   'max', LEAST(cb.arma, 20),
                   'presentaciones', '[]'::jsonb,
                   'incluye', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                                      'nombre', d.nombre,
                                      'presentacion', d.presentacion,
                                      'cantidad', d.pide,
                                      'precio', CASE WHEN v_precios THEN d.precio END,
                                      'foto', COALESCE(d.foto->>'mini', d.foto->>'url')
                                  ) ORDER BY d.nombre, d.presentacion), '[]'::jsonb)
                                 FROM comp_det d WHERE d.combo_id = cb.id),
                   'por_separado', CASE WHEN v_precios THEN
                                       (SELECT sum(d.precio * d.pide) FROM comp_det d WHERE d.combo_id = cb.id) END
               )
          FROM combo cb
         WHERE cb.arma >= 1
    )
    SELECT COALESCE(jsonb_agg(t.item ORDER BY t.creado DESC), '[]'::jsonb)
      INTO v_items FROM todo t;

    -- Categorías en el orden del emprendedor, solo las que tienen algo
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.name)
                              ORDER BY COALESCE(c.sort_order, 0), c.name), '[]'::jsonb)
      INTO v_cats
      FROM product_categories c
     WHERE c.store_id = v_store.id
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_items) i
                    WHERE i->>'categoria' = c.id::text);

    -- ── Lo más pedido (solo lo que tiene stock, hasta 5) ─────────
    IF v_store.tienda_destacados_modo = 'manual' THEN
        -- En el orden que el emprendedor tocó
        SELECT COALESCE(jsonb_agg(jsonb_build_object('tipo', i->>'tipo', 'id', i->>'id') ORDER BY d.n), '[]'::jsonb)
          INTO v_dest
          FROM unnest(v_store.tienda_destacados) WITH ORDINALITY AS d(id, n)
          JOIN jsonb_array_elements(v_items) i ON i->>'id' = d.id::text;
    ELSE
        -- Automático: lo más vendido en los últimos 90 días (unidades
        -- sueltas por producto, combos por combo); si faltan para 5, se
        -- completa con lo más nuevo.
        WITH vendido AS (
            SELECT COALESCE(si.combo_id, si.product_id) AS id, SUM(si.quantity) AS unidades
              FROM sale_items si
              JOIN sales s ON s.id = si.sale_id
             WHERE s.store_id = v_store.id
               AND s.created_at >= now() - interval '90 days'
             GROUP BY 1
        ),
        orden AS (
            SELECT i->>'tipo' AS tipo, i->>'id' AS id,
                   COALESCE(v.unidades, 0) AS unidades, (i->>'creado')::timestamptz AS creado
              FROM jsonb_array_elements(v_items) i
              LEFT JOIN vendido v ON v.id::text = i->>'id'
             ORDER BY 3 DESC, 4 DESC
             LIMIT 5
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object('tipo', o.tipo, 'id', o.id)
                                  ORDER BY o.unidades DESC, o.creado DESC), '[]'::jsonb)
          INTO v_dest FROM orden o;
    END IF;

    RETURN jsonb_build_object(
        'tienda', jsonb_build_object(
            'nombre', v_store.name,
            'slug', v_store.public_slug,
            'logo', v_store.logo_url,
            'frase', v_store.catalog_note,
            'estilo', v_store.tienda_estilo,
            'portada', v_store.tienda_portada_url,
            'color', v_store.tienda_color,
            'fondo', v_store.tienda_fondo,
            'aviso', CASE WHEN v_store.tienda_aviso_on THEN NULLIF(trim(v_store.tienda_aviso), '') END,
            'mostrar_precios', v_precios,
            'recibe_pedidos', v_store.tienda_recibe_pedidos
                              AND COALESCE(trim(v_store.catalog_whatsapp), '') <> '',
            'visible', v_store.catalog_public
        ),
        'categorias', v_cats,
        'destacados', v_dest,
        'items', v_items
    );
END;
$$;
REVOKE ALL ON FUNCTION public.toul_tienda_publica(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toul_tienda_publica(text) TO anon, authenticated;


-- =================================================================
-- 4. Crear pedido: nunca más de lo que hay (Fase 5)
-- =================================================================
-- Igual que la de la Fase 0 (anti-spam, precios de la base de datos,
-- código #A7K2), más:
--   · Suma todo el carrito por unidad de stock, también lo que va
--     dentro de los combos, y lo compara con el stock real.
--   · No deja pedir presentaciones escondidas ni combos sin armar.
--   · Si la tienda esconde los precios, la respuesta no los trae
--     (el pedido sí los guarda, para el emprendedor).
--   · Sin número de WhatsApp no recibe pedidos.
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
    v_letras    text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_lineas    jsonb := '[]'::jsonb;
    v_pide      jsonb := '[]'::jsonb;   -- {variant_id, product_id, cant} por unidad de stock
    v_falta     record;
BEGIN
    SELECT * INTO v_store FROM stores
     WHERE lower(public_slug) = lower(trim(p_slug)) AND catalog_public LIMIT 1;
    IF NOT FOUND OR NOT v_store.tienda_recibe_pedidos
       OR COALESCE(trim(v_store.catalog_whatsapp), '') = '' THEN
        RAISE EXCEPTION 'Esta tienda no está recibiendo pedidos';
    END IF;

    IF v_nombre = '' THEN RAISE EXCEPTION 'Escribe tu nombre'; END IF;
    IF v_entrega NOT IN ('envio', 'recojo') THEN RAISE EXCEPTION 'Elige cómo lo recibes'; END IF;
    IF v_entrega = 'envio' AND v_dir IS NULL THEN RAISE EXCEPTION 'Escribe la dirección'; END IF;
    IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
        RAISE EXCEPTION 'Tu pedido está vacío';
    END IF;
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

    -- ── Cada renglón, con el precio de este momento ──────────────
    FOR v_it IN SELECT * FROM jsonb_array_elements(v_items) LOOP
        v_kind := v_it->>'kind';
        BEGIN
            v_id := (v_it->>'id')::uuid;
        EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'Un producto de tu pedido ya no está disponible';
        END;
        v_cant := (v_it->>'cantidad')::int;
        v_pres := NULL; v_prod := NULL; v_nom := NULL; v_precio := NULL;
        IF v_cant IS NULL OR v_cant < 1 OR v_cant > 99 THEN
            RAISE EXCEPTION 'Revisa las cantidades';
        END IF;

        IF v_kind = 'presentacion' THEN
            SELECT p.id, p.name, v.name, v.sale_price
              INTO v_prod, v_nom, v_pres, v_precio
              FROM product_variants v JOIN products p ON p.id = v.product_id
             WHERE v.id = v_id AND p.store_id = v_store.id
               AND v.is_active AND v.is_public AND p.is_active AND p.is_public;
            IF v_nom IS NOT NULL THEN
                v_pide := v_pide || jsonb_build_object('variant_id', v_id, 'product_id', NULL, 'cant', v_cant);
            END IF;

        ELSIF v_kind = 'producto' THEN
            SELECT p.id, p.name, p.sale_price
              INTO v_prod, v_nom, v_precio
              FROM products p
             WHERE p.id = v_id AND p.store_id = v_store.id AND p.is_active AND p.is_public
               AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active);
            IF v_nom IS NOT NULL THEN
                v_pide := v_pide || jsonb_build_object('variant_id', NULL, 'product_id', v_id, 'cant', v_cant);
            END IF;

        ELSIF v_kind = 'combo' THEN
            SELECT c.name, c.sale_price INTO v_nom, v_precio
              FROM combos c
             WHERE c.id = v_id AND c.store_id = v_store.id AND c.is_active AND c.is_public
               AND EXISTS (SELECT 1 FROM combo_items ci WHERE ci.combo_id = c.id);
            IF v_nom IS NOT NULL THEN
                -- Lo que trae el combo cuenta contra el stock de cada componente
                SELECT v_pide || COALESCE(jsonb_agg(jsonb_build_object(
                           'variant_id', ci.variant_id,
                           'product_id', CASE WHEN ci.variant_id IS NULL THEN ci.product_id END,
                           'cant', ci.quantity * v_cant)), '[]'::jsonb)
                  INTO v_pide
                  FROM combo_items ci WHERE ci.combo_id = v_id;
            END IF;
        END IF;

        IF v_nom IS NULL THEN RAISE EXCEPTION 'Un producto de tu pedido ya no está disponible'; END IF;

        v_precio := round(v_precio);
        v_total  := v_total + v_precio * v_cant;
        v_lineas := v_lineas || jsonb_build_object(
            'product_id', v_prod,
            'variant_id', CASE WHEN v_kind = 'presentacion' THEN v_id END,
            'combo_id',   CASE WHEN v_kind = 'combo' THEN v_id END,
            'nombre', v_nom, 'presentacion', v_pres,
            'cantidad', v_cant, 'precio', v_precio, 'subtotal', v_precio * v_cant);
    END LOOP;

    -- ── Todo el carrito contra el stock (nunca más de lo que hay) ─
    SELECT pr.name || COALESCE(' ' || v.name, '') AS nombre,
           GREATEST(floor(COALESCE(CASE WHEN a.variant_id IS NOT NULL THEN v.stock ELSE pr.stock END, 0)), 0) AS hay,
           a.pide
      INTO v_falta
      FROM (SELECT x.variant_id, x.product_id, SUM(x.cant) AS pide
              FROM jsonb_to_recordset(v_pide) AS x(variant_id uuid, product_id uuid, cant int)
             GROUP BY x.variant_id, x.product_id) a
      LEFT JOIN product_variants v ON v.id = a.variant_id
      LEFT JOIN products pr ON pr.id = COALESCE(a.product_id, v.product_id)
     WHERE GREATEST(floor(COALESCE(CASE WHEN a.variant_id IS NOT NULL THEN v.stock ELSE pr.stock END, 0)), 0) < a.pide
     ORDER BY 2
     LIMIT 1;
    IF FOUND THEN
        IF v_falta.hay <= 0 THEN
            RAISE EXCEPTION '% está agotado', COALESCE(v_falta.nombre, 'Un producto de tu pedido');
        END IF;
        RAISE EXCEPTION 'De % solo quedan %', COALESCE(v_falta.nombre, 'un producto de tu pedido'), v_falta.hay;
    END IF;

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
        'total', CASE WHEN v_store.tienda_mostrar_precios THEN v_total END,
        'whatsapp', v_store.catalog_whatsapp,
        'lineas', (SELECT jsonb_agg(jsonb_build_object(
                        'nombre', l->>'nombre',
                        'presentacion', l->>'presentacion',
                        'cantidad', (l->>'cantidad')::int,
                        'subtotal', CASE WHEN v_store.tienda_mostrar_precios THEN (l->>'subtotal')::numeric END))
                     FROM jsonb_array_elements(v_lineas) l)
    );
END;
$$;
REVOKE ALL ON FUNCTION public.toul_crear_pedido(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toul_crear_pedido(text, jsonb) TO anon, authenticated;


-- =================================================================
-- 5. Venta anulada → el pedido vuelve a Nuevo
-- =================================================================
-- Anular una venta la borra; la llave de pedidos.sale_id ya la deja en
-- null (ON DELETE SET NULL). Este trigger, solo sobre pedidos, ve ese
-- cambio y devuelve el pedido a Nuevo. No toca ventas.
CREATE OR REPLACE FUNCTION public.toul_pedido_venta_anulada()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
    IF OLD.sale_id IS NOT NULL AND NEW.sale_id IS NULL AND NEW.estado = 'vendido' THEN
        NEW.estado      := 'nuevo';
        NEW.customer_id := NULL;
        NEW.updated_at  := now();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pedido_venta_anulada ON pedidos;
CREATE TRIGGER trg_pedido_venta_anulada BEFORE UPDATE OF sale_id ON pedidos
    FOR EACH ROW EXECUTE FUNCTION toul_pedido_venta_anulada();

NOTIFY pgrst, 'reload schema';

-- Revisión después de correrlo (debe dar: false, #111111, true, true):
-- SELECT EXISTS (SELECT 1 FROM information_schema.columns
--                 WHERE table_name = 'stores' AND column_name = 'tienda_nuevos_visibles') AS nuevos_visibles,
--        (SELECT column_default FROM information_schema.columns
--          WHERE table_name = 'stores' AND column_name = 'tienda_color') AS color,
--        to_regprocedure('toul_tienda_publica(text)') IS NOT NULL AS tienda_publica,
--        to_regprocedure('toul_public_catalog(text)') IS NOT NULL AS link_actual;
