import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { Flower2, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, adminIdentity } from '../api/admin'
import { ThemeToggle } from '../shop/theme'

export const Route = createFileRoute('/admin/login')({
  beforeLoad: async () => {
    if (await adminIdentity()) throw redirect({ to: '/admin' })
  },
  head: () => ({ meta: [{ title: 'Admin sign-in — Velune' }] }),
  component: AdminLogin,
})

function AdminLogin() {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const result = await adminAction({ data: { type: 'login', email: String(data.get('email') ?? '').trim(), password: String(data.get('password') ?? '') } })
      if (result.ok) {
        await router.navigate({ to: '/admin', replace: true })
      } else setError(result.message)
    } catch {
      setError('Could not sign in. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="admin-login">
      <section className="admin-login-brand"><Flower2 size={34} strokeWidth={1.2} /><span>Velune</span></section>
      <section className="admin-login-card">
        <div className="admin-login-tools"><LockKeyhole size={22} aria-hidden="true" /><ThemeToggle /></div>
        <h1>Admin sign-in</h1>
        <p className="muted">Sign in to manage the Velune store.</p>
        <form method="post" onSubmit={submit} className="account-form">
          <label className="field">Admin email<input name="email" placeholder="you@example.com" type="email" autoComplete="username" maxLength={254} required /></label>
          <label className="field">Password<input name="password" placeholder="Enter your password" type="password" autoComplete="current-password" maxLength={128} required /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button primary full" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </section>
    </main>
  )
}
