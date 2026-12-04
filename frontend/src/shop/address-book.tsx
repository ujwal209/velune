import { MapPin, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { changeAddress, loadAddresses } from '../api/store'
import type { AddressDraft, SavedAddress } from '../api/store'
import { AddressLabelIcon, AddressLabelPicker } from './address-label'
import { CheckoutLocation, LocationControl } from './checkout-location'
import { addressFields, DeliveryAddress, emptyAddress } from './delivery'
import { LoadingScreen } from './loading-screen'
import { CountryPicker } from './country-dropdown'
import { normalizePostcode, postcodeError } from './postcode'
import { useShop } from './state'

export function AddressBook({ name, phone }: { name: string; phone?: string | null }) {
  const { market, markets } = useShop()
  const [addresses, setAddresses] = useState<SavedAddress[]>()
  const [edit, setEdit] = useState<{ id?: string; draft: AddressDraft }>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState('')
  const [reloadKey, reload] = useState(0)

  useEffect(() => {
    let active = true
    void loadAddresses().then((result) => {
      if (!active) return
      if (result.ok) setAddresses(result.value)
      else setError(result.message)
    }).catch(() => { if (active) setError('Could not load your saved addresses.') })
    return () => { active = false }
  }, [reloadKey])

  function start(item?: SavedAddress) {
    setRemoving('')
    setNotice('')
    setError('')
    setEdit(item
      ? { id: item.id, draft: { ...item, ...addressFields(item), phone: item.phone || phone || '' } }
      : { draft: { ...emptyAddress, country: market.code, name, label: '', phone: phone ?? '' } })
  }

  async function mutate(action: Parameters<typeof changeAddress>[0]['data'], message: string) {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const result = await changeAddress({ data: action })
      if (!result.ok) { setError(result.message); return }
      setEdit(undefined)
      setRemoving('')
      setNotice(message)
      reload((count) => count + 1)
    } catch { setError('Could not update your address book. Try again.') }
    finally { setBusy(false) }
  }

  const draft = edit?.draft
  const selectedMarket = markets.find(({ code }) => code === draft?.country) ?? market

  function update(changes: Partial<AddressDraft>) {
    setEdit((current) => current && ({ ...current, draft: { ...current.draft, ...changes } }))
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy) return
    const postcode = normalizePostcode(draft.country, draft.postcode)
    const issue = postcodeError(selectedMarket, postcode)
    if (issue) { setError(issue); return }
    void mutate({ type: 'save', id: edit.id, address: { ...draft, postcode } }, 'Address saved.')
  }

  return <section className="profile-section" id="addresses" aria-labelledby="address-book-title">
    <div className="profile-section-heading">
      <div><h2 id="address-book-title">Address book</h2><p className="muted">Save delivery addresses and choose which one checkout uses first.</p></div>
      {!edit && <button type="button" className="button secondary" onClick={() => start()} disabled={busy}><Plus size={16} /> Add address</button>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="account-notice" role="status">{notice}</p>}
    {!addresses && !error && <LoadingScreen inline message="Loading addresses…" />}
    {!addresses && error && !edit && <button type="button" className="button secondary" onClick={() => { setError(''); reload((count) => count + 1) }}>Try again</button>}
    {addresses?.length === 0 && !edit && <div className="profile-empty"><MapPin size={23} /><p>You haven’t saved an address yet.</p></div>}
    {edit && draft && <form className="address-editor" onSubmit={save}>
      <h3>{edit.id ? 'Edit address' : 'New address'}</h3>
      <LocationControl disabled={busy} onLocate={(place) => {
        update({ ...(place.country === draft.country ? {} : emptyAddress), phone: draft.phone, country: place.country,
          ...Object.fromEntries(Object.entries(addressFields(place)).filter(([, value]) => value)) })
        return place.address ? 'Address filled. Check the house or flat number and any missing details.' : 'Area filled. Enter the street and house or flat number.'
      }} />
      <fieldset className="address-editor-fields" disabled={busy}>
        <AddressLabelPicker key={edit.id ?? 'new'} value={draft.label} onChange={(label) => update({ label })} required />
        <label className="field">Recipient<input placeholder="e.g. Asha Patel" value={draft.name} onChange={(event) => update({ name: event.target.value })} autoComplete="name" maxLength={120} required /></label>
        <CountryPicker label="Country" value={draft.country} markets={markets} onChange={(country) => update({ ...emptyAddress, country, phone: draft.phone })} />
        <CheckoutLocation key={draft.country} market={selectedMarket} value={draft} onChange={update} submitted={false} />
      </fieldset>
      <div className="address-actions">
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save address'}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => { setEdit(undefined); setError('') }}>Cancel</button>
      </div>
    </form>}
    {!!addresses?.length && <ul className="profile-addresses">{addresses.map((item) => <li key={item.id}>
      <div className="profile-address-heading"><AddressLabelIcon label={item.label} /><strong>{item.label}</strong>{item.is_default && <span className="shopping-status">Default</span>}</div>
      <DeliveryAddress value={item} country={markets.find(({ code }) => code === item.country)?.name ?? item.country} />
      {removing === item.id ? <div className="address-actions"><span>Remove this address?</span>
        <button type="button" className="text-button" disabled={busy} onClick={() => void mutate({ type: 'remove', id: item.id }, 'Address removed.')}>Remove</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => setRemoving('')}>Cancel</button>
      </div> : <div className="address-actions">
        <button type="button" className="text-button" disabled={busy} onClick={() => start(item)}>Edit</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => setRemoving(item.id)}>Remove</button>
        {!item.is_default && <button type="button" className="text-button" disabled={busy} onClick={() => void mutate({ type: 'default', id: item.id }, 'Default address updated.')}>Set as default</button>}
      </div>}
    </li>)}</ul>}
  </section>
}
