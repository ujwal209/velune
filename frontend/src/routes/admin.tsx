import { Outlet, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/admin')({
  head: () => ({ meta: [{ title: 'Velune Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Outlet,
})
