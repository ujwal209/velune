import { Link, createFileRoute } from '@tanstack/react-router'
import { PackageCheck } from 'lucide-react'
import { loadAccount } from '../api/account'
import { AuthGate } from '../shop/auth-modal'
import { loadCustomerOrders } from '../api/store'
import { orderDate, OrderPreview, ReceiptDownload, ShoppingNav } from '../shop/customer-pages'
import { formatMoney } from '../shop/state'

export const Route = createFileRoute('/orders')({
  validateSearch: (search): { page?: number } => ({
    page: typeof search.page === 'number' && Number.isInteger(search.page) && search.page > 0 && search.page <= 100000 ? search.page : undefined,
  }),
  beforeLoad: async () => ({ signedIn: Boolean(await loadAccount()) }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: ({ deps, context }) => context.signedIn ? loadCustomerOrders({ data: deps.page }) : null,
  head: () => ({ meta: [{ title: 'Your orders — Velune' }, { name: 'robots', content: 'noindex' }] }),
  component: Orders,
})

function Orders() {
  const data = Route.useLoaderData()
  const { page = 1 } = Route.useSearch()
  if (!data) return <AuthGate title="Your orders" description="Sign in to track deliveries and download receipts." />
  return <main id="main-content" className="frame shopping-page">
    <ShoppingNav />
    <div className="shopping-heading"><h1>Your orders</h1><p className="muted">Track orders and download receipts.</p></div>
    {!data.ok ? <div className="shopping-empty"><p role="alert">{data.message}</p><button className="button secondary" onClick={() => window.location.reload()}>Try again</button></div>
      : <>
        {data.value.orders.length > 0 ? <div className="shopping-order-list">{data.value.orders.map((order) => <article className="shopping-order-card" key={order.id}>
          <div className="order-card-main">
            <p className="shopping-order-meta">{orderDate(order.placed_at)} · {formatMoney(order.total, order.currency)}</p>
            {order.expected_delivery_date && !/delivered|cancelled/i.test(order.status) && <p className="shopping-order-meta">Expected {orderDate(order.expected_delivery_date)}</p>}
            <h2><Link to="/orders/$id" params={{ id: order.id }} className="order-preview"><OrderPreview order={order} /></Link></h2>
          </div>
          <div className="shopping-order-actions">
            <span className="shopping-status">{order.status}</span>
            <Link to="/orders/$id" params={{ id: order.id }} className="button secondary">View order</Link>
            <ReceiptDownload id={order.id} />
          </div>
        </article>)}</div> : <div className="shopping-empty"><PackageCheck size={32} strokeWidth={1.4} aria-hidden="true" /><h2>{page === 1 ? 'No orders yet' : 'No orders on this page'}</h2><Link to="/search" search={{}} className="button primary">Explore the collection</Link></div>}
        {(page > 1 || data.value.has_more) && <nav className="admin-pagination" aria-label="Order pages">
          {page > 1 && <Link to="/orders" search={{ page: page - 1 }} className="button secondary">Previous</Link>}
          <span>Page {page}</span>
          {data.value.has_more && <Link to="/orders" search={{ page: page + 1 }} className="button secondary">Next</Link>}
        </nav>}
      </>}
  </main>
}
