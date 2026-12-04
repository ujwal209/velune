import { Link, createFileRoute } from '@tanstack/react-router'
import { Boxes, ClipboardList, Package, Tags } from 'lucide-react'
import { OrdersTable } from '../admin/orders'
import { adminOrders, adminOverview } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/')({
  loader: async ({ context }) => {
    const [metrics, latest] = await Promise.all([adminOverview(), context.admin.permissions.includes('orders') ? adminOrders({ data: {} }) : Promise.resolve({ orders: [] })])
    return { metrics, orders: latest.orders.slice(0, 5) }
  },
  component: AdminOverview,
})

function AdminOverview() {
  const { metrics: data, orders } = Route.useLoaderData()
  const { admin } = Route.useRouteContext()
  const access = new Set(admin.permissions)
  return <>
    <div className="admin-page-heading"><div><h1>Store overview</h1><p className="muted">Catalog, inventory, orders, and promotions.</p></div></div>
    <div className="admin-metrics">
      {access.has('catalog') && <><Link to="/admin/products"><Package size={20} aria-hidden="true" /><span>Products</span><strong>{data.products}</strong><small>{data.published} published</small></Link>
      <Link to="/admin/inventory" search={{ level: 'low' }}><Boxes size={20} aria-hidden="true" /><span>Low-stock options</span><strong>{data.low_stock}</strong><small>3 or fewer on published products</small></Link></>}
      {access.has('orders') && <Link to="/admin/orders" search={{}}><ClipboardList size={20} aria-hidden="true" /><span>Orders</span><strong>{data.orders}</strong><small>{data.needs_review} need review</small></Link>}
      {access.has('marketing') && <Link to="/admin/promotions"><Tags size={20} aria-hidden="true" /><span>Active promo codes</span><strong>{data.active_promotions}</strong><small>Available at checkout</small></Link>}
    </div>
    {(access.has('catalog') || access.has('marketing')) && <section className="admin-record admin-quick-actions">
      <h2>Quick actions</h2>
      <div className="admin-actions">
        {access.has('catalog') && <Link to="/admin/products/new" className="button primary">Add product</Link>}
        {access.has('marketing') && <Link to="/admin/promotions/new" className="button secondary">Add promo code</Link>}
      </div>
    </section>}
    {access.has('orders') && <section className="admin-dashboard-section"><div className="admin-page-heading"><h2>Recent orders</h2><Link to="/admin/orders" search={{}} className="admin-back">View all orders</Link></div><OrdersTable orders={orders} /></section>}
  </>
}
