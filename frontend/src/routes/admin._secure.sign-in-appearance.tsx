import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Flower2, Monitor, Smartphone, Upload } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, adminAuthAppearance, uploadAuthImage } from '../api/admin'
import { defaultAuthAppearance } from '../api/store'
import type { AuthAppearance } from '../api/store'
import { AuthArtwork } from '../shop/auth-artwork'
import { Dropdown } from '../shop/dropdown'

const layouts = [
  { value: 'image-left', label: 'Image on left' },
  { value: 'image-right', label: 'Image on right' },
  { value: 'form-only', label: 'Form only' },
] as const
const focalPoints = [{ value: 'top', label: 'Top' }, { value: 'center', label: 'Centre' }, { value: 'bottom', label: 'Bottom' }] as const

export const Route = createFileRoute('/admin/_secure/sign-in-appearance')({
  loader: (): Promise<AuthAppearance> => adminAuthAppearance(),
  head: () => ({ meta: [{ title: 'Sign-in appearance — Velune Admin' }] }),
  component: SignInAppearance,
})

function SignInAppearance() {
  const router = useRouter()
  const [settings, setSettings] = useState<AuthAppearance>(Route.useLoaderData())
  const [preview, setPreview] = useState<'desktop' | 'mobile'>('desktop')
  const [pending, setPending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const disabled = pending || uploading

  function update(patch: Partial<AuthAppearance>) {
    setSettings((value) => ({ ...value, ...patch }))
    setStatus('')
  }

  async function upload(file: File) {
    if (disabled) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.set('image', file)
      const result = await uploadAuthImage({ data: form })
      if (result.ok) update({ image: result.value.url })
      else setError(result.message)
    } catch { setError('Could not upload the image. Try again.') }
    finally { setUploading(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    setPending(true); setError(''); setStatus('')
    try {
      const result = await adminAction({ data: { type: 'auth-appearance-save', settings } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      setStatus('Sign-in appearance saved.')
    } catch { setError('Could not save the appearance. Try again.') }
    finally { setPending(false) }
  }

  return <>
    <div className="admin-page-heading"><div><h1>Sign-in appearance</h1><p className="muted">Configure the artwork shared by customer sign-in, registration, verification, and password reset.</p></div>
      <Link to="/" className="button secondary">View storefront</Link></div>
    <div className="auth-appearance-editor">
      <form className="admin-record admin-form-section" method="post" onSubmit={save}>
        <h2>Layout and artwork</h2>
        <Dropdown<AuthAppearance['layout']> label="Modal layout" options={layouts} value={settings.layout} onChange={(layout) => update({ layout })} />
        {settings.layout !== 'form-only' && <>
          <label className="admin-checkbox"><input type="checkbox" checked={settings.show_mobile_image}
            onChange={(event) => update({ show_mobile_image: event.target.checked })} /> Show artwork on phones</label>
          <label className="admin-file-picker"><Upload size={18} aria-hidden="true" /><span>{uploading ? 'Uploading…' : 'Choose artwork'}</span>
            <input type="file" aria-label="Sign-in artwork image" accept="image/jpeg,image/png,image/webp" disabled={disabled}
              onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void upload(file) }} />
          </label>
          {settings.image && <button type="button" className="text-button admin-back" disabled={disabled}
            onClick={() => update({ image: null, image_alt: '' })}>Restore default image</button>}
          <label className="field">Image description<input maxLength={120} value={settings.image_alt} placeholder="Describe the image or leave blank if decorative"
            onChange={(event) => update({ image_alt: event.target.value })} /></label>
          <Dropdown<AuthAppearance['focal_point']> label="Image focal point" options={focalPoints} value={settings.focal_point}
            onChange={(focal_point) => update({ focal_point })} />
          <label className="field">Artwork headline<input maxLength={90} value={settings.heading} onChange={(event) => update({ heading: event.target.value })} /></label>
          <label className="field">Artwork caption<textarea rows={2} maxLength={180} value={settings.caption} onChange={(event) => update({ caption: event.target.value })} /></label>
        </>}
        {status && <p role="status" className="account-notice">{status}</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="admin-actions"><button className="button primary" disabled={disabled}>{pending ? 'Saving…' : 'Save appearance'}</button>
          <button type="button" className="button secondary" disabled={disabled} onClick={() => update(defaultAuthAppearance)}>Reset to defaults</button></div>
      </form>
      <section className="admin-record auth-appearance-preview" aria-label="Appearance preview">
        <div className="admin-page-heading"><h2>Preview</h2><div className="admin-actions auth-preview-mode" role="group" aria-label="Preview size">
          <button className="icon-button" type="button" aria-label="Desktop preview" aria-pressed={preview === 'desktop'} onClick={() => setPreview('desktop')}><Monitor size={19} /></button>
          <button className="icon-button" type="button" aria-label="Mobile preview" aria-pressed={preview === 'mobile'} onClick={() => setPreview('mobile')}><Smartphone size={19} /></button>
        </div></div>
        <div className="auth-preview-stage" data-preview={preview}>
          <div className="customer-auth-layout" data-layout={settings.layout} data-mobile-image={settings.show_mobile_image}>
            <AuthArtwork appearance={settings} />
            <div className="customer-auth-content" aria-hidden="true">
              <div className="customer-auth-top"><span><Flower2 size={17} /> Velune</span></div>
              <strong>Sign in</strong><span className="auth-preview-field">Email address</span>
              <span className="auth-preview-field">Password</span><span className="auth-preview-action">Sign in</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </>
}
