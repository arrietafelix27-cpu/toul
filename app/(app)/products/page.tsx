'use client'

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import dynamic from 'next/dynamic'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, Search, Package, Share, Tag, ArrowUpDown } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { formatCOP } from '@/lib/utils'
import { useToulData, useStore } from '@/lib/hooks/useData'
import { SinInternet } from '@/components/ui/SinInternet'
import { staggerContainer, fadeUp } from '@/lib/motion'
import type { Product } from '@/lib/types'
import { CatalogCard, CATALOG_CARD_CSS, type CatalogCardData } from '@/components/products/CatalogCard'
import { PANEL_CSS } from '@/components/dashboard/panelStyles'
import { buildSignalContext, computeProductSignal, getSignalStyle, type SignalContext } from '@/lib/products/signals'
import { estadoDelProducto, type EstadoStock } from '@/lib/inventory/calculos'
import { CatalogoCelular } from '@/components/catalogo/CatalogoCelular'
import cat from '@/components/catalogo/catalogo.module.css'

const ShareCatalogSheet = dynamic(() => import('@/components/products/ShareCatalogSheet').then(m => m.ShareCatalogSheet), { ssr: false })
const CategoriesModal = dynamic(() => import('@/components/products/CategoriesModal').then(m => m.CategoriesModal), { ssr: false })

/* ── Tipos y datos ──────────────────────────────────────── */

type TypeFilter = 'todos' | 'simples' | 'variantes' | 'combos'
type SortOrder = 'az' | 'za' | 'mas_vendidos' | 'mas_caros'

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
    { value: 'todos', label: 'Todo' },
    { value: 'simples', label: 'Productos' },
    { value: 'variantes', label: 'Con presentaciones' },
    { value: 'combos', label: 'Combos' },
]

const SORT_CYCLE: SortOrder[] = ['az', 'za', 'mas_vendidos', 'mas_caros']
const SORT_LABELS: Record<SortOrder, string> = {
    az: 'A → Z',
    za: 'Z → A',
    mas_vendidos: 'Más vendidos',
    mas_caros: 'Más caros',
}

type ComboRow = { id: string; name: string; sale_price: number; image_url: string | null }
type VariantRow = { id: string; product_id: string; name: string; sale_price: number }

const supabase = createClient()

// Cada consulta avisa su error: sin internet no es "no tienes combos" ni
// "nunca se ha vendido", y la pantalla muestra el aviso en vez de eso

async function fetchCombos(storeId: string) {
    const { data, error } = await supabase.from('combos').select('id, name, sale_price, image_url')
        .eq('store_id', storeId).eq('is_active', true).order('name')
    if (error) throw error
    return (data || []) as ComboRow[]
}

async function fetchVariants(storeId: string) {
    const { data, error } = await supabase.from('product_variants').select('id, product_id, name, sale_price')
        .eq('store_id', storeId).eq('is_active', true)
    if (error) throw error
    return (data || []) as VariantRow[]
}

/** Agotado o por acabarse de cada producto, con la misma regla de Inventario:
 *  "Sin stock" si se agotaron todas sus presentaciones, "Pocas unidades" si
 *  alguna está en su mínimo o agotada */
async function fetchEstados(): Promise<Record<string, EstadoStock>> {
    const { data, error } = await supabase.rpc('toul_estado_stock')
    if (error) throw error
    const porProducto = new Map<string, EstadoStock[]>()
    for (const fila of (data ?? []) as { product_id: string; estado: EstadoStock }[]) {
        const lista = porProducto.get(fila.product_id) ?? []
        lista.push(fila.estado)
        porProducto.set(fila.product_id, lista)
    }
    const estados: Record<string, EstadoStock> = {}
    for (const [productId, lista] of porProducto) {
        const estado = estadoDelProducto(lista)
        if (estado) estados[productId] = estado
    }
    return estados
}

async function fetchSaleItems(storeId: string) {
    const { data, error } = await supabase.from('sale_items')
        .select('product_id, quantity, sales!inner(created_at)').eq('store_id', storeId)
    if (error) throw error
    // Supabase tipa la relación como arreglo aunque venga un solo registro
    return (data || []).map(item => {
        const sale = item.sales as unknown as { created_at?: string } | { created_at?: string }[] | null
        const createdAt = Array.isArray(sale) ? sale[0]?.created_at : sale?.created_at
        return {
            product_id: item.product_id as string,
            quantity: item.quantity as number,
            created_at: createdAt || new Date().toISOString(),
        }
    })
}

/* ── Pantalla ───────────────────────────────────────────── */

/* ── Página ─────────────────────────────────────────────────
   En celular, el Catálogo nuevo; en PC, el de hoy hasta la Fase 2.
   Cuál se ve lo decide el CSS desde el primer cuadro (sin parpadeo).
   Cada vista pide sus datos solo si es la que está en pantalla, así
   nada se carga dos veces. */

const PC = '(min-width: 768px)'
function suscribirPantalla(avisar: () => void) {
    const mq = window.matchMedia(PC)
    mq.addEventListener('change', avisar)
    return () => mq.removeEventListener('change', avisar)
}
/** null mientras no se sabe (en el servidor): entonces no se pide nada */
function usePantallaPC(): boolean | null {
    return useSyncExternalStore(suscribirPantalla, () => window.matchMedia(PC).matches, () => null)
}

export default function ProductsPage() {
    const { data: store } = useStore()
    const esPC = usePantallaPC()
    return (
        <>
            <div className={cat.soloCelular}>
                <CatalogoCelular storeId={store?.id ?? null} activo={esPC === false} />
            </div>
            <div className={cat.soloPC}>
                <CatalogoPC activo={esPC === true} />
            </div>
        </>
    )
}

function CatalogoPC({ activo }: { activo: boolean }) {
    const { data: store, error: storeError, isLoading: storeLoading, mutate: recargarTienda } = useStore()
    const storeId = activo ? store?.id || null : null

    const { data: products, error: productsError, isLoading: productsLoading, mutate: recargarProductos } = useToulData<Product>(
        'products', storeId,
        { select: '*, category:product_categories(id, name)', eq: { is_active: true }, order: { column: 'name' } },
    )
    const { data: combos, error: combosError, mutate: recargarCombos } = useSWR(storeId ? ['combos-catalog', storeId] : null, ([, id]) => fetchCombos(id as string), { revalidateOnFocus: false, dedupingInterval: 60_000 })
    const { data: variantRows, error: variantsError, mutate: recargarVariantes } = useSWR(storeId ? ['variants-catalog', storeId] : null, ([, id]) => fetchVariants(id as string), { revalidateOnFocus: false, dedupingInterval: 60_000 })
    const { data: saleItems, error: saleItemsError, mutate: recargarVentas } = useSWR(storeId ? ['sale-items-signals', storeId] : null, ([, id]) => fetchSaleItems(id as string), { revalidateOnFocus: false, dedupingInterval: 60_000 })
    const { data: estados, error: estadosError, mutate: recargarEstados } = useSWR(storeId ? ['estado-stock', storeId] : null, fetchEstados, { revalidateOnFocus: false, dedupingInterval: 60_000 })

    const reintentar = useCallback(() => {
        recargarTienda(); recargarProductos(); recargarCombos(); recargarVariantes(); recargarVentas(); recargarEstados()
    }, [recargarTienda, recargarProductos, recargarCombos, recargarVariantes, recargarVentas, recargarEstados])
    // Sin internet: ni "Tu catálogo está vacío" ni avisos de stock o ventas inventados
    const sinDatos = (!!storeError && !store) || (!!productsError && !products) || (!!combosError && !combos)
        || (!!variantsError && !variantRows) || (!!saleItemsError && !saleItems) || (!!estadosError && !estados)

    const [search, setSearch] = useState('')
    const [typeFilter, setTypeFilter] = useState<TypeFilter>('todos')
    const [sortOrder, setSortOrder] = useState<SortOrder>('az')
    const [showShare, setShowShare] = useState(false)
    const [showCategories, setShowCategories] = useState(false)

    const variantsByProduct = useMemo(() => {
        const map: Record<string, VariantRow[]> = {}
        for (const variant of variantRows || []) {
            (map[variant.product_id] ??= []).push(variant)
        }
        return map
    }, [variantRows])

    const unitsByProduct = useMemo(() => {
        const map: Record<string, number> = {}
        for (const item of saleItems || []) map[item.product_id] = (map[item.product_id] || 0) + item.quantity
        return map
    }, [saleItems])

    const signalContext = useMemo<SignalContext | null>(
        () => (products ? buildSignalContext(products, saleItems || [], estados) : null),
        [products, saleItems, estados],
    )

    /** Todo el catálogo convertido a la misma forma de tarjeta. */
    const items = useMemo<CatalogCardData[]>(() => {
        const query = search.trim().toLowerCase()
        const matches = (name: string, reference?: string | null) =>
            !query || name.toLowerCase().includes(query) || (reference ?? '').toLowerCase().includes(query)

        const cards: (CatalogCardData & { sortName: string; sortPrice: number; sortUnits: number })[] = []

        for (const product of products || []) {
            if (!matches(product.name, product.reference)) continue
            const variants = variantsByProduct[product.id] || []
            const hasVariants = variants.length > 0
            if (typeFilter === 'combos') continue
            if (typeFilter === 'simples' && hasVariants) continue
            if (typeFilter === 'variantes' && !hasVariants) continue

            const prices = hasVariants ? variants.map(v => Number(v.sale_price)) : [Number(product.sale_price)]
            const min = Math.min(...prices)
            const max = Math.max(...prices)
            const signal = signalContext ? computeProductSignal(product, signalContext) : null
            const signalStyle = signal ? getSignalStyle(signal.color) : null

            cards.push({
                id: product.id,
                kind: hasVariants ? 'presentaciones' : 'simple',
                name: product.name,
                priceLabel: min === max ? formatCOP(min) : `Desde ${formatCOP(min)}`,
                image: product.images?.[0] || product.image_url || null,
                stock: Number(product.stock) || 0,
                estado: estados?.[product.id] ?? null,
                presentations: variants.length,
                badge: signal && signalStyle && !/stock/i.test(signal.label)
                    ? { label: signal.label, bg: signalStyle.bg, text: signalStyle.text }
                    : null,
                href: `/products/${product.id}`,
                sortName: product.name,
                sortPrice: max,
                sortUnits: unitsByProduct[product.id] || 0,
            })
        }

        if (typeFilter === 'todos' || typeFilter === 'combos') {
            for (const combo of combos || []) {
                if (!matches(combo.name)) continue
                cards.push({
                    id: combo.id,
                    kind: 'combo',
                    name: combo.name,
                    priceLabel: formatCOP(Number(combo.sale_price)),
                    image: combo.image_url,
                    stock: null,
                    href: `/products/combo/${combo.id}`,
                    sortName: combo.name,
                    sortPrice: Number(combo.sale_price),
                    sortUnits: 0,
                })
            }
        }

        const sorted = [...cards].sort((a, b) => {
            switch (sortOrder) {
                case 'za': return b.sortName.localeCompare(a.sortName)
                case 'mas_caros': return b.sortPrice - a.sortPrice
                case 'mas_vendidos': return b.sortUnits - a.sortUnits
                default: return a.sortName.localeCompare(b.sortName)
            }
        })

        return sorted.map(({ sortName, sortPrice, sortUnits, ...card }) => card)
    }, [products, combos, variantsByProduct, unitsByProduct, signalContext, estados, search, typeFilter, sortOrder])

    const isLoading = productsLoading || storeLoading

    const cycleSort = () => setSortOrder(prev => SORT_CYCLE[(SORT_CYCLE.indexOf(prev) + 1) % SORT_CYCLE.length])

    if (sinDatos) return <SinInternet onRetry={reintentar} que="tu catálogo" />

    return (
        <div className="px-4 md:px-8 pt-6 pb-24" style={{ position: 'relative' }}>
            <div className="toul-ambient" />

            <style>{PANEL_CSS + CATALOG_CARD_CSS + MODULE_CSS}</style>

            {/* ── Encabezado ── */}
            <motion.div variants={fadeUp} initial="hidden" animate="visible"
                className="flex items-center justify-between gap-3 mb-4" style={{ position: 'relative' }}>
                <div>
                    <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.035em', color: 'var(--toul-text)', margin: 0 }}>Catálogo</h1>
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={() => setShowCategories(true)} aria-label="Categorías" className="cat-icono">
                        <Tag size={17} />
                    </button>
                    {/* Compartir el catálogo por link. Antes eran dos botones
                        —exportar a PDF y "catálogo por link", que mandaba a
                        Ajustes—. Uno toca compartir para mandarlo ya. */}
                    <button onClick={() => setShowShare(true)} aria-label="Compartir catálogo" className="cat-icono">
                        <Share size={17} />
                    </button>
                    <Link href="/products/new" className="flex"
                        style={{
                            alignItems: 'center', gap: 7, height: 42, padding: '0 15px', borderRadius: 12, flexShrink: 0,
                            background: 'var(--toul-accent)', color: '#000', fontSize: 14, fontWeight: 600,
                            textDecoration: 'none', boxShadow: '0 4px 20px var(--toul-accent-glow)',
                        }}>
                        <Plus size={16} strokeWidth={2.6} /> Nuevo
                    </Link>
                </div>
            </motion.div>

            {/* ── Buscar y ordenar ── */}
            <div className="flex gap-2 mb-3">
                <div className="relative flex-1">
                    <Search size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--toul-text-dim)' }} />
                    <input className="toul-input" placeholder="Buscar producto o referencia"
                        value={search} onChange={e => setSearch(e.target.value)} style={{ paddingLeft: 42 }} />
                </div>
                <button onClick={cycleSort} className="cat-filtro"
                    style={{ height: 48, borderRadius: 14, display: 'flex', alignItems: 'center', gap: 7 }}>
                    <ArrowUpDown size={15} /> <span className="hidden sm:inline">{SORT_LABELS[sortOrder]}</span>
                </button>
            </div>

            {/* ── Tipo ── */}
            <div className="cat-filtros mb-5">
                {TYPE_FILTERS.map(filter => {
                    const active = typeFilter === filter.value
                    return (
                        <button key={filter.value} className="cat-filtro" data-on={active}
                            onClick={() => setTypeFilter(filter.value)}>
                            {filter.label}
                        </button>
                    )
                })}
            </div>

            {/* ── Grilla ── */}
            {isLoading ? (
                <div className="cat-grid">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="skeleton" style={{ aspectRatio: '1 / 1.42', borderRadius: 20 }} />
                    ))}
                </div>
            ) : items.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '52px 22px' }}>
                    <Package size={32} strokeWidth={1.5} style={{ color: 'var(--toul-text-faint)', margin: '0 auto 12px' }} />
                    <p style={{ fontSize: 16, fontWeight: 600, color: 'var(--toul-text)', margin: 0 }}>
                        {search ? 'No hay resultados' : typeFilter !== 'todos' ? 'Nada en esta categoría' : 'Tu catálogo está vacío'}
                    </p>
                    <p style={{ fontSize: 14, color: 'var(--toul-text-muted)', margin: '4px 0 18px' }}>
                        {search ? 'Prueba con otro nombre o referencia.' : 'Agrega tu primer producto para empezar a vender.'}
                    </p>
                    {!search && typeFilter === 'todos' && (
                        <Link href="/products/new" style={{
                            display: 'inline-flex', alignItems: 'center', gap: 8, height: 46, padding: '0 20px', borderRadius: 14,
                            background: 'var(--toul-accent)', color: '#000', fontSize: 15, fontWeight: 600, textDecoration: 'none',
                        }}>
                            <Plus size={17} strokeWidth={2.6} /> Crear producto
                        </Link>
                    )}
                </div>
            ) : (
                <motion.div key={typeFilter + sortOrder} className="cat-grid">
                    {items.map((item, index) => (
                        <CatalogCard key={`${item.kind}-${item.id}`} item={item} index={index} />
                    ))}
                </motion.div>
            )}

            <ShareCatalogSheet open={showShare} onClose={() => setShowShare(false)} />
            <AnimatePresence>
                {showCategories && storeId && <CategoriesModal storeId={storeId} onClose={() => setShowCategories(false)} />}
            </AnimatePresence>
        </div>
    )
}

/* ══════════════════════════════════════════════════════════════
   El resto del módulo. La grilla se adapta sola al ancho —en el
   celular caben dos tarjetas cómodas, no tres apretadas— y los
   controles dejan de ser cajas para volverse píldoras.
   ══════════════════════════════════════════════════════════════ */
const MODULE_CSS = `
.cat-grid { display: grid; gap: 14px; align-items: start;
    grid-template-columns: repeat(auto-fill, minmax(clamp(154px, 21vw, 200px), 1fr)); }
@media (max-width: 420px) {
    .cat-grid { grid-template-columns: repeat(2, 1fr); gap: 10px; }
}

.cat-icono { width: 42px; height: 42px; border-radius: 13px; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center; cursor: pointer;
    background: var(--toul-surface); border: 1px solid var(--toul-border); color: var(--toul-text-muted);
    transition: background-color 160ms cubic-bezier(0.23,1,0.32,1),
                border-color 160ms cubic-bezier(0.23,1,0.32,1),
                color 160ms cubic-bezier(0.23,1,0.32,1),
                transform 140ms cubic-bezier(0.23,1,0.32,1); }
.cat-icono:active { transform: scale(0.95); }

.cat-filtro { height: 36px; padding: 0 14px; border-radius: 999px; cursor: pointer; flex-shrink: 0;
    font-family: inherit; font-size: 13px; font-weight: 500; white-space: nowrap;
    background: var(--toul-surface); border: 1px solid var(--toul-border); color: var(--toul-text-muted);
    transition: background-color 160ms cubic-bezier(0.23,1,0.32,1),
                border-color 160ms cubic-bezier(0.23,1,0.32,1),
                color 160ms cubic-bezier(0.23,1,0.32,1),
                transform 140ms cubic-bezier(0.23,1,0.32,1); }
.cat-filtro[data-on="true"] { background: var(--toul-surface-focused);
    border-color: var(--toul-border-focused); color: var(--toul-accent); font-weight: 600; }
.cat-filtro:active { transform: scale(0.97); }

.cat-filtros { display: flex; gap: 7px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
.cat-filtros::-webkit-scrollbar { display: none; }

@media (hover: hover) and (pointer: fine) {
    .cat-icono:hover { border-color: rgba(255,255,255,0.18); color: var(--toul-text); }
    .cat-filtro:hover { border-color: rgba(255,255,255,0.18); color: var(--toul-text); }
    .cat-filtro[data-on="true"]:hover { color: var(--toul-accent); }
}
@media (prefers-reduced-motion: reduce) {
    .cat-icono:active, .cat-filtro:active { transform: none; }
}
`

