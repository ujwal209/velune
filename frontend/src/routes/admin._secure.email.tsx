import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Mail, Send, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Dropdown } from '../shop/dropdown'
import { adminAction, adminDeliveryMarkets, adminEmail, adminPromotions, previewCampaign, uploadCampaignImage } from '../api/admin'

import { loadProducts } from '../api/store'

export const Route = createFileRoute('/admin/_secure/email')({
  loader: async () => {
    const [settings, promotions, products, markets] = await Promise.all([adminEmail({ data: 1 }), adminPromotions(), loadProducts(), adminDeliveryMarkets()])
    return { settings, markets, promotions: promotions.filter((item) => item.status === 'Active'), products }
  },
  head: () => ({ meta: [{ title: 'Email campaigns — Velune Admin' }] }),
  component: EmailPage,
})

function EmailPage() {
  const { settings, promotions, products, markets } = Route.useLoaderData()
  const router = useRouter()
  const { admin } = Route.useRouteContext()
  const [country, setCountry] = useState('')
  const [audience, setAudience] = useState(0)
  const confirm = useRef<HTMLDialogElement>(null)
  const campaignForm = useRef<HTMLFormElement>(null)
  const [recipients, setRecipients] = useState(settings.recipients.join('\n'))
  const [photo, setPhoto] = useState('')
  const [promotion, setPromotion] = useState('')
  const [image, setImage] = useState('')
  const [galleryImage, setGalleryImage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [preview, setPreview] = useState('')
  const [confirmed, setConfirmed] = useState<Parameters<typeof previewCampaign>[0]['data']>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const request = useRef<{ signature: string; id: string }>(null)
  const selected = products.find((item) => item.slug === photo)
  const gallery = selected ? [...new Set([selected.image, ...(selected.images ?? [])])] : []

  async function saveStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true); setError(''); setMessage('')
    try {
      const result = await adminAction({ data: { type: 'email-recipients', recipients: recipients.split(/[\s,]+/).filter(Boolean) } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      setMessage('Notification recipients saved.')
    } catch { setError('Could not save recipients. Try again.') }
    finally { setPending(false) }
  }

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!promotion || pending || uploading) return
    const data = new FormData(event.currentTarget)
    const fields = { promotion_id: Number(promotion), title: String(data.get('title')).trim(), intro: String(data.get('intro')).trim(),
      product: photo || undefined, image: image || galleryImage || undefined, image_alt: String(data.get('image_alt')).trim() || undefined,
      preview_text: String(data.get('preview_text')).trim(), audience_country: country || undefined,
      audience_emails: String(data.get('audience_emails') ?? '').split(/[\s,]+/).filter(Boolean), staff_copy: data.has('staff_copy') }
    const signature = JSON.stringify(fields)
    request.current = request.current?.signature === signature ? request.current : { signature, id: crypto.randomUUID() }
    const draft = { ...fields, id: request.current.id }
    setPending(true); setError(''); setMessage('')
    try {
      const result = await previewCampaign({ data: draft })
      setPreview(result.html); setAudience(result.audience)
      setConfirmed(draft)
      confirm.current?.showModal()
    } catch { setError('Could not render the email preview. Check your draft and try again.') }
    finally { setPending(false) }
  }

  async function upload(file: File) {
    setUploading(true); setError('')
    try {
      const data = new FormData(); data.set('image', file)
      const result = await uploadCampaignImage({ data })
      if (result.ok) { setImage(result.value.url); setPhoto(''); setGalleryImage('') }
      else setError(result.message)
    } catch { setError('Could not upload the campaign image.') }
    finally { setUploading(false) }
  }

  async function send() {
    if (!campaignForm.current || !confirmed || pending) return
    setPending(true); setError(''); setMessage('')
    try {
      const result = await adminAction({ data: { type: 'email-campaign', campaign: confirmed } })
      if (!result.ok) { setError(result.message); return }
      confirm.current?.close()
      setMessage('Campaign queued.')
      campaignForm.current.reset()
      setPhoto(''); setImage(''); setGalleryImage(''); setPromotion(''); setCountry(''); setConfirmed(undefined)
      request.current = null
      await router.invalidate()
    } catch { setError('Could not queue the campaign. Try again.') }
    finally { setPending(false) }
  }

  return <>
    <div className="admin-page-heading"><div><h1>Email campaigns</h1><p className="muted">Manage store notifications and send branded offers.</p></div><div className="admin-actions"><Link to="/admin/email/history" search={{}} className="button secondary">Campaign history</Link><Link to="/admin/promotions/new" className="button secondary">Create a promo code</Link></div></div>
    {error && <p className="error" role="alert">{error}</p>}{message && <p className="account-notice" role="status">{message}</p>}
    <div className="email-admin-grid">
      {admin.role === 'owner' && <form className="admin-record admin-form-section" onSubmit={saveStaff}>
        <h2><Mail size={20} aria-hidden="true" /> Staff notifications</h2>
        <p className="muted">Active staff get new-order and cancellation emails automatically. These additional addresses also receive notifications.</p>
        <label className="field">Notification email addresses<textarea value={recipients} onChange={(event) => setRecipients(event.target.value)} rows={5} maxLength={5200} placeholder="One email per line" /></label>
        <button className="button primary" disabled={pending}>Save recipients</button>
      </form>}
      <form ref={campaignForm} className="admin-record admin-form-section" onSubmit={review}>
        <h2><Send size={20} aria-hidden="true" /> Compose an offer</h2>
        <p className="muted">{settings.subscribers} subscribed customers · {settings.recipients.length} staff recipients configured</p>
        <Dropdown label="Active promo code" value={promotion} onChange={setPromotion} options={[{ value: '', label: 'Select a promotion' }, ...promotions.map((item) => ({ value: String(item.id), label: item.code }))]} />
        <Dropdown label="Customer country" value={country} onChange={setCountry} options={[{ value: '', label: 'All countries' }, ...markets.map((market) => ({ value: market.code, label: market.name }))]} />
        <label className="field">Specific customer emails<textarea name="audience_emails" rows={3} maxLength={10000} placeholder="Optional. One email per line, or separated by commas." /></label>
        <label className="admin-checkbox"><input name="staff_copy" type="checkbox" /> Include staff copies</label>
        <label className="field">Subject<input name="title" placeholder="e.g. Meet the new collection" maxLength={120} required /></label>
        <label className="field">Inbox preview text<input name="preview_text" maxLength={180} placeholder="A short line shown beside the subject" /></label>
        <label className="field">Message<textarea name="intro" placeholder="Tell subscribers what’s new and when the offer ends" minLength={5} maxLength={1500} rows={4} required /></label>
        <Dropdown label="Email image" value={photo} onChange={(value) => { setPhoto(value); setImage(''); setGalleryImage('') }} options={[{ value: '', label: image ? 'Uploaded artwork' : 'Velune collection photo' }, ...products.map((item) => ({ value: item.slug, label: item.name }))]} />
        {gallery.length > 1 && <Dropdown label="Product photo" value={galleryImage || gallery[0]} onChange={setGalleryImage}
          options={gallery.map((url, index) => ({ value: url, label: index ? 'Photo ' + (index + 1) : 'Cover photo' }))} />}
        <label className="admin-file-picker"><Upload size={18} aria-hidden="true" /><span><strong>{uploading ? 'Uploading…' : image ? 'Replace artwork' : 'Upload campaign artwork'}</strong><small>JPEG, PNG or WebP · up to 5 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={pending || uploading} onChange={(event) => {
          const image = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (image) void upload(image)
        }} /></label>
        {image && <button className="text-button" type="button" onClick={() => setImage('')}>Remove uploaded artwork</button>}
        <img className="email-image-preview" src={image || galleryImage || selected?.image || '/images/hero.jpg'} alt={selected?.name ?? 'Campaign artwork preview'} />
        <label className="field">Image description<input name="image_alt" maxLength={120} placeholder="Describe the image for screen readers" /></label>
        <button className="button primary" disabled={pending || uploading || !promotion}>{pending ? 'Working…' : 'Preview email'}</button>
      </form>
    </div>
    <dialog ref={confirm} className="admin-confirm campaign-confirm" aria-labelledby="send-confirm-title" onCancel={(event) => { if (pending) event.preventDefault() }}>
      <h2 id="send-confirm-title">Review campaign</h2>{preview && <iframe className="campaign-preview" title="Email preview" sandbox="" srcDoc={preview} />}<p>{audience} subscribed {audience === 1 ? 'customer matches' : 'customers match'} this audience.{confirmed?.staff_copy ? ' Staff copies are enabled.' : ''}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions"><button type="button" className="button secondary" disabled={pending} onClick={() => confirm.current?.close()}>Back</button>
        <button type="button" className="button primary" disabled={pending || audience === 0} onClick={() => void send()}>{pending ? 'Queuing…' : 'Queue campaign'}</button></div>
    </dialog>
  </>
}
