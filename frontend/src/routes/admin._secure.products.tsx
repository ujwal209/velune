import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Eye, EyeOff, FileSpreadsheet, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { AdminPagination, useAdminPage } from '../admin/pagination'
import { adminAction, adminCategories, adminProducts } from '../api/admin'
import type { AdminProduct } from '../api/admin'
import { Dropdown } from '../shop/dropdown'
import { formatMoney } from '../shop/state'

const statusOptions = ['All statuses', 'Published', 'Draft'].map((value) => ({ value, label: value }))

export const Route = createFileRoute('/admin/_secure/products')({
  loader: async () => {
    const [products, categories] = await Promise.all([adminProducts(), adminCategories()])
    return { products, categories }
  },
  head: () => ({ meta: [{ title: 'Products — Velune Admin' }] }),
  component: ProductList,
})

function ProductList() {
  const { products, categories } = Route.useLoaderData()
  const categoryOptions = [{ value: '', label: 'All categories' }, ...categories.map(({ name }) => ({ value: name, label: name }))]
  const router = useRouter()
  const [publishing, setPublishing] = useState<string>()
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('All statuses')
  const filtered = products.filter((product) =>
    [product.name, product.slug].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())) &&
    (!category || product.category === category) &&
    (status === 'All statuses' || product.active === (status === 'Published')),
  )

  const pagination = useAdminPage(filtered)

  async function changePublication(product: AdminProduct) {
    if (publishing) return
    setPublishing(product.slug)
    setFeedback(undefined)
    try {
      const result = await adminAction({ data: { type: 'product-publication', slug: product.slug, active: !product.active, expected: product.active } })
      if (!result.ok) { setFeedback({ text: result.message, error: true }); return }
      await router.invalidate()
      setFeedback({ text: product.name + (product.active ? ' was unpublished.' : ' was published.') })
    } catch {
      setFeedback({ text: 'Could not update the listing. Try again.', error: true })
    } finally { setPublishing(undefined) }
  }

  return <>
    <div className="admin-page-heading"><div><h1>Products</h1><p className="muted">{products.length} listings</p></div>
      <div className="admin-actions"><Link to="/admin/products/import" className="button secondary"><FileSpreadsheet size={18} /> Import Excel</Link><Link to="/admin/products/new" className="button primary"><Plus size={18} /> Add product</Link></div>
    </div>
    <div className="admin-toolbar">
      <label className="query-input"><Search size={18} aria-hidden="true" /><span className="sr-only">Find a product</span><input type="search" placeholder="Find a product" value={query} onChange={(event) => { setQuery(event.target.value); pagination.setPage(1) }} /></label>
      <Dropdown compact label="Category" options={categoryOptions} value={category} onChange={(value) => { setCategory(value); pagination.setPage(1) }} />
      <Dropdown compact label="Status" options={statusOptions} value={status} onChange={(value) => { setStatus(value); pagination.setPage(1) }} />
    </div>
    {feedback && <p className={feedback.error ? "error" : "account-notice"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead><tr><th scope="col">Product</th><th scope="col">Status</th><th scope="col">Homepage</th><th scope="col">Price</th><th scope="col">Stock</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{pagination.rows.map((product) => (
          <tr key={product.slug}>
            <th scope="row"><div className="admin-item"><img src={product.image} alt="" width={43} height={50} loading="lazy" /><div>{product.name}<small>{product.category}</small></div></div></th>
            <td><span className={`admin-status ${product.active ? 'good' : ''}`}>{product.active ? 'Published' : 'Draft'}</span></td>
            <td>{product.active && product.show_on_home !== false ? 'Eligible' : 'Hidden'}</td>
            <td>{formatMoney(product.price * 100, 'INR')}</td>
            <td>{product.variants.reduce((sum, variant) => sum + variant.stock, 0)}</td>
            <td><div className="admin-actions product-row-actions">
              <Link to="/admin/products/$slug" params={{ slug: product.slug }} className="admin-back" aria-label={`Edit ${product.name}`}>Edit</Link>
              <button type="button" className="button secondary" disabled={!!publishing} aria-label={(product.active ? 'Unpublish ' : 'Publish ') + product.name} onClick={() => void changePublication(product)}>
                {product.active ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                {publishing === product.slug ? 'Saving…' : product.active ? 'Unpublish' : 'Publish'}
              </button>
            </div></td>
          </tr>
        ))}</tbody>
      </table>
      {!filtered.length && <p className="admin-empty">No products match your filters.</p>}
    </div>
    <AdminPagination page={pagination.page} hasMore={pagination.hasMore} onPage={pagination.setPage} />
  </>
}
