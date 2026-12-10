# Catálogo nuevo · Fase 0 (sin código)

Rama `catalogo-redesign`, creada desde `main` (487750f). 1 dic 2026.

## 1. Qué se reusa y qué se rehace

**Se reusa tal cual (no se toca):**
- Venta: `process_sale`, `app/api/sales/route.ts`, `lib/pos/useCobro.ts`, la cola sin internet.
- Caja: `components/pos/caja/*`. El carrito vive en `usePOSCart` (`components/pos/POSFlowProvider`), no en `POSContext.tsx`. Para "Convertir en venta" basta agregarle a ese carrito una función que lo llene con un pedido. `POSContext.tsx` no se toca.
- Barra lateral de PC (240 px): ya está en `BottomNav` y el layout. No se tocan.
- Scroll con profundidad: ya existe en `components/pos/ui/pos.module.css` (`animation-timeline: view()`). Se copia el patrón con los valores del prototipo.
- Piezas de la caja: `components/pos/ui` (Hoja, Capa, Chip, Segmentado, Campo, Botones, Iconos, gota).
- Datos y reglas:
  - `lib/products/signals.ts`
  - `toul_estado_stock` (Agotado y Quedan N, la misma regla de Inventario)
  - `toul_unidades_vendidas` (cuenta lo que salió dentro de combos)
  - `toul_set_product_active` (Esconder)
  - `toul_save_combo`
  - `toul_create_variant_product`
  - `toul_catalogo_con_stock`
  - las categorías (`product_categories`)
- Clientes: `/api/customers` ya se niega a crear un nombre repetido y devuelve el cliente que existe. Con eso se pregunta "¿Es [nombre]?" y se enlaza solo si el emprendedor dice que sí. Nada se junta solo.

**Se rehace (pantalla nueva sobre los mismos datos):**

| Hoy | Nuevo |
|---|---|
| `app/(app)/products/page.tsx` + `components/products/CatalogCard.tsx` | Cuadrícula de 2 columnas (celular) y galería de 5 (PC), chips, orden, Escondidos, aviso de pedidos |
| `app/(app)/products/[id]/page.tsx`, `.../presentacion/[variantId]/page.tsx`, `products/combo/[comboId]/page.tsx`, `components/products/ProductDetailView.tsx` | Detalle que se abre desde la tarjeta (morph de ida y vuelta) |
| `app/(app)/products/[id]/edit/page.tsx`, `products/combo/[comboId]/edit/page.tsx` | Editar en la misma capa (entra por la derecha) |
| `app/(app)/products/new/*` (4 pantallas) | Hoja de 4 pasos (celular) y modal con vista previa (PC) |
| `components/products/ShareCatalogSheet.tsx` + `app/(app)/settings/catalogo/page.tsx` | Mi tienda (celular y PC) |
| `components/products/CategoriesModal.tsx` | Chips y "+ Nueva" dentro de crear y editar |
| `app/t/[slug]/page.tsx` + `components/public/PublicCatalog.tsx` | Tienda del cliente, un solo árbol con 3 estilos |
| — | Pedidos: aviso, lista y detalle (Catálogo) |

Las rutas viejas quedan funcionando hasta que su reemplazo esté aprobado. Al final se borran o redirigen.

**Archivos nuevos que propongo** (confirmas en cada fase):
- `components/catalogo/*`: tarjeta, detalle, editar, crear y Escondidos.
- `components/tienda/*`: tienda del cliente con sus temas.
- `components/pedidos/*`.
- `app/(app)/products/tienda/page.tsx`: Mi tienda.
- `lib/catalogo/*`: datos y formatos.

## 2. Lo que falta en la base de datos

SQL completo en `migracion_catalogo.sql` y su reversa en `rollback_catalogo.sql`. **No se ha corrido.** Lo probé en la base en memoria del proyecto (PGlite, con todas las migraciones):
- 29 de 29 pruebas propias pasan, incluida la reversa y volver a correrla.
- La prueba "antes y después" de los números da los mismos 143 resultados con y sin la migración.

| Necesidad | Hoy | Propuesta |
|---|---|---|
| Mi tienda: estilo, portada, color, fondo, aviso, Lo más pedido, precios, nuevos, recibir pedidos | Solo hay `catalog_public`, `public_slug`, `catalog_note`, `catalog_whatsapp`, `logo_url` y `catalog_in_stock_only` | 11 columnas `tienda_*` en `stores`. Se reusan las 6 que ya existen: la Frase es `catalog_note`; Agotados es `catalog_in_stock_only` |
| En tu tienda vs. Esconder | Ya existen `is_public` y `is_active` | Nada |
| Combos escondidos | `combos.is_active` existe, pero no hay cómo cambiarlo | `toul_set_combo_active` |
| Presentación escondida | `is_active` la borra de todo | Nueva `product_variants.is_public`: solo la esconde en la tienda |
| Editar lo que trae un combo | Ya existe (`toul_save_combo`) | `toul_guardar_combo`: igual, más descripción, referencia, "En tu tienda" y mínimo 2 productos. Combos con `description` y `reference` nuevas |
| Atributo propio ("Sabor") | Ya existe: los atributos son texto libre | Nada |
| Unidades iniciales | No hay | `toul_stock_inicial` (ver pregunta 1). Crear con presentaciones acepta unidades por presentación y "Mostrar en mi tienda" |
| Pedidos | No hay | Tablas `pedidos` y `pedido_items`, con precio y nombre de ese momento. Estados Nuevo, Vendido y Cancelado; "archivado" = Nuevo con más de 3 días, calculado, sin reloj. El cliente crea pedidos solo con `toul_crear_pedido`, que toma los precios de la base. El estado cambia solo con `toul_pedido_estado` |
| Anti-spam | — | Por persona (IP + dispositivo): 3 pedidos en 10 min y 10 al día. Por tienda: 60 por hora. Topes: 30 renglones, 99 unidades por renglón, nombre 60, dirección 160 y nota 200 caracteres |
| Combos que descuentan sus partes | Ya pasa (ver punto 3) | Nada en la base |
| Tienda del cliente | `toul_public_catalog` | `toul_tienda_publica` en la Fase 4, con su propio SQL y reversa |

## 3. Cómo descuentan stock los combos hoy (falla 8)

- **El stock sí se descuenta bien.** `process_sale` (rama COMBO) revisa cada producto o presentación del combo. Si falta, frena la venta con "Stock insuficiente en el combo…". Si no, saca `cantidad del renglón × cantidad en el combo` de cada uno, con la nota "Combo: X · Venta #…". Al anular, vuelve todo.
  - Prueba real en Tienda de perfumes: cada venta de "combo 1" sacó −1 de Control y −1 de carneguey 100ml. Cada anulación los devolvió.
- **Inventario sí las cuenta como vendidas.** `toul_unidades_vendidas` suma lo que salió dentro de combos: "Vendiste en 30 días" y los mínimos.
- **Catálogo no las cuenta.** Ese es el error real. Las fichas leen `sale_items` solo por `product_id` y `variant_id`, y la venta de un combo se guarda con `combo_id`. Pasa en `products/[id]/page.tsx:47`, `presentacion/[variantId]/page.tsx:33` y `products/page.tsx:86` ("Se vende bien").
  - Por eso la presentación de 100ml dice "0 vendidas".
  - Hoy las 4 ventas de combo de prueba están anuladas, así que el 0 actual es correcto. Con una venta de combo viva, el error aparecería.
- **Arreglo propuesto (sin SQL):** las unidades de Catálogo saldrán de `toul_unidades_vendidas`, igual que Inventario. Para el dinero ver la pregunta 2.

## 4. Números de partida · Tienda de perfumes (1 dic 2026)

| Producto | Stock | Costo promedio | Valor guardado | 14 días (Catálogo) | 30 días (Inventario) |
|---|---|---|---|---|---|
| Abanico | 11 | $20.000 | $220.000 | 8 · $400.000 | 11 |
| carneguey (total) | 13 | $62.308 | $810.000 | 2 · $400.000 | 7 |
| · 100ml | 5 | $50.000 | $250.000 | 0 · $0 | — |
| · 200ml | 8 | $70.000 | $560.000 | — | — |
| Control | 5 | $20.000 | $100.000 | 2 · $100.000 | 5 |
| MacBook | 7 | $100 | $700 | 6 · $3.000 | 8 |
| Mym | 3 | $100 | $300 | 7 · $3.500 | 8 |
| xxx | 8 | $49.700 | $397.600 | 6 · $600.000 | 13 |
| combo 1 (Control + 100ml) | puede armar 5 | $70.000 | — | — | — |

- **Productos:** 6 productos y 1 combo. Plata en mercancía: **$1.528.600**. Es igual en Inventario y Reportes, y cuadra con la suma de la tabla.
- **Reportes:**
  - Noviembre: ventas $3.618.000, ganancia $2.170.300.
  - Octubre: $3.006.500 / $1.627.900.
  - Septiembre: $796.000 / $356.600.
  - Diciembre: $0.
- **Inicio:** hoy Vendiste $0 (sin ventas hoy). Esta semana llevas $341.000. Te deben $1.613.500. Debes $209.900.
- **Auditoría:** `SELECT * FROM toul_auditoria_todas() WHERE NOT ok;`. Revisa todas las tiendas, así que la corres tú en el SQL Editor. Debe dar 0 filas.

## 5. Decisiones que necesito de Félix

1. **Unidades iniciales ("¿Cuántas tienes hoy?").** El SPEC dice "como compra". Pero una compra sale en Reportes como "Mercancía que pagaste" y "Plata que salió" de este mes, aunque esa plata se gastó antes. Propongo registrarlas como **Inventario inicial**:
   - suben el stock y la Plata en mercancía;
   - el costo queda exacto;
   - no tocan la plata, Ganaste ni la auditoría.

   ¿Inventario inicial (recomendado) o compra?
2. **"Últimos 14 días" de un producto que salió en combos.** Propongo que las unidades cuenten lo que salió en combos, igual que Inventario, y que el dinero sea solo lo vendido suelto. El combo muestra su propia plata. ¿De acuerdo?
3. **Presentación escondida (el ojo).** Propongo que se esconda solo en la tienda y se siga vendiendo en la caja. ¿O también debe salir de la caja?
4. **Combo sin categoría.** El prototipo tiene el chip "Combos". Propongo que los combos sin categoría salgan ahí, sin obligar a elegir una. ¿De acuerdo?
5. **"Nuevos: Salen solos / Tú eliges" en Mi tienda.** Propongo que ese ajuste decida cómo arranca "Mostrar en mi tienda" al crear: prendido si "Salen solos". ¿De acuerdo?
6. **"Elegir productos" en Mi tienda.** No tiene pantalla en las capturas. Propongo una lista de tus productos con el interruptor "En tu tienda". ¿Va así?
