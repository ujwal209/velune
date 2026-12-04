import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { BookmarkPlus, Check, PackageCheck, ShoppingBag } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { changeAddress, getQuote, loadAddresses, placeOrder } from '../api/store'
import type { AddressDraft, AddressFields, Basket, CartLine, Delivery, GeocodedAddress, Quote, Receipt, SavedAddress } from '../api/store'
import { Totals } from '../shop/components'
import { OrderPreview, ReceiptDownload } from '../shop/customer-pages'
import { AuthGate } from '../shop/auth-modal'
import { AddressLabelIcon, AddressLabelPicker } from '../shop/address-label'
import { CheckoutReview } from '../shop/checkout-review'
import { LoadingScreen } from '../shop/loading-screen'
import { CheckoutLocation, LocationControl } from '../shop/checkout-location'
import { addressFields, emptyAddress, streetLine } from '../shop/delivery'
import { CountryPicker } from '../shop/country-dropdown'
import { normalizePostcode, postcodeError } from '../shop/postcode'
import { formatMoney, marketAmount, useShop } from '../shop/state'

export const Route = createFileRoute('/checkout')({
  head: () => ({ meta: [{ title: 'Checkout — Velune' }] }),
  component: CheckoutPage,
})

type ReviewedOrder = { basket: Basket; delivery: Delivery; quote: Quote; photos: Record<string, string> }

function CheckoutPage() {
  const { account, bag, market, markets, chooseMarket, ready, completeOrder } = useShop()
  const country = market.code
  const router = useRouter()
  const [address, setAddress] = useState<AddressFields>({ ...emptyAddress, phone: account?.phone ?? '' })
  const [name, setName] = useState<string>()
  const [addresses, setAddresses] = useState<SavedAddress[]>([])
  const [addressReady, setAddressReady] = useState(false)
  const [addressBusy, setAddressBusy] = useState(false)
  const [addressNotice, setAddressNotice] = useState('')
  const [selectedAddress, setSelectedAddress] = useState('')
  const [saveMode, setSaveMode] = useState<'new' | 'update'>()
  const [label, setLabel] = useState('')
  const [saveError, setSaveError] = useState('')
  const [review, setReview] = useState<ReviewedOrder>()
  const formRef = useRef<HTMLFormElement>(null)
  const addressRequest = useRef<{ fields: string; id: string }>(null)
  const saveInFlight = useRef(false)
  const orderInFlight = useRef(false)
  const touchedAddress = useRef(false)
  const deliveryMarket = useRef({ country, markets, chooseMarket })
  useEffect(() => { deliveryMarket.current = { country, markets, chooseMarket } }, [country, markets, chooseMarket])
  const [promo, setPromo] = useState('')
  const [appliedPromo, setAppliedPromo] = useState('')
  const [quote, setQuote] = useState<Quote>()
  const [receipt, setReceipt] = useState<Receipt>()
  const [quoteError, setQuoteError] = useState('')
  const [orderError, setOrderError] = useState('')
  const [checking, setChecking] = useState(false)
  const [sending, setSending] = useState(false)
  const [countryUpdating, setCountryUpdating] = useState(false)
  const [postalAttempt, setPostalAttempt] = useState<string>()
  const [quoteRefresh, refreshQuote] = useState(0)
  const [quotedBasket, setQuotedBasket] = useState('')
  const attempt = useRef<{ payload: string; id: string }>(null)
  const quoteRequest = useRef(0)
  const items: CartLine[] = bag.map(({ slug, option, quantity }) => ({ slug, option, quantity }))
  const cartSignature = JSON.stringify(items)
  const currentBasket = JSON.stringify({ items, promo: appliedPromo, country })
  const savedAddress = addresses.find((item) => item.id === selectedAddress)
  const editable = !(sending || countryUpdating || addressBusy)
  const availableMarkets = markets.filter((item) => item.delivery_enabled !== false)
  const regionName = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const restricted = !!market.delivery_regions?.length && !!address.state.trim()
    && !market.delivery_regions.some((item) => regionName(item) === regionName(address.state))
  const draft = { ...address, name: (name ?? account?.name ?? '').trim(), country, postcode: normalizePostcode(country, address.postcode) }
  const savedMatches = !!savedAddress && savedAddress.name === draft.name && savedAddress.country === country &&
    JSON.stringify(addressFields(savedAddress)) === JSON.stringify(addressFields(draft))

  useEffect(() => {
    if (!account?.email || !ready) return
    let active = true
    void loadAddresses().then(async (result) => {
      if (!active) return
      if (!result.ok) { setAddressNotice(result.message); return }
      setAddresses(result.value)
      const selection = deliveryMarket.current
      const preferred = result.value.find((item) => selection.markets.some((market) => market.code === item.country && market.delivery_enabled !== false))
      if (!preferred || touchedAddress.current) return
      if (preferred.country !== selection.country) {
        setCountryUpdating(true)
        try {
          if (!await selection.chooseMarket(preferred.country) || !active || touchedAddress.current) return
        } finally { if (active) setCountryUpdating(false) }
      }
      setAddress((current) => ({ ...addressFields(preferred), phone: preferred.phone || current.phone }))
      setName(preferred.name)
      setSelectedAddress(preferred.id)
    }).catch(() => { if (active) setAddressNotice('Could not load saved addresses.') })
      .finally(() => { if (active) setAddressReady(true) })
    return () => { active = false }
    // Load once for this checkout and avoid reapplying the default after a country or cart change.
  }, [account?.email, ready])

  async function switchCountry(code: string) {
    if (!markets.some((item) => item.code === code && item.delivery_enabled !== false)) {
      setAddressNotice('Velune does not currently deliver to this country.')
      return false
    }
    if (code === country) return true
    setCountryUpdating(true)
    try {
      if (await chooseMarket(code)) return true
      setAddressNotice('This delivery country is unavailable.')
      return false
    } catch {
      setAddressNotice('Could not change the delivery country. Try again.')
      return false
    } finally { setCountryUpdating(false) }
  }

  async function useSaved(item: SavedAddress) {
    setSaveMode(undefined)
    touchedAddress.current = true
    setAddressNotice('')
    if (!await switchCountry(item.country)) return
    setAddress({ ...addressFields(item), phone: item.phone || account?.phone || '' })
    setName(item.name)
    setSelectedAddress(item.id)
  }

  async function useLocation(place: GeocodedAddress, automatic: boolean) {
    if ((automatic && touchedAddress.current) || sending || countryUpdating || addressBusy) return
    if (!await switchCountry(place.country)) return 'Check the delivery country or enter your address manually.'
    if (automatic && touchedAddress.current) return
    touchedAddress.current = true
    setSelectedAddress('')
    setSaveMode(undefined)
    setAddress((previous) => ({
      ...(place.country === country ? previous : emptyAddress), phone: previous.phone,
      ...Object.fromEntries(Object.entries(addressFields(place)).filter(([, value]) => value)),
    }))
    return place.address ? 'Address filled. Check the house or flat number and any missing details.' : 'Area filled. Enter the street and house or flat number.'
  }

  function openSave(mode: 'new' | 'update') {
    touchedAddress.current = true
    setSaveError('')
    setAddressNotice('')
    setLabel(mode === 'update' ? savedAddress?.label ?? '' : '')
    setSaveMode(mode)
  }

  function validDelivery() {
    if (!formRef.current?.reportValidity()) return false
    if (!postcodeError(market, draft.postcode)) return true
    setPostalAttempt(country)
    formRef.current.querySelector<HTMLInputElement>('input[name="postcode"]')?.focus()
    return false
  }

  async function saveCurrentAddress() {
    if (!account || saveInFlight.current || !saveMode || !validDelivery()) return
    if (!label.trim()) { setSaveError('Choose an address label or enter a custom name.'); return }
    const fields: AddressDraft = { ...draft, label: label.trim() }
    const id = saveMode === 'update' ? savedAddress?.id : undefined
    const signature = JSON.stringify(fields)
    saveInFlight.current = true
    setAddressBusy(true)
    setSaveError('')
    try {
      if (!id && addressRequest.current?.fields !== signature) addressRequest.current = { fields: signature, id: crypto.randomUUID() }
      const result = await changeAddress({ data: { type: 'save', address: fields, id, requestId: id ? undefined : addressRequest.current?.id } })
      if (!result.ok) { setSaveError(result.message); return }
      if (result.type !== 'save') { setSaveError('Could not load the saved address. Try again.'); return }
      const item = result.value
      setAddresses((current) => {
        const saved = { ...item, is_default: current.find((entry) => entry.id === item.id)?.is_default ?? current.length === 0 }
        return current.some((entry) => entry.id === item.id) ? current.map((entry) => entry.id === item.id ? saved : entry) : [...current, saved]
      })
      setSelectedAddress(item.id)
      setAddress(addressFields(item))
      setName(item.name)
      setSaveMode(undefined)
      addressRequest.current = null
      setAddressNotice(`Saved as “${item.label}”. You can use it at your next checkout.`)
    } catch { setSaveError('Could not save the address. Try again.'); }
    finally { saveInFlight.current = false; setAddressBusy(false) }
  }

  useEffect(() => {
    const lines = JSON.parse(cartSignature) as CartLine[]
    if (!lines.length || !account?.email) return
    const request = ++quoteRequest.current
    const basket = { items: lines, promo: appliedPromo, country }
    setChecking(true)
    setQuotedBasket('')
    void getQuote({ data: basket }).then((result) => {
      if (request !== quoteRequest.current) return
      if (result.ok) {
        setQuote(result.value)
        setQuotedBasket(JSON.stringify(basket))
        setQuoteError('')
      } else {
        setQuoteError(result.message)
      }
    }).catch(() => {
      if (request === quoteRequest.current) setQuoteError('The order total is unavailable. Please try again.')
    }).finally(() => {
      if (request === quoteRequest.current) setChecking(false)
    })
    return () => { quoteRequest.current++ }
  }, [cartSignature, appliedPromo, country, quoteRefresh, account?.email])

  async function applyPromo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextPromo = promo.trim().toUpperCase()
    const request = ++quoteRequest.current
    setChecking(true)
    setQuoteError('')
    try {
      const basket = { items, promo: nextPromo, country }
      const result = await getQuote({ data: basket })
      if (request !== quoteRequest.current) return
      if (result.ok) {
        setQuote(result.value)
        setQuotedBasket(JSON.stringify(basket))
        setAppliedPromo(nextPromo)
        setPromo(nextPromo)
      } else {
        setQuoteError(result.message)
      }
    } catch {
      if (request === quoteRequest.current) setQuoteError('Could not check the promo code. Please try again.')
    } finally {
      if (request === quoteRequest.current) setChecking(false)
    }
  }

  function reviewOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account || !editable || restricted || checking || !quote || quotedBasket !== currentBasket || !validDelivery()) return
    const delivery = { ...addressFields(draft), name: draft.name, email: account.email }
    setOrderError('')
    setReview({ basket: { items, promo: appliedPromo, country }, delivery, quote,
      photos: Object.fromEntries(bag.map(({ product }) => [product.slug, product.image])) })
  }

  const reviewStale = !!review && (JSON.stringify(review.basket) !== currentBasket || quotedBasket !== currentBasket || !quote || quote.total !== review.quote.total || checking)

  async function confirmOrder() {
    if (!review || reviewStale || orderInFlight.current) return
    const payload = { ...review.basket, delivery: review.delivery, payment: 'pay_on_delivery' as const, expected_total: review.quote.total }
    const signature = JSON.stringify(payload)
    orderInFlight.current = true
    setSending(true)
    setOrderError('')
    try {
      if (attempt.current?.payload !== signature) attempt.current = { payload: signature, id: await checkoutRequestId(signature) }
      const result = await placeOrder({ data: { ...payload, request_id: attempt.current.id } })
      if (result.ok) {
        setReceipt(result.value)
        setReview(undefined)
        completeOrder(review.basket.items)
        try { sessionStorage.removeItem('velune-order-attempt') } catch { /* Storage is optional. */ }
        void router.invalidate()
      } else {
        setOrderError(result.message)
      }
    } catch {
      setOrderError('Checkout is unavailable. Try again to confirm your order.')
    } finally {
      orderInFlight.current = false
      setSending(false)
    }
  }

  if (receipt) return (
    <main id="main-content" className="frame confirmation">
      <span className="receipt-icon"><Check size={30} /></span>
      <h1>Order placed</h1>
      <p>Your order is saved. Payment is due on delivery.</p>
      <div className="order-preview confirmation-order"><OrderPreview order={receipt} /></div>
      <Totals quote={receipt} />
      <div className="confirmation-actions"><Link to="/orders/$id" params={{ id: receipt.id }} className="button primary">View order</Link><ReceiptDownload id={receipt.id} /></div>
      <Link to="/search" search={{}} className="checkout-signin">Continue shopping</Link>
    </main>
  )

  if (!ready) return <LoadingScreen message="Preparing your checkout…" />

  if (!items.length) return (
    <main id="main-content" className="frame empty-page">
      <h1>Your bag is empty</h1>
      <Link to="/search" search={{}} className="button primary">Shop the collection</Link>
    </main>
  )

  if (!account) return <AuthGate title="Sign in to check out" description="Your orders and PDF receipts will be available in your account.">
    <Link to="/bag" className="checkout-signin">Back to your bag</Link>
  </AuthGate>

  return (
    <main id="main-content" className="frame checkout-page">
      <h1>Checkout</h1>
      <div className="checkout-grid">
        <form method="post" ref={formRef} onSubmit={reviewOrder} className="checkout-form">
          <h2>Delivery details</h2>
          {addresses.length > 0 && <div className="checkout-saved-addresses" aria-label="Saved delivery addresses">
            {addresses.map((item) => <button type="button" key={item.id} className="saved-address-choice" aria-pressed={selectedAddress === item.id}
              disabled={!editable || !availableMarkets.some((market) => market.code === item.country)} onClick={() => void useSaved(item)}><AddressLabelIcon label={item.label} size={17} /><span><strong>{item.label}{item.is_default ? ' · Default' : ''}</strong><small>{streetLine(item)}, {item.city}{availableMarkets.some((market) => market.code === item.country) ? '' : ' · Delivery unavailable'}</small></span></button>)}
          </div>}
          <LocationControl auto={addressReady && !addresses.some((item) => availableMarkets.some((market) => market.code === item.country))} disabled={!editable} onLocate={useLocation} />
          <label className="field">Full name<input name="name" placeholder="e.g. Asha Patel" value={name ?? account.name} onChange={(event) => { touchedAddress.current = true; setName(event.target.value) }} disabled={!editable} autoComplete="name" maxLength={120} required /></label>
          <label className="field">Email address<input name="email" value={account.email} type="email" readOnly /></label>
          <fieldset className="checkout-country-field" disabled={!editable || !availableMarkets.length}>
            <CountryPicker value={country} label="Delivery country" markets={market.delivery_enabled === false ? [market, ...availableMarkets] : availableMarkets} onChange={(code) => {
              touchedAddress.current = true
              setAddressNotice('')
              void switchCountry(code).then((changed) => { if (changed) { setSelectedAddress(''); setSaveMode(undefined); setAddress((value) => ({ ...emptyAddress, phone: value.phone })) } })
            }} />
          </fieldset>
          {market.delivery_enabled === false && <p className="error" role="alert">Delivery is unavailable in this country. Choose another delivery country.</p>}
          <CheckoutLocation key={country} market={market} value={address} onChange={(value) => { touchedAddress.current = true; setAddressNotice(''); setAddress(value) }} disabled={!editable} submitted={postalAttempt === country} />
          {restricted && <p className="error" role="alert">Velune does not currently deliver to this state or region.</p>}
          <section className="checkout-save-address" aria-labelledby="save-address-title">
            <div className="checkout-save-heading"><BookmarkPlus size={20} aria-hidden="true" /><div><h3 id="save-address-title">Save to address book</h3>
              <p className="muted">{savedMatches ? `Using your saved “${savedAddress?.label}” address.` : 'Save this delivery address to use it on future orders.'}</p></div></div>
            {saveMode ? <fieldset className="checkout-save-editor" disabled={!editable} onKeyDown={(event) => {
              if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'text') {
                event.preventDefault()
                void saveCurrentAddress()
              }
            }}>
              <AddressLabelPicker key={saveMode} value={label} onChange={(value) => { setLabel(value); setSaveError('') }} />
              {saveError && <p className="error" role="alert">{saveError}</p>}
              <div className="address-actions">
                <button type="button" className="button primary" onClick={() => void saveCurrentAddress()}>{addressBusy ? 'Saving…' : saveMode === 'update' ? 'Update saved address' : 'Save address'}</button>
                <button type="button" className="text-button" onClick={() => setSaveMode(undefined)}>Cancel</button>
              </div>
            </fieldset> : <div className="address-actions">
              <button type="button" className="button secondary" disabled={!editable || !addressReady} onClick={() => openSave(savedAddress ? 'update' : 'new')}>
                {savedAddress ? 'Edit saved address' : 'Save this address'}
              </button>
              {savedAddress && <>
                <button type="button" className="text-button" disabled={!editable || !addressReady} onClick={() => openSave('new')}>Save as a new address</button>
                <button type="button" className="text-button" disabled={!editable} onClick={() => {
                  setSelectedAddress(''); setAddress({ ...emptyAddress, phone: account.phone ?? '' }); setName(undefined)
                  setAddressNotice(''); touchedAddress.current = true
                }}>Use a different address</button>
              </>}
            </div>}
            {addressNotice && <p className="address-hint" role="status">{addressNotice}</p>}
          </section>
          <h2>Payment</h2>
          <p className="delivery-payment"><PackageCheck size={22} aria-hidden="true" /><span><strong>Pay on delivery</strong><br />Payment is due when your order arrives.</span></p>
          {orderError && <div><p className="error" role="alert">{orderError}</p><button type="button" className="text-button checkout-signin" onClick={() => refreshQuote((count) => count + 1)}>Refresh order total</button></div>}
          <button className="button primary full" disabled={!editable || restricted || checking || !quote || quotedBasket !== currentBasket}>Review order</button>
        </form>
        <aside className="checkout-summary" aria-labelledby="summary-title">
          <div className="summary-heading"><h2 id="summary-title">Order summary</h2><Link to="/bag" className="icon-button" aria-label="Edit shopping bag"><ShoppingBag size={19} /></Link></div>
          <ul className="bag-list">
            {bag.map(({ product, option, quantity }) => <li key={product.slug + ':' + option} className="bag-line"><img src={product.image} alt="" /><div className="bag-info"><strong>{product.name}</strong><p>{option} · Qty {quantity}</p></div><span>{formatMoney(marketAmount(product.price, market) * quantity, market.currency)}</span></li>)}
          </ul>
          <form className="promo-form" onSubmit={applyPromo}>
            <label className="field">Promo code<input value={promo} onChange={(event) => setPromo(event.target.value)} maxLength={30} placeholder="Enter promo code" /></label>
            <button type="submit" className="button secondary" disabled={checking}>Apply</button>
          </form>
          {appliedPromo && <p className="muted">{appliedPromo} applied. <button className="text-button" onClick={() => { setPromo(''); setAppliedPromo('') }}>Remove</button></p>}
          {quoteError && <p className="error" role="alert">{quoteError}</p>}
          {checking && <p role="status">Calculating total…</p>}
          {quote && quotedBasket === currentBasket && <Totals quote={quote} />}
        </aside>
      </div>
      {review && <CheckoutReview delivery={review.delivery} country={markets.find((item) => item.code === review.basket.country)?.name ?? review.basket.country} quote={review.quote} photos={review.photos} savedLabel={savedMatches ? savedAddress?.label : undefined}
        pending={sending} stale={reviewStale} error={orderError} onBack={() => setReview(undefined)} onConfirm={() => void confirmOrder()} />}
    </main>
  )
}

async function checkoutRequestId(payload: string) {
  const id = crypto.randomUUID()
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    const prior = JSON.parse(sessionStorage.getItem('velune-order-attempt') ?? 'null') as { hash: string; id: string } | null
    if (prior?.hash === hash && typeof prior.id === 'string') return prior.id
    sessionStorage.setItem('velune-order-attempt', JSON.stringify({ hash, id }))
  } catch {
    // The in-memory request reference still protects retries in this page.
  }
  return id
}
