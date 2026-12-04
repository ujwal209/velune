import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { dateLabel, readListSearch } from '../admin/orders'
import { adminCustomers } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/customers')({
  validateSearch: readListSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => adminCustomers({ data: deps }),
  head: () => ({ meta: [{ title: 'Customers — Velune Admin' }] }),
  component: Customers,
})

function Customers() {
  const { customers, has_more } = Route.useLoaderData()
  const search = Route.useSearch()
  const page = search.page ?? 1
  const navigate = useNavigate({ from: '/admin/customers' })
  return <>
    <div className="admin-page-heading"><div><h1>Customers</h1><p className="muted">Verified customer accounts and recent orders.</p></div></div>
    <div className="admin-toolbar"><form key={search.q ?? ''} className="admin-search-form" onSubmit={(event) => {
      event.preventDefault()
      const q = String(new FormData(event.currentTarget).get('q') ?? '').trim()
      void navigate({ search: { q: q || undefined } })
    }}>
      <label className="query-input"><Search size={18} aria-hidden="true" /><span className="sr-only">Customer name or email</span><input name="q" type="search" placeholder="Customer name or email" maxLength={100} defaultValue={search.q} /></label>
      <button className="button secondary">Search</button>
    </form></div>
    <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th scope="col">Customer</th><th scope="col">Country</th><th scope="col">Verified</th></tr></thead>
      <tbody>{customers.map((customer) => <tr key={customer.email}>
        <th scope="row"><Link to="/admin/customers/detail" search={{ email: customer.email }} className="admin-table-link">{customer.name}</Link><small className="admin-cell-note">{customer.email}</small></th>
        <td>{customer.country ?? '—'}</td><td>{dateLabel(customer.verified_at)}</td>
      </tr>)}</tbody>
    </table>{!customers.length && <p className="admin-empty">No matching customers.</p>}</div>
    {(page > 1 || has_more) && <nav className="admin-pagination" aria-label="Customer pages">
      {page > 1 && <Link className="button secondary" to="/admin/customers" search={{ ...search, page: page - 1 }}>Previous</Link>}
      <span>Page {page}</span>
      {has_more && <Link className="button secondary" to="/admin/customers" search={{ ...search, page: page + 1 }}>Next</Link>}
    </nav>}
  </>
}
