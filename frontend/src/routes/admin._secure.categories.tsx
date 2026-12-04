import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as motion from 'motion/react-m'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, adminCategories } from '../api/admin'
import type { AdminCategory } from '../api/admin'
import { AdminPagination, useAdminPage } from '../admin/pagination'
import { CategoryIcon, categoryIconOptions } from '../shop/category-icon'
import { Dropdown } from '../shop/dropdown'
import { DeleteRecord } from '../admin/record-actions'

export const Route = createFileRoute('/admin/_secure/categories')({
  loader: () => adminCategories(),
  head: () => ({ meta: [{ title: 'Categories — Velune Admin' }] }),
  component: Categories,
})

function Categories() {
  const categories = Route.useLoaderData()
  const [editing, setEditing] = useState<number | 'new'>()
  const [query, setQuery] = useState('')
  const [removing, setRemoving] = useState<AdminCategory>()
  const filtered = categories.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
  const pagination = useAdminPage(filtered)
  const router = useRouter()

  async function remove(id: number, moveTo?: number) {
    const result = await adminAction({ data: { type: 'category-delete', id, moveTo } })
    if (!result.ok) return result.message
    if (editing === id) setEditing(undefined)
    setRemoving(undefined)
    await router.invalidate()
  }

  return <>
    <div className="admin-page-heading">
      <div><h1>Categories</h1><p className="muted">{categories.length} storefront categories</p></div>
      <button className="button primary" onClick={() => setEditing('new')}><Plus size={18} aria-hidden="true" /> Add category</button>
    </div>
    <AnimatePresence initial={false}>{editing !== undefined && <CategoryForm key={editing} category={categories.find((item) => item.id === editing)} close={() => setEditing(undefined)} />}</AnimatePresence>
    {removing && <MoveCategory key={removing.id} category={removing} categories={categories.filter((item) => item.id !== removing.id)} onRemove={(target) => remove(removing.id, target)} close={() => setRemoving(undefined)} />}
    <div className="admin-toolbar"><label className="query-input"><Search size={18} aria-hidden="true" /><span className="sr-only">Search categories</span><input type="search" placeholder="Search categories" value={query} onChange={(event) => { setQuery(event.target.value); pagination.setPage(1) }} /></label></div>
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead><tr><th scope="col">Category</th><th scope="col">Products</th><th scope="col">Actions</th></tr></thead>
        <tbody>{pagination.rows.map((item) => (
          <tr key={item.id}>
            <th scope="row"><span className="admin-category-name"><CategoryIcon category={item.name} icon={item.icon} /> {item.name}</span></th>
            <td>{item.products} {item.products === 1 ? 'product' : 'products'}</td>
            <td><div className="admin-actions">
              <button type="button" className="text-button admin-back" aria-label={`Edit ${item.name}`} onClick={() => setEditing(item.id)}>Edit</button>
              <Link to="/search" search={{ categories: [item.name] }} className="text-button admin-back">View in store</Link>
              {item.products > 0 ? <button className="text-button admin-back" type="button" onClick={() => setRemoving(item)}>Move and delete</button> : <DeleteRecord title={`Delete ${item.name}?`} description="The category will be removed from the storefront and the product editor." onDelete={() => remove(item.id)} />}
            </div></td>
          </tr>
        ))}</tbody>
      </table>
      {!filtered.length && <p className="admin-empty">{categories.length ? 'No categories match your search.' : 'Add a category to start creating products.'}</p>}
    </div>
    <AdminPagination page={pagination.page} hasMore={pagination.hasMore} onPage={pagination.setPage} />
  </>
}

function CategoryForm({ category, close }: { category?: AdminCategory; close: () => void }) {
  const router = useRouter()
  const [icon, setIcon] = useState(category?.icon ?? 'auto')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    setPending(true)
    setError('')
    try {
      const result = await adminAction({ data: { type: 'category-save', id: category?.id, name, icon } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      close()
    } catch {
      setError('Could not save the category. Try again.')
    } finally {
      setPending(false)
    }
  }

  return <motion.form initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="admin-record admin-form-section admin-category-form" onSubmit={save}>
    <h2>{category ? 'Edit category' : 'New category'}</h2>
    <label className="field">Category name<input autoFocus name="name" placeholder="e.g. Jewellery" defaultValue={category?.name} maxLength={120} required /></label>
    <Dropdown label="Category icon" value={icon} onChange={setIcon} options={categoryIconOptions} />
    {error && <p className="error" role="alert">{error}</p>}
    <div className="admin-actions">
      <button type="button" className="button secondary" onClick={close} disabled={pending}>Cancel</button>
      <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save category'}</button>
    </div>
  </motion.form>
}
function MoveCategory({ category, categories, onRemove, close }: {
  category: AdminCategory; categories: AdminCategory[]; onRemove: (id: number) => Promise<string | undefined>; close: () => void
}) {
  const [target, setTarget] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  return <motion.form initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="admin-record admin-form-section admin-category-form" onSubmit={async (event) => {
    event.preventDefault()
    if (!target || pending) return
    setPending(true); setError('')
    try { setError(await onRemove(Number(target)) ?? '') }
    catch { setError('Could not move products. Try again.') }
    finally { setPending(false) }
  }}>
    <h2>Move products and delete {category.name}</h2>
    <p className="muted">All {category.products} products will move to the replacement category before this category is deleted.</p>
    <Dropdown label="Replacement category" value={target} onChange={setTarget} options={[{ value: '', label: 'Choose category' }, ...categories.map((item) => ({ value: String(item.id), label: item.name }))]} />
    {error && <p className="error" role="alert">{error}</p>}
    <div className="admin-actions"><button type="button" className="button secondary" disabled={pending} onClick={close}>Cancel</button>
      <button className="button admin-danger" disabled={pending || !target}>Move products and delete</button></div>
  </motion.form>
}
