import { Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction } from '../api/admin'
import type { Promotion, PromotionChanges } from '../api/admin'
import { Dropdown } from '../shop/dropdown'
import { DeleteRecord } from './record-actions'

const kinds = [
  { value: 'percent', label: 'Percentage' },
  { value: 'fixed', label: 'Fixed amount' },
] as const

export function PromotionForm({ promotion }: { promotion?: Promotion }) {
  const router = useRouter()
  const [kind, setKind] = useState<PromotionChanges['kind']>(promotion?.kind ?? 'percent')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (key: string) => String(form.get(key) ?? '').trim()
    const utc = (key: string) => text(key) ? new Date(text(key) + 'Z').toISOString() : null
    const limit = text('limit')
    setPending(true)
    setError('')
    try {
      const result = await adminAction({ data: { type: 'promotion-save', id: promotion?.id, changes: {
        code: text('code').toUpperCase(), kind, value: Number(text('value')), min_subtotal: Number(text('minimum')),
        max_uses: limit ? Number(limit) : null, starts_at: utc('start'), ends_at: utc('end'), active: form.has('active'),
      } } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      await router.navigate({ to: '/admin/promotions' })
    } catch {
      setError('Could not save the promotion. Try again.')
    } finally {
      setPending(false)
    }
  }

  async function remove() {
    if (!promotion) return 'Promotion not found.'
    const result = await adminAction({ data: { type: 'promotion-delete', id: promotion.id } })
    if (!result.ok) return result.message
    await router.navigate({ to: '/admin/promotions' })
    await router.invalidate()
  }

  return <>
    <Link to="/admin/promotions" className="admin-back">Promotions</Link>
    <div className="admin-page-heading"><h1>{promotion ? 'Edit promo code' : 'New promo code'}</h1>
      {promotion && <DeleteRecord title="Delete this promo code?" description="Customers will lose access to this discount. Past orders keep the amount they paid." onDelete={remove} />}
    </div>
    <form className="admin-editor" onSubmit={submit}>
      <section className="admin-record admin-form-section">
        <h2>Discount</h2>
        <label className="field">Promo code<input name="code" defaultValue={promotion?.code} placeholder="WELCOME15" minLength={3} maxLength={30} pattern={String.raw`[A-Za-z0-9][A-Za-z0-9_\-]{2,29}`} required /></label>
        <div className="form-row">
          <Dropdown label="Discount type" options={kinds} value={kind} onChange={setKind} />
          <label className="field">{kind === 'percent' ? 'Discount (%)' : 'Discount (INR)'}<input name="value" type="number" placeholder={kind === 'percent' ? 'e.g. 15' : 'e.g. 500'} min={1} max={kind === 'percent' ? 100 : 10000000} defaultValue={promotion?.value} required /></label>
        </div>
        <label className="field">Minimum subtotal (INR)<input name="minimum" type="number" min={0} max={10000000} defaultValue={promotion?.min_subtotal ?? 0} required /></label>
        {kind === 'fixed' && <p className="muted">Fixed discounts and minimum subtotals follow the store’s regional price book.</p>}
      </section>
      <section className="admin-record admin-form-section">
        <h2>Schedule and limits</h2>
        <div className="form-row">
          <label className="field">Starts (UTC)<input name="start" type="datetime-local" defaultValue={promotion?.starts_at?.slice(0, 16)} /></label>
          <label className="field">Ends (UTC)<input name="end" type="datetime-local" defaultValue={promotion?.ends_at?.slice(0, 16)} /></label>
        </div>
        <label className="field">Total redemption limit<input name="limit" type="number" min={1} max={10000000} defaultValue={promotion?.max_uses ?? ''} placeholder="Unlimited" /></label>
        {promotion && <p className="muted">{promotion.used} {promotion.used === 1 ? 'redemption' : 'redemptions'} so far</p>}
        <label className="admin-checkbox"><input type="checkbox" name="active" defaultChecked={promotion?.active ?? true} /> Enable this code</label>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions">
        <Link to="/admin/promotions" className="button secondary">Cancel</Link>
        <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save promo code'}</button>
      </div>
    </form>
  </>
}
