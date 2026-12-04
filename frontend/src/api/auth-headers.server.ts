import { getCookie, getRequest } from '@tanstack/react-start/server'
import { isIP } from 'node:net'

export function customerCookieNames() {
  const secure = process.env.NODE_ENV === 'production' || new URL(getRequest().url).protocol === 'https:'
  return { secure, session: secure ? '__Host-velune_session' : 'velune_session', challenge: secure ? '__Host-velune_challenge' : 'velune_challenge' }
}

export function customerSession() {
  return getCookie(customerCookieNames().session)
}

export function requestHeaders(session?: string) {
  const headers = new Headers()
  if (session) headers.set('Authorization', `Bearer ${session}`)
  const proxySecret = process.env.AUTH_PROXY_SECRET
  const header = process.env.AUTH_CLIENT_IP_HEADER
  const supplied = header ? getRequest().headers.get(header)?.trim() : undefined
  // Only enable a header that the deployment's trusted edge overwrites.
  if (proxySecret && supplied && isIP(supplied)) {
    headers.set('X-Velune-Proxy', proxySecret)
    headers.set('X-Velune-Client-IP', supplied)
  }
  return headers
}
