import { createFileRoute } from '@tanstack/react-router'
import { BagContents } from '../shop/components'
import { ShoppingNav } from '../shop/customer-pages'
import { useShop } from '../shop/state'

export const Route = createFileRoute('/bag')({
  head: () => ({ meta: [{ title: 'Shopping bag — Velune' }, { name: 'robots', content: 'noindex' }] }),
  component: Bag,
})

function Bag() {
  const { bag, ready } = useShop()
  const count = bag.reduce((total, line) => total + line.quantity, 0)
  return <main id="main-content" className="frame shopping-page">
    <ShoppingNav />
    <div className="shopping-heading"><h1>Shopping bag</h1>{ready && <p className="muted">{count} {count === 1 ? 'item' : 'items'}</p>}</div>
    <div className="shopping-bag-card"><BagContents /></div>
  </main>
}
