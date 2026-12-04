import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { Boxes, Layers3, Minus, Plus, Search, TriangleAlert } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as motion from 'motion/react-m'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, adminProducts } from '../api/admin'
import type { AdminProduct, InventoryChange } from '../api/admin'
import { AdminPagination, useAdminPage } from '../admin/pagination'
import { DeleteRecord } from '../admin/record-actions'
import { ColorSwatch } from '../shop/color-swatch'
import { Dropdown } from '../shop/dropdown'

const stockLimit = 100000
const levels = [{ value: '', label: 'All stock levels' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }]
const variantKey = (slug: string, name: string) => JSON.stringify([slug, name])
const isValidStock = (stock: number) => Number.isInteger(stock) && stock >= 0 && stock <= stockLimit

export const Route = createFileRoute('/admin/_secure/inventory')({
  validateSearch: (search): { level?: 'low' | 'out' } => ({ level: search.level === 'low' || search.level === 'out' ? search.level : undefined }),
  loader: () => adminProducts(),
  head: () => ({ meta: [{ title: 'Inventory — Velune Admin' }] }),
  component: Inventory,
})

function Inventory() {
  const products = Route.useLoaderData()
  const { level } = Route.useSearch()
  const navigate = useNavigate({ from: '/admin/inventory' })
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [draft, setDraft] = useState<Record<string, { value: string; expected: number }>>({})
  const [adding, setAdding] = useState(false)
  const [productSlug, setProductSlug] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const term = query.trim().toLowerCase()
  const groups = new Map<string, AdminProduct[]>()
  for (const product of products) {
    const key = product.color_group ? JSON.stringify([product.category, product.color_group]) : JSON.stringify([product.slug])
    const group = groups.get(key)
    if (group) group.push(product)
    else groups.set(key, [product])
  }
  const filtered = Array.from(groups, ([key, members]) => {
    const shown = members.map((product) => ({
      product,
      variants: product.variants.filter((variant) =>
        [product.name, product.color, product.slug, variant.name].join(' ').toLowerCase().includes(term) &&
        (!category || product.category === category) &&
        (!level || (level === 'out' ? variant.stock === 0 : variant.stock > 0 && variant.stock <= 3))),
    })).filter((item) => item.variants.length)
    return { key, members, shown }
  }).filter(({ shown }) => shown.length)
  const pagination = useAdminPage(filtered, 10)
  const variants = products.flatMap((product) => product.variants.map((variant) => ({ product, variant })))
  const changes: InventoryChange[] = variants.flatMap(({ product, variant }) => {
    const entry = draft[variantKey(product.slug, variant.name)]
    return entry ? [{ slug: product.slug, option: variant.name, stock: entry.value.trim() ? Number(entry.value) : -1, expected: entry.expected }] : []
  })
  const invalid = changes.some(({ stock }) => !isValidStock(stock))

  function editStock(key: string, stock: number, input: string | number) {
    setDraft((items) => {
      const current = items[key]
      const typed = current?.value.trim() ? Number(current.value) : stock
      const stepFrom = isValidStock(typed) ? typed : stock
      const value = typeof input === 'number' ? String(Math.min(stockLimit, Math.max(0, stepFrom + input))) : input
      if (value.trim() && Number(value) === stock) {
        if (!current) return items
        const next = { ...items }
        delete next[key]
        return next
      }
      return { ...items, [key]: { value, expected: current?.expected ?? stock } }
    })
  }

  async function run(data: Parameters<typeof adminAction>[0]['data'], message: string) {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await adminAction({ data })
      if (!result.ok) { setError(result.message); return result.message }
      await router.invalidate()
      setNotice(message)
    } catch {
      setError('Could not update inventory. Try again.')
      return 'Could not update inventory. Try again.'
    } finally { setBusy(false) }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!productSlug || busy) return
    const data = new FormData(event.currentTarget)
    if (!await run({ type: 'inventory-add', slug: productSlug, name: String(data.get('name')).trim(), stock: Number(data.get('stock')) }, 'Variant added.')) {
      setAdding(false); setProductSlug('')
    }
  }

  return <>
    <div className="admin-page-heading"><div><h1>Inventory</h1><p className="muted">Manage stock by product, colour, and size.</p></div>
      <button type="button" className="button primary" onClick={() => setAdding(!adding)}><Plus size={18} /> Add variant</button>
    </div>
    <div className="inventory-metrics"><div><Boxes size={18} /><strong>{groups.size}</strong><span>Product groups</span></div>
      <div><TriangleAlert size={18} /><strong>{variants.filter(({ variant }) => variant.stock > 0 && variant.stock <= 3).length}</strong><span>Low stock</span></div>
      <div><Boxes size={18} /><strong>{variants.filter(({ variant }) => !variant.stock).length}</strong><span>Out of stock</span></div></div>
    <AnimatePresence initial={false}>{adding && <motion.form className="admin-record admin-form-section admin-workspace-editor" onSubmit={add}
      initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
      <h2>Add inventory variant</h2>
      <Dropdown label="Product" value={productSlug} onChange={setProductSlug} options={[{ value: '', label: 'Choose product' }, ...products.map((product) => ({
        value: product.slug, label: product.name, detail: product.color_group ? product.color : undefined,
      }))]} />
      <div className="form-row"><label className="field">Variant name<input name="name" placeholder="e.g. Medium" maxLength={45} required /></label>
        <label className="field">Starting stock<input type="number" name="stock" defaultValue={0} min={0} max={stockLimit} step={1} required /></label></div>
      <div className="admin-actions"><button className="button primary" disabled={busy || !productSlug}>Create variant</button><button type="button" className="button secondary" onClick={() => setAdding(false)}>Cancel</button></div>
    </motion.form>}</AnimatePresence>
    <div className="admin-toolbar">
      <label className="query-input"><Search size={18} aria-hidden="true" /><span className="sr-only">Find a product or variant</span><input type="search" placeholder="Find a product, colour or variant" value={query} onChange={(event) => { setQuery(event.target.value); pagination.setPage(1) }} /></label>
      <Dropdown compact label="Category" value={category} onChange={(value) => { setCategory(value); pagination.setPage(1) }} options={[{ value: '', label: 'All categories' }, ...[...new Set(products.map((item) => item.category))].map((name) => ({ value: name, label: name }))]} />
      <Dropdown compact label="Stock level" options={levels} value={level ?? ''} onChange={(value) => { pagination.setPage(1); void navigate({ search: { level: value === 'out' || value === 'low' ? value : undefined }, resetScroll: false }) }} />
    </div>
    {error && <p className="error" role="alert">{error} <button type="button" className="text-button admin-back" onClick={async () => { await router.invalidate(); setDraft({}); setError('') }}>Refresh inventory</button></p>}
    {notice && <p className="account-notice" role="status">{notice}</p>}
    {!!changes.length && <div className="inventory-save-bar"><strong>{changes.length} unsaved stock {changes.length === 1 ? 'change' : 'changes'}</strong>
      {invalid && <span className="error">Enter whole counts from 0 to {stockLimit.toLocaleString()}.</span>}
      {changes.length > 100 && <span className="error">Save up to 100 stock changes at a time.</span>}
      <button type="button" className="button secondary" disabled={busy} onClick={() => setDraft({})}>Discard</button>
      <button type="button" className="button primary" disabled={busy || invalid || changes.length > 100} onClick={async () => {
        if (!await run({ type: 'inventory-batch', changes }, 'Stock changes saved.')) setDraft({})
      }}>{busy ? 'Saving…' : 'Save stock changes'}</button></div>}
    <div className="inventory-groups">
      {pagination.rows.map(({ key, members, shown }) => {
        const parent = members[0]
        const count = members.reduce((sum, product) => sum + product.variants.length, 0)
        const visibleCount = shown.reduce((sum, item) => sum + item.variants.length, 0)
        const total = members.reduce((sum, product) => sum + product.variants.reduce((stock, variant) => stock + variant.stock, 0), 0)
        return <section className="inventory-group" key={key} aria-label={parent.name}>
          <header className="inventory-group-head">
            <img src={parent.image} alt="" width={56} height={62} loading="lazy" />
            <div><h2><Link to="/admin/products/$slug" params={{ slug: parent.slug }} className="admin-table-link">{parent.name}</Link></h2>
              <p className="muted">{parent.category}{members.length === 1 && parent.color ? ' · ' + parent.color : ''} · {count} {count === 1 ? 'variant' : 'variants'}{visibleCount < count ? ' · ' + visibleCount + ' shown' : ''}</p></div>
            <span className="inventory-group-total"><Layers3 size={16} aria-hidden="true" />{total} in stock</span>
          </header>
          <div className="inventory-group-table"><table className="admin-table">
            <thead><tr><th scope="col">Variant</th><th scope="col">Available</th><th scope="col">Adjust stock</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            {shown.map(({ product, variants: options }) => <tbody key={product.slug}>
              {members.length > 1 && <tr className="inventory-colour"><th scope="rowgroup" colSpan={4}>
                <div>{product.slug !== parent.slug && <img src={product.image} alt="" width={28} height={32} loading="lazy" />}
                  <ColorSwatch hex={product.color_hex} /><strong>{product.color}</strong>
                  {product.name !== parent.name && <small>{product.name}</small>}
                  <Link to="/admin/products/$slug" params={{ slug: product.slug }} className="admin-back" aria-label={`Edit ${product.name}`}>Edit</Link>
                </div>
              </th></tr>}
              {options.map((variant) => {
                const id = variantKey(product.slug, variant.name)
                const value = draft[id]?.value ?? String(variant.stock)
                const count = value.trim() ? Number(value) : -1
                const valid = isValidStock(count)
                const label = [product.name, ...(members.length > 1 ? [product.color] : []), variant.name].join(' ')
                return <tr key={id} data-dirty={!!draft[id]}>
                  <th scope="row">{variant.name}</th>
                  <td><span className={'admin-status' + (variant.stock > 3 ? ' good' : '')} data-stage={variant.stock === 0 ? 'cancelled' : variant.stock <= 3 ? 'processing' : undefined}>{variant.stock}</span></td>
                  <td><div className="inventory-quantity">
                    <button type="button" aria-label={'Decrease stock for ' + label} disabled={busy || (valid && count <= 0)} onClick={() => editStock(id, variant.stock, -1)}><Minus size={16} aria-hidden="true" /></button>
                    <input type="number" inputMode="numeric" aria-label={label + ' new stock'} aria-invalid={!valid} min={0} max={stockLimit} step={1} disabled={busy}
                      value={value} onChange={(event) => editStock(id, variant.stock, event.target.value)} />
                    <button type="button" aria-label={'Increase stock for ' + label} disabled={busy || (valid && count >= stockLimit)} onClick={() => editStock(id, variant.stock, 1)}><Plus size={16} aria-hidden="true" /></button>
                  </div></td>
                  <td>{variant.stock === 0 && product.variants.length > 1 && !draft[id] && <DeleteRecord title={`Remove ${label}?`}
                    description="Past orders keep their original product details."
                    onDelete={() => run({ type: 'inventory-delete', slug: product.slug, option: variant.name }, 'Variant removed.')} />}</td>
                </tr>
              })}
            </tbody>)}
          </table></div>
        </section>
      })}
      {!filtered.length && <p className="admin-record admin-empty">No variants match your filters.</p>}
    </div>
    <AdminPagination page={pagination.page} hasMore={pagination.hasMore} onPage={pagination.setPage} />
  </>
}
