import { Link } from '@tanstack/react-router'
import { Download, Heart, Package, PackageCheck, ShoppingBag } from 'lucide-react'

import { useState } from 'react'
import type { Receipt } from '../api/store'

export function OrderPhoto({ image }: { image?: string }) {
  const [failed, setFailed] = useState<string>()
  return <span className="order-photo" aria-hidden="true">
    {image && image !== failed ? <img src={image} alt="" width="68" height="74" loading="lazy" onError={() => setFailed(image)} /> : <Package size={22} strokeWidth={1.4} />}
  </span>
}

export function OrderPreview({ order }: { order: Pick<Receipt, 'items'> }) {
  const visible = order.items.slice(0, 3)
  const remaining = order.items.length - visible.length
  return <>
    <span className="order-photo-stack">{visible.map((item) => <OrderPhoto key={item.slug + ':' + item.option} image={item.image} />)}</span>
    <span className="order-preview-name">{visible[0]?.name ?? 'Order details'}{remaining > 0 || visible.length > 1
      ? <small>+{order.items.length - 1} more</small> : null}</span>
  </>
}

export function ShoppingNav() {
  return <nav className="shopping-nav" aria-label="Your shopping">
    <Link to="/orders" search={{}} activeOptions={{ includeSearch: false }}><PackageCheck size={17} aria-hidden="true" /> Orders</Link>
    <Link to="/favourites"><Heart size={17} aria-hidden="true" /> Favourites</Link>
    <Link to="/bag"><ShoppingBag size={17} aria-hidden="true" /> Shopping bag</Link>
  </nav>
}

export function ReceiptDownload({ id }: { id: string }) {
  const href = '/api/order-receipt/' + encodeURIComponent(id)
  return <span className="receipt-actions">
    <a href={href + '?preview=1'} className="button secondary" target="_blank" rel="noreferrer">Preview receipt<span className="sr-only"> (new tab)</span></a>
    <a href={href} className="button secondary" download><Download size={17} aria-hidden="true" /> Download PDF receipt</a>
  </span>
}

const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })

export function orderDate(placed?: string) {
  return placed ? dateFormat.format(new Date(placed)) : ''
}
