import { HeadContent, Link, Outlet, Scripts, createRootRoute, useRouterState } from '@tanstack/react-router'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import { useState } from 'react'
import { loadAccount } from '../api/account'
import { loadTheme } from '../api/theme'
import type { Theme } from '../api/theme'
import { loadAuthAppearance, loadCategories, loadCategoryIcons, loadMarkets, loadProducts } from '../api/store'
import { Footer, Header, ShopPanel } from '../shop/components'
import { CategoryIcons } from '../shop/category-icon'
import { CatalogAssistant } from '../shop/catalog-assistant'
import { CustomerAuthModal } from '../shop/auth-modal'
import { CookieBanner } from '../shop/cookie-banner'
import { LoadingScreen } from '../shop/loading-screen'
import { ThemeProvider } from '../shop/theme'
import { ShopProvider } from '../shop/state'
import appCss from '../styles.css?url'

export const Route = createRootRoute({
  loader: async () => {
    const [products, marketData, account, categories, theme, categoryIcons, authAppearance] = await Promise.all([
      loadProducts().catch(() => []), loadMarkets(), loadAccount(), loadCategories().catch(() => []), loadTheme(), loadCategoryIcons().catch(() => ({})), loadAuthAppearance(), 
    ])
    return { products, categoryIcons, authAppearance, categories: categories.length ? categories : [...new Set(products.map((product) => product.category))], markets: marketData.markets, country: marketData.selected, cookieChoice: marketData.cookieChoice, account, theme }
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Velune — The Everyday Edit' },
      { name: 'description', content: 'Considered clothing, accessories, jewellery and beauty for every day.' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/velune.svg', type: 'image/svg+xml' },
    ],
  }),
  component: StoreLayout,
  pendingComponent: LoadingScreen,
  shellComponent: RootDocument,
  notFoundComponent: () => <main className="frame empty-page"><h1>Page not found</h1><Link to="/" className="button primary">Back to Velune</Link></main>,
})

function StoreLayout() {
  const data = Route.useLoaderData()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return <Outlet />
  return (
    <CategoryIcons.Provider value={data.categoryIcons}><ShopProvider {...data}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header />
      <Outlet />
      <Footer />
      <ShopPanel />
      <CookieBanner />
      <CustomerAuthModal appearance={data.authAppearance} />
      <CatalogAssistant key={data.account?.email ?? 'guest'} />
    </ShopProvider></CategoryIcons.Provider>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const initialTheme = useRouterState({ select: (state) => state.matches.find((match) => match.routeId === '__root__')?.loaderData?.theme })
  const [selection, setSelection] = useState<Theme>()
  const theme = selection ?? initialTheme
  return (
    <html lang="en" data-theme={theme}>
      <head><HeadContent /></head>
      <body><ThemeProvider theme={theme} setTheme={setSelection}><MotionConfig reducedMotion="user" transition={{ duration: .22, ease: 'easeOut' }}><LazyMotion features={domAnimation}>{children}</LazyMotion></MotionConfig></ThemeProvider><Scripts /></body>
    </html>
  )
}
