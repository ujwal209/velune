import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronDown, ShoppingBag, Truck } from 'lucide-react'
import { useState } from 'react'
import type { Product } from '../api/store'
import { ColorSwatch } from '../shop/color-swatch'
import { ProductGallery } from '../shop/product-gallery'
import { Price, ProductCard, SaveButton } from '../shop/components'
import { formatMoney, useShop } from '../shop/state'

export const Route = createFileRoute('/products/$slug')({
  component: ProductPage,
})

function ProductPage() {
  const { slug } = Route.useParams()
  const { products } = useShop()
  const product = products.find((item) => item.slug === slug)
  if (!product) return <main id="main-content" className="frame empty-page"><h1>Product unavailable</h1><Link to="/search" search={{}} className="button primary">Shop the collection</Link></main>
  return <ProductDetail key={product.slug} product={product} />
}

function ProductDetail({ product }: { product: Product }) {
  const { bag, market, products, changeQuantity, setPanel } = useShop()
  const [selected, setSelected] = useState(product.variants.length === 1 ? product.variants[0].name : '')
  const [message, setMessage] = useState('')
  const colors = product.color_group ? products.filter((item) =>
    item.color_group === product.color_group && item.category === product.category) : [product]
  const variant = product.variants.find((item) => item.name === selected)
  const inBag = bag.find((line) => line.slug === product.slug && line.option === selected)?.quantity ?? 0
  const available = product.variants.some((item) => item.stock > 0)
  const canAdd = !!variant && inBag < Math.min(variant.stock, 10)

  function addToBag() {
    if (!selected) {
      setMessage('Choose a size before adding to your bag.')
      return
    }
    if (!canAdd) return
    changeQuantity(product, selected, 1)
    setPanel('bag')
  }

  return (
    <main id="main-content" className="frame product-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/search" search={{ categories: [product.category] }}>Shop</Link><span aria-hidden="true">/</span><span>{product.category}</span></nav>
      <div className="product-detail">
        <ProductGallery product={product} />
        <div className="detail-copy">
          <p className="eyebrow">{product.category}</p>
          <h1>{product.name}</h1>
          <Price product={product} />
          <p className="description">{product.description}</p>
          <div className="product-colors">
            <p><strong>Colour / finish</strong></p>
            <div className="product-color-list" role="group" aria-label="Available colours">
              {colors.map((item) => item.slug === product.slug ? (
                <span className="product-color-choice" aria-current="true" key={item.slug}><ColorSwatch hex={item.color_hex} />{item.color}</span>
              ) : <Link className="product-color-choice" key={item.slug} to="/products/$slug" params={{ slug: item.slug }}>
                <ColorSwatch hex={item.color_hex} />{item.color}</Link>)}
            </div>
          </div>
          <fieldset className="variants">
            <legend>{product.variants.length > 1 ? 'Size' : 'Option'}</legend>
            {product.variants.map(({ name, stock }) => (
              <label key={name} className={`variant ${selected === name ? 'chosen' : ''}`}>
                <input className="sr-only" type="radio" name="variant" checked={selected === name} disabled={stock === 0} onChange={() => { setSelected(name); setMessage('') }} />{name}
              </label>
            ))}
          </fieldset>
          <div className="detail-actions">
            <button className="button primary" onClick={addToBag} disabled={!available || (!!selected && !canAdd)}><ShoppingBag size={18} />{!available ? 'Sold out' : selected && !canAdd ? 'Limit reached in bag' : 'Add to bag'}</button>
            <SaveButton product={product} />
          </div>
          {message && <p className="error" role="alert">{message}</p>}
          {variant && variant.stock > 0 && variant.stock <= 3 && <p className="muted">Only {variant.stock} left in this option.</p>}
          <div className="detail-delivery"><Truck size={20} /> Free shipping from {formatMoney(market.free_from, market.currency)} · {market.name}</div>
          {(product.materials_and_care || product.fit_notes) && <div className="product-notes">
            {product.materials_and_care && <details><summary>Materials and care <ChevronDown size={17} aria-hidden="true" /></summary><p>{product.materials_and_care}</p></details>}
            {product.fit_notes && <details><summary>Fit and sizing <ChevronDown size={17} aria-hidden="true" /></summary><p>{product.fit_notes}</p></details>}
          </div>}
        </div>
      </div>
      <section className="related" aria-labelledby="related-title">
        <h2 id="related-title">You may also like</h2>
        <div className="product-grid">{products.filter((item) => item.slug !== product.slug).sort((a, b) => Number(b.category === product.category) - Number(a.category === product.category)).slice(0, 4).map((item) => <ProductCard key={item.slug} product={item} />)}</div>
      </section>
    </main>
  )
}
