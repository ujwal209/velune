import { Link, createFileRoute } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { AdminPagination, useAdminPage } from '../admin/pagination'
import { adminPromotions } from '../api/admin'
import { formatMoney } from '../shop/state'

export const Route = createFileRoute('/admin/_secure/promotions')({
  loader: () => adminPromotions(),
  head: () => ({ meta: [{ title: 'Promotions — Velune Admin' }] }),
  component: Promotions,
})

function Promotions() {
  const promotions = Route.useLoaderData()
  const [query, setQuery] = useState('')
  const filtered = promotions.filter((promo) => promo.code.includes(query.trim().toUpperCase()))
  const pagination = useAdminPage(filtered)
  return <>
    <div className="admin-page-heading"><div><h1>Promotions</h1><p className="muted">{promotions.length} promo codes</p></div>
      <div className="admin-actions"><Link to="/admin/email" className="button secondary">Email a promotion</Link><Link to="/admin/promotions/new" className="button primary"><Plus size={18} /> Add promo code</Link></div>
    </div>
    <div className="admin-toolbar"><label className="query-input"><Search size={18} aria-hidden="true" /><span className="sr-only">Find a promo code</span><input type="search" placeholder="Find a promo code" value={query} onChange={(event) => { setQuery(event.target.value); pagination.setPage(1) }} /></label></div>
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead><tr><th scope="col">Code</th><th scope="col">Discount</th><th scope="col">Status</th><th scope="col">Redemptions</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{pagination.rows.map((promo) => (
          <tr key={promo.id}>
            <th scope="row"><code>{promo.code}</code></th>
            <td>{promo.kind === 'percent' ? promo.value + '%' : formatMoney(promo.value * 100, 'INR')}</td>
            <td><span className={`admin-status ${promo.status === 'Active' ? 'good' : ''}`}>{promo.status}</span></td>
            <td>{promo.used}{promo.max_uses === null ? '' : ` / ${promo.max_uses}`}</td>
            <td><Link to="/admin/promotions/$id" params={{ id: String(promo.id) }} className="admin-back" aria-label={`Edit ${promo.code}`}>Edit</Link></td>
          </tr>
        ))}</tbody>
      </table>
      {!filtered.length && <p className="admin-empty">No promo codes found.</p>}
    </div>
    <AdminPagination page={pagination.page} hasMore={pagination.hasMore} onPage={pagination.setPage} />
  </>
}
