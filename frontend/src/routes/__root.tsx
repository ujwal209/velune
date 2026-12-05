import { HeadContent, Link, Outlet, Scripts, createRootRoute, useRouterState } from '@tanstack/react-router'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import { useState } from 'react'
import { isAdminPath } from '../admin/path'
import { loadAccount } from '../api/account'
import { loadTheme } from '../api/theme'
import type { Theme } from '../api/theme'
import { loadAuthAppearance, loadStoreCatalog } from '../api/store'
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
  beforeLoad: ({ location, matches }): { reloadStorefront: boolean } => {
    const previous = matches[0]?.loaderData
    const hadStorefront = !!(previous && typeof previous === 'object' && 'storefront' in previous)
    return { reloadStorefront: !!previous && hadStorefront === isAdminPath(location.pathname) }
  },
  shouldReload: ({ context }) => context.reloadStorefront || undefined,
  loader: {
    staleReloadMode: 'blocking',
    handler: async ({ location }) => {
      if (isAdminPath(location.pathname)) return { theme: await loadTheme() }
      const [catalog, account, theme, authAppearance] = await Promise.all([
        loadStoreCatalog(), loadAccount(), loadTheme(), loadAuthAppearance(),
      ])
      return { theme, storefront: { ...catalog, account, authAppearance } }
    },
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
  const { storefront } = Route.useLoaderData()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  if (isAdminPath(pathname)) return <Outlet />
  if (!storefront) return <LoadingScreen />
  return (
    <CategoryIcons.Provider value={storefront.categoryIcons}><ShopProvider {...storefront}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header />
      <Outlet />
      <Footer />
      <ShopPanel />
      <CookieBanner />
      <CustomerAuthModal appearance={storefront.authAppearance} />
      <CatalogAssistant key={storefront.account?.email ?? 'guest'} />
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
