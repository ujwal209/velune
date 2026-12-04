import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { ChevronDown, ChevronLeft, ChevronRight, ListFilter, Search, SlidersHorizontal, X } from 'lucide-react'
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { ProductCard } from '../shop/components'
import { Dropdown } from '../shop/dropdown'
import { catalogScore, catalogSorts, isInStock, isOnSale, searchTerms, sortCatalog } from '../shop/catalog'
import { formatMoney, marketAmount, useShop } from '../shop/state'

const searchSorts = [{ value: 'relevance', label: 'Relevance' }, ...catalogSorts] as const
type SearchState = {
  q?: string
  categories?: string[]
  colors?: string[]
  options?: string[]
  page?: number
  min?: number
  max?: number
  currency?: string
  available?: true
  sale?: true
  sort?: (typeof searchSorts)[number]['value']
}

function parsePrice(value: string | number | undefined) {
  if (value === undefined || !/^\d{1,7}(?:\.\d{1,2})?$/.test(String(value))) return undefined
  return Math.round(Number(value) * 100)
}

const pageSize = 12

function facetValues(value: unknown) {
  const selected = Array.isArray(value) ? value : [value]
  const matched = [...new Set(selected.filter((item): item is string => typeof item === 'string' && !!item.trim()).map((item) => item.trim().slice(0, 120)))].slice(0, 50)
  return matched.length ? matched : undefined
}

function validateSearch(search: Record<string, unknown>): SearchState {
  const min = typeof search.min === 'number' ? parsePrice(search.min) : undefined
  const max = typeof search.max === 'number' ? parsePrice(search.max) : undefined
  const validRange = min === undefined || max === undefined || min <= max
  const rawQuery = search.q
  const query = typeof rawQuery === 'string' || typeof rawQuery === 'number' || typeof rawQuery === 'boolean' ? String(rawQuery) : ''
  return {
    q: query.trim().slice(0, 100) || undefined,
    categories: facetValues(search.categories),
    colors: facetValues(search.colors),
    options: facetValues(search.options),
    page: typeof search.page === 'number' && Number.isSafeInteger(search.page) && search.page > 1 ? search.page : undefined,
    min: validRange && min !== undefined ? min / 100 : undefined,
    max: validRange && max !== undefined ? max / 100 : undefined,
    currency: typeof search.currency === 'string' && /^[A-Z]{3}$/.test(search.currency) ? search.currency : undefined,
    available: search.available === true ? true : undefined,
    sale: search.sale === true ? true : undefined,
    sort: searchSorts.find(({ value }) => value === search.sort)?.value,
  }
}

export const Route = createFileRoute('/search')({
  validateSearch,
  head: () => ({ meta: [{ title: 'Search products — Velune' }, { name: 'robots', content: 'noindex, follow' }] }),
  component: SearchPage,
})

function SearchPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/search' })
  const { products, categories, market } = useShop()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const text = searchTerms(search.q ?? '')
  const selected = search.categories ?? []
  const colors = search.colors ?? []
  const options = search.options ?? []
  const priceCurrency = search.currency ?? market.currency
  const min = priceCurrency === market.currency ? parsePrice(search.min) : undefined
  const max = priceCurrency === market.currency ? parsePrice(search.max) : undefined
  const matches = products.flatMap((product) => {
    const score = catalogScore(product, text)
    if (score < 0) return []
    const price = marketAmount(product.price, market)
    if ((min !== undefined && price < min) || (max !== undefined && price > max)) return []
    if (search.available && !(options.length ? product.variants.some((variant) => variant.stock > 0 && options.includes(variant.name)) : isInStock(product))) return []
    if (search.sale && !isOnSale(product)) return []
    return [{ product, score }]
  })
  const byCategory = matches.filter(({ product }) => !selected.length || selected.includes(product.category))
  const categoryCounts = new Map(categories.map((category) => [category, matches.filter(({ product }) => product.category === category).length]))
  const colorCounts = new Map<string, number>()
  const optionCounts = new Map<string, number>()
  for (const { product } of byCategory) {
    if (product.color) colorCounts.set(product.color, (colorCounts.get(product.color) ?? 0) + 1)
    for (const variant of product.variants) {
      if (!search.available || variant.stock > 0) optionCounts.set(variant.name, (optionCounts.get(variant.name) ?? 0) + 1)
    }
  }
  const filtered = byCategory.filter(({ product }) => (!colors.length || colors.includes(product.color)) &&
    (!options.length || product.variants.some((variant) => options.includes(variant.name) && (!search.available || variant.stock > 0))))
  const sort = search.sort ?? (text.terms.length ? 'relevance' : 'featured')
  if (sort === 'relevance') filtered.sort((a, b) => b.score - a.score)
  const results = sortCatalog(filtered.map(({ product }) => product), sort)
  const totalPages = Math.max(1, Math.ceil(results.length / pageSize))
  const page = Math.min(search.page ?? 1, totalPages)
  const start = (page - 1) * pageSize
  const visible = results.slice(start, start + pageSize)
  const pageNumbers = [...new Set([1, page - 1, page, page + 1, totalPages])].filter((number) => number >= 1 && number <= totalPages).sort((a, b) => a - b)
  const hasPrice = search.min !== undefined || search.max !== undefined
  const filterCount = selected.length + colors.length + options.length + Number(hasPrice) + Number(!!search.available) + Number(!!search.sale)
  const hasFilters = filterCount > 0
  const priceLabel = min !== undefined && max !== undefined
    ? `${formatMoney(min, market.currency)} – ${formatMoney(max, market.currency)}`
    : min !== undefined ? `From ${formatMoney(min, market.currency)}`
    : max !== undefined ? `Up to ${formatMoney(max, market.currency)}` : 'Price range in ' + priceCurrency

  function update(patch: Partial<SearchState>) {
    void navigate({ to: '/search', search: { ...search, page: undefined, ...patch }, resetScroll: false })
  }

  function toggleFacet(field: 'categories' | 'colors' | 'options', value: string) {
    const current = search[field] ?? []
    const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    update({ [field]: next.length ? next : undefined })
  }

  function pageSearch(next: number) {
    return { ...search, page: next === 1 ? undefined : next }
  }

  function clearFilters() {
    update({ categories: undefined, colors: undefined, options: undefined, min: undefined, max: undefined, currency: undefined, available: undefined, sale: undefined })
  }

  return (
    <main id="main-content" className="frame search-page">
      <header className="search-heading">
        <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><span>Search</span></nav>
      </header>
      <div className="search-layout">
        <aside className="search-filters" data-expanded={filtersOpen} aria-label="Product filters">
          <div className="search-filter-heading"><span><SlidersHorizontal size={17} aria-hidden="true" /> Filters {hasFilters && <small>{filterCount} active</small>}</span></div>
          <button className="search-filter-toggle" type="button" aria-expanded={filtersOpen} aria-controls="product-filter-fields" onClick={() => setFiltersOpen(!filtersOpen)}>
            <SlidersHorizontal size={17} aria-hidden="true" /> Filters {hasFilters && <small>{filterCount} active</small>} <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div className="search-filter-body" id="product-filter-fields">
            <fieldset>
              <legend>Category</legend>
              {categories.map((category) => (
                <label key={category} className="search-checkbox">
                  <input type="checkbox" checked={selected.includes(category)} onChange={() => toggleFacet('categories', category)} />
                  <span>{category}</span><small>{categoryCounts.get(category)}</small>
                </label>
              ))}
            </fieldset>
            <PriceFilter key={`${market.currency}:${min}:${max}`} currency={market.currency} min={min} max={max}
              onApply={(lower, upper) => update({ min: lower, max: upper, currency: lower !== undefined || upper !== undefined ? market.currency : undefined })} />
            <fieldset>
              <legend>Availability and offers</legend>
              <label className="search-checkbox"><input type="checkbox" checked={!!search.available} onChange={(event) => update({ available: event.target.checked || undefined })} /><span>In stock only</span></label>
              <label className="search-checkbox"><input type="checkbox" checked={!!search.sale} onChange={(event) => update({ sale: event.target.checked || undefined })} /><span>On sale</span></label>
            </fieldset>
            <Facet label="Color" counts={colorCounts} selected={colors} onToggle={(value) => toggleFacet('colors', value)} />
            <Facet label="Size or option" counts={optionCounts} selected={options} onToggle={(value) => toggleFacet('options', value)} />
            {hasFilters && <button className="text-button clear-search" onClick={clearFilters}>Clear all filters</button>}
          </div>
        </aside>
        <section className="search-results" aria-labelledby="results-title">
          <div className="search-results-toolbar">
            <div aria-live="polite">
              <h1 id="results-title">{search.q ? `Results for “${search.q}”` : 'All products'}</h1>
              <p className="muted">{results.length > pageSize ? `Showing ${start + 1}–${start + visible.length} of ${results.length} products` : `${results.length} ${results.length === 1 ? 'product' : 'products'}`}</p>
            </div>
            <Dropdown compact label="Sort results" leading={<ListFilter size={17} aria-hidden="true" />} options={searchSorts} value={sort} onChange={(value) => update({ sort: value })} />
          </div>
          {hasFilters && <div className="search-chips" aria-label="Active filters">
            {selected.map((category) => <FilterChip key={category} label={category} onRemove={() => toggleFacet('categories', category)} />)}
            {colors.map((color) => <FilterChip key={color} label={color} onRemove={() => toggleFacet('colors', color)} />)}
            {options.map((option) => <FilterChip key={option} label={option} onRemove={() => toggleFacet('options', option)} />)}
            {hasPrice && <FilterChip label={priceLabel} onRemove={() => update({ min: undefined, max: undefined, currency: undefined })} />}
            {search.available && <FilterChip label="In stock only" onRemove={() => update({ available: undefined })} />}
            {search.sale && <FilterChip label="On sale" onRemove={() => update({ sale: undefined })} />}
          </div>}
          {hasPrice && priceCurrency !== market.currency && <p className="search-price-note">This price range uses {priceCurrency}. Apply a new range to filter in {market.currency}.</p>}
          {results.length ? <div className="product-grid search-grid">{visible.map((product) => <ProductCard key={product.slug} product={product} />)}</div> : (
            <div className="search-empty">
              <Search size={27} aria-hidden="true" />
              <h3>{products.length ? 'No matching products' : 'Product search is unavailable'}</h3>
              <p>{products.length ? 'Try a different term or change your filters.' : 'Refresh the page to try loading the catalog again.'}</p>
              {products.length > 0 && (search.q || hasFilters) && <Link to="/search" search={{}} className="button secondary">Reset search</Link>}
              {products.length === 0 && <button className="button secondary" onClick={() => window.location.reload()}>Try again</button>}
            </div>
          )}
          {totalPages > 1 && <nav className="search-pagination" aria-label="Search pages">
            {page === 1 ? <button type="button" aria-label="Previous page" disabled><ChevronLeft size={18} /></button> :
              <Link to="/search" search={pageSearch(page - 1)} hash="results-title" aria-label="Previous page"><ChevronLeft size={18} /></Link>}
            {pageNumbers.map((number, index) => <span key={number}>
              {index > 0 && number - pageNumbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
              {number === page ? <span className="search-current-page" aria-current="page" aria-label={`Page ${number}`}>{number}</span> :
                <Link to="/search" search={pageSearch(number)} hash="results-title" aria-label={`Page ${number}`}>{number}</Link>}
            </span>)}
            {page === totalPages ? <button type="button" aria-label="Next page" disabled><ChevronRight size={18} /></button> :
              <Link to="/search" search={pageSearch(page + 1)} hash="results-title" aria-label="Next page"><ChevronRight size={18} /></Link>}
          </nav>}
        </section>
      </div>
    </main>
  )
}

function Facet({ label, counts, selected, onToggle }: { label: string; counts: Map<string, number>; selected: string[]; onToggle: (value: string) => void }) {
  const values = [...new Set([...counts.keys(), ...selected])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  if (!values.length) return null
  return <fieldset><legend>{label}</legend><div className="search-facet-values">{values.map((value) => <label key={value} className="search-checkbox">
    <input type="checkbox" checked={selected.includes(value)} onChange={() => onToggle(value)} /><span>{value}</span><small>{counts.get(value) ?? 0}</small>
  </label>)}</div></fieldset>
}

function PriceFilter({ currency, min, max, onApply }: {
  currency: string; min?: number; max?: number; onApply: (min?: number, max?: number) => void
}) {
  const [error, setError] = useState('')
  const errorId = useId()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const lower = String(data.get('min') ?? '').trim()
    const upper = String(data.get('max') ?? '').trim()
    const parsedMin = parsePrice(lower)
    const parsedMax = parsePrice(upper)
    if ((lower && parsedMin === undefined) || (upper && parsedMax === undefined)) {
      setError('Enter a price with up to two decimal places.')
      return
    }
    if (parsedMin !== undefined && parsedMax !== undefined && parsedMin > parsedMax) {
      setError('Minimum price must be lower than or equal to maximum price.')
      return
    }
    setError('')
    onApply(parsedMin === undefined ? undefined : parsedMin / 100, parsedMax === undefined ? undefined : parsedMax / 100)
  }

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend>Price ({currency})</legend>
        <div className="search-price-fields">
          <label className="field">Minimum<input name="min" inputMode="decimal" defaultValue={min === undefined ? '' : min / 100} maxLength={10} aria-describedby={error ? errorId : undefined} /></label>
          <label className="field">Maximum<input name="max" inputMode="decimal" defaultValue={max === undefined ? '' : max / 100} maxLength={10} aria-describedby={error ? errorId : undefined} /></label>
        </div>
        {error && <p id={errorId} className="error" role="alert">{error}</p>}
        <button className="button secondary">Apply price</button>
      </fieldset>
    </form>
  )
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return <button className="search-chip" onClick={onRemove} aria-label={`Remove ${label} filter`}>{label}<X size={14} aria-hidden="true" /></button>
}
