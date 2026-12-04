import { createServerFn } from '@tanstack/react-start'
import { getCookie, setCookie, setResponseHeader } from '@tanstack/react-start/server'
import { customerCookieNames, customerSession, requestHeaders } from './auth-headers.server'

export type Account = { name: string; email: string; country: string; phone: string | null; avatar?: string | null; marketing_opt_in?: boolean }
export type Profile = Pick<Account, 'name' | 'country' | 'phone'>

type Action =
  | { type: 'register'; form: Profile & { email: string; password: string } }
  | { type: 'login'; form: { email: string; password: string } }
  | { type: 'forgot'; form: { email: string } }
  | { type: 'verify'; form: { code: string } }
  | { type: 'reset'; form: { code: string; password: string } }
  | { type: 'profile'; form: Profile & { marketing_opt_in?: boolean } }
  | { type: 'resend' | 'logout' }

type AuthResult =
  | { ok: true; user?: Account; resendIn?: number }
  | { ok: false; message: string; retryAfter?: number }

type AuthResponse = { detail?: unknown; user?: Account; session?: string; challenge?: string; expires_in?: number; resend_in?: number }

const settings = {
  register: { path: 'register', method: 'POST' },
  login: { path: 'login', method: 'POST' },
  forgot: { path: 'forgot-password', method: 'POST' },
  verify: { path: 'verify-email', method: 'POST' },
  reset: { path: 'reset-password', method: 'POST' },
  profile: { path: 'me', method: 'PATCH' },
  resend: { path: 'resend', method: 'POST' },
  logout: { path: 'logout', method: 'POST' },
} as const

function authCookie(name: string, value: string, maxAge: number, secure: boolean) {
  setCookie(name, value, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge })
}

async function authRequest(path: string, method: string, payload?: unknown, session?: string) {
  const base = process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'
  const headers = requestHeaders(session)
  if (payload) headers.set('Content-Type', 'application/json')
  return fetch(new URL('/api/auth/' + path, base), {
    method,
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
  })
}

export const loadAccount = createServerFn().handler(async (): Promise<Account | null> => {
  const names = customerCookieNames()
  const session = getCookie(names.session)
  if (!session) return null

  setResponseHeader('Cache-Control', 'private, no-store')
  try {
    const response = await authRequest('me', 'GET', undefined, session)
    if (response.status === 401) authCookie(names.session, '', 0, names.secure)
    if (!response.ok) return null
    const data: AuthResponse = await response.json()
    return data.user ?? null
  } catch {
    return null
  }
})

export const submitAccount = createServerFn({ method: 'POST' })
  .validator((data: Action) => data)
  .handler(async ({ data }): Promise<AuthResult> => {
    setResponseHeader('Cache-Control', 'private, no-store')
    if (!data || !Object.hasOwn(settings, data.type)) return { ok: false, message: 'Choose a valid action.' }

    const names = customerCookieNames()
    const { path, method } = settings[data.type]
    const usesChallenge = data.type === 'verify' || data.type === 'reset' || data.type === 'resend'
    const challenge = usesChallenge ? getCookie(names.challenge) : undefined
    if (usesChallenge && !challenge) return { ok: false, message: 'This code request expired. Start again to get a new code.' }
    const form = 'form' in data ? data.form : undefined
    const payload = usesChallenge ? { ...form, challenge } : form
    const current = getCookie(names.session)

    try {
      const response = await authRequest(path, method, payload, current)
      const body: AuthResponse = response.status === 204 ? {} : await response.json()
      if (!response.ok) {
        const issue = Array.isArray(body.detail) ? body.detail[0] as { loc?: string[]; msg?: string } | undefined : undefined
        const detail = typeof body.detail === 'string' ? body.detail : issue?.msg
        const retryAfter = Number(response.headers.get('Retry-After')) || undefined
        const message = detail ?? 'Accounts are temporarily unavailable. Please try again.'
        return { ok: false, message, retryAfter }
      }

      if (body.challenge && body.expires_in && (data.type === 'register' || data.type === 'forgot')) {
        authCookie(names.challenge, body.challenge, body.expires_in, names.secure)
      }
      if (body.session && body.expires_in && (data.type === 'login' || data.type === 'verify')) {
        if (current) {
          // A new login replaces the browser's previous session.
          await authRequest('logout', 'POST', undefined, current).catch(() => undefined)
        }
        authCookie(names.session, body.session, body.expires_in, names.secure)
        authCookie(names.challenge, '', 0, names.secure)
      }
      if (data.type === 'reset' || data.type === 'logout') {
        authCookie(names.challenge, '', 0, names.secure)
        if (data.type === 'logout') authCookie(names.session, '', 0, names.secure)
      }
      return { ok: true, user: body.user, resendIn: body.resend_in }
    } catch {
      return { ok: false, message: 'Accounts are temporarily unavailable. Please try again.' }
    }
  })
export const changeAvatar = createServerFn({ method: 'POST' })
  .validator((data: FormData) => data)
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const token = customerSession()
    if (!token) return { ok: false as const, message: 'Please sign in again.' }
    const removing = data.get('remove') === '1'
    const image = data.get('image')
    const file = image instanceof File && image.size > 0 && image.size <= 5 * 1024 * 1024
      && ['image/jpeg', 'image/png', 'image/webp'].includes(image.type) ? image : undefined
    if (!removing && !file) return { ok: false as const, message: 'Choose a JPEG, PNG or WebP image up to 5 MB.' }
    const headers = requestHeaders(token)
    if (file && !removing) headers.set('Content-Type', file.type)
    try {
      const response = await fetch(new URL('/api/me/avatar', process.env.API_BASE_URL ?? 'http://127.0.0.1:8000'), {
        method: removing ? 'DELETE' : 'POST', headers, body: removing ? undefined : file,
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(38_000),
      })
      if (response.ok) return { ok: true as const, ...(await response.json() as { avatar: string | null }) }
      const error: { detail?: unknown } = await response.json()
      return { ok: false as const, message: typeof error.detail === 'string' ? error.detail : 'Could not save your photo.' }
    } catch { return { ok: false as const, message: 'Could not save your photo. Try again.' } }
  })

export const unsubscribeOffers = createServerFn({ method: 'POST' })
  .validator((data: string) => data)
  .handler(async ({ data }) => {
    try { return (await authRequest('unsubscribe', 'POST', { token: data })).ok }
    catch { return false }
  })
