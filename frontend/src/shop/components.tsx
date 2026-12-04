import * as motion from 'motion/react-m'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Eye, Flower2, Heart, Menu, Minus, PackageCheck, Plus, ShoppingBag, UserRound, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Product, Quote } from '../api/store'
import { ColorSwatch } from './color-swatch'
import { productPhotos } from './product-photos'
import { CategoryIcon } from './category-icon'
import { CategoryNav } from './category-nav'
import { HeaderSearch } from './header-search'
import { CountryDropdown, CountryFlag } from './country-dropdown'
import { formatMoney, marketAmount, useShop } from './state'
import { LoadingScreen } from './loading-screen'
import { ThemeToggle } from './theme'

export function Wordmark() {
  return <Link to="/" className="wordmark" aria-label="Velune home"><Flower2 size={21} strokeWidth={1.4} /> velune<span>.</span></Link>
}

export function Header() {
  const { bag, saved, market, account, setPanel, openAuth } = useShop()
  const count = bag.reduce((total, line) => total + line.quantity, 0)
  return (
    <>
      <div className="announcement">Free shipping from {formatMoney(market.free_from, market.currency)} · {market.name}</div>
      <header className="site-header">
        <div className="header-inner frame">
          <button className="icon-button menu-toggle" aria-label="Open menu" onClick={() => setPanel('menu')}><Menu size={21} /></button>
          <Wordmark />
          <HeaderSearch />
          <div className="header-actions">
            <button className="icon-button market-trigger" aria-label={`Country and currency: ${market.name}, ${market.currency}`} onClick={() => setPanel('market')}><CountryFlag code={market.code} /><span>{market.currency}</span></button>
            {account ? <Link to="/account" className="icon-button header-account" aria-label="Your account"><UserRound size={19} /></Link>
              : <button type="button" className="icon-button header-account" aria-haspopup="dialog" aria-label="Sign in or create an account" onClick={() => openAuth()}><UserRound size={19} /></button>}
            <ThemeToggle />
            <Link to="/orders" search={{}} className="icon-button header-orders" aria-label="Your orders"><PackageCheck size={19} /></Link>
            <Link to="/favourites" className="icon-button header-saved" aria-label={`Favourites (${saved.length})`}><Heart size={20} /></Link>
            <Link to="/bag" className="icon-button bag-button" aria-label={`Shopping bag (${count})`}><ShoppingBag size={20} /><span aria-hidden="true">{count}</span></Link>
          </div>
        </div>
        <CategoryNav />
      </header>
    </>
  )
}

export function Footer() {
  const { market, setPanel, openCookieSettings, categories, account, openAuth } = useShop()
  return (
    <footer className="footer">
      <div className="frame footer-content">
        <div><Wordmark /><p>Considered pieces for every day.</p></div>
        <div><h2>Explore</h2>{categories.map((category) => <Link key={category} to="/search" search={{ categories: [category] }}>{category}</Link>)}</div>
        <div><h2>Help</h2><Link to="/about">About Velune</Link>{account ? <Link to="/account">Your account</Link> : <button type="button" className="text-button" onClick={() => openAuth()}>Your account</button>}<Link to="/orders" search={{}}>Your orders</Link><Link to="/favourites">Favourites</Link></div>
        <div><h2>Delivery</h2><button className="text-button footer-market" onClick={() => setPanel('market')}><CountryFlag code={market.code} />{market.name} · {market.currency}</button><p>Pay on delivery</p></div>
      </div>
      <div className="frame footer-bottom">
        <span>© {new Date().getFullYear()} Velune</span>
        <div className="footer-legal"><Link to="/privacy">Privacy policy</Link><button className="text-button" onClick={openCookieSettings}>Cookie settings</button></div>
      </div>
    </footer>
  )
}

export function SaveButton({ product }: { product: Product }) {
  const { saved, toggleSave } = useShop()
  const active = saved.includes(product.slug)
  return <motion.button whileTap={{ scale: .84 }} className={`icon-button save-button ${active ? 'is-saved' : ''}`} aria-pressed={active} aria-label={`Save ${product.name}`} onClick={() => toggleSave(product.slug)}><Heart size={18} fill={active ? 'currentColor' : 'none'} /></motion.button>
}

export function ProductCard({ product }: { product: Product }) {
  const { products } = useShop()
  const quickLook = useRef<HTMLDialogElement>(null)
  const [showDetails, setShowDetails] = useState(false)
  const colours = product.color_group ? [product, ...products.filter((item) =>
    item.slug !== product.slug && item.color_group === product.color_group && item.category === product.category)] : [product]
  const alternate = productPhotos(product)[1]?.url
  const available = product.variants.some((variant) => variant.stock > 0)
  const badge = !available ? 'Sold out' : product.badge === 'Sale' && !product.previous_price ? null : product.badge
  return <article className="product-card">
    <div className="product-media">
      <Link to="/products/$slug" params={{ slug: product.slug }} className="product-photo">
        <img src={product.image} alt={product.alt} loading="lazy" width={750} height={900} />
        {alternate && <img className="product-alternate-photo" src={alternate} alt="" loading="lazy" width={750} height={900} />}
      </Link>
      {badge && <span className={`badge ${badge === 'Sale' ? 'sale' : ''}`}>{badge}</span>}
      <SaveButton product={product} />
      <div className="product-card-reveal" aria-hidden="true">
        <p className="product-reveal-description">{product.description}</p>
        <div className="product-reveal-options">
          {product.color && <div className="product-reveal-colours">
            {colours.slice(0, 4).map((item) => item.color_hex ? <ColorSwatch key={item.slug} hex={item.color_hex} /> : null)}
            <span>{colours.length > 1 ? colours.length + ' colours' : product.color}</span>
          </div>}
          <div className="product-reveal-sizes">{product.variants.slice(0, 5).map(({ name, stock }) =>
            <span className="product-reveal-size" data-unavailable={!stock} key={name}>{name}</span>)}
            {product.variants.length > 5 && <span className="product-reveal-size">+{product.variants.length - 5}</span>}
          </div>
        </div>
      </div>
      <motion.button type="button" className="product-quick-trigger" whileTap={{ scale: .96 }} aria-label={'Quick look at ' + product.name}
        aria-haspopup="dialog" onClick={() => { setShowDetails(true); quickLook.current?.showModal() }}>
        <Eye size={17} aria-hidden="true" /><span>Quick look</span><ArrowUpRight className="quick-arrow" size={16} aria-hidden="true" />
      </motion.button>
    </div>
    <div className="product-meta">
      <p className="product-category">{product.category}</p>
      <h3><Link to="/products/$slug" params={{ slug: product.slug }}>{product.name}</Link></h3>
      <Price product={product} />
    </div>
    <dialog ref={quickLook} className="product-quick-dialog" aria-label={'Quick look at ' + product.name} onClose={() => setShowDetails(false)}>
      {showDetails && <ProductQuickLook colours={colours} close={() => quickLook.current?.close()} />}
    </dialog>
  </article>
}

function ProductQuickLook({ colours, close }: { colours: Product[]; close: () => void }) {
  const { bag, changeQuantity, setPanel } = useShop()
  const [slug, setSlug] = useState(colours[0].slug)
  const [size, setSize] = useState('')
  const [message, setMessage] = useState('')
  const sizeGroup = useId()
  const product = colours.find((item) => item.slug === slug) ?? colours[0]
  const selected = size || (product.variants.length === 1 ? product.variants[0].name : '')
  const variant = product.variants.find((item) => item.name === selected)
  const quantity = bag.find((line) => line.slug === product.slug && line.option === selected)?.quantity ?? 0
  const soldOut = !product.variants.some((item) => item.stock > 0)
  const atLimit = !!variant && quantity >= Math.min(variant.stock, 10)

  function addToBag() {
    if (!selected) { setMessage('Choose an option before adding this item.'); return }
    if (!variant || atLimit) return
    changeQuantity(product, selected, 1)
    close()
    setPanel('bag')
  }

  return <div className="quick-look-layout">
    <button type="button" className="icon-button quick-look-close" autoFocus aria-label="Close quick look" onClick={close}><X size={22} /></button>
    <img className="quick-look-photo" src={product.image} alt={product.alt} width={750} height={900} />
    <div className="quick-look-copy">
      <p className="product-category">{product.category}</p>
      <h2>{product.name}</h2>
      <Price product={product} />
      <p className="quick-look-description">{product.description}</p>
      {colours.length > 1 ? <fieldset className="quick-look-options">
        <legend>Colour</legend>
        <div className="product-color-list">{colours.map((item) =>
          <button type="button" key={item.slug} className="product-color-choice" aria-pressed={item.slug === product.slug}
            onClick={() => { setSlug(item.slug); setSize(''); setMessage('') }}>
            <ColorSwatch hex={item.color_hex} />{item.color}
          </button>)}</div>
      </fieldset> : product.color && <p className="product-color-list quick-look-colour"><ColorSwatch hex={product.color_hex} /><strong>{product.color}</strong></p>}
      <fieldset className="variants">
        <legend>{product.variants.length > 1 ? 'Size' : 'Option'}</legend>
        {product.variants.map(({ name, stock }) => <label className={`variant ${selected === name ? 'chosen' : ''}`} key={name}>
          <input className="sr-only" type="radio" name={sizeGroup} checked={selected === name} aria-label={stock ? name : name + ' — sold out'} disabled={!stock}
            onChange={() => { setSize(name); setMessage('') }} />{name}
        </label>)}
      </fieldset>
      <div className="quick-look-actions">
        <button type="button" className="button primary" onClick={addToBag} disabled={soldOut || atLimit}>
          <ShoppingBag size={18} aria-hidden="true" />{soldOut ? 'Sold out' : atLimit ? 'Limit reached in bag' : 'Add to bag'}
        </button>
        <Link to="/products/$slug" params={{ slug: product.slug }} className="button secondary" onClick={close}>Full details <ArrowUpRight size={17} aria-hidden="true" /></Link>
      </div>
      {message && <p className="error" role="alert">{message}</p>}
    </div>
  </div>
}

export function Price({ product }: { product: Product }) {
  const { market } = useShop()
  return (
    <div className="price">
      <span>{formatMoney(marketAmount(product.price, market), market.currency)}</span>
      {product.previous_price && <del>{formatMoney(marketAmount(product.previous_price, market), market.currency)}</del>}
    </div>
  )
}

export function Totals({ quote }: { quote: Pick<Quote, 'subtotal' | 'shipping' | 'discount' | 'total' | 'currency'> }) {
  return (
    <dl className="totals">
      <div><dt>Subtotal</dt><dd>{formatMoney(quote.subtotal, quote.currency)}</dd></div>
      <div><dt>Shipping</dt><dd>{quote.shipping ? formatMoney(quote.shipping, quote.currency) : 'Free'}</dd></div>
      {quote.discount > 0 && <div><dt>Discount</dt><dd>−{formatMoney(quote.discount, quote.currency)}</dd></div>}
      <div className="grand-total"><dt>Total</dt><dd>{formatMoney(quote.total, quote.currency)}</dd></div>
    </dl>
  )
}

export function BagContents({ drawer = false }: { drawer?: boolean }) {
  const { bag, market, changeQuantity, setPanel, ready } = useShop()
  const subtotal = bag.reduce((sum, line) => sum + marketAmount(line.product.price, market) * line.quantity, 0)
  const cannotCheckOut = bag.some(({ product, option, quantity }) => quantity > (product.variants.find((variant) => variant.name === option)?.stock ?? 0))
  if (!ready) return <LoadingScreen inline message="Loading your bag…" />
  if (!bag.length) {
    return <div className="panel-empty"><ShoppingBag size={32} strokeWidth={1} /><p>Your shopping bag is empty.</p><Link to="/search" search={{}} className="button primary" onClick={() => setPanel(null)}>Explore the collection</Link></div>
  }
  return (
    <>
      <p className="bag-shipping">{subtotal < market.free_from ? `You’re ${formatMoney(market.free_from - subtotal, market.currency)} away from free shipping.` : 'Your order qualifies for free shipping.'}</p>
      <ul className="bag-list">
        {bag.map(({ product, option, quantity }) => {
          const stock = product.variants.find((variant) => variant.name === option)?.stock ?? 0
          return (
            <li key={product.slug + ':' + option} className="bag-line">
              <img src={product.image} alt="" />
              <div className="bag-info">
                <Link to="/products/$slug" params={{ slug: product.slug }} onClick={() => setPanel(null)}>{product.name}</Link>
                <p>{option}</p>
                {quantity > stock && <p className="error">{stock ? `Only ${stock} available` : 'This option is unavailable'}</p>}
                <div className="quantity">
                  <button aria-label={`Reduce quantity of ${product.name}`} onClick={() => changeQuantity(product, option, -1)}><Minus size={14} /></button>
                  <span>{quantity}</span>
                  <button aria-label={`Increase quantity of ${product.name}`} disabled={quantity >= Math.min(stock, 10)} onClick={() => changeQuantity(product, option, 1)}><Plus size={14} /></button>
                </div>
                <button className="text-button remove" onClick={() => changeQuantity(product, option, -quantity)}>Remove</button>
              </div>
              <span>{formatMoney(quantity * marketAmount(product.price, market), market.currency)}</span>
            </li>
          )
        })}
      </ul>
      <div className="bag-summary">
        <p><strong>Subtotal</strong><strong>{formatMoney(subtotal, market.currency)}</strong></p>
        {cannotCheckOut ? <p role="status" className="error">Update unavailable quantities to check out.</p> : <Link to="/checkout" className="button primary full" onClick={() => setPanel(null)}>Checkout</Link>}
        {drawer && <Link to="/bag" className="button secondary full" onClick={() => setPanel(null)}>View shopping bag</Link>}
      </div>
    </>
  )
}

function MarketPanel() {
  const { market, chooseMarket, setPanel } = useShop()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const country = String(new FormData(event.currentTarget).get('country') ?? '')
    setPending(true)
    setError('')
    try {
      if (await chooseMarket(country)) setPanel(null)
      else setError('Choose an available country.')
    } catch {
      setError('Could not update your country. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="lookup-form" onSubmit={submit}>
      <CountryDropdown label="Country or region" defaultValue={market.code} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={pending}>{pending ? 'Updating…' : 'Update country'}</button>
    </form>
  )
}

export function ShopPanel() {
  const { panel, setPanel, categories, account, openAuth } = useShop()
  const dialog = useRef<HTMLDialogElement>(null)
  const open = panel !== null

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [open])

  const titles = { bag: 'Shopping bag', menu: 'Shop Velune', market: 'Country and currency' }

  return (
    <dialog ref={dialog} className="shop-panel" aria-labelledby="panel-title" onClose={() => setPanel(null)} onClick={(event) => {
      if (event.target === event.currentTarget) setPanel(null)
    }}>
      {panel && (
        <section className="panel-body">
          <div className="panel-heading"><h2 id="panel-title">{titles[panel]}</h2><button className="icon-button" aria-label="Close panel" onClick={() => setPanel(null)}><X size={23} /></button></div>
          {panel === 'bag' && <BagContents drawer />}
          {panel === 'market' && <MarketPanel />}
          {panel === 'menu' && <nav className="mobile-nav" aria-label="Shop categories">
            <Link to="/search" search={{}} onClick={() => setPanel(null)}>Shop all</Link>
            {categories.map((category) => <Link key={category} to="/search" search={{ categories: [category] }} onClick={() => setPanel(null)}><CategoryIcon category={category} /> {category}</Link>)}
            {account ? <Link to="/account" onClick={() => setPanel(null)}>Your account</Link> : <button type="button" className="text-button" onClick={() => openAuth()}>Your account</button>}
            <Link to="/favourites" onClick={() => setPanel(null)}>Favourites</Link>
            <Link to="/orders" search={{}} onClick={() => setPanel(null)}>Your orders</Link>
          </nav>}
        </section>
      )}
    </dialog>
  )
}
