import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { isAdminPath } from './admin/path'
import { routeTree } from './routeTree.gen'
import { LoadingScreen } from './shop/loading-screen'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: LoadingScreen,
    defaultPendingMs: 250,
    defaultPendingMinMs: 230,
    defaultViewTransition: {
      types: ({ pathChanged, fromLocation, toLocation }) => pathChanged
        && !isAdminPath(toLocation.pathname) && !(fromLocation && isAdminPath(fromLocation.pathname))
        && typeof window !== 'undefined'
        && window.matchMedia('(prefers-reduced-motion: no-preference)').matches ? ['page-change'] : false,
    },
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
