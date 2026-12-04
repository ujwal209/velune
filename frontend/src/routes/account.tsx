import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { CircleCheck, Heart, LogOut, MapPin, Package, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { changeAvatar, submitAccount } from '../api/account'
import type { Account } from '../api/account'
import { AddressBook } from '../shop/address-book'
import { CountryDropdown } from '../shop/country-dropdown'
import { useShop } from '../shop/state'

const screens = ['signin', 'signup', 'verify', 'forgot', 'reset'] as const
type Screen = (typeof screens)[number]
type AccountSearch = { view?: Screen; next?: 'checkout' | 'orders'; tab?: 'addresses' }

export const Route = createFileRoute('/account')({
  validateSearch: (search): AccountSearch => ({
    view: screens.find((screen) => screen === search.view),
    tab: search.tab === 'addresses' ? 'addresses' : undefined,
    next: search.next === 'checkout' || search.next === 'orders' ? search.next : undefined,
  }),
  head: () => ({ meta: [{ title: 'Account — Velune' }, { name: 'robots', content: 'noindex' }] }),
  component: AccountPage,
})

function AccountPage() {
  const { account, openAuth } = useShop()
  const { view, next, tab } = Route.useSearch()
  useEffect(() => {
    if (!account) openAuth({ screen: view, destination: next })
  }, [account, next, openAuth, view])
  if (account) return <ProfileForm key={account.email} account={account} tab={tab} />
  return <main id="main-content" className="frame empty-page">
    <h1>Your account</h1>
    <p className="muted">Sign in to manage your profile and addresses.</p>
    <button type="button" className="button primary" onClick={() => openAuth({ screen: view, destination: next })}>Sign in</button>
  </main>
}

function ProfileForm({ account, tab }: { account: Account; tab?: 'addresses' }) {
  const router = useRouter()
  const { chooseMarket, markets } = useShop()
  const [photoBusy, setPhotoBusy] = useState(false)
  const [avatar, setAvatar] = useState(account.avatar)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const values = new FormData(event.currentTarget)
    const country = String(values.get('country') ?? '')
    const name = String(values.get('name') ?? '').trim()
    const phone = String(values.get('phone') ?? '').trim() || null
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await submitAccount({ data: { type: 'profile', form: { name, country, phone, marketing_opt_in: values.has('marketing_opt_in') } } })
      if (!result.ok) {
        setError(result.message)
        return
      }
      const changedMarket = country === account.country || await chooseMarket(country).catch(() => false)
      await router.invalidate()
      setMessage(changedMarket ? 'Your details were saved.' : 'Your details were saved. Update the storefront currency with the country selector.')
    } catch {
      setError('Could not save your details. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function savePhoto(image?: File) {
    setPhotoBusy(true); setError(''); setMessage('')
    try {
      const data = new FormData()
      if (image) data.set('image', image)
      else data.set('remove', '1')
      const result = await changeAvatar({ data })
      if (!result.ok) { setError(result.message); return }
      setAvatar(result.avatar)
      setMessage(image ? 'Profile photo updated.' : 'Profile photo removed.')
      await router.invalidate()
    } catch { setError('Could not update your photo. Try again.') }
    finally { setPhotoBusy(false) }
  }

  async function signOut() {
    setBusy(true)
    setError('')
    try {
      const result = await submitAccount({ data: { type: 'logout' } })
      if (result.ok) await router.invalidate()
      else setError(result.message)
    } catch {
      setError('Could not sign out. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main id="main-content" className="frame profile-page">
      <header className="profile-header">
        <span className="profile-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : account.name.trim().charAt(0).toUpperCase()}</span>
        <div><p className="eyebrow">Velune account</p><h1>{account.name}</h1><p className="verified-email"><CircleCheck size={17} aria-hidden="true" /> <span>{account.email}</span></p></div>
        {!tab && <div className="profile-photo-actions"><label className="button secondary profile-photo-picker">{photoBusy ? 'Updating photo…' : avatar ? 'Change photo' : 'Upload photo'}
          <input type="file" aria-label="Choose profile photo" accept="image/jpeg,image/png,image/webp" disabled={photoBusy || busy} onChange={(event) => {
            const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void savePhoto(file)
          }} /></label>{avatar && <button type="button" className="text-button" disabled={photoBusy || busy} onClick={() => void savePhoto()}>Remove photo</button>}</div>}
      </header>
      <div className="profile-layout">
        <nav className="profile-nav" aria-label="Account navigation">
          <Link to="/account" search={{}} aria-current={!tab ? 'page' : undefined}><UserRound size={18} /> Profile details</Link>
          <Link to="/account" search={{ tab: 'addresses' }} aria-current={tab === 'addresses' ? 'page' : undefined}><MapPin size={18} /> Address book</Link>
          <Link to="/orders" search={{}}><Package size={18} /> Orders</Link>
          <Link to="/favourites"><Heart size={18} /> Favourites</Link>
          <button type="button" disabled={busy} onClick={() => void signOut()}><LogOut size={18} /> Sign out</button>
        </nav>
        <div>
          {error && <p className="error" role="alert">{error}</p>}
          {tab === 'addresses' ? <AddressBook name={account.name} phone={account.phone} /> : <section className="profile-section" aria-labelledby="profile-title">
            <div className="profile-section-heading"><div><h2 id="profile-title">Profile details</h2><p className="muted">Manage your name, phone and preferred country.</p></div></div>
            <dl className="profile-facts"><div><dt>Email</dt><dd>{account.email} <span className="shopping-status">Verified</span></dd></div><div><dt>Shopping region</dt><dd>{markets.find((item) => item.code === account.country)?.name ?? account.country}</dd></div></dl>
            <form method="post" className="account-form" onSubmit={save}>
        <label className="field">Full name<input name="name" defaultValue={account.name} placeholder="e.g. Asha Patel" autoComplete="name" maxLength={100} required /></label>
        <CountryDropdown defaultValue={account.country} />
        <label className="field"><span>Phone <span className="field-note">(optional)</span></span><input name="phone" defaultValue={account.phone ?? ''} type="tel" placeholder="Include your country code" autoComplete="tel" maxLength={40} /></label>
        <label className="profile-offers"><input name="marketing_opt_in" type="checkbox" defaultChecked={account.marketing_opt_in} /><span><strong>Email me Velune offers</strong><small>Get promotion codes and collection updates. You can unsubscribe anytime.</small></span></label>
        {message && <p className="account-notice" role="status">{message}</p>}
              <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
            </form>
          </section>}
        </div>
      </div>
    </main>
  )
}
