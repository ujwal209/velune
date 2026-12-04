import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, CalendarClock, Check, CircleX, ClipboardList, History, Mail, MapPin, PackageCheck, PackageOpen, Truck } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, adminOrder } from '../api/admin'
import type { AdminOrderDetail, Fulfillment } from '../api/admin'
import { dateLabel, StageBadge, stageLabels } from '../admin/orders'
import { OrderPhoto } from '../shop/customer-pages'
import { DeliveryAddress } from '../shop/delivery'
import { formatMoney } from '../shop/state'

const transitions: Record<Fulfillment, Fulfillment[]> = {
  unfulfilled: ['processing', 'shipped', 'cancelled'],
  processing: ['unfulfilled', 'shipped', 'cancelled'],
  shipped: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
}
const actionLabels: Record<Fulfillment, string> = {
  unfulfilled: 'Return to unfulfilled', processing: 'Start processing',
  shipped: 'Mark shipped', out_for_delivery: 'Mark out for delivery', delivered: 'Mark delivered', cancelled: 'Cancel order',
}
const steps = [
  { stage: 'unfulfilled', label: 'Order placed', icon: ClipboardList },
  { stage: 'processing', label: 'Processing', icon: PackageOpen },
  { stage: 'shipped', label: 'Shipped', icon: Truck },
  { stage: 'out_for_delivery', label: 'Out for delivery', icon: MapPin },
  { stage: 'delivered', label: 'Delivered', icon: PackageCheck },
] as const
const eventTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })

export const Route = createFileRoute('/admin/_secure/orders_/$id')({
  loader: ({ params }) => adminOrder({ data: params.id }),
  head: () => ({ meta: [{ title: 'Order details — Velune Admin' }] }),
  component: OrderDetails,
})

function OrderDetails() {
  const order = Route.useLoaderData()
  return <OrderWorkspace key={order.id} order={order} />
}

function OrderWorkspace({ order }: { order: AdminOrderDetail }) {
  const router = useRouter()
  const cancelDialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState(false)
  const [carrier, setCarrier] = useState(order.tracking?.carrier ?? '')
  const [trackingNumber, setTrackingNumber] = useState(order.tracking?.number ?? '')
  const [expectedDate, setExpectedDate] = useState(order.expected_delivery_date ?? '')
  const [delay, setDelay] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const stage = order.fulfillment ?? 'unfulfilled'
  const currentIndex = steps.findIndex((step) => step.stage === stage)
  const nextStages = transitions[stage]
  const primary = nextStages.find((value) => value !== 'cancelled' && steps.findIndex((step) => step.stage === value) > currentIndex)
  const otherStages = nextStages.filter((value) => value !== primary && value !== 'cancelled')
  const canEditTracking = stage === 'shipped' || stage === 'out_for_delivery' || stage === 'delivered'
  const openOrder = stage !== 'delivered' && stage !== 'cancelled'
  const money = (amount: number) => formatMoney(amount, order.currency)
  const stageHistory = new Map(order.timeline?.map((entry) => [entry.stage, entry.at]))
  const timeline = [
    ...(order.placed_at ? [{ at: order.placed_at, title: 'Order placed', detail: '' }] : []),
    ...(order.timeline ?? []).map((event) => ({ at: event.at, title: stageLabels[event.stage], detail: event.by })),
    ...(order.delivery_updates ?? []).map((entry) => ({ at: entry.at,
      title: entry.note ? 'Delay message sent' : entry.date ? 'Expected date updated' : 'Expected date cleared',
      detail: [entry.date ? 'Expected ' + dateLabel(entry.date) : '', entry.note].filter(Boolean).join(' · '),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))

  async function update(next?: Fulfillment) {
    if (pending) return
    setPending(true); setError(''); setNotice('')
    try {
      const result = await adminAction({ data: next
        ? { type: 'fulfillment', id: order.id, stage: next, expected: stage, carrier, tracking_number: trackingNumber }
        : { type: 'order', id: order.id, reviewed: !order.reviewed },
      })
      if (!result.ok) { setError(result.message); return }
      cancelDialog.current?.close()
      await router.invalidate()
      setNotice(next ? (next === stage ? 'Tracking details saved.' : 'Status saved. Customer email queued.') : 'Review updated.')
    } catch { setError('Could not save the order. Try again.') }
    finally { setPending(false) }
  }

  async function saveDelivery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true); setError(''); setNotice('')
    try {
      const result = await adminAction({ data: { type: 'delivery-update', id: order.id, expected_stage: stage,
        expected_date: expectedDate || null, note: delay.trim() } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      setNotice(delay.trim() ? 'Delay update saved.' : 'Expected date saved.')
      setDelay('')
    } catch { setError('Could not save the delivery update. Try again.') }
    finally { setPending(false) }
  }

  return <>
    <Link to="/admin/orders" search={{}} className="admin-back fulfillment-back"><ArrowLeft size={16} aria-hidden="true" /> Orders</Link>
    <div className="admin-page-heading fulfillment-title">
      <div><h1>Order #{order.id.slice(0, 8).toUpperCase()}</h1><p className="muted">{order.delivery.name} · {dateLabel(order.placed_at)}</p></div>
      <StageBadge stage={stage} />
    </div>
    {notice && <p className="account-notice" role="status">{notice}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <section className="admin-record fulfillment-workflow">
      <div className="fulfillment-section-heading"><h2>Fulfillment</h2><span>{order.reviewed ? 'Reviewed' : 'Needs review'}</span></div>
      {stage === 'cancelled' ? <p className="fulfillment-cancelled"><CircleX size={19} aria-hidden="true" />{order.cancellation?.reason ?? 'This order was cancelled.'}</p>
        : <ol className="fulfillment-progress" aria-label="Fulfillment progress">{steps.map(({ stage: value, label, icon: Icon }, index) => {
          const event = stageHistory.get(value) ?? (value === 'unfulfilled' ? order.placed_at : undefined)
          return <li key={value} aria-current={value === stage ? 'step' : undefined} data-state={value === stage ? 'current' : index < currentIndex ? (event ? 'complete' : 'passed') : 'pending'}>
            <span className="fulfillment-marker">{index < currentIndex && event ? <Check size={17} aria-hidden="true" /> : <Icon size={18} aria-hidden="true" />}</span>
            <strong>{label}</strong>
            {value === stage ? <small>Current status</small> : index < currentIndex && event ? <time dateTime={event}>{dateLabel(event)}</time> : null}
          </li>
        })}</ol>}
      <div className="fulfillment-actions">
        <div className="admin-actions">
          {primary && <button className="button primary" type="button" disabled={pending} onClick={() => void update(primary)}>{actionLabels[primary]}<ArrowRight size={17} aria-hidden="true" /></button>}
          {otherStages.map((value) => <button key={value} className="button secondary" type="button" disabled={pending} onClick={() => void update(value)}>{actionLabels[value]}</button>)}
        </div>
        <div className="admin-actions">
          <button className="button secondary" type="button" disabled={pending} onClick={() => void update()}>{order.reviewed ? 'Mark unreviewed' : 'Mark reviewed'}</button>
          {nextStages.includes('cancelled') && <button className="button admin-danger" type="button" disabled={pending} onClick={() => { setError(''); cancelDialog.current?.showModal() }}>Cancel order</button>}
        </div>
      </div>
    </section>
    <div className="admin-detail-grid fulfillment-details">
      <div className="fulfillment-column">
        <section className="admin-record admin-form-section">
          <h2 className="admin-section-icon"><CalendarClock size={21} /> Delivery and tracking</h2>
          <div className="fulfillment-delivery-summary"><div><span>Expected delivery</span><strong>{order.expected_delivery_date ? dateLabel(order.expected_delivery_date) : 'Date not set'}</strong></div>
            <div><span>Carrier and tracking</span><strong>{[order.tracking?.carrier, order.tracking?.number].filter(Boolean).join(' · ') || 'Tracking not set'}</strong></div></div>
          {(canEditTracking || nextStages.includes('shipped')) && <fieldset className="tracking-fields" disabled={pending}>
            <legend>Tracking details</legend>
            <div className="form-row">
              <label className="field">Carrier<input placeholder="e.g. Delhivery" value={carrier} onChange={(event) => setCarrier(event.target.value)} maxLength={80} /></label>
              <label className="field">Tracking number<input placeholder="Enter the carrier’s tracking number" value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} maxLength={100} /></label>
            </div>
            {canEditTracking ? <button type="button" className="button secondary" disabled={carrier === (order.tracking?.carrier ?? '') && trackingNumber === (order.tracking?.number ?? '')} onClick={() => void update(stage)}>Save tracking details</button>
              : <p className="muted">Tracking details are saved when you mark the order shipped.</p>}
          </fieldset>}
          {openOrder && <form className="admin-form-section fulfillment-date-form" onSubmit={saveDelivery}>
            <label className="field">Expected delivery date<input type="date" value={expectedDate} onChange={(event) => setExpectedDate(event.target.value)} /></label>
            <label className="field">Delay message (optional)<textarea value={delay} onChange={(event) => setDelay(event.target.value)} maxLength={600} rows={3} placeholder="Explain the delay and what the customer can expect." /></label>
            <button className="button primary" disabled={pending || (!delay.trim() && expectedDate === (order.expected_delivery_date ?? '')) || (!!delay.trim() && !expectedDate)}><Mail size={17} /> {delay.trim() ? 'Send delay update' : 'Save date and notify'}</button>
          </form>}
        </section>
        <section className="admin-record admin-form-section">
          <h2>Items</h2>
          <ul className="admin-detail-items">{order.items.map((item) => <li key={item.slug + ':' + item.option}><div className="order-item-identity"><OrderPhoto image={item.image} /><div><strong>{item.name}</strong><small>{item.option} · Qty {item.quantity}</small></div></div><span>{money(item.unit_price * item.quantity)}</span></li>)}</ul>
          <dl className="totals">
            <div><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
            <div><dt>Shipping</dt><dd>{money(order.shipping)}</dd></div>
            {order.discount > 0 && <div><dt>Discount {order.promo_code}</dt><dd>−{money(order.discount)}</dd></div>}
            <div className="grand-total"><dt>Total</dt><dd>{money(order.total)}</dd></div>
          </dl>
        </section>
      </div>
      <div className="fulfillment-column">
        <section className="admin-record admin-form-section">
          <h2 className="admin-section-icon"><History size={20} /> Order activity</h2>
          {timeline.length ? <ol className="admin-timeline fulfillment-activity">{timeline.map((event, index) => <li key={event.at + index}>
            <strong>{event.title}</strong><small><time dateTime={event.at}>{eventTime.format(new Date(event.at))} IST</time></small>
            {event.detail && <p>{event.detail}</p>}
          </li>)}</ol> : <p className="muted">No fulfillment updates yet.</p>}
        </section>
        <section className="admin-record admin-form-section">
          <h2 className="admin-section-icon"><Mail size={20} /> Email activity</h2>
          {order.mail?.length ? <ul className="order-mail-list">{order.mail.map((entry, index) =>
            <li key={entry.recipient + index}><div><strong>{entry.subject}</strong><small className="admin-cell-note">{entry.recipient}</small></div>
              <span className={'admin-status' + (entry.status === 'sent' ? ' good' : '')} data-stage={entry.status === 'failed' ? 'cancelled' : undefined}>
                {entry.status === 'sent' ? 'Relay accepted' : entry.status === 'failed' ? 'Failed' : entry.status === 'sending' ? 'Sending' : 'Queued'}
              </span></li>)}</ul> : <p className="muted">No email activity recorded for this order.</p>}
        </section>
        <section className="admin-record admin-form-section">
          <h2 className="admin-section-icon"><MapPin size={20} /> Ship to</h2>
          <DeliveryAddress value={order.delivery} country={order.country} />
          <a className="admin-back" href={'mailto:' + order.delivery.email}>{order.delivery.email}</a>
        </section>
      </div>
    </div>
    <dialog ref={cancelDialog} className="admin-confirm" aria-labelledby="cancel-fulfillment-title" onCancel={(event) => { if (pending) event.preventDefault() }}>
      <h2 id="cancel-fulfillment-title">Cancel this order?</h2>
      <p>The customer will receive a cancellation email and available items will return to stock.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions">
        <button type="button" autoFocus className="button secondary" disabled={pending} onClick={() => cancelDialog.current?.close()}>Keep order</button>
        <button type="button" className="button admin-danger" disabled={pending} onClick={() => void update('cancelled')}>Confirm cancellation</button>
      </div>
    </dialog>
  </>
}
