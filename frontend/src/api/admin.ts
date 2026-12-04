import { createServerFn } from '@tanstack/react-start'
import { getCookie, getRequest, setCookie, setResponseHeader } from '@tanstack/react-start/server'
import type { AuthAppearance, Delivery, Fulfillment, HomepageSettings, Market, Product, ProductPhoto, Receipt, Tracking } from './store'
export type { Fulfillment } from './store'
import { requestHeaders } from './auth-headers.server'

export type AdminPermission = 'catalog' | 'orders' | 'marketing' | 'reports'
export type AdminIdentity = { email: string; role: 'owner' | 'manager'; permissions: AdminPermission[]; primary: boolean }
export type StaffDraft = Pick<AdminIdentity, 'email' | 'role' | 'permissions'>
export type StaffMember = AdminIdentity & { status: 'active' | 'invited' | 'expired' | 'disabled' }

export type AdminProduct = Product & { active: boolean }
export type AdminMarket = Market & { region_options: string[] }
export type AdminOrder = Receipt & { reviewed?: boolean; fulfillment?: Fulfillment; placed_at?: string; promo_code?: string | null }
export type AdminOrderDetail = AdminOrder & { mail?: { recipient: string; subject: string; status: string; attempts: number }[]; cancellation?: { reason: string; at: string; source: string }; delivery: Delivery; tracking?: Tracking; timeline?: { stage: Fulfillment; at: string; by: string }[] }
export type Customer = { email: string; name: string; country?: string | null; phone?: string | null; verified_at?: string | null }
type CustomerDetail = Customer & { recent_orders: AdminOrder[]; has_more: boolean }
export type AdminListSearch = { page?: number; q?: string }
export type OrderSearch = AdminListSearch & { stage?: Fulfillment; start?: string; end?: string }
export type ProductChanges = Pick<AdminProduct, 'name' | 'description' | 'price' | 'previous_price' | 'active' | 'category' | 'image' | 'alt' | 'color' | 'badge'> & {
  color_hex?: string | null
  color_group?: string | null
  images?: string[]
  photo_details?: ProductPhoto[]
  expected_active?: boolean
  homepage_priority?: number
  materials_and_care?: string
  fit_notes?: string
  show_on_home?: boolean
  variants: { name: string; stock: number; expected?: number }[]
  removed_variants: { name: string; expected: number }[]
}
export type PromotionChanges = {
  code: string; kind: 'percent' | 'fixed'; value: number; min_subtotal: number;
  max_uses: number | null; starts_at: string | null; ends_at: string | null; active: boolean
}
export type AdminCategory = { id: number; name: string; products: number; icon: string }
export type ProductCopy = { title: string; description: string }
export type Promotion = PromotionChanges & { id: number; used: number; status: 'Disabled' | 'Scheduled' | 'Expired' | 'Used up' | 'Active' }
type Overview = { products: number; published: number; low_stock: number; orders: number; needs_review: number; active_promotions: number }
export type EmailCampaign = { id: string; title: string; created_at: string; total: number; sent: number; failed: number; skipped: number }
export type AdminEmail = { recipients: string[]; subscribers: number; campaigns: EmailCampaign[]; has_more: boolean }
export type CampaignDraft = { id: string; promotion_id: number; title: string; intro: string; product?: string; image?: string; image_alt?: string; preview_text?: string; audience_country?: string; audience_emails?: string[]; staff_copy?: boolean }
export type InventoryChange = { slug: string; option: string; stock: number; expected: number }
type Action =
  | { type: 'login'; email: string; password: string }
  | { type: 'logout' }
  | { type: 'staff-invite'; member: StaffDraft }
  | { type: 'staff-update'; member: StaffDraft; enabled: boolean }
  | { type: 'staff-accept'; token: string; password: string }
  | { type: 'email-recipients'; recipients: string[] }
  | { type: 'email-campaign'; campaign: CampaignDraft }
  | { type: 'product-save'; slug: string; changes: ProductChanges; create: boolean }
  | { type: 'product-publication'; slug: string; active: boolean; expected: boolean }
  | { type: 'auth-appearance-save'; settings: AuthAppearance }
  | { type: 'homepage-save'; settings: HomepageSettings }
  | { type: 'product-delete'; slug: string }
  | { type: 'promotion-save'; id?: number; changes: PromotionChanges }
  | { type: 'promotion-delete'; id: number }
  | { type: 'category-save'; id?: number; name: string; icon?: string }
  | { type: 'category-delete'; id: number; moveTo?: number }
  | { type: 'inventory-batch'; changes: InventoryChange[] }
  | { type: 'inventory-add'; slug: string; name: string; stock: number }
  | { type: 'inventory-delete'; slug: string; option: string }
  | { type: 'order'; id: string; reviewed: boolean }
  | { type: 'fulfillment'; id: string; stage: Fulfillment; expected: Fulfillment; carrier?: string; tracking_number?: string }
  | { type: 'delivery-update'; id: string; expected_stage: Fulfillment; expected_date: string | null; note: string }
  | { type: 'delivery-market'; country: string; enabled: boolean; regions: string[] }
  | { type: 'inventory'; slug: string; option: string; stock: number; expected: number }

function cookie() {
  const secure = process.env.NODE_ENV === 'production' || new URL(getRequest().url).protocol === 'https:'
  return { secure, name: secure ? '__Host-velune_admin' : 'velune_admin' }
}

function saveSession(token: string, maxAge: number) {
  const { name, secure } = cookie()
  setCookie(name, token, { httpOnly: true, secure, sameSite: 'strict', path: '/', maxAge })
}

async function adminRequest(path: string, method = 'GET', body?: unknown) {
  setResponseHeader('Cache-Control', 'private, no-store')
  const token = getCookie(cookie().name)
  const headers = requestHeaders(path === 'login' ? undefined : token)
  if (body) headers.set('Content-Type', 'application/json')
  const base = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'
  return fetch(new URL('/api/admin/' + path, base), {
    method, headers, body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000),
  })
}

export const adminIdentity = createServerFn().handler(async (): Promise<AdminIdentity | null> => {
  setResponseHeader('Cache-Control', 'private, no-store')
  if (!getCookie(cookie().name)) return null
  const response = await adminRequest('me')
  if (response.status === 401) {
    saveSession('', 0)
    return null
  }
  if (!response.ok) throw new Error('Admin service is unavailable.')
  return response.json()
})

async function adminData<T>(path: string): Promise<T> {
  const response = await adminRequest(path)
  if (response.status === 404) throw new Response('Record not found.', { status: 404 })
  if (!response.ok) throw new Error('Could not load admin data.')
  return response.json()
}

export const adminAuthAppearance = createServerFn().handler(() => adminData<AuthAppearance>('auth-appearance'))
export const adminHomepage = createServerFn().handler(() => adminData<HomepageSettings>('homepage'))
export const adminStaff = createServerFn().validator((page: number) => page)
  .handler(({ data }) => adminData<{ staff: StaffMember[]; has_more: boolean }>('staff?page=' + data))

export const adminDeliveryMarkets = createServerFn().handler(() => adminData<AdminMarket[]>('delivery-markets'))
export const adminCategories = createServerFn().handler(() => adminData<AdminCategory[]>('categories'))
export const adminProducts = createServerFn().handler(() => adminData<AdminProduct[]>('products'))
export const adminProduct = createServerFn().validator((slug: string) => slug)
  .handler(({ data }) => adminData<AdminProduct>('products/' + encodeURIComponent(data)))
export const adminOverview = createServerFn().handler(() => adminData<Overview>('overview'))
export const adminEmail = createServerFn().validator((page: number) => page)
  .handler(({ data }) => adminData<AdminEmail>('email?page=' + data))

export type SalesFilters = { start: string; end: string; currency: string; group: 'month' | 'year'; stage?: Fulfillment; page?: number }
type SalesTotals = { sales: number; orders: number; units: number; shipping: number; discount: number; cancelled: number }
type SalesPeriod = SalesTotals & { period: string }
export type SalesReport = { totals: SalesTotals; trend: SalesPeriod[]; periods: SalesPeriod[]; has_more: boolean; top_products: { slug: string; name: string; sales: number; units: number }[] }
export const adminSales = createServerFn().validator((data: SalesFilters) => data)
  .handler(({ data }) => adminData<SalesReport>('sales?' + new URLSearchParams(Object.entries(data).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))))
export const adminPromotions = createServerFn().handler(() => adminData<Promotion[]>('promotions'))
export const adminPromotion = createServerFn().validator((id: string) => id)
  .handler(({ data }) => adminData<Promotion>('promotions/' + encodeURIComponent(data)))

function listParams(search: OrderSearch) {
  const params = new URLSearchParams({ page: String(search.page ?? 1), q: search.q ?? '' })
  if (search.stage) params.set('stage', search.stage)
  if (search.start) params.set('start', search.start)
  if (search.end) params.set('end', search.end)
  return params.toString()
}

export const adminOrders = createServerFn().validator((data: OrderSearch) => data)
  .handler(({ data }) => adminData<{ orders: AdminOrder[]; has_more: boolean }>('orders?' + listParams(data)))
export const adminOrder = createServerFn().validator((id: string) => id)
  .handler(({ data }) => adminData<AdminOrderDetail>('orders/' + encodeURIComponent(data)))
export const adminCustomers = createServerFn().validator((data: AdminListSearch) => data)
  .handler(({ data }) => adminData<{ customers: Customer[]; has_more: boolean }>('customers?' + listParams(data)))
export const adminCustomer = createServerFn().validator((data: { email: string; page: number }) => data)
  .handler(({ data }) => adminData<CustomerDetail>('customers/detail?' + new URLSearchParams({ email: data.email, page: String(data.page) })))

async function mediaRequest<T>(path: 'image' | 'copy' | 'campaign-image' | 'auth-image' | 'homepage-image', form: FormData) {
  setResponseHeader('Cache-Control', 'private, no-store')
  const token = getCookie(cookie().name)
  if (!token) return { ok: false as const, message: 'Administrator sign-in required.' }
  const file = form?.get('image')
  const url = form?.get('url')
  const limit = path === 'copy' ? 3 : 5
  const validFile = file instanceof File && file.size <= limit * 1024 * 1024 && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
  const validUrl = path === 'copy' && typeof url === 'string' && url.length <= 2048 && url.startsWith('https://res.cloudinary.com/')
  if (!validFile && !validUrl) return { ok: false as const, message: `Choose a JPEG, PNG, or WebP image up to ${limit} MB.` }

  try {
    const headers = requestHeaders(token)
    headers.set('Content-Type', validFile ? file.type : 'text/plain')
    const base = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'
    const response = await fetch(new URL('/api/admin/media/' + path, base), {
      method: 'POST', headers, body: validFile ? file : String(url), signal: AbortSignal.timeout(45_000), redirect: 'error',
    })
    if (response.ok) return { ok: true as const, value: (await response.json()) as T }
    const result: { detail?: unknown } = await response.json()
    return { ok: false as const, message: typeof result.detail === 'string' ? result.detail : 'The image could not be processed.' }
  } catch {
    return { ok: false as const, message: 'The image could not be processed. Try again.' }
  }
}

export const uploadProductImage = createServerFn({ method: 'POST' })
  .validator((form: FormData) => form)
  .handler(({ data }) => mediaRequest<{ url: string }>('image', data))

export const uploadAuthImage = createServerFn({ method: 'POST' })
  .validator((form: FormData) => form)
  .handler(({ data }) => mediaRequest<{ url: string }>('auth-image', data))

export const uploadHomepageImage = createServerFn({ method: 'POST' })
  .validator((form: FormData) => form)
  .handler(({ data }) => mediaRequest<{ url: string }>('homepage-image', data))

export const uploadCampaignImage = createServerFn({ method: 'POST' })
  .validator((form: FormData) => form)
  .handler(({ data }) => mediaRequest<{ url: string }>('campaign-image', data))

export const previewCampaign = createServerFn({ method: 'POST' })
  .validator((data: CampaignDraft) => data)
  .handler(async ({ data }) => {
    const response = await adminRequest('email/preview', 'POST', data)
    const result: { html?: string; audience?: number; detail?: unknown } = await response.json()
    if (!response.ok || !result.html) throw new Error(typeof result.detail === 'string' ? result.detail : 'Could not preview the campaign.')
    return { html: result.html, audience: result.audience ?? 0 }
  })

export type ImportResult = { products: number; variants: number; imported: number; errors: { row: number; message: string }[] }
export const importWorkbook = createServerFn({ method: 'POST' }).validator((form: FormData) => form)
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const token = getCookie(cookie().name)
    const file = data.get('workbook')
    if (!token) return { ok: false as const, message: 'Administrator sign-in required.' }
    if (!(file instanceof File) || file.size > 2 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.xlsx')) {
      return { ok: false as const, message: 'Choose an .xlsx workbook up to 2 MB.' }
    }
    const headers = requestHeaders(token)
    headers.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    const base = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'
    const response = await fetch(new URL('/api/admin/product-import?commit=' + (data.get('commit') === '1'), base), {
      method: 'POST', headers, body: file, redirect: 'error', signal: AbortSignal.timeout(25_000),
    })
    if (response.ok) return { ok: true as const, value: await response.json() as ImportResult }
    const result: { detail?: unknown } = await response.json().catch(() => ({}))
    return { ok: false as const, message: typeof result.detail === 'string' ? result.detail : 'Could not import this workbook.' }
  })

export const suggestProductCopy = createServerFn({ method: 'POST' })
  .validator((form: FormData) => form)
  .handler(({ data }) => mediaRequest<ProductCopy>('copy', data))

export const adminAction = createServerFn({ method: 'POST' })
  .validator((data: Action) => data)
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; message: string }> => {
    try {
      let response: Response
      switch (data.type) {
        case 'login':
          response = await adminRequest('login', 'POST', { email: data.email, password: data.password })
          if (response.ok) {
            const result: { session: string; expires_in: number } = await response.json()
            if (getCookie(cookie().name)) await adminRequest('logout', 'POST').catch(() => undefined)
            saveSession(result.session, result.expires_in)
          }
          break
        case 'logout':
          response = await adminRequest('logout', 'POST')
          if (response.ok || response.status === 401) {
            saveSession('', 0)
            return { ok: true }
          }
          break
        case 'staff-invite':
          response = await adminRequest('staff/invite', 'POST', data.member)
          break
        case 'staff-update':
          response = await adminRequest('staff?email=' + encodeURIComponent(data.member.email), 'PATCH', { role: data.member.role, permissions: data.member.permissions, enabled: data.enabled })
          break
        case 'staff-accept':
          response = await adminRequest('staff/accept', 'POST', { token: data.token, password: data.password })
          break
        case 'email-recipients':
          response = await adminRequest('email/recipients', 'PUT', { recipients: data.recipients })
          break
        case 'email-campaign':
          response = await adminRequest('email/campaigns', 'POST', data.campaign)
          break
        case 'product-save':
          response = data.create
            ? await adminRequest('products', 'POST', { ...data.changes, slug: data.slug })
            : await adminRequest('products/' + encodeURIComponent(data.slug), 'PATCH', data.changes)
          break
        case 'product-publication':
          response = await adminRequest('products/' + encodeURIComponent(data.slug) + '/publication', 'PATCH', { active: data.active, expected: data.expected })
          break
        case 'auth-appearance-save':
          response = await adminRequest('auth-appearance', 'PUT', data.settings)
          break
        case 'homepage-save':
          response = await adminRequest('homepage', 'PUT', data.settings)
          break
        case 'product-delete':
          response = await adminRequest('products/' + encodeURIComponent(data.slug), 'DELETE')
          break
        case 'promotion-save':
          response = data.id === undefined
            ? await adminRequest('promotions', 'POST', data.changes)
            : await adminRequest('promotions/' + encodeURIComponent(data.id), 'PATCH', data.changes)
          break
        case 'promotion-delete':
          response = await adminRequest('promotions/' + encodeURIComponent(data.id), 'DELETE')
          break
        case 'category-save':
          response = data.id === undefined
            ? await adminRequest('categories', 'POST', { name: data.name, icon: data.icon })
            : await adminRequest('categories/' + encodeURIComponent(data.id), 'PATCH', { name: data.name, icon: data.icon })
          break
        case 'category-delete':
          response = await adminRequest('categories/' + encodeURIComponent(data.id) + (data.moveTo ? '?move_to=' + encodeURIComponent(data.moveTo) : ''), 'DELETE')
          break
        case 'inventory-batch':
          response = await adminRequest('inventory', 'PATCH', { changes: data.changes })
          break
        case 'inventory-add':
          response = await adminRequest('inventory/' + encodeURIComponent(data.slug) + '/variants', 'POST', { name: data.name, stock: data.stock })
          break
        case 'inventory-delete':
          response = await adminRequest('inventory/' + encodeURIComponent(data.slug) + '/variants?option=' + encodeURIComponent(data.option), 'DELETE')
          break
        case 'inventory':
          response = await adminRequest('inventory/' + encodeURIComponent(data.slug), 'PATCH', { option: data.option, stock: data.stock, expected: data.expected })
          break
        case 'delivery-market':
          response = await adminRequest('delivery-markets/' + encodeURIComponent(data.country), 'PATCH', { enabled: data.enabled, regions: data.regions })
          break
        case 'delivery-update':
          response = await adminRequest('orders/' + encodeURIComponent(data.id) + '/delivery', 'PATCH', { expected_stage: data.expected_stage, expected_date: data.expected_date, note: data.note })
          break
        case 'fulfillment':
          response = await adminRequest('orders/' + encodeURIComponent(data.id) + '/fulfillment', 'PATCH', { stage: data.stage, expected: data.expected, carrier: data.carrier, tracking_number: data.tracking_number })
          break
        case 'order':
          response = await adminRequest('orders/' + encodeURIComponent(data.id), 'PATCH', { reviewed: data.reviewed })
          break
        default:
          return { ok: false, message: 'Invalid admin action.' }
      }
      if (response.ok) return { ok: true }
      const error: { detail?: unknown } = await response.json()
      const issue: { loc?: string[]; msg?: string } | undefined = Array.isArray(error.detail) ? error.detail[0] : undefined
      const field = issue?.loc?.slice(1).join(' ').replaceAll('_', ' ')
      const message = issue?.msg?.replace(/^Value error, /, '')
      return { ok: false, message: typeof error.detail === 'string' ? error.detail : message ? [field, message].filter(Boolean).join(' · ') : 'Review the values and try again.' }
    } catch {
      return { ok: false, message: 'Admin service is unavailable. Try again.' }
    }
  })
