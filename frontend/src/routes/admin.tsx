import { Outlet, createFileRoute } from '@tanstack/react-router'
import { AdminLoadingScreen } from '../shop/loading-screen'

export const Route = createFileRoute('/admin')({
  head: () => ({ meta: [{ title: 'Velune Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  ssr: false,
  pendingComponent: AdminLoadingScreen,
  pendingMs: 0,
  pendingMinMs: 0,
  component: Outlet,
})
