import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { unsubscribeOffers } from '../api/account'
import { useShop } from '../shop/state'

export const Route = createFileRoute('/unsubscribe')({
  validateSearch: (search): { token?: string } => ({ token: typeof search.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(search.token) ? search.token : undefined }),
  head: () => ({ meta: [{ title: 'Email preferences — Velune' }, { name: 'robots', content: 'noindex' }, { name: 'referrer', content: 'no-referrer' }] }),
  component: Unsubscribe,
})

function Unsubscribe() {
  const { token } = Route.useSearch()
  const { account, openAuth } = useShop()
  const [state, setState] = useState<'ready' | 'pending' | 'success' | 'error'>('ready')
  return <main id="main-content" className="frame empty-page">
    <h1>Email preferences</h1>
    {state === 'success' ? <p>You’re unsubscribed from Velune offers. You’ll still get important emails about your orders.</p>
      : token ? <button type="button" className="button primary" disabled={state === 'pending'} onClick={async () => {
        setState('pending')
        try { setState(await unsubscribeOffers({ data: token }) ? 'success' : 'error') } catch { setState('error') }
      }}>{state === 'pending' ? 'Updating…' : 'Unsubscribe from offers'}</button> : <p>This unsubscribe link is invalid.</p>}
    {state === 'error' && <p className="error" role="alert">Couldn’t update your preferences. Try again.</p>}
    <p>{account ? <Link to="/account" className="checkout-signin">Manage your account</Link>
      : <button type="button" className="text-button checkout-signin" onClick={() => openAuth({ destination: 'profile' })}>Manage your account</button>}</p>
  </main>
}
