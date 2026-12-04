import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Check, ChevronRight, MapPinned, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, adminDeliveryMarkets } from '../api/admin'
import type { AdminMarket } from '../api/admin'
import { AdminPagination, useAdminPage } from '../admin/pagination'
import { CountryFlag } from '../shop/country-dropdown'

export const Route = createFileRoute('/admin/_secure/delivery')({
  loader: () => adminDeliveryMarkets(),
  head: () => ({ meta: [{ title: 'Delivery markets — Velune Admin' }] }),
  component: DeliveryMarkets,
})

function DeliveryMarkets() {
  const markets = Route.useLoaderData()
  const [country, setCountry] = useState(markets[0]?.code)
  return <>
    <div className="admin-page-heading"><div><h1>Delivery markets</h1><p className="muted">Manage delivery coverage by country, state or region.</p></div></div>
    <div className="coverage-layout">
      <nav className="coverage-market-nav" aria-label="Delivery countries">
        {markets.map((market) => <button key={market.code} type="button" aria-pressed={country === market.code} onClick={() => setCountry(market.code)}>
          <CountryFlag code={market.code} /><span><strong>{market.name}</strong><small>{market.delivery_enabled === false ? 'Paused' : market.delivery_regions?.length ? market.delivery_regions.length + ' selected' : 'All regions'}</small></span><ChevronRight size={16} aria-hidden="true" />
        </button>)}
      </nav>
      {markets.map((market) => <MarketEditor key={market.code} market={market} active={market.code === country} />)}
    </div>
  </>
}

const regionKey = (value: string) => value.trim().normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

function MarketEditor({ market, active }: { market: AdminMarket; active: boolean }) {
  const router = useRouter()
  const [enabled, setEnabled] = useState(market.delivery_enabled !== false)
  const [regions, setRegions] = useState(market.delivery_regions ?? [])
  const [restricted, setRestricted] = useState(regions.length > 0)
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const savedRegions = market.delivery_regions ?? []
  const available = new Map([...market.region_options, ...regions].map((name) => [regionKey(name), name]))
  const matches = [...available.values()].sort((a, b) => a.localeCompare(b)).filter((name) => regionKey(name).includes(regionKey(query)))
  const pagination = useAdminPage(matches)
  const selection = new Set(regions.map(regionKey))
  const next = restricted ? regions : []
  const changed = enabled !== (market.delivery_enabled !== false) || JSON.stringify(next) !== JSON.stringify(savedRegions)
  const canAdd = Boolean(query.trim()) && !available.has(regionKey(query)) && regions.length < 120

  function toggle(region: string) {
    setMessage('')
    setRegions((current) => selection.has(regionKey(region))
      ? current.filter((item) => regionKey(item) !== regionKey(region))
      : [...current, region])
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !changed || (restricted && !regions.length)) return
    setSaving(true)
    setMessage('')
    setError('')
    try {
      const result = await adminAction({ data: { type: 'delivery-market', country: market.code, enabled, regions: next } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      setMessage('Delivery settings saved.')
    } catch { setError('Could not save delivery settings. Try again.') }
    finally { setSaving(false) }
  }

  return <form className="coverage-editor" hidden={!active} onSubmit={save}>
    <header className="coverage-header">
      <span className="coverage-flag"><CountryFlag code={market.code} /></span>
      <div><h2>{market.name}</h2><p className="muted">{market.currency} · Delivery coverage</p></div>
      <span className={enabled ? 'admin-status good' : 'admin-status'}>{enabled ? 'Accepting orders' : 'Paused'}</span>
    </header>
    <fieldset disabled={saving} className="coverage-body">
      <label className="coverage-switch">
        <span><strong>Accept orders</strong><small className="muted">Customers can place new orders in this country.</small></span>
        <input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setMessage('') }} />
      </label>
      <fieldset className="coverage-modes"><legend>Where do you deliver?</legend>
        <label><input type="radio" name={'coverage-' + market.code} checked={!restricted} onChange={() => { setRestricted(false); setMessage('') }} /> <span>All regions</span></label>
        <label><input type="radio" name={'coverage-' + market.code} checked={restricted} onChange={() => { setRestricted(true); setMessage('') }} /> <span>Selected regions</span></label>
      </fieldset>
      {restricted && <div className="coverage-picker">
        <div className="coverage-picker-heading"><span><MapPinned size={17} aria-hidden="true" /> <strong>Allowed states or regions</strong></span><small className="muted">{regions.length} selected</small></div>
        <label className="query-input"><Search size={17} aria-hidden="true" /><span className="sr-only">Search states or regions</span>
          <input type="search" value={query} placeholder="Find a state or region" maxLength={120} onChange={(event) => { setQuery(event.target.value); pagination.setPage(1) }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
        </label>
        {!!regions.length && <div className="coverage-chips">{regions.map((region) => <button className="search-chip" type="button" key={region} aria-label={'Remove ' + region} onClick={() => toggle(region)}>{region}<X size={14} /></button>)}</div>}
        <ul className="coverage-region-list">{pagination.rows.map((region) => <li key={region}><label>
          <input type="checkbox" checked={selection.has(regionKey(region))} disabled={regions.length >= 120 && !selection.has(regionKey(region))} onChange={() => toggle(region)} />
          <span>{region}</span>{selection.has(regionKey(region)) && <Check size={16} aria-hidden="true" />}
        </label></li>)}</ul>
        <AdminPagination page={pagination.page} hasMore={pagination.hasMore} onPage={pagination.setPage} />
        {query && !matches.length && <p className="muted">No matching regions.</p>}
        {canAdd && <button type="button" className="button secondary" onClick={() => { toggle(query.trim()); setQuery('') }}><Plus size={16} /> Add “{query.trim()}”</button>}
      </div>}
    </fieldset>
    <div className="coverage-footer">
      <div>{error && <p className="error" role="alert">{error}</p>}{message && <p className="account-notice" role="status">{message}</p>}
        {restricted && !regions.length && <p className="muted">Select at least one region to save restricted coverage.</p>}</div>
      <button type="submit" className="button primary" disabled={saving || !changed || (restricted && !regions.length)}>{saving ? 'Saving…' : 'Save coverage'}</button>
    </div>
  </form>
}
