import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Account } from '../api/account'
import { defaultMarket, setCookieChoice, setStoreMarket } from '../api/store'
import type { CartLine, CookieChoice, Market, Product } from '../api/store'

const formatters = new Map<string, Intl.NumberFormat>()

export function formatMoney(amount: number, currency: string) {
  const decimals = amount % 100 === 0 ? 0 : 2
  const key = currency + decimals
  let formatter = formatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', {
      style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals,
    })
    formatters.set(key, formatter)
  }
  return formatter.format(amount / 100)
}

export function marketAmount(rupees: number, market: Market) {
  return Math.floor((rupees * market.rate + 50) / 100)
}

export type AuthScreen = 'signin' | 'signup' | 'verify' | 'forgot' | 'reset'
export type AuthRequest = { screen?: AuthScreen; destination?: 'checkout' | 'orders' | 'profile' | 'addresses' }

type Panel = 'bag' | 'menu' | 'market' | null
type StoredShop = { bag: CartLine[]; saved: string[] }
const emptyShop: StoredShop = { bag: [], saved: [] }
const storageKey = 'velune-shop-v1'

function recoverShop(): StoredShop {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<StoredShop> | null
    return {
      bag: Array.isArray(data?.bag) ? data.bag.filter((line) =>
        line && typeof line.slug === 'string' && typeof line.option === 'string' &&
        Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 10) : [],
      saved: Array.isArray(data?.saved) ? data.saved.filter((slug) => typeof slug === 'string') : [],
    }
  } catch {
    return emptyShop
  }
}

type ShopData = { products: Product[]; categories: string[]; markets: Market[]; country: string | null; account: Account | null; cookieChoice: CookieChoice | null; preview?: boolean }

function useShopState({ products, categories, markets, country, account, cookieChoice: initialCookieChoice, preview = false }: ShopData) {
  const [stored, setStored] = useState(emptyShop)
  const [ready, setReady] = useState(false)
  const [panel, setPanel] = useState<Panel>(null)
  const [auth, setAuth] = useState<AuthRequest>()
  const openAuth = useCallback((request: AuthRequest = {}) => { setPanel(null); setAuth(request) }, [])
  const closeAuth = useCallback(() => setAuth(undefined), [])
  const [selection, setSelection] = useState<string>()
  const [choice, setChoice] = useState<CookieChoice>()
  const [cookieSettingsOpen, setCookieSettingsOpen] = useState(false)
  const cookieChoice = choice ?? initialCookieChoice
  const savedCountry = cookieChoice === 'preferences' ? country : null
  const market = markets.find((item) => item.code === (selection ?? savedCountry ?? account?.country)) ?? defaultMarket

  useEffect(() => {
    if (!preview) setStored(recoverShop())
    setReady(true)
  }, [preview])

  useEffect(() => {
    if (!ready || preview) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(stored))
    } catch {
      // This session still works if browser storage is unavailable.
    }
  }, [preview, ready, stored])

  async function saveCookieChoice(next: CookieChoice) {
    const saved = await setCookieChoice({ data: { choice: next, country: market.code } })
    if (!saved) throw new Error('Could not save cookie choice')
    if (next === 'essential' && savedCountry) setSelection((current) => current ?? savedCountry)
    setChoice(next)
    setCookieSettingsOpen(false)
  }

  async function chooseMarket(code: string) {
    if (await setStoreMarket({ data: code })) {
      setSelection(code)
      return true
    }
    return false
  }

  function changeQuantity(product: Product, option: string, delta: number) {
    const limit = Math.min(product.variants.find((variant) => variant.name === option)?.stock ?? 0, 10)
    setStored((current) => {
      const previous = current.bag.find((line) => line.slug === product.slug && line.option === option)
      const quantity = (previous?.quantity ?? 0) + delta
      if (delta > 0 && quantity > limit) return current
      if (!previous) return { ...current, bag: [...current.bag, { slug: product.slug, option, quantity }] }
      return {
        ...current,
        bag: quantity > 0
          ? current.bag.map((line) => line === previous ? { ...line, quantity } : line)
          : current.bag.filter((line) => line !== previous),
      }
    })
  }

  function toggleSave(slug: string) {
    setStored((current) => ({
      ...current,
      saved: current.saved.includes(slug) ? current.saved.filter((id) => id !== slug) : [...current.saved, slug],
    }))
  }

  function completeOrder(purchased: CartLine[]) {
    setStored((current) => ({
      ...current,
      bag: current.bag.flatMap((line) => {
        const bought = purchased.find((item) => item.slug === line.slug && item.option === line.option)
        const quantity = line.quantity - (bought?.quantity ?? 0)
        return quantity > 0 ? [{ ...line, quantity }] : []
      }),
    }))
  }

  const bag = stored.bag.flatMap((line) => {
    const product = products.find((item) => item.slug === line.slug)
    return product ? [{ ...line, product }] : []
  })

  return {
    ...stored, bag, ready, panel, setPanel, products, categories, markets, market, account, chooseMarket,
    changeQuantity, toggleSave, completeOrder, auth, openAuth, closeAuth,
    cookieChoice, cookieSettingsOpen, saveCookieChoice,
    openCookieSettings: () => setCookieSettingsOpen(true),
    closeCookieSettings: () => setCookieSettingsOpen(false),
  }
}

const ShopContext = createContext<ReturnType<typeof useShopState> | null>(null)

export function ShopProvider({ children, ...data }: ShopData & { children: ReactNode }) {
  const shop = useShopState(data)
  return <ShopContext.Provider value={shop}>{children}</ShopContext.Provider>
}

export function useShop() {
  const shop = useContext(ShopContext)
  if (!shop) throw new Error('ShopProvider is required')
  return shop
}
