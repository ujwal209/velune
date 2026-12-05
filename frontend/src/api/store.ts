import { createServerFn } from '@tanstack/react-start'
import { getCookie, setCookie, setResponseHeader } from '@tanstack/react-start/server'

import { customerSession, requestHeaders } from './auth-headers.server'

export type AuthAppearance = {
  layout: 'image-left' | 'image-right' | 'form-only'
  image: string | null
  image_alt: string
  focal_point: 'top' | 'center' | 'bottom'
  heading: string
  caption: string
  show_mobile_image: boolean
}

export const defaultAuthAppearance: AuthAppearance = {
  layout: 'image-left', image: null, image_alt: '', focal_point: 'center',
  heading: 'The everyday edit', caption: 'Considered pieces for every day.', show_mobile_image: true,
}

export const loadAuthAppearance = createServerFn().handler(() =>
  api<AuthAppearance>('/api/auth-appearance').catch(() => defaultAuthAppearance))

export type HomepagePromotion = {
  title: string; text: string; image: string | null; image_alt: string
  enabled: boolean; eyebrow: string; action_label: string
  destination: 'auto' | 'catalog' | 'offers' | 'in-stock' | 'category' | 'product' | 'about'
  destination_value: string
}
export type HomepageSection = 'promotions' | 'collections' | 'featured' | 'services'
export type HomepageShortcut = 'delivery' | 'orders' | 'favourites'
export type HomepageSettings = {
  layout: 'market' | 'banner' | 'catalog'
  hero: HomepagePromotion
  offer: HomepagePromotion
  collection: HomepagePromotion
  show_collections: boolean
  show_featured: boolean
  featured_count: number
  section_order: HomepageSection[]
  category_tiles: Record<string, HomepagePromotion>
  collections_title: string
  collections_eyebrow: string
  featured_title: string
  show_services: boolean
  shortcuts: Partial<Record<HomepageShortcut, HomepagePromotion>>
  collections_link: HomepagePromotion
  category_order: string[]
  featured_link: HomepagePromotion
  featured_products: string[]
}
export const defaultPromotion: HomepagePromotion = { title: '', text: '', image: null, image_alt: '', enabled: true, eyebrow: '', action_label: '', destination: 'auto', destination_value: '' }
export const defaultHomepage: HomepageSettings = {
  layout: 'market', hero: defaultPromotion, offer: defaultPromotion, collection: defaultPromotion,
  show_collections: true, show_featured: true, featured_count: 3, section_order: [], category_tiles: {},
  collections_title: '', collections_eyebrow: '', featured_title: '', show_services: true, shortcuts: {},
  collections_link: defaultPromotion, category_order: [],
  featured_link: defaultPromotion, featured_products: [],
}
export const loadHomepage = createServerFn().handler(() => api<HomepageSettings>('/api/homepage').catch(() => defaultHomepage))

export type ProductPhoto = { url: string; alt: string; caption: string }

export type Product = {
  slug: string
  name: string
  category: string
  price: number
  previous_price: number | null
  image: string
  images?: string[]
  photo_details?: ProductPhoto[]
  homepage_priority?: number
  materials_and_care?: string
  fit_notes?: string
  show_on_home?: boolean
  alt: string
  color: string
  color_hex?: string | null
  color_group?: string | null
  description: string
  badge: string | null
  variants: { name: string; stock: number }[]
}

export type Market = {
  code: string; name: string; currency: string; rate: number; shipping: number; free_from: number; postcode: string | null; postcode_example: string | null; region_required: boolean; postal_lookup: boolean; delivery_enabled?: boolean; delivery_regions?: string[]
}
export type CookieChoice = 'essential' | 'preferences'
export type CartLine = { slug: string; option: string; quantity: number }
export type Basket = { items: CartLine[]; promo: string; country: string }
type LocationFields = { address: string; city: string; state: string; postcode: string }
type DeliveryDetails = { house: string; building: string; landmark: string; phone: string }
export type Delivery = LocationFields & Partial<DeliveryDetails> & { name: string; email: string }
export type Quote = {
  items: (CartLine & { name: string; unit_price: number; image?: string })[]
  subtotal: number
  shipping: number
  discount: number
  total: number
  currency: string
  country: string
}
export type Receipt = Quote & { expected_delivery_date?: string | null; delivery_updates?: { at: string; date: string | null; note: string }[]; id: string; status: string; placed_at?: string; payment?: 'pay_on_delivery' }
export type Fulfillment = 'unfulfilled' | 'processing' | 'shipped' | 'out_for_delivery' | 'delivered' | 'cancelled'
export type Tracking = { carrier: string; number: string }
export type CustomerOrder = Receipt & { delivery: Delivery; cancellation?: { reason: string; at: string }; fulfillment?: Fulfillment; progress: { stage: Fulfillment; at: string }[]; tracking?: Tracking }
export type AddressFields = LocationFields & DeliveryDetails
export type AddressDraft = AddressFields & { name: string; label: string; country: string }
export type SavedAddress = Omit<AddressDraft, keyof DeliveryDetails> & Partial<DeliveryDetails> & { id: string; is_default: boolean }
export type GeocodedAddress = LocationFields & { house: string; label: string; country: string; provider?: 'geoapify' | 'photon' }
type Checkout = Basket & { delivery: Delivery; payment: 'pay_on_delivery'; request_id: string; expected_total: number }

export const defaultMarket: Market = {
  code: 'IN', name: 'India', currency: 'INR', rate: 10000, shipping: 9900, free_from: 249900, postcode: '^[1-9][0-9]{5}$', postcode_example: '560001', region_required: true, postal_lookup: true,
}

async function api<T>(path: string, body?: unknown, session?: string, method = body ? 'POST' : 'GET'): Promise<T> {
  const headers = requestHeaders(session)
  if (body) headers.set('Content-Type', 'application/json')
  const base = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'
  const response = await fetch(new URL(path, base), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(path.endsWith('/assistant') ? 11_000 : path.startsWith('/api/addresses/') ? 13_000 : 6_000),
    cache: 'no-store',
  })
  if (!response.ok) {
    const error: { detail?: unknown } = await response.json().catch(() => ({}))
    throw new Error(typeof error.detail === 'string' ? error.detail : 'Please check your details and try again.')
  }
  return response.json() as Promise<T>
}

async function attempt<T>(request: Promise<T>) {
  try {
    return { ok: true as const, value: await request }
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : 'Please try again.' }
  }
}

export type AddressPlace = { city: string; region: string }

export const suggestAddress = createServerFn()
  .validator((data: { country: string; field: 'city' | 'region'; q: string; region: string }) => data)
  .handler(({ data }) => attempt(api<AddressPlace[]>('/api/addresses/suggestions?' + new URLSearchParams(data))))

export const lookupPostcode = createServerFn()
  .validator((data: { country: string; postcode: string }) => data)
  .handler(({ data }) => attempt(api<{ postcode: string; places: AddressPlace[]; unavailable?: boolean; error?: string }>(
    '/api/addresses/postal-code?' + new URLSearchParams(data),
  )))

const getProducts = () => api<Product[]>('/api/products')
export const loadProducts = createServerFn().handler(getProducts)

const consentCookie = 'velune_cookie_choice'
const countryCookie = 'velune_country'
const preferenceLifetime = 180 * 86400

function readCookieChoice(): CookieChoice | null {
  const choice = getCookie(consentCookie)
  return choice === 'essential' || choice === 'preferences' ? choice : null
}

function writePreference(name: string, value: string, maxAge = preferenceLifetime) {
  setCookie(name, value, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge,
  })
}

export const loadStoreCatalog = createServerFn().handler(async () => {
  setResponseHeader('Cache-Control', 'private, no-store')
  const [products, categories, categoryIcons, markets] = await Promise.all([
    getProducts().catch(() => []),
    api<string[]>('/api/categories').catch(() => []),
    api<Record<string, string>>('/api/category-icons').catch(() => ({})),
    api<Market[]>('/api/markets').catch(() => [defaultMarket]),
  ])
  const cookieChoice = readCookieChoice()
  const preference = cookieChoice === 'preferences' ? getCookie(countryCookie) : undefined
  return {
    products, categoryIcons, markets, cookieChoice,
    categories: categories.length ? categories : [...new Set(products.map((product) => product.category))],
    country: markets.find((market) => market.code === preference)?.code ?? null,
  }
})

export const setStoreMarket = createServerFn({ method: 'POST' })
  .validator((country: string) => country)
  .handler(async ({ data }) => {
    const markets = await api<Market[]>('/api/markets')
    const market = markets.find((item) => item.code === data)
    if (!market) return false
    if (readCookieChoice() === 'preferences') writePreference(countryCookie, market.code)
    return true
  })

export const setCookieChoice = createServerFn({ method: 'POST' })
  .validator((data: { choice: CookieChoice; country: string }) => data)
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    if (data?.choice !== 'essential' && data?.choice !== 'preferences') return false

    if (data.choice === 'preferences') {
      const markets = await api<Market[]>('/api/markets').catch(() => [defaultMarket])
      const market = markets.find((item) => item.code === data.country)
      if (!market) return false
      writePreference(countryCookie, market.code)
    } else {
      writePreference(countryCookie, '', 0)
    }
    writePreference(consentCookie, data.choice)
    return true
  })

export const getQuote = createServerFn({ method: 'POST' })
  .validator((data: Basket) => data)
  .handler(({ data }) => attempt(api<Quote>('/api/quote', data)))

export const placeOrder = createServerFn({ method: 'POST' })
  .validator((data: Checkout) => data)
  .handler(({ data }) => attempt(privateApi<Receipt>('/api/orders', data)))

function privateApi<T>(path: string, body?: unknown, method?: string) {
  setResponseHeader('Cache-Control', 'private, no-store')
  const session = customerSession()
  if (!session) return Promise.reject(new Error('Sign in to continue.'))
  return api<T>(path, body, session, method)
}

export const suggestStreet = createServerFn({ method: 'POST' })
  .validator((data: { country: string; q: string; city: string; state: string; postcode: string }) => data)
  .handler(({ data }) => attempt(privateApi<GeocodedAddress[]>('/api/addresses/street', data)))

export const locateAddress = createServerFn({ method: 'POST' })
  .validator((data: { latitude: number; longitude: number; accuracy: number }) => data)
  .handler(({ data }) => attempt(privateApi<GeocodedAddress & { alternatives: GeocodedAddress[]; approximate: boolean }>('/api/addresses/reverse', data)))

export const loadAddresses = createServerFn().handler(() => attempt(privateApi<SavedAddress[]>('/api/me/addresses')))

type AddressAction = { type: 'save'; address: AddressDraft; id?: string; requestId?: string } | { type: 'remove' | 'default'; id: string }
export const changeAddress = createServerFn({ method: 'POST' })
  .validator((data: AddressAction) => data)
  .handler(async ({ data }) => {
    const path = '/api/me/addresses' + (data.id ? '/' + encodeURIComponent(data.id) : '')
    if (data.type === 'save') {
      const request = !data.id && data.requestId ? '?request_id=' + encodeURIComponent(data.requestId) : ''
      const result = await attempt(privateApi<Omit<SavedAddress, 'is_default'>>(path + request, data.address, data.id ? 'PUT' : 'POST'))
      return { ...result, type: 'save' as const }
    }
    const result = await attempt(privateApi<{ id: string }>(path + (data.type === 'default' ? '/default' : ''), undefined, data.type === 'default' ? 'POST' : 'DELETE'))
    return { ...result, type: data.type }
  })

export const loadCustomerOrders = createServerFn()
  .validator((page: number) => page)
  .handler(({ data }) => attempt(privateApi<{ orders: Receipt[]; has_more: boolean }>('/api/me/orders?page=' + encodeURIComponent(data))))

export const loadCustomerOrder = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => attempt(privateApi<CustomerOrder>('/api/me/orders/' + encodeURIComponent(data))))
export const cancelCustomerOrder = createServerFn({ method: 'POST' })
  .validator((data: { id: string; reason: string }) => data)
  .handler(({ data }) => attempt(privateApi<{ status: string }>('/api/me/orders/' + encodeURIComponent(data.id) + '/cancel', { reason: data.reason })))
export type AssistantDestination = 'shop' | 'offers' | 'bag' | 'checkout' | 'favourites' | 'account' | 'addresses' | 'orders' | 'sign-in' | 'about' | 'privacy'
export type AssistantOrder = {
  id: string
  status: string
  placed_at?: string | null
  currency: string
  total: number
  items: { name: string; image?: string | null }[]
}
export type AssistantReply = {
  answer: string
  products: string[]
  links?: AssistantDestination[]
  orders?: AssistantOrder[]
  topic?: 'bag' | 'favourites'
  source?: 'store' | 'ai' | 'catalog'
  turn_id?: string
  chat?: AssistantChat
}
export type AssistantChat = { id: string; title: string; updated_at: string }
export type AssistantTurn = AssistantReply & { id: string; question: string; country: string }
export type AssistantHistory = AssistantChat & { replies: AssistantTurn[] }

export const askCatalog = createServerFn({ method: 'POST' })
  .validator((data: { question: string; country: string; focus?: string; order_focus?: string; chat_id?: string; bag?: CartLine[]; saved?: string[]; topic?: AssistantReply['topic']; prior_questions?: string[] }) => data)
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const session = customerSession()
    if (session) {
      const result = await attempt(api<AssistantReply>('/api/me/assistant', data, session))
      if (result.ok || data.chat_id || result.message !== 'Please sign in.') return result
    }
    if (data.chat_id) return { ok: false as const, message: 'Sign in again to use saved chats.' }
    return attempt(api<AssistantReply>('/api/catalog/assistant', data))
  })

export const loadAssistantChats = createServerFn().handler(() => {
  setResponseHeader('Cache-Control', 'private, no-store')
  return attempt(privateApi<AssistantChat[]>('/api/me/assistant/chats'))
})

export const loadAssistantChat = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    return attempt(privateApi<AssistantHistory>('/api/me/assistant/chats/' + encodeURIComponent(data)))
  })

export const changeAssistantChat = createServerFn({ method: 'POST' })
  .validator((data: { type: 'create' } | { type: 'delete'; id: string }) => data)
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    if (data.type === 'create') {
      return { type: 'create' as const, ...await attempt(privateApi<AssistantChat>('/api/me/assistant/chats', {}, 'POST')) }
    }
    return { type: 'delete' as const, ...await attempt(privateApi<{ id: string }>('/api/me/assistant/chats/' + encodeURIComponent(data.id), undefined, 'DELETE')) }
  })
