import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { isAdminPath } from './admin/path'

export default createServerEntry({
  async fetch(request, options) {
    const url = new URL(request.url)
    const adminHost = process.env.ADMIN_HOST?.trim().toLowerCase()
    const isAdminHost = url.hostname === adminHost || (process.env.NODE_ENV !== 'production' && url.hostname === 'admin.localhost')
    const adminPath = isAdminPath(url.pathname)

    if (isAdminHost && url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(null, { status: 302, headers: { Location: '/admin', 'Cache-Control': 'private, no-store' } })
    }
    if (isAdminHost && !adminPath && request.headers.get('accept')?.includes('text/html')) {
      return new Response('Page not found', { status: 404 })
    }

    const response = await handler.fetch(request, options)
    if (adminPath) {
      const headers = new Headers(response.headers)
      headers.set('Cache-Control', 'private, no-store')
      headers.set('X-Robots-Tag', 'noindex')
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    }
    return response
  },
})
