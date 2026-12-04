import { Link, useRouter } from '@tanstack/react-router'
import { Eye, EyeOff, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminAction, suggestProductCopy, uploadProductImage } from '../api/admin'
import type { AdminCategory, AdminProduct, ProductCopy } from '../api/admin'
import { productPhotos } from '../shop/product-photos'
import { ProductPhotos } from './product-photos'
import { normaliseColor } from '../shop/color-swatch'
import { Dropdown } from '../shop/dropdown'
import { DeleteRecord } from './record-actions'

const badges = ['None', 'New', 'Sale', 'Bestseller']
const badgeOptions = badges.map((badge) => ({ value: badge, label: badge }))

export function ProductForm({ product, categories }: { product?: AdminProduct; categories: AdminCategory[] }) {
  const categoryOptions = [{ value: '', label: 'Choose a category' }, ...categories.map(({ name }) => ({ value: name, label: name }))]
  const router = useRouter()
  const [name, setName] = useState(product?.name ?? '')
  const [customSlug, setCustomSlug] = useState<string>()
  const [category, setCategory] = useState(product?.category ?? '')
  const [description, setDescription] = useState(product?.description ?? '')
  const [colorHex, setColorHex] = useState(product?.color_hex ?? '')
  const validHex = normaliseColor(colorHex)
  const [badge, setBadge] = useState(product?.badge ?? 'None')
  const [variants, setVariants] = useState(() => product ? product.variants.map((variant, id) => ({ id, ...variant })) : [{ id: 0, name: 'One size', stock: 0 }])
  const [nextId, setNextId] = useState(variants.length)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [photos, setPhotos] = useState(() => productPhotos(product))
  const [published, setPublished] = useState(product?.active ?? false)
  const [generating, setGenerating] = useState(false)
  const [copy, setCopy] = useState<ProductCopy>()
  const [copyError, setCopyError] = useState('')
  const image = photos[0]?.url ?? ''
  const canGenerate = image.startsWith('https://res.cloudinary.com/')
  const slug = product?.slug ?? customSlug ?? name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '')

  async function uploadPhotos(files: File[]) {
    setError('')
    if (files.length + photos.length > 8) { setError('Add up to 8 product photos.'); return }
    setUploading(true)
    try {
      for (const file of files) {
        const data = new FormData()
        data.set('image', file)
        const result = await uploadProductImage({ data })
        if (!result.ok) { setError(file.name + ' — ' + result.message); break }
        setPhotos((current) => current.some((photo) => photo.url === result.value.url) ? current : [...current, { url: result.value.url, alt: '', caption: '' }])
      }
    } catch { setError('Photo upload stopped. Try adding the remaining files again.') }
    finally { setUploading(false) }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || uploading || generating) return
    if (!image) {
      setError('Choose a product photo before saving.')
      return
    }
    const form = new FormData(event.currentTarget)
    const text = (key: string) => String(form.get(key) ?? '').trim()
    if (colorHex.trim() && !validHex) {
      event.currentTarget.querySelector<HTMLInputElement>('[name="color_hex"]')?.reportValidity()
      return
    }
    const photoDetails = photos.map((photo) => ({ ...photo, alt: photo.alt.trim(), caption: photo.caption.trim() }))
    if (!photoDetails[0]?.alt) { setError('Describe the cover photo before saving.'); return }
    const compare = text('compare')
    const submitted = variants.map((variant) => ({
      name: text('variant-' + variant.id),
      stock: Number(text('stock-' + variant.id)),
    }))
    const original = new Map(product?.variants.map((variant) => [variant.name, variant.stock]))
    setPending(true)
    setError('')
    try {
      const result = await adminAction({ data: { type: 'product-save', slug, create: !product, changes: {
        name: name.trim(), category, badge: badge === 'None' ? null : badge, color: text('color'),
        color_hex: validHex ?? null, color_group: text('color_group').toLowerCase() || null,
        image, images: photos.map((photo) => photo.url), photo_details: photoDetails, alt: photoDetails[0].alt,
        description: description.trim(), materials_and_care: text('materials_and_care'), fit_notes: text('fit_notes'),
        show_on_home: form.has('show_on_home'), homepage_priority: Number(text('homepage_priority')),
        price: Number(text('price')), previous_price: compare ? Number(compare) : null,
        active: published, expected_active: product?.active,
        variants: submitted.map((variant) => ({ ...variant, expected: original.get(variant.name) })),
        removed_variants: [...original].filter(([value]) => !submitted.some((variant) => variant.name === value))
          .map(([value, expected]) => ({ name: value, expected })),
      } } })
      if (!result.ok) { setError(result.message); return }
      await router.invalidate()
      await router.navigate({ to: '/admin/products' })
    } catch {
      setError('Could not save the product. Try again.')
    } finally {
      setPending(false)
      setUploading(false)
    }
  }

  async function generate() {
    setGenerating(true)
    setCopy(undefined)
    setCopyError('')
    try {
      const form = new FormData()
      if (image.startsWith('https://res.cloudinary.com/')) form.append('url', image)
      const result = await suggestProductCopy({ data: form })
      if (result.ok) setCopy(result.value)
      else setCopyError(result.message)
    } catch {
      setCopyError('Could not generate product copy. Try again.')
    } finally {
      setGenerating(false)
    }
  }

  async function remove() {
    if (!product) return 'Product not found.'
    const result = await adminAction({ data: { type: 'product-delete', slug: product.slug } })
    if (!result.ok) return result.message
    await router.navigate({ to: '/admin/products' })
    await router.invalidate()
  }

  return <>
    <Link to="/admin/products" className="admin-back">Products</Link>
    <div className="admin-page-heading"><div><h1>{product ? 'Edit product' : 'New product'}</h1>{product && <span className={'admin-status' + (product.active ? ' good' : '')}>{product.active ? 'Published' : 'Draft'}</span>}</div>
      {product && <DeleteRecord title="Delete this product?" description="The listing, stock and product link will be removed. Past orders keep their product details." onDelete={remove} />}
    </div>
    <form className="admin-editor" onSubmit={submit}>
      <section className="admin-record admin-form-section">
        <h2>Listing details</h2>
        <label className="field">Product name<input placeholder="e.g. The Studio Bag" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required /></label>
        <label className="field">Product slug<input placeholder="e.g. the-studio-bag" value={slug} readOnly={!!product} onChange={(event) => setCustomSlug(event.target.value)} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={80} required /></label>
        <label className="field">Description<textarea placeholder="Describe the material, fit, care and details customers should know" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1500} rows={4} required /></label>
        <div className="form-row">
          {categories.length ? <Dropdown label="Category" options={categoryOptions} value={category} onChange={setCategory} /> : <Link to="/admin/categories" className="admin-back">Create a category first</Link>}
          <label className="field">Colour or finish<input name="color" placeholder="e.g. Rosewood" defaultValue={product?.color} maxLength={120} required /></label>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor="product-hex">Colour code <span className="field-note">(optional)</span></label>
            <div className="admin-color-field">
              <input type="color" aria-label="Pick product colour" value={validHex ?? '#A16571'} onChange={(event) => setColorHex(event.target.value.toUpperCase())} />
              <input id="product-hex" name="color_hex" value={colorHex} onChange={(event) => setColorHex(event.target.value)}
                onBlur={() => { if (validHex) setColorHex(validHex) }} placeholder="#A16571" maxLength={7}
                autoComplete="off" spellCheck={false} pattern="#?(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})" aria-describedby="product-hex-help" />
            </div>
            <span id="product-hex-help" className="field-note">Pick a shade or enter a hex code for the storefront swatch.</span>
          </div>
          <label className="field"><span>Colour group <span className="field-note">(optional)</span></span>
            <input name="color_group" defaultValue={product?.color_group ?? ''} placeholder="e.g. studio-bag" maxLength={80} pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*" />
            <span className="field-note">Use the same group for listings in the same category to link their colours.</span>
          </label>
        </div>
      </section>
      <section className="admin-record admin-form-section">
        <h2>Media</h2>
        <ProductPhotos photos={photos} setPhotos={setPhotos} disabled={pending || uploading || generating} />
        <label className="admin-file-picker">
          <Upload size={20} aria-hidden="true" />
          <span><strong>{uploading ? 'Uploading photos…' : 'Add product photos'}</strong><small>{photos.length}/8 · JPEG, PNG or WebP · up to 5 MB each</small></span>
          <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={pending || generating || uploading || photos.length === 8} onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            if (files.length) void uploadPhotos(files)
          }} />
        </label>
        <div className="admin-actions">
          <button type="button" className="button secondary" disabled={!canGenerate || generating || uploading} onClick={() => void generate()}><Sparkles size={17} aria-hidden="true" />{generating ? 'Generating…' : 'Generate title and description'}</button>
        </div>
        {copyError && <p className="error" role="alert">{copyError}</p>}
        {copy && <div className="admin-copy-suggestion" role="status">
          <h3>Suggested copy</h3><p><strong>{copy.title}</strong></p><p>{copy.description}</p>
          <button type="button" className="button secondary" onClick={() => { setName(copy.title); setDescription(copy.description); setCopy(undefined) }}>Use suggestion</button>
        </div>}
      </section>
      <section className="admin-record admin-form-section">
        <h2>Product information</h2>
        <label className="field">Materials and care <span className="field-note">Optional</span>
          <textarea name="materials_and_care" placeholder="e.g. 100% cotton. Machine wash cold with similar colours." maxLength={800} rows={3} defaultValue={product?.materials_and_care} />
        </label>
        <label className="field">Fit and sizing <span className="field-note">Optional</span>
          <textarea name="fit_notes" placeholder="e.g. Relaxed fit. Choose your usual size for an easy fit." maxLength={800} rows={3} defaultValue={product?.fit_notes} />
        </label>
      </section>
      <section className="admin-record admin-form-section">
        <h2>Pricing</h2>
        <div className="form-row">
          <label className="field">Price (INR)<input type="number" name="price" placeholder="e.g. 2490" min={1} max={10000000} defaultValue={product?.price} required /></label>
          <label className="field">Compare-at price (INR)<input type="number" name="compare" placeholder="e.g. 2990" min={1} max={10000000} defaultValue={product?.previous_price ?? ''} /></label>
        </div>
      </section>
      <section className="admin-record admin-form-section">
        <h2>Publishing and merchandising</h2>
        <fieldset className="product-publication-options" disabled={pending}>
          <legend>Storefront visibility</legend>
          <div>
            <label className="product-publication-choice"><input type="radio" checked={published} name="publication" onChange={() => setPublished(true)} />
              <Eye size={19} aria-hidden="true" /><span><strong>Published</strong><small>Visible in the storefront and available to buy when in stock.</small></span></label>
            <label className="product-publication-choice"><input type="radio" checked={!published} name="publication" onChange={() => setPublished(false)} />
              <EyeOff size={19} aria-hidden="true" /><span><strong>Draft</strong><small>Hidden from shoppers. Save as a draft to unpublish.</small></span></label>
          </div>
        </fieldset>
        <Dropdown label="Product badge" options={badgeOptions} value={badge} onChange={setBadge} />
        <label className="admin-checkbox"><input type="checkbox" name="show_on_home" defaultChecked={product?.show_on_home ?? true} /> Eligible for the homepage when published</label>
        <label className="field">Homepage priority
          <input type="number" name="homepage_priority" min={0} max={100} step={1} defaultValue={product?.homepage_priority ?? 0} required />
          <span className="field-note">Higher numbers move eligible, in-stock products toward the front of Featured pieces. Use 0 for automatic placement.</span>
        </label>
      </section>
      <section className="admin-record admin-form-section">
        <h2>Variants and inventory</h2>
        {variants.map((variant) => <div className="admin-variant-row" key={variant.id}>
          <label className="field">Option name<input name={'variant-' + variant.id} placeholder="e.g. Medium or One size" defaultValue={variant.name} maxLength={45} required /></label>
          <label className="field">Stock<input type="number" name={'stock-' + variant.id} placeholder="e.g. 12" min={0} max={100000} defaultValue={variant.stock} required /></label>
          <button type="button" className="icon-button" aria-label="Remove option" disabled={variants.length === 1} onClick={() => setVariants(variants.filter((item) => item.id !== variant.id))}><Trash2 size={17} /></button>
        </div>)}
        <button type="button" className="button secondary admin-add-variant" disabled={variants.length === 30} onClick={() => {
          setVariants([...variants, { id: nextId, name: '', stock: 0 }])
          setNextId(nextId + 1)
        }}><Plus size={16} /> Add variant</button>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions">
        <Link to="/admin/products" className="button secondary">Cancel</Link>
        <button className="button primary" disabled={pending || uploading || generating || !category}>{uploading ? 'Uploading photo…' : pending ? 'Saving…' : 'Save product'}</button>
      </div>
    </form>
  </>
}
