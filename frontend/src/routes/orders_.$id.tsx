import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Check, CircleX, PackageCheck, Truck } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CustomerOrder, Fulfillment } from '../api/store'
import { loadAccount } from '../api/account'
import { cancelCustomerOrder, loadCustomerOrder } from '../api/store'
import { AuthGate } from '../shop/auth-modal'
import { Totals } from '../shop/components'
import { orderDate, OrderPhoto, ReceiptDownload, ShoppingNav } from '../shop/customer-pages'
import { DeliveryAddress } from '../shop/delivery'
import { formatMoney, useShop } from '../shop/state'

export const Route = createFileRoute('/orders_/$id')({
  beforeLoad: async () => ({ signedIn: Boolean(await loadAccount()) }),
  loader: ({ params, context }) => context.signedIn ? loadCustomerOrder({ data: params.id }) : null,
  head: () => ({ meta: [{ title: 'Order details — Velune' }, { name: 'robots', content: 'noindex' }] }),
  component: OrderDetails,
})

function OrderDetails() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { markets } = useShop()
  const [updating, setUpdating] = useState(false)
  const stage = data?.ok ? data.value.fulfillment : undefined
  useEffect(() => {
    if (!data?.ok || stage === 'delivered' || stage === 'cancelled') return
    const refresh = () => { if (!document.hidden) void router.invalidate().catch(() => undefined) }
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [data?.ok, router, stage])
  if (!data) return <AuthGate title="Track your order" description="Sign in with the account you used to place this order." />
  if (!data.ok) return <main id="main-content" className="frame shopping-page">
    <ShoppingNav /><div className="shopping-empty"><h1>Order unavailable</h1><p>{data.message}</p><Link to="/orders" search={{}} className="button secondary">Back to your orders</Link></div>
  </main>

  const order = data.value
  return <main id="main-content" className="frame shopping-page">
    <ShoppingNav />
    <div className="shopping-heading shopping-heading-actions">
      <div><h1>{order.items[0]?.name ?? 'Order details'}</h1><p className="muted">{orderDate(order.placed_at)}{order.items.length > 1 && ' · ' + order.items.length + ' products'}</p></div>
      <ReceiptDownload id={order.id} />
    </div>
    <CancelOrder key={order.id} order={order} onCancelled={() => router.invalidate()} />
    <DeliveryProgress order={order} updating={updating} onRefresh={async () => {
      setUpdating(true)
      try { await router.invalidate() } finally { setUpdating(false) }
    }} />
    <div className="customer-order-layout">
      <section className="customer-order-card">
        <h2>Items</h2>
        <ul className="customer-order-items">{order.items.map((item) => <li key={item.slug + ':' + item.option}>
          <div className="order-item-identity"><OrderPhoto image={item.image} /><div><strong>{item.name}</strong><p className="muted">{item.option} · Quantity {item.quantity}</p></div></div>
          <span>{formatMoney(item.unit_price * item.quantity, order.currency)}</span>
        </li>)}</ul>
        <Totals quote={order} />
      </section>
      <section className="customer-order-card">
        <h2>Delivery and payment</h2>
        <span className="shopping-status">{order.status}</span>
        <DeliveryAddress value={order.delivery} country={markets.find((market) => market.code === order.country)?.name ?? order.country} />
        <p>Pay on delivery</p>
        <p className="shopping-order-meta">Order reference <span>{order.id.slice(0, 8).toUpperCase()}</span></p>
      </section>
    </div>
  </main>
}

const checkpoints: { stage: Fulfillment; label: string }[] = [
  { stage: 'unfulfilled', label: 'Order placed' },
  { stage: 'processing', label: 'Preparing' },
  { stage: 'shipped', label: 'Shipped' },
  { stage: 'out_for_delivery', label: 'Out for delivery' },
  { stage: 'delivered', label: 'Delivered' },
]
const labels = { ...Object.fromEntries(checkpoints.map(({ stage, label }) => [stage, label])), cancelled: 'Cancelled' }
const eventTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })

function DeliveryProgress({ order, updating, onRefresh }: { order: CustomerOrder; updating: boolean; onRefresh: () => Promise<void> }) {
  const [error, setError] = useState('')
  const stage = order.fulfillment ?? 'unfulfilled'
  const current = checkpoints.findIndex((item) => item.stage === stage)
  const events = [...(order.progress ?? [])]
  if (order.placed_at) events.unshift({ stage: 'unfulfilled', at: order.placed_at })
  return <section className="customer-order-card delivery-progress" aria-labelledby="delivery-progress-title">
    <div className="progress-heading">
      <div><h2 id="delivery-progress-title">Delivery progress</h2><p className="muted" aria-live="polite">{order.status}</p></div>
      <button className="button secondary" type="button" disabled={updating} onClick={() => {
        setError('')
        void onRefresh().catch(() => setError('Couldn’t refresh the order. Try again.'))
      }}>{updating ? 'Refreshing…' : 'Refresh status'}</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {stage === 'cancelled' ? <p className="delivery-cancelled"><CircleX size={18} /> This order was cancelled.</p> :
      <ol className="delivery-steps">{checkpoints.map((step, index) => (
        <li key={step.stage} data-state={index < current ? 'complete' : index === current ? 'current' : 'pending'} aria-current={index === current ? 'step' : undefined}>
          <span className="delivery-step-icon" aria-hidden="true">
            {index < current ? <Check size={17} /> : step.stage === 'delivered' ? <PackageCheck size={18} /> : index === current ? <Truck size={17} /> : <span />}
          </span>
          <strong>{step.label}</strong>
        </li>
      ))}</ol>
    }
    {order.expected_delivery_date && stage !== 'cancelled' && stage !== 'delivered' && <p className="delivery-tracking"><Truck size={18} /><strong>Expected delivery</strong> <time dateTime={order.expected_delivery_date}>{orderDate(order.expected_delivery_date)}</time></p>}
    {order.delivery_updates?.at(-1)?.note && stage !== 'cancelled' && stage !== 'delivered' && <p className="account-notice" role="status">{order.delivery_updates.at(-1)?.note}</p>}
    {order.tracking && <p className="delivery-tracking"><Truck size={18} /> <strong>{order.tracking.carrier || 'Tracking number'}</strong> {order.tracking.number}</p>}
    {events.length > 0 && <details className="delivery-history" open={stage === 'cancelled'}>
      <summary>Delivery history</summary>
      <ol>{events.reverse().map((event, index) => <li key={event.at + index}>
        <strong>{labels[event.stage as keyof typeof labels]}</strong><time dateTime={event.at}>{eventTime.format(new Date(event.at))} IST</time>
      </li>)}</ol>
    </details>}
  </section>
}
function CancelOrder({ order, onCancelled }: { order: CustomerOrder; onCancelled: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  if (order.cancellation) return <p className="account-notice">Cancellation reason · {order.cancellation.reason}</p>
  if (order.fulfillment && !['unfulfilled', 'processing'].includes(order.fulfillment)) return null
  return <section className="customer-order-card order-cancel-card" aria-label="Order cancellation">
    {open ? <form onSubmit={async (event) => {
      event.preventDefault()
      if (busy) return
      setBusy(true); setError('')
      try {
        const result = await cancelCustomerOrder({ data: { id: order.id, reason: reason.trim() } })
        if (!result.ok) { setError(result.message); return }
        await onCancelled()
        setOpen(false)
      } catch { setError('Could not cancel the order. Try again.') }
      finally { setBusy(false) }
    }}>
      <h2>Cancel this order?</h2><p className="muted">Velune will receive your reason and you’ll get a confirmation email.</p>
      <label className="field">Reason for cancelling<textarea placeholder="e.g. I selected the wrong size" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={320} rows={3} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="address-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setOpen(false)}>Keep order</button>
        <button className="button admin-danger" disabled={busy || reason.trim().length < 3}>{busy ? 'Cancelling…' : 'Confirm cancellation'}</button></div>
    </form> : <button type="button" className="text-button checkout-signin" onClick={() => { setOpen(true); setError('') }}>Cancel order</button>}
  </section>
}
