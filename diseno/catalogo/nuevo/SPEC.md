# Catálogo redesign: approved spec

Approved by Félix on 1 Dec 2026. This folder is the single source of truth for the Catálogo module: the seller's catalog (phone and PC), the customer-facing store in 3 styles (phone and PC), "Mi tienda" (store settings) and Pedidos (orders).

**How to use the references**
- `prototipos/*.html`: open them in a browser. They are fully clickable and are the reference for layout, spacing, motion, copy and behavior. When this spec and a prototype disagree, the prototype wins on visuals and this spec wins on data and logic.
- `capturas/*.png`: every screen and state, in flow order (2x resolution).
- `videos/*.webm`: the motion you must match (open and close morphs, steps, fly-to-bag, live preview).
- `../actual/`: captures of the current app, for comparison only.
- All user-facing text is Spanish and must match the prototypes word for word. Do not add helper text, captions or counters that are not in the prototypes. Félix explicitly rejected small explanatory text ("ruido").

---

## 0. Non-negotiables
1. **Numbers are sacred.** Every number on screen has one source of truth and must match everywhere: Catálogo, Inventario, POS, Reportes and Inicio. Measure before and after each phase. No number may change unless the change is intended and listed.
2. **No database change without showing Félix the SQL first** and waiting for his OK. Include a rollback script for each migration. Never run DDL yourself.
3. Do not touch `process_sale`, `app/api/sales/route.ts`, `components/pos/POSContext.tsx`, the offline queue, `middleware.ts` or `app/(app)/layout.tsx`. If you think one must change, stop and explain why first.
4. `app/globals.css` tokens: extend them if needed. Show the diff before changing existing tokens.
5. Client names are unique. Never auto-create or auto-merge clients.
6. Test data: small test sales only in the business "Tienda de perfumes", voided right after. **Never touch "Scents Store"** (real data).
7. Respect `prefers-reduced-motion` everywhere: reduce animations to simple fades.

## 1. Design system (TOUL app: seller side)
- Background `#0a0a0a`, white text. Green `#32d74b` only for key things: main number, main action, active switches. Text on green `#06210c`.
- Amber `#ffd60a` = reached its minimum. Red `#ff453a` = out of stock. White = fine.
- Surfaces are translucent (`rgba(255,255,255,.05–.08)`), radius 18–26px. **No bordered boxes, no 1px separator lines in lists** (Félix rejected the lines). Separate with space.
- Big numbers 42–46px, weight 700, negative letter-spacing. Money format `$200.000` (es-CO, no space, no decimals; `Math.round`).
- Circular action buttons 44–58px. Primary buttons 56px tall, radius 18.
- Motion: ease-out `cubic-bezier(.23,1,.32,1)`; layers and sheets `cubic-bezier(.32,.72,0,1)` (480–560ms); pops `cubic-bezier(.34,1.56,.64,1)`. Every press scales to 0.93–0.97. Entrances are staggered (45ms step, 600ms, translateY 22–26px). Félix wants motion "marcada pero suave, sin demorar".
- PC: sidebar of 240px identical to POS PC. Use the space; never stretch the phone layout.

## 2. Catálogo, seller side, phone (`catalogo-celular.html`)
**Header:** "Catálogo" title (34px). Below it, two equal buttons: **"Mi tienda"** (store logo or initials in a 32px circle with a green online dot; opens Mi tienda) and **"Nuevo producto"** (green). Then search plus a sort button, which cycles Más vendidos, Más recientes, Nombre (A–Z), Menor precio, Mayor precio and shows a short toast with the new order. Then category chips (Todos, categories…, and "Escondidos · N" only when N > 0).

**Orders banner:** shown when there are new orders. Green translucent card with the WhatsApp tile (pulsing ring), "2 pedidos nuevos", "Laura y Andrés · hace 5 min". Opens Pedidos.

**Grid:** 2 columns, no lines.
- Card: square image, radius 24, tinted background from the product color. Name, then bold price ("Desde $X" when presentation prices differ) on the left and "N und" (gray) on the right.
- Badges on the image: amber "Quedan N" (simple product at or under its minimum, or combo ≤ 3), amber "1 agotada"/"N agotadas" (presentations at 0), red "Agotado". Eye-off icon when the product is not visible in the store.

**Scroll:** same as POS. Each card has a scroll-driven "depth" exit: scale to .88, translateY 14px, fade, blur 3px as it leaves the top (`animation-timeline: view()`, `animation-range: exit-crossing 8% exit-crossing 100%`). The header is fixed and the scroller has a 14px top fade mask.

**Open and close morph (both directions are mandatory):**
- Open: the card image flies to the 380px hero (left, top, width, height and radius animate 540ms `cubic-bezier(.32,.72,0,1)`, the art scales 2.8x) while the grid scales to .94 and fades.
- Close: the hero flies back exactly into its card (the grid's scale is compensated) and the card image stays hidden until the flight ends. See the video.

**Detail** (no meta line above the name, no separator lines):
1. Name (30px).
2. Price in green, 42–46px; a "$min – $max" range at 32px.
3. **"Ganas por cada uno"** card: gain in big type, a green % pill and a split bar (gray cost, green gain) that grows on entry, with "Te cuesta $X · Lo vendes $Y". For presentations with different prices it shows "En 100 ml" (the reference presentation).
4. Two tiles:
   - simple product: Stock (amber or red by state) and Valor guardado;
   - presentations: total Stock and Valor guardado;
   - combo: **"Puedes armar N"**, where N = min over components of floor(component stock / qty), with "[component] se acaba primero"; plus "Por separado $X" with "Tu cliente ahorra $Y".
5. "Últimos 14 días" card: "N vendidos", revenue on the right, and a smooth green area chart that draws in.
6. Presentaciones as 2-column tiles (name, price, stock state; hidden ones dimmed with "Escondida"). For combos, "Qué trae" as rows with thumbnail, variant · qty and price.
7. "En tu tienda" switch (store visibility only).
8. Bottom: "Ver en inventario" and "Editar". For a hidden product: a single "Volver a mostrar".

**Edit** (slides in from the right):
- Header: back, "Editar", and a red pill **"Esconder"** that asks for confirmation with "¿Esconder X?", the text from the prototype, and Cancelar / Esconder.
- Fields with labels on translucent surfaces: Nombre; Precio (simple); Presentaciones (each row has name, price and an **eye** to hide or show that presentation; "+ Agregar presentación"); combo "Qué trae" (rows with −/+ stepper, "+ Agregar producto" opens a searchable picker); Precio del combo with the savings note; Costo promedio (read-only); Categoría chips; Descripción; Referencia.
- Bottom: big **"Guardar cambios"**. It is gray and disabled until something changes, then turns green with a pop. (This fixes the "Guardar always green" bug.)

**"Esconder producto" vs "En tu tienda":** two different things.
- *En tu tienda* only controls the public store.
- *Esconder* archives the product: it disappears from Catálogo, POS and Inventario, and its sales keep counting in every report. It is recovered from the "Escondidos" chip with "Volver a mostrar".

**Create** (bottom sheet, 4 steps, progress bar, horizontal slide 520ms):
1. **¿Qué vas a crear?** Producto / Con presentaciones / Combo.
2. **Foto y nombre:** big photo area, a large name input "¿Cómo se llama?", category chips with "+ Nueva".
3. **Price step, depending on the type:**
   - *Producto:* "¿A cuánto lo vendes?" (52px), "¿Cuánto te costó cada uno?", a live margin bar with "Ganas por cada uno $X · Y%" (amber below 20%), chips "Ganar 30/40/50%", and **"¿Cuántas tienes hoy?"** (registers the initial units as an opening purchase in Inventario at that cost, through the existing purchase flow, so stock and average cost stay consistent; optional).
   - *Con presentaciones:* "¿Qué cambia entre ellas?" as cards (Tamaño, Aroma, Color, Talla) plus an **"Otro"** card where the seller types their own attribute (for example "Sabor"). **Nothing is selected by default.** Then "Añade tus presentaciones": suggested chips plus **"+ Otra"** with an inline input to type any value. "Mismo precio para todas" is **off by default**, so each presentation gets its own price input. "Siguiente" is enabled only when every price is filled.
   - *Combo:* "¿Qué trae?" with a tray of selected items (pop in), search, and POS-style rows (+ turns into a green stepper). Pinned footer: "Precio del combo" with a live note: "Agrega al menos 2 productos" / "Tu cliente ahorra $X" / amber "Ojo: sale $X más caro que por separado".
4. **Último paso:** a live store-card preview, "Mostrar en mi tienda" (**on by default**; this fixes "new products born hidden"), and "+ Descripción y referencia".

Creating closes the sheet and pops the new card at the top of the grid with the toast "Producto creado".

## 3. Catálogo, PC (`catalogo-pc.html`), approved "tal cual"
- Sidebar plus a full-width gallery of 5 columns, with the same cards and depth scroll. Header: "Catálogo" (40px), "Mi tienda", and "Nuevo producto" with a `N` key hint. Toolbar row: search with a `/` hint, chips, and a sort button showing the current order.
- Click a card: the image flies into a **centered card of 1040×760** (left 440px hero, right detail) over a blurred, dimmed gallery. Close (X, scrim or Esc): the image flies back into the card. Edit opens inside the same card (the right side slides).
- Create: a centered modal 1080×760. Left: a **live preview** of the store card (name, price, presentation chips, combo items update as the seller types). Right: the same 4 steps.
- Pedidos: one rounded panel of 540px from the right. List → order detail inside it, with a back button.
- Keyboard: `N` new product, `E` edit the open product, `/` search, `Esc` closes the top layer.

## 4. Pedidos (orders)
**Flow:**
1. The customer builds a cart in the public store and enters **only their name** (plus address if they choose "Envío", and an optional note). **No phone field**: their number arrives with the WhatsApp message itself.
2. "Enviar por WhatsApp" opens WhatsApp to the seller with the formatted message (see the prototype, including "Pedido #A7K2"). At the same moment the order is saved in TOUL.

**States:** only **Nuevo, Vendido and Cancelado**. No "Confirmado". **Nuevo orders untouched for 3 days are archived automatically.**

**Rules:**
- **No stock reservation.** Stock only moves when the order becomes a sale.
- Prices are snapshotted at order time.
- Anti-spam: rate limit per store, per IP or device (propose numbers).
- Shipping cost is agreed on WhatsApp and is not calculated.

**Where:**
- Banner in Catálogo plus the list in Catálogo, as built in the prototypes.
- Inicio will get the same notice when Inicio is redesigned. Do not build it now, but leave the data ready.

**Order detail:**
- avatar initials, name, time and state;
- delivery card;
- note;
- "Te escribió por WhatsApp con el código #A7K2";
- lines and Total (46px, green);
- a **"Guardar como cliente"** switch (off by default);
- "Cancelar" and **"Convertir en venta"**.

**"Convertir en venta":** opens the POS with the cart prefilled. The sale is completed through the normal POS flow (`process_sale` untouched). When the sale succeeds, the order becomes Vendido.
- Switch off: the sale has no client.
- Switch on: a client is created with that name. If a client with the same name exists, ask "¿Es [nombre]?" and link only if the seller confirms. **Never merge on your own.**

**Combo sales** must discount the stock of their components and presentations. This is the current bug "combo sales don't count in its presentations". Show how it works today before changing it.

## 5. Mi tienda (store settings): `mi-tienda-celular.html`, `mi-tienda-pc.html`
Opened from the "Mi tienda" button in Catálogo. It replaces the old "Compartir" sheet and "Ajustes → Catálogo por link".

**Layout:**
- Phone: live phone preview at the top, then the link row (toul.app/t/slug, Copiar, Compartir), then the sections.
- PC: sidebar, title plus the link row; settings on the left (500px) and a live preview on the right with a "Celular / Computador" toggle and "Abrir como cliente".

**Sections, in order:**
1. **Estilo:** 3 visual cards (Boutique · Elegante, TOUL · Minimalista, Vibrante · Alegre). Each shows "Aa" in the style's font and its shape. A green ring and check mark the selected one.
2. **Portada:** a cover thumbnail with "Subir foto" / "Cambiar foto"; Frase (max 60, with counter). Without a photo, the cover is TOUL's composition of the seller's own product photos on the brand color.
3. **Marca:** Logo (Subir logo / Cambiar); Color (8 swatches; in Vibrante the black swatch becomes "Mandarina" #ff5c39); Fondo (Claro / Crema / Oscuro cards).
4. **Aviso arriba:** a switch plus a text input (default "Envíos a todo el país").
5. **Lo más pedido:** "Automático | Yo elijo". "Yo elijo" shows product tiles with name; tapping numbers them in order, up to 5.
6. **Pedidos:** "Recibir pedidos" switch, an example WhatsApp bubble, and "Llegan a tu WhatsApp" with the number.
7. **Qué ven tus clientes:** a single "Mostrar precios" switch (see §10.5).
8. **Elegir productos.**

Every change updates the preview instantly with the color and background transitions. Settings are saved per store.

## 6. Customer store, 3 styles (`tienda-cliente-{celular|pc}-{boutique|toul|vibrante}.html`)
One component tree, themed by tokens (font, radii, label case, button shape, cover treatment). Do not build 3 separate stores.

**Shared structure:**
1. Optional aviso bar.
2. Sticky header with blur: search, the store name as wordmark (and logo if any), and the bag with a count badge (PC: "Buscar" and "Pedido" labels).
3. Cover with the phrase and "Ver la colección", which smooth-scrolls to the collection.
4. **"Lo más pedido":** horizontal scroller of **slim cards** (phone 150×210, PC 240×340) with the elegant scroll-driven scale (`animation-timeline: view(inline)`: .86 at the edges → 1 in the center); PC adds round prev/next arrows.
5. **"La colección":** category filter, then a grid where **all cards have the same height and every second column is offset** (phone 2 columns, offset 44px; PC 4 columns, offset 56px). It must look intentional and tidy, never ragged. Each card: image, name and price, with a small "+" on the image.
6. Footer with the wordmark.

**Interactions:**
- Tap a card: its image morphs into the product page and morphs back on close.
  - Phone product page: full screen, 470px image, a fixed bottom bar with qty and "Agregar · $X".
  - PC product page: full screen, image on the left (760px), info on the right.
- Presentations are listed as outlined rows; out-of-stock ones are struck through and disabled.
- Combos list "Incluye" with thumbnails, the struck component prices, "Por separado $X" and "Ahorras $Y".
- "+" on a simple product adds directly with a **fly-to-bag** animation to the header bag. Products with presentations open the product page.
- A floating bag bar appears at the bottom with thumbnails, "Tu pedido · N" and the total. It opens the order panel: lines with −/+ → "Continuar" → Tus datos (Nombre, Entrega Envío/Recojo, Dirección, Nota) → "Enviar por WhatsApp" → "Tu pedido está listo" showing the exact message.
- Settings respected: hide prices, hide out-of-stock, store visibility, hidden presentations, Lo más pedido mode.

**Style tokens** (match the prototypes exactly):

| | Boutique | TOUL | Vibrante |
|---|---|---|---|
| Display font | Cormorant Garamond 400 | Inter 700, −0.035em | Bricolage Grotesque 800, −0.045em |
| Body font | Jost | Inter | Bricolage Grotesque |
| Radius (cards) | 4px | 26px | 30px |
| Buttons | square, uppercase spaced labels | pill | pill |
| Wordmark | uppercase, 0.16em spacing | normal case 700 | normal case 800 |
| Cover | brand color or warm black, white text, soft light | white with a soft brand-color glow, dark text, pill CTA | brand color (Mandarina if black), white text |
| Tiles | pale tint | white card, radial tint, soft shadow | stronger tint |
| Extras | — | — | see below |

Vibrante extras:
- 2px ink borders and hard offset shadows (5px 5px 0) on tiles, cover, buttons, pills and steppers; tiles lift on hover.
- The last two words of the phrase are highlighted in yellow #ffd23f, rotated −2°.
- A spinning round yellow sticker with the aviso text.
- A marquee band under the cover (aviso · store name · city).
- Big outlined rank numbers on "Lo más pedido".
- Prices in colored pills.

Fondo: Claro (#fff, TOUL uses #f5f5f7), Crema (#f7f4ef), Oscuro (#0e0d0c). Load the fonts with `next/font` (Cormorant Garamond, Jost, Inter, Bricolage Grotesque), subset latin, display swap. Only load the fonts of the active style.

**Real photos:** the prototypes use illustrations. In production, sellers upload phone photos. Tiles must use `object-fit: cover` with the tinted or neutral background as a fallback, optimized images (next/image, sizes per breakpoint) and lazy loading below the fold. Check all 3 styles with real, imperfect photos from Tienda de perfumes before closing the phase.

## 7. Known bugs to fix (from the review of the current Catálogo, see `../actual/`)
1. New products are born hidden. **Fix:** visible by default.
2. There is no way to unhide. **Fix:** the Escondidos chip plus "Volver a mostrar".
3. Combos can't be hidden.
4. Category counts are wrong.
5. "carneguey $0" appears in Ajustes.
6. A combo without a category silently gets the first category. **Fix:** require a category or use "Combos".
7. Photos repeat with arrows.
8. Combo sales don't discount their presentations or components.
9. Presentation prices show without thousand separators.
10. "Guardar" is always green.
11. There is no warning when a combo costs more than its parts.
12. PC sheets open full width.

## 8. Delivery plan: stop after each phase and wait for Félix's OK
- **Phase 0 (no code):** read everything here, audit the current code against this spec, list the files to touch, the data model gaps and the proposed SQL plus rollback. Take the baseline numbers (see §9).
- **Phase 1:** Catálogo phone: grid, depth scroll, morphs, detail, edit, create, Escondidos, bugs 1–7, 9–12.
- **Phase 2:** Catálogo PC.
- **Phase 3:** Mi tienda (phone and PC) plus the settings storage.
- **Phase 4:** Customer store: the 3 styles, phone and PC.
- **Phase 5:** Pedidos end to end (public order → WhatsApp plus TOUL, banner, list, detail, convert to sale, save as client, auto-archive, anti-spam) and bug 8.
- **Phase 6:** QA. Every screen against its capture, side by side at 390px and 1440px; reduced-motion; the numbers audit; a Vercel preview for Félix.

## 9. Numbers audit (each phase)
Before and after each phase, for Tienda de perfumes:
- product count;
- stock per product and per presentation;
- average cost;
- Valor guardado;
- 14-day sold units and revenue;
- Reportes totals;
- Inicio "Vendiste" and "Ganaste".

Also run `SELECT * FROM toul_auditoria_todas() WHERE NOT ok;`, which must return 0 rows. Report any difference and why.

## 10. Decisions after Phase 0 (approved by Félix, 2 Dec 2026)
`fase0/migracion_catalogo.sql` was applied by Félix on 2 Dec 2026.
1. **Opening units** ("¿Cuántas tienes hoy?") are recorded as **Inventario inicial** (`toul_stock_inicial`, reason `initial`), not as a purchase.
2. **Product "Últimos 14 días":** units include the units sold inside combos (same source as Inventario: `toul_unidades_vendidas`). Money counts only loose sales; combo revenue stays on the combo, as in Reportes.
3. **Presentation eye** hides it only in the public store (`product_variants.is_public`). It is still sold in the POS.
4. **Combos without a category** appear under the "Combos" chip.
5. **Store visibility standard.** It replaces "Nuevos: Salen solos / Tú eliges" and "Agotados: Se esconden / Se muestran".
   - Every product and combo is "En tu tienda" ON by default. The switch on the create step always starts ON.
   - The store only shows what has stock:
     - a product with stock > 0, or with at least one presentation with stock (presentations at 0 are shown struck through and cannot be ordered);
     - a combo that can be assembled at least once.
   - The seller can switch off individual items in **"Elegir productos"** or in the product detail. "Elegir productos" is a list of all products and combos with search and an "En tu tienda" switch per row, in the same row style as the combo picker.
   - **Nothing without stock can ever be ordered or sold**, under any circumstance.
   - "Lo más pedido" (automatic or chosen) only shows items with stock.
   - In Mi tienda, "Qué ven tus clientes" is now a single **"Mostrar precios"** switch; the prototypes and the captures `*-mi-tienda-06-*` are updated. The tiles Nuevos and Agotados are removed.
   - `stores.tienda_nuevos_visibles` is no longer used: drop it in Phase 3 (show the SQL first). Treat `catalog_in_stock_only` as always true.
6. **Phase 3 SQL** also sets the `tienda_color` default to `#111111` (the "Negro" swatch).

## 11. Phone redesign v2 (approved by Félix, 3 Dec) — supersedes §4 detail/create/edit where they differ

Source of truth: `prototipos/catalogo-celular.html` (updated) and `capturas/v2/celular-*.png`. Grid, header, chips, sort, Escondidos and morph behavior stay as built in Phase 1/1.5.

**Typography rule (whole app from now on):** the giant figure (44–46px) lives ONLY on Inicio. Everywhere else max 28–30px for the key number, 22–24px for screen titles, 15–17px for values in forms and lists. Numbers use `font-variant-numeric: tabular-nums`.

**Product detail (all 3 types, same skeleton, open layout — no boxed cards for sections):**
1. Hero 300px (with more than one photo: horizontal swipe between them, small dots in a glass capsule under the photo; the open/close morph uses photo 1), full-bleed product photo/tint fading to #0a0a0a at the bottom (130px gradient). Glass circular buttons 44px: back (top-left) and Edit pencil (top-right). No bottom action bar anymore.
2. Centered title block overlapping the hero by 40px: category in a glass pill (12px/600), name 22px/600, price 30px/700 in TOUL green (range "$60.000 – $150.000" for presentations).
3. Section header pattern: 28px rounded-square icon (9px radius, white 8% bg) + title 15px/600. Sections separated by 34–38px of space, no lines.
4. "Ganas por cada uno" (right: "En 100 ml" when it is a price range): gain 28px/700 + green % pill; 12px two-part bar (cost white 16% | gain green gradient with soft glow), 4px gap; below: "Te cuesta $X" left, "Lo vendes $Y" right (14px, values white 600).
5. "Últimos 7 días": "N vendidos" 28px/700 left, money 17px/600 white 70% right. 7 capsule bars (max 30px wide, fully rounded, max 76px tall), the unit count above each bar with sales, day letter below (L M M J V S D in America/Bogota), last one labeled "Hoy". Bars white 20%; Hoy green gradient with glow; days without sales = 6px dot. Same counting rule as the 14-day figure (combo units included, money only loose sales, voided excluded).
6. "Inventario": two tiles (22px radius). Left "Te quedan" → "N unidades" (white / amber + amber-tinted tile at minimum / red + red tile when 0). Right "Tienes guardado" → stock × average cost, must equal Inventario's value for that product. Combos: "Puedes armar" → "N combos" and "Se acaba primero" → product name (17px).
7. "Presentaciones" (variant products) or "Qué trae" (combos): each item is its own rounded capsule (18px radius, gap 8, NO divider lines). Variants: name 16/500, colored status dot + label, price 17/600 right. Combo: thumbnail 44px, name, sub, price; last capsule "Por separado $X" + "Tu cliente ahorra $Y" (green) or "No hay ahorro".
8. "En tu tienda" header with the switch on the right. Below: a mini light store card (96px, #f5f4f0, product image, price, name) next to the description (15px, white 65%; placeholder "Agrega una descripción en Editar"). Switch off → preview row at 40% opacity.
9. "Ver en inventario ›" as a centered quiet text link at the end.
Motion: blocks stagger in (≈50ms steps), gain bar segments scale in, bars grow from the bottom one by one (40ms stagger), all settled < 800ms.

**Nuevo producto (3 steps instead of 4):** 1) ¿Qué vas a crear? 2) one screen with everything: title = type name (24px), photo grid (main 2/3 + two small slots, 156px tall): up to 3 photos, slot 1 = principal (grid cards, POS, store card); tap an empty slot to add, a filled one for "Hacer principal" / "Cambiar" / "Quitar". Photos are resized in the browser before upload: large (max 1200px long side) for the detail and a thumbnail (~400px) for grids, WebP (JPEG fallback), each under ~200 KB; stored in `photos` (products/combos) with `image_url` kept as photo 1, "Nombre" field, "Categoría" chips, then the type block: *Producto* → "Precio" group (Lo vendes a / Te costó cada uno, iOS-style rows label-left value-right with "$" inside the value, margin bar + "Ganas por cada uno $X · Y%" when both are set, "Ganar 30/40/50%" chips) and "¿Cuántas tienes hoy? N und" — when units > 0, "Te costó cada uno" is required (placeholder "$0" instead of "Opcional"); *Con presentaciones* → "¿Qué cambia entre ellas?" chips (+ Otro), "Añade tus presentaciones" value chips (+ Otra), then a group with "Mismo precio para todas" switch (off by default) and one row per presentation: name | price | units ("0 und") — units per presentation are the opening stock; when a presentation has units > 0, a second line "Te costó cada una $" slides in under it (≈280ms, no divider) and is required (sent as `variants[].cost`; 0 units → no cost asked); *Combo* → "Qué trae" tray + search + POS-style rows, pinned "Precio del combo" (24px) with the live note. "Siguiente" enabled only when name + price(s) are valid and every opening unit has a cost (numbers are sacred: units without cost lower the average cost and inflate Ganaste). 3) Así lo verán (unchanged).

**Editar (same content, new form style):** photo grid like Nuevo producto (up to 3, "Principal" badge, same menu); one group with Nombre + Referencia (opcional); Categoría chips; *Producto* → group "Lo vendes a $X" + read-only "Costo promedio $Y" (gray); *Presentaciones* → capsule per presentation (name input, price input with $ inside, eye to hide from store) + "+ Agregar presentación" + read-only Costo promedio; *Combo* → capsules with steppers, "+ Agregar producto", group "Precio del combo" with the savings note inside; Descripción textarea in a group. "Guardar cambios" pinned at the bottom (disabled until something changes). Esconder pill stays top-right.

## 12. Pendientes antes del lanzamiento

a) ~~**Galería de fotos en la tienda**~~ — hecho en Fase 4: la ficha del producto en la tienda muestra hasta 3 fotos con puntos.

b) **Cifras de más de 30 px fuera de Inicio** (regla: 44–46 px solo en Inicio; en lo demás máximo 28–30 px y números tabulares). Se corrigen cuando se rediseñe cada módulo:
- Inventario: Plata en mercancía 46 px; detalle del producto 44 px.
- Reportes: Ganaste 44 px (52 px en PC).
- Nueva venta / POS: totales 46–52 px, campo de valor 48 px, logro 46 px.
- Turnos: 44 px.
- Código de equipo: 44 px.
- Registrar movimiento: campo de valor 40 px.
- Proveedores (lista y detalle): 38 px.
- Te deben: 38 px.
- Detalle de cliente, Compras, Conteo y Caja: 34 px.
- Detalle de movimiento: 32 px.

c) **Miniaturas de las fotos viejas (correrlo con Félix):** las fotos subidas antes de la Fase 1.6 no tienen miniatura y la tienda las achica con Next (más lento en 4G). El plan, el script, el SQL y su reversa están en `fase-final/miniaturas/` (PLAN.md). No se ha corrido: Félix lo corre, con Claude acompañando.

d) **Código viejo sin uso:** `components/products/ProductDetailView.tsx` ya no lo usa nadie (las rutas viejas `/products/[id]`, `/products/new/*`, `/products/combo/*` y `/products/variant-group/*` ahora redirigen al Catálogo nuevo). Borrarlo en una limpieza aparte.

e) **Barra lateral de PC translúcida:** deja ver lo que se mueve detrás (p. ej. el Catálogo cuando entra Mi tienda). En Mi tienda se tapa con `.tapa`; la solución de fondo es darle a la barra un fondo sólido en `app/(app)/layout.tsx` (archivo protegido, pide permiso).

f) **Historial viejo del repo:** commits anteriores a 62cca4d todavía guardan capturas con datos reales. Purgarlas exige reescribir el historial (force-push). Decisión de Félix.

g) **Lint fuera del módulo:** `npx eslint .` marca 42 errores, todos en archivos que el Catálogo no toca (TOUL AI, ai-insights, useData, caja, etc.) y que ya estaban en main. El módulo Catálogo/tienda pasa limpio.

h) **`toul_public_catalog`:** queda viva como camino de reversa del link de la tienda (`/t/[slug]` en main la usaba). Cuando el Catálogo nuevo lleve un tiempo estable en producción, se puede retirar con un SQL que corra Félix.

i) **"Vendiste por tu tienda" (Mi tienda):** suma las ventas creadas desde un pedido en los últimos 7 días (hora de Colombia, incluye hoy). Una venta anulada sale sola (anular borra la venta). Una devolución parcial no la descuenta: si Félix quiere que la reste, es un cambio aparte.
