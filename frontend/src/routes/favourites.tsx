import { Link, createFileRoute } from '@tanstack/react-router'
import { Heart } from 'lucide-react'
import { ProductCard } from '../shop/components'
import { ShoppingNav } from '../shop/customer-pages'
import { LoadingScreen } from '../shop/loading-screen'
import { useShop } from '../shop/state'

export const Route = createFileRoute('/favourites')({
  head: () => ({ meta: [{ title: 'Favourites — Velune' }, { name: 'robots', content: 'noindex' }] }),
  component: Favourites,
})

function Favourites() {
  const { products, saved, ready } = useShop()
  const favourites = saved.flatMap((slug) => products.filter((product) => product.slug === slug))
  return <main id="main-content" className="frame shopping-page">
    <ShoppingNav />
    <div className="shopping-heading">
      <h1>Your favourites</h1>
      {ready && <p className="muted" aria-live="polite">{favourites.length} {favourites.length === 1 ? 'saved item' : 'saved items'}</p>}
    </div>
    {!ready ? <LoadingScreen inline message="Loading favourites…" />
      : favourites.length > 0 ? <div className="product-grid">{favourites.map((product) => <ProductCard key={product.slug} product={product} />)}</div>
      : <div className="shopping-empty"><Heart size={31} strokeWidth={1.4} aria-hidden="true" /><h2>Save something you love</h2><p>Tap the heart on any product to find it here later.</p><Link to="/search" search={{}} className="button primary">Browse products</Link></div>}
  </main>
}
