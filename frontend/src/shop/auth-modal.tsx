import { useRouter } from '@tanstack/react-router'
import { Flower2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { AuthAppearance } from '../api/store'
import { AuthArtwork } from './auth-artwork'
import { submitAccount } from '../api/account'
import { CountryDropdown } from './country-dropdown'
import { useShop } from './state'
import type { AuthRequest, AuthScreen } from './state'

const screenCopy = {
  signin: { title: 'Sign in', intro: 'Welcome back to Velune.', action: 'Sign in' },
  signup: { title: 'Create an account', intro: 'Enter your details and we’ll email you a verification code.', action: 'Send verification code' },
  verify: { title: 'Check your email', intro: 'Enter the six-digit code if you received one. It expires after 10 minutes.', action: 'Verify email' },
  forgot: { title: 'Forgot your password?', intro: 'Enter the email address you use for Velune.', action: 'Send reset code' },
  reset: { title: 'Reset your password', intro: 'If your email is registered, you’ll receive a six-digit code. Enter it with your new password.', action: 'Reset password' },
}

export function AuthGate({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  const { openAuth } = useShop()
  useEffect(() => { openAuth() }, [openAuth])
  return <main id="main-content" className="frame shopping-page">
    <div className="shopping-empty"><h1>{title}</h1><p>{description}</p>
      <button type="button" className="button primary" onClick={() => openAuth()}>Sign in or create an account</button>{children}
    </div>
  </main>
}

type PendingCode = { screen: 'verify' | 'reset'; expiresAt: number; resendAt: number }

export function CustomerAuthModal({ appearance }: { appearance: AuthAppearance }) {
  const { auth } = useShop()
  const [resume, remember] = useState<PendingCode>()
  const current = resume && resume.expiresAt > Date.now() ? resume : undefined
  return auth ? <AuthFlow request={auth} resume={current} remember={remember} appearance={appearance} /> : null
}

function AuthFlow({ request, resume, remember, appearance }: {
  request: AuthRequest; resume?: PendingCode; remember: (pending?: PendingCode) => void; appearance: AuthAppearance
}) {
  const { market, chooseMarket, closeAuth } = useShop()
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [screen, setScreen] = useState<AuthScreen>(request.screen ?? resume?.screen ?? 'signin')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [resendAt, setResendAt] = useState(request.screen && request.screen !== resume?.screen ? 0 : resume?.resendAt ?? 0)
  const [seconds, setSeconds] = useState(0)
  const isCode = screen === 'verify' || screen === 'reset'
  const passwordNew = screen === 'signup' || screen === 'reset'
  const copy = screenCopy[screen]

  useEffect(() => {
    const update = () => setSeconds(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)))
    update()
    if (!isCode || !resendAt) return
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [isCode, resendAt])

  useEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (dialog.current) dialog.current.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [screen])

  function go(view: AuthScreen, message = '', wait = 0) {
    setError('')
    setNotice(message)
    setScreen(view)
    remember(view === 'verify' || view === 'reset' ? { screen: view, expiresAt: Date.now() + 600_000, resendAt: wait } : undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const field = (name: string) => String(fields.get(name) ?? '')
    const email = field('email').trim()
    const password = field('password')
    const code = field('code').trim()
    if (passwordNew && password !== field('confirm_password')) {
      setError('The passwords don’t match.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await submitAccount({ data:
        screen === 'signup' ? { type: 'register', form: { name: field('name').trim(), email, password, country: field('country'), phone: field('phone').trim() || null } }
        : screen === 'signin' ? { type: 'login', form: { email, password } }
        : screen === 'forgot' ? { type: 'forgot', form: { email } }
        : screen === 'verify' ? { type: 'verify', form: { code } }
        : { type: 'reset', form: { code, password } },
      })

      if (!result.ok) {
        setError(result.message)
        return
      }
      const wait = result.resendIn ? Date.now() + result.resendIn * 1000 : 0
      if (wait) setResendAt(wait)
      if (screen === 'signup') go('verify', '', wait)
      if (screen === 'forgot') go('reset', '', wait)
      if (screen === 'reset') go('signin', 'Your password has been reset. Sign in with your new password.')
      if (result.user) {
        if (screen === 'verify' && result.user.country !== market.code) await chooseMarket(result.user.country).catch(() => false)
        await router.invalidate()
        remember(undefined)
        closeAuth()
        if (request.destination === 'checkout') await router.navigate({ to: '/checkout' })
        else if (request.destination === 'orders') await router.navigate({ to: '/orders', search: {} })
        else if (request.destination === 'profile' || request.destination === 'addresses') {
          await router.navigate({ to: '/account', search: { tab: request.destination === 'addresses' ? 'addresses' : undefined } })
        }
      }
    } catch {
      setError('Could not complete your request. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    if (busy || seconds || (screen !== 'verify' && screen !== 'reset')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await submitAccount({ data: { type: 'resend' } })
      if (result.ok) {
        const wait = Date.now() + (result.resendIn ?? 60) * 1000
        setResendAt(wait)
        remember({ screen, expiresAt: Date.now() + 600_000, resendAt: wait })
        setNotice('If your address can receive a code, a new one is on the way.')
      } else {
        if (result.retryAfter) setResendAt(Date.now() + result.retryAfter * 1000)
        setError(result.message)
      }
    } catch {
      setError('Could not request a new code. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="customer-auth-dialog" data-layout={appearance.layout} aria-labelledby="customer-auth-title" aria-describedby="customer-auth-intro"
      onCancel={(event) => { event.preventDefault(); if (!busy) closeAuth() }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) closeAuth() }}>
      <div className="customer-auth-layout" data-layout={appearance.layout} data-mobile-image={appearance.show_mobile_image}>
      <AuthArtwork appearance={appearance} />
      <div className="customer-auth-content">
      <div className="customer-auth-top">
        <span><Flower2 size={21} aria-hidden="true" /> Velune</span>
        <button type="button" className="icon-button" aria-label="Close sign-in dialog" disabled={busy} onClick={closeAuth}><X size={22} /></button>
      </div>
      <h2 ref={heading} tabIndex={-1} id="customer-auth-title">{copy.title}</h2>
      <p className="muted" id="customer-auth-intro">{copy.intro}</p>
      <form method="post" className="account-form" onSubmit={submit} key={screen}>
        {screen === 'signup' && <label className="field">Full name<input name="name" placeholder="e.g. Asha Patel" autoComplete="name" maxLength={100} required /></label>}
        {!isCode && <label className="field">Email address<input name="email" placeholder="you@example.com" type="email" autoComplete="username" maxLength={254} required /></label>}
        {screen === 'signup' && (
          <div className="form-row">
            <CountryDropdown defaultValue={market.code} />
            <label className="field"><span>Phone <span className="field-note">(optional)</span></span><input name="phone" type="tel" placeholder="Include your country code" autoComplete="tel" maxLength={40} /></label>
          </div>
        )}
        {isCode && <label className="field">Email code<input name="code" className="code-field" placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>}
        {(passwordNew || screen === 'signin') && (
          <label className="field">{screen === 'reset' ? 'New password' : 'Password'}<input name="password" type="password" placeholder={passwordNew ? 'Choose a strong password' : 'Enter your password'} autoComplete={passwordNew ? 'new-password' : 'current-password'} minLength={passwordNew ? 12 : undefined} maxLength={128} required />{passwordNew && <span className="field-note">Use at least 12 characters.</span>}</label>
        )}
        {passwordNew && <label className="field">Confirm password<input name="confirm_password" type="password" placeholder="Re-enter your new password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="account-notice" role="status">{notice}</p>}
        <button className="button primary full" disabled={busy}>{busy ? 'Please wait…' : copy.action}</button>
      </form>
      <div className="account-links">
        {screen === 'signin' && <><button className="text-button" disabled={busy} onClick={() => go('signup')}>Create an account</button><button className="text-button" disabled={busy} onClick={() => go('forgot')}>Forgot password?</button></>}
        {isCode && <button className="text-button" disabled={busy || seconds > 0} onClick={() => void resend()}>{seconds ? `Resend code in ${seconds}s` : 'Resend code'}</button>}
        {isCode && <button className="text-button" disabled={busy} onClick={() => go(screen === 'verify' ? 'signup' : 'forgot')}>Start over</button>}
        {screen !== 'signin' && <button className="text-button" disabled={busy} onClick={() => go('signin')}>Back to sign in</button>}
      </div>
      </div>
      </div>
    </dialog>
  )
}
