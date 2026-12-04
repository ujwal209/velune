import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { dateLabel, OrdersTable, readListSearch } from '../admin/orders'
import { AdminPagination } from '../admin/pagination'
import { adminCustomer } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/customers_/detail')({
  validateSearch: (search): { email?: string; page?: number } => ({ email: typeof search.email === 'string' && search.email.length <= 254 ? search.email : undefined, page: readListSearch(search).page }),
  loaderDeps: ({ search }) => ({ email: search.email, page: search.page ?? 1 }),
  loader: ({ deps }) => {
    if (!deps.email) throw redirect({ to: '/admin/customers', search: {} })
    return adminCustomer({ data: { email: deps.email, page: deps.page } })
  },
  head: () => ({ meta: [{ title: 'Customer details — Velune Admin' }] }),
  component: Details,
})

function Details() {
  const customer = Route.useLoaderData()
  const { page = 1, email } = Route.useSearch()
  const navigate = useNavigate({ from: '/admin/customers/detail' })
  return <>
    <Link to="/admin/customers" search={{}} className="admin-back">Customers</Link>
    <div className="admin-page-heading"><h1>{customer.name}</h1></div>
    <section className="admin-record admin-form-section">
      <h2>Customer details</h2>
      <dl className="admin-customer-info">
        <div><dt>Email</dt><dd>{customer.email}</dd></div><div><dt>Phone</dt><dd>{customer.phone ?? '—'}</dd></div>
        <div><dt>Country</dt><dd>{customer.country ?? '—'}</dd></div><div><dt>Verified</dt><dd>{dateLabel(customer.verified_at)}</dd></div>
      </dl>
    </section>
    <section className="admin-dashboard-section"><h2>Order history</h2><OrdersTable orders={customer.recent_orders} /><AdminPagination page={page} hasMore={customer.has_more} onPage={(next) => void navigate({ search: { email, page: next }, resetScroll: false })} /></section>
  </>
}
