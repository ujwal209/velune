import { PackageCheck } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import type { Delivery, Quote } from '../api/store'
import { Totals } from './components'
import { DeliveryAddress } from './delivery'
import { LoadingScreen } from './loading-screen'
import { formatMoney } from './state'

export function CheckoutReview({ delivery, country, quote, photos, pending, stale, error, savedLabel, onBack, onConfirm }: {
  delivery: Delivery; country: string; quote: Quote; photos: Record<string, string>
  pending: boolean; stale: boolean; error: string; savedLabel?: string; onBack: () => void; onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const heading = useId()
  const description = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    title.current?.focus({ preventScroll: true })
    return () => { if (element?.open) element.close() }
  }, [])
  return <dialog ref={dialog} className="checkout-review" aria-labelledby={heading} aria-describedby={description}
    onCancel={(event) => { event.preventDefault(); if (!pending) onBack() }}>
    <div className="checkout-review-body">
      <header><p className="eyebrow">Final step</p><h2 ref={title} id={heading} tabIndex={-1}>Review your order</h2>
        <p className="muted" id={description}>Check the delivery details and total before confirming.</p></header>
      <div className="review-delivery">
        <div><h3>Deliver to</h3><DeliveryAddress value={delivery} country={country} />{savedLabel && <small className="muted">Saved as {savedLabel}</small>}</div>
        <div><h3>Payment</h3><p><PackageCheck size={17} aria-hidden="true" /> Pay on delivery</p></div>
      </div>
      <ul className="review-items">{quote.items.map((item) => <li key={item.slug + ':' + item.option}>
        {photos[item.slug] && <img src={photos[item.slug]} alt="" width={44} height={48} />}
        <div><strong>{item.name}</strong><small>{item.option} · Qty {item.quantity}</small></div>
        <span>{formatMoney(item.unit_price * item.quantity, quote.currency)}</span>
      </li>)}</ul>
      <Totals quote={quote} />
      {stale && <p className="error" role="alert">The order total changed. Go back to review the latest total.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {pending && <LoadingScreen inline message="Placing your order…" />}
    </div>
    <footer className="checkout-review-actions">
      <button type="button" className="button secondary" onClick={onBack} disabled={pending}>Back to checkout</button>
      <button type="button" className="button primary" onClick={onConfirm} disabled={pending || stale}>{pending ? 'Confirming…' : 'Confirm order'}</button>
    </footer>
  </dialog>
}
