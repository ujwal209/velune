import { Link } from '@tanstack/react-router'
import type { AdminListSearch, AdminOrder, Fulfillment } from '../api/admin'
import { OrderPhoto } from '../shop/customer-pages'
import { formatMoney } from '../shop/state'

export const stageLabels = {
  unfulfilled: 'Unfulfilled', processing: 'Processing', shipped: 'Shipped',
  out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled',
} satisfies Record<Fulfillment, string>

export function readListSearch(search: Record<string, unknown>): AdminListSearch {
  return {
    page: typeof search.page === 'number' && Number.isInteger(search.page) && search.page > 0 && search.page <= 100000 ? search.page : undefined,
    q: typeof search.q === 'string' ? search.q.trim().slice(0, 100) || undefined : undefined,
  }
}

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })

export function dateLabel(value?: string | null) {
  return value ? date.format(new Date(value)) : '—'
}

export function StageBadge({ stage = 'unfulfilled' }: { stage?: Fulfillment }) {
  return <span className="admin-status" data-stage={stage}>{stageLabels[stage]}</span>
}

export function OrdersTable({ orders }: { orders: AdminOrder[] }) {
  if (!orders.length) return <p className="admin-record muted">No matching orders.</p>
  return <div className="admin-table-wrap">
    <table className="admin-table">
      <thead><tr><th scope="col">Order</th><th scope="col">Date</th><th scope="col">Fulfillment</th><th scope="col">Review</th><th scope="col">Total</th></tr></thead>
      <tbody>{orders.map((order) => <tr key={order.id}>
        <th scope="row"><Link to="/admin/orders/$id" params={{ id: order.id }} className="admin-table-link admin-order-preview">
          <OrderPhoto image={order.items[0]?.image} /><span>{order.items[0]?.name ?? 'Order details'}<small className="admin-cell-note">#{order.id.slice(0, 8).toUpperCase()} · {order.country}</small></span>
        </Link></th>
        <td>{dateLabel(order.placed_at)}</td>
        <td><StageBadge stage={order.fulfillment} />{order.expected_delivery_date && !['delivered', 'cancelled'].includes(order.fulfillment ?? '') && <small className="admin-cell-note">Due {dateLabel(order.expected_delivery_date)}</small>}</td>
        <td>{order.reviewed ? 'Reviewed' : 'Needs review'}</td>
        <td className="admin-nowrap">{formatMoney(order.total, order.currency)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}
