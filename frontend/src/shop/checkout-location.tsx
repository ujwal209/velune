import { LocateFixed, MapPin, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { locateAddress, lookupPostcode, suggestAddress, suggestStreet } from '../api/store'
import type { AddressFields, AddressPlace, GeocodedAddress, Market } from '../api/store'
import { normalizePostcode, postcodeError } from './postcode'

export function LocationControl({ auto = false, disabled, onLocate }: {
  auto?: boolean
  disabled?: boolean
  onLocate: (place: GeocodedAddress, automatic: boolean) => Promise<string | void> | string | void
}) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [detected, setDetected] = useState<{ choices: GeocodedAddress[]; approximate: boolean }>()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  function find(automatic = false) {
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage('Location requires HTTPS or localhost. You can enter your address manually.')
      return
    }
    setPending(true)
    setMessage('')
    setDetected(undefined)
    async function resolve({ coords }: GeolocationPosition) {
      if (!mounted.current) return
      try {
        const result = await locateAddress({ data: { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy } })
        if (!mounted.current) return
        if (result.ok) {
          const { alternatives, approximate, ...place } = result.value
          setDetected({ choices: [place, ...(alternatives ?? [])], approximate })
          if (automatic && !approximate && place.house && place.address && place.city && place.postcode) {
            const feedback = await onLocate(place, true)
            if (mounted.current && feedback) setMessage(feedback)
          }
        } else setMessage(result.message)
      } catch {
        if (mounted.current) setMessage('Could not look up your location. Enter your address manually.')
      } finally {
        if (mounted.current) setPending(false)
      }
    }
    function reject(error: GeolocationPositionError) {
      if (!mounted.current) return
      setMessage(error.code === 1 ? 'Location permission was declined. You can enter your address manually.' : 'Could not get your location. Try again or enter your address manually.')
      setPending(false)
    }
    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      if (error.code === 1 || !mounted.current) { reject(error); return }
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 })
    }, { enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 })
  }

  const request = useRef(find)
  useEffect(() => {
    if (!auto || disabled) return
    try {
      if (sessionStorage.getItem('velune-location-requested')) return
      sessionStorage.setItem('velune-location-requested', '1')
    } catch { /* The prompt still works when storage is unavailable. */ }
    request.current(true)
  }, [auto, disabled])

  async function apply(place: GeocodedAddress) {
    setPending(true)
    try {
      setMessage((await onLocate(place, false)) ?? '')
      setDetected(undefined)
    } catch {
      setMessage('Could not apply this address. Enter it manually.')
    } finally { setPending(false) }
  }

  return <div className="location-control">
    <button className="button secondary" type="button" disabled={disabled || pending} onClick={() => find()}>
      <LocateFixed size={17} /> {pending ? 'Finding your location…' : 'Use my current location'}
    </button>
    {detected && <div className="detected-addresses">
      <div className="detected-heading"><div><strong>{detected.approximate ? 'Approximate location' : 'Nearby addresses'}</strong>
        <p className="muted">{detected.approximate ? 'Select your area, then enter the street and house number.' : 'Choose the address that matches your delivery location.'}</p></div>
        <button type="button" className="icon-button" aria-label="Dismiss location results" onClick={() => setDetected(undefined)}><X size={17} /></button></div>
      <ul>{detected.choices.map((place) => <li key={place.country + place.label}>
        <button type="button" disabled={disabled || pending} className="detected-choice" onClick={() => void apply(place)}>
          <MapPin size={17} aria-hidden="true" /><span>{place.label}</span><strong>{place.address ? 'Use address' : 'Use area'}</strong>
        </button>
      </li>)}</ul>
      <ProviderCredit provider={detected.choices[0]?.provider} />
    </div>}
    {message && <p className="muted address-hint" role="status">{message}</p>}
  </div>
}

function ProviderCredit({ provider }: { provider?: GeocodedAddress['provider'] }) {
  return <small className="address-credit">{provider === 'geoapify' && <><a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> · </>}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></small>
}

export function CheckoutLocation({ market, value, onChange, disabled, submitted }: {
  market: Market; value: AddressFields; onChange: (value: AddressFields) => void; disabled?: boolean; submitted: boolean
}) {
  const [touched, setTouched] = useState(false)
  const [results, setResults] = useState<{ code: string; places: AddressPlace[]; unavailable?: boolean }>()
  const [selectedCode, setSelectedCode] = useState('')
  const hintId = useId()
  const postalLabel = market.code === 'IN' ? 'PIN code' : 'Postal code'
  const canonical = normalizePostcode(market.code, value.postcode)
  const issue = postcodeError(market, canonical)
  const showIssue = (touched || submitted) && !!value.postcode && !!issue
  const lookup = market.postal_lookup && !!canonical && !issue && canonical !== selectedCode && !(value.city && value.state)
  const matched = results?.code === canonical ? results : undefined

  useEffect(() => {
    if (!lookup) return
    let ignore = false
    const timer = window.setTimeout(() => {
      void lookupPostcode({ data: { country: market.code, postcode: canonical } }).then((response) => {
        if (ignore) return
        setResults(response.ok
          ? { code: canonical, places: response.value.places, unavailable: response.value.unavailable }
          : { code: canonical, places: [], unavailable: true })
      }).catch(() => {
        if (!ignore) setResults({ code: canonical, places: [], unavailable: true })
      })
    }, 325)
    return () => { ignore = true; window.clearTimeout(timer) }
  }, [canonical, lookup, market.code])

  function apply(place: AddressPlace) {
    onChange({ ...value, postcode: canonical, city: place.city, state: place.region || value.state })
    setSelectedCode(canonical)
  }

  return <fieldset className="checkout-location" disabled={disabled}>
    <label className="field">House or flat number / name
      <input name="house" value={value.house} onChange={(event) => onChange({ ...value, house: event.target.value })}
        placeholder="e.g. 24B or Rose Cottage" maxLength={100} required />
    </label>
    <AddressInput field="street" country={market.code} value={value.address} city={value.city} region={value.state} postcode={canonical.length && !issue ? canonical : ''} required
      onChange={(address) => onChange({ ...value, address })}
      onSelect={(option) => {
        if (!option.street) return
        const place = option.street
        onChange({ ...value, address: place.address, house: value.house || place.house,
          city: place.city || value.city, state: place.state || value.state, postcode: place.postcode || value.postcode })
      }} />
    <label className="field"><span>Building, floor or unit details <span className="field-note">(optional)</span></span>
      <input name="building" placeholder="e.g. Green Heights, Tower B" autoComplete="address-line2" value={value.building} onChange={(event) => onChange({ ...value, building: event.target.value })} maxLength={120} />
    </label>
    {market.postcode && <>
      <label className="field">{postalLabel}
        <input
          name="postcode" autoComplete="postal-code"
          inputMode={['IN', 'US', 'AU', 'DE', 'FR', 'SG'].includes(market.code) ? 'numeric' : 'text'}
          value={value.postcode} onChange={(event) => { onChange({ ...value, postcode: event.target.value }); setSelectedCode('') }}
          onBlur={() => { setTouched(true); if (canonical !== value.postcode) onChange({ ...value, postcode: canonical }) }}
          placeholder={market.postcode_example ?? undefined} maxLength={24} required
          aria-describedby={hintId} aria-invalid={showIssue}
        />
      </label>
      <p className={showIssue ? 'error address-hint' : 'muted address-hint'} id={hintId}>
        {showIssue ? issue : market.code === 'IN'
          ? 'Enter six digits, for example 560001.'
          : `Example for ${market.name} ${market.postcode_example ?? ''}`}
      </p>
      {lookup && matched && <div className="postal-places">
        {matched.places.length > 0 ? <>
          <p>Suggested locations</p>
          <ul>{matched.places.map((place) => <li key={place.city + ':' + place.region}>
            <button type="button" className="button secondary" onClick={() => apply(place)}>
              {place.city}{place.region ? ', ' + place.region : ''}
            </button>
          </li>)}</ul>
        </> : <p className="muted address-hint" role="status">
          {matched.unavailable ? 'Postal lookup is unavailable. Enter your city and region below.' : 'No suggestions found for this code. Enter your city and region below.'}
        </p>}
      </div>}
    </>}
    <div className="form-row">
      <AddressInput field="region" country={market.code} value={value.state} required={market.region_required || !!market.delivery_regions?.length}
        onChange={(state) => onChange({ ...value, state })} onSelect={(option) => onChange({ ...value, state: option.label })} />
      <AddressInput field="city" country={market.code} region={value.state} value={value.city} required
        onChange={(city) => onChange({ ...value, city })}
        onSelect={(option) => onChange({ ...value, city: option.label, state: option.detail || value.state })} />
    </div>
    <div className="field">
      <label htmlFor={hintId + '-phone'}>Delivery phone number</label>
      <input id={hintId + '-phone'} name="phone" type="tel" autoComplete="tel" value={value.phone} onChange={(event) => onChange({ ...value, phone: event.target.value })}
        placeholder={market.code === 'IN' ? 'e.g. +91 98765 43210' : 'Include your country code'} aria-describedby={hintId + '-phone-note'} maxLength={40} required />
      <span className="field-note" id={hintId + '-phone-note'}>The courier can use this number to reach you.</span>
    </div>
    <label className="field"><span>Landmark or delivery notes <span className="field-note">(optional)</span></span>
      <input name="landmark" placeholder="e.g. Opposite the post office" value={value.landmark} onChange={(event) => onChange({ ...value, landmark: event.target.value })} maxLength={180} />
    </label>
    <p className="muted address-hint">Check the house or flat number before using a suggested address.</p>
  </fieldset>
}

type Option = { label: string; detail?: string; street?: GeocodedAddress }

function AddressInput({ field, country, city = '', region = '', postcode = '', value, required, onChange, onSelect }: {
  field: 'city' | 'region' | 'street'; country: string; city?: string; region?: string; postcode?: string; value: string; required: boolean
  onChange: (value: string) => void; onSelect: (option: Option) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [results, setResults] = useState<{ key: string; options: Option[]; message?: string }>()
  const query = value.trim()
  const key = JSON.stringify([country, field, query, city, region, postcode])
  const current = open && results?.key === key ? results : undefined
  const options = current?.options ?? []
  const expanded = options.length > 0
  const street = field === 'street'
  const label = field === 'city' ? 'City' : street ? 'Street address' : 'State or region'

  useEffect(() => {
    if (!open || query.length < (street ? 4 : field === 'city' ? 2 : 0)) return
    let ignore = false
    const timer = window.setTimeout(async () => {
      const input = street
        ? suggestStreet({ data: { country, q: query.slice(0, 160), city, state: region, postcode } }).then((response) => ({
          options: response.ok ? response.value.map((place): Option => ({ label: place.label, street: place })) : [],
          message: response.ok ? undefined : response.message,
        }))
        : suggestAddress({ data: { country, field, q: query, region } }).then((response) => ({
          options: response.ok ? response.value.map((place): Option => field === 'city'
            ? { label: place.city, detail: place.region } : { label: place.region }) : [],
        }))
      try {
        const result = await input
        if (!ignore) { setActive(-1); setResults({ key, ...result }) }
      } catch {
        if (!ignore) setResults({ key, options: [], message: street ? 'Street suggestions are unavailable. You can type the full address.' : undefined })
      }
    }, street ? 475 : 200)
    return () => { ignore = true; window.clearTimeout(timer) }
  }, [street, country, field, key, open, query, city, region, postcode])

  useEffect(() => {
    if (active >= 0) document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [id, active])

  function choose(option: Option) {
    onSelect(option)
    setOpen(false)
    setActive(-1)
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      setOpen(false)
      setActive(-1)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setOpen(true)
      if (!expanded) return
      event.preventDefault()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      setActive(active === -1 && direction === -1 ? options.length - 1 : Math.max(0, Math.min(options.length - 1, active + direction)))
    } else if (event.key === 'Enter' && expanded && options[active]) {
      event.preventDefault()
      choose(options[active])
    }
  }

  return <div className="field address-autocomplete">
    <label htmlFor={id}>{label}{!required && <span className="field-note"> (optional)</span>}</label>
    <input
      id={id} role="combobox" aria-autocomplete="list" aria-expanded={expanded}
      aria-controls={id + '-options'} aria-activedescendant={expanded && active >= 0 ? id + '-' + active : undefined}
      name={street ? 'address' : field === 'city' ? 'city' : 'state'}
      autoComplete={street ? 'address-line1' : field === 'city' ? 'address-level2' : 'address-level1'}
      value={value} onChange={(event) => { onChange(event.target.value); setActive(-1); setOpen(true) }}
      onFocus={() => { if (!street) setOpen(true) }} onBlur={() => { setOpen(false); setActive(-1) }} onKeyDown={handleKey}
      placeholder={street ? 'Start with a street or building number' : field === 'city' ? 'Type a city' : 'Type or choose a region'}
      required={required} minLength={street ? 2 : undefined} maxLength={street ? 240 : 120}
    />
    <ul id={id + '-options'} className="address-options" role="listbox" aria-label={label + ' suggestions'} hidden={!expanded}>
      {options.map((option, index) => <li key={option.label + ':' + (option.detail ?? '')} id={id + '-' + index} role="option" aria-selected={index === active}
        onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
        <span>{option.label}</span>{option.detail && <small>{option.detail}</small>}
      </li>)}
    </ul>
    {street && expanded && <ProviderCredit provider={options[0]?.street?.provider} />}
    {current?.message && <small className="muted" role="status">{current.message}</small>}
  </div>
}
