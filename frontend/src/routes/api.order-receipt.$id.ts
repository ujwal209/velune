import { createFileRoute } from '@tanstack/react-router'
import { customerSession } from '../api/auth-headers.server'

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

export const Route = createFileRoute('/api/order-receipt/$id')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const inline = new URL(request.url).searchParams.get('preview') === '1'
        const token = customerSession()
        if (!token) return new Response('Sign in to download your receipt.', { status: 401, headers: privateHeaders })
        if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.id)) {
          return new Response('Receipt not found.', { status: 404, headers: privateHeaders })
        }
        try {
          const base = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'
          const upstream = await fetch(new URL('/api/me/orders/' + params.id + '/receipt', base), {
            headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
            redirect: 'error', signal: AbortSignal.timeout(12_000),
          })
          if (upstream.status === 401) return new Response('Sign in to download your receipt.', { status: 401, headers: privateHeaders })
          if (upstream.status === 404) return new Response('Receipt not found.', { status: 404, headers: privateHeaders })
          if (upstream.ok && upstream.headers.get('Content-Type') === 'application/pdf') {
            return new Response(upstream.body, { headers: {
              ...privateHeaders, 'Content-Type': 'application/pdf',
              'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="velune-receipt-${params.id}.pdf"`,
            } })
          }
        } catch {
          // Keep upstream failures private and return a retryable download error.
        }
        return new Response('Receipt download is temporarily unavailable.', { status: 503, headers: privateHeaders })
      },
    },
  },
})
