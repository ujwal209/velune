import { Link, createFileRoute } from '@tanstack/react-router'
import { Flower2, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { adminAction } from '../api/admin'
import { ThemeToggle } from '../shop/theme'

export const Route = createFileRoute('/admin/accept-invite')({
  head: () => ({ meta: [{ title: 'Accept invitation — Velune Admin' }, { name: 'referrer', content: 'no-referrer' }] }),
  component: AcceptInvitation,
})

function AcceptInvitation() {
  const [token, setToken] = useState<string>()
  const [pending, setPending] = useState(false)
  const [complete, setComplete] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token')
    setToken((prior) => prior ?? (value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : ''))
    if (value) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  }, [])

  return <main className="admin-login">
    <section className="admin-login-brand"><Flower2 size={34} strokeWidth={1.2} /><span>Velune</span></section>
    <section className="admin-login-card">
      <div className="admin-login-tools"><ShieldCheck size={22} aria-hidden="true" /><ThemeToggle /></div>
      <h1>{complete ? 'Your access is ready' : 'Join the Velune team'}</h1>
      {complete ? <Link to="/admin/login" className="button primary">Go to admin sign-in</Link> : token ? <form className="account-form" method="post" onSubmit={async (event) => {
        event.preventDefault()
        if (pending) return
        const form = new FormData(event.currentTarget)
        const password = String(form.get('password') ?? '')
        if (password !== form.get('confirm')) { setError('The passwords must match.'); return }
        setPending(true); setError('')
        try {
          const result = await adminAction({ data: { type: 'staff-accept', token, password } })
          if (result.ok) { setComplete(true); setToken('') }
          else setError(result.message)
        } catch { setError('Could not accept the invitation. Try again.') }
        finally { setPending(false) }
      }}>
        <label className="field">Set your password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} placeholder="At least 12 characters" required /></label>
        <label className="field">Confirm password<input name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="button primary" disabled={pending}>{pending ? 'Activating…' : 'Accept invitation'}</button>
      </form> : <p className="muted">{token === undefined ? 'Loading invitation…' : 'Open the invitation link from your email or ask the store owner for a new link.'}</p>}
    </section>
  </main>
}
