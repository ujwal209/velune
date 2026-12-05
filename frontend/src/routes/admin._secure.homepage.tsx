import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, Eye, Image, LayoutTemplate, Pencil, Upload, X } from 'lucide-react'
import { useState } from 'react'
import { adminAction, adminHomepage, uploadHomepageImage } from '../api/admin'
import { defaultPromotion, loadStoreCatalog } from '../api/store'
import type { HomepagePromotion, HomepageSettings, HomepageShortcut } from '../api/store'
import { isInStock } from '../shop/catalog'
import { CategoryIcons } from '../shop/category-icon'
import { Dropdown } from '../shop/dropdown'
import { StorefrontHomepage } from '../shop/homepage'
import { homepageSectionOrder, homepageSections, orderedCategories } from '../shop/homepage-layout'
import { ShopProvider } from '../shop/state'

const layouts = [
  { value: 'market', label: 'Marketplace' },
  { value: 'banner', label: 'Wide banner' },
  { value: 'catalog', label: 'Catalog first' },
] as const
const slots = { hero: 'Main banner', offer: 'Offers card', collection: 'Collection card' } as const
const shortcuts: Record<HomepageShortcut, string> = { delivery: 'Delivery', orders: 'Track orders', favourites: 'Save favourites' }
const destinations = [
  { value: 'auto', label: 'Storefront default' }, { value: 'catalog', label: 'All products' },
  { value: 'offers', label: 'Sale and offers' }, { value: 'in-stock', label: 'In-stock products' },
  { value: 'category', label: 'A category' }, { value: 'product', label: 'A product' }, { value: 'about', label: 'About Velune' },
] as const

export const Route = createFileRoute('/admin/_secure/homepage')({
  loader: async () => {
    const [settings, catalog] = await Promise.all([adminHomepage(), loadStoreCatalog()])
    return { settings, catalog }
  },
  head: () => ({ meta: [{ title: 'Homepage — Velune Admin' }] }),
  component: HomepageEditor,
})

function HomepageEditor() {
  const { settings: saved, catalog: data } = Route.useLoaderData()
  const { products, categories } = data
  const router = useRouter()
  const [draft, setDraft] = useState<HomepageSettings>()
  const [selection, setSelection] = useState('')
  const [previewOnly, setPreviewOnly] = useState(false)
  const [pending, setPending] = useState(false)
  const [uploading, setUploading] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const settings = draft ?? saved
  const order = homepageSectionOrder(settings)
  const categoryOrder = orderedCategories(settings, categories)
  const sections = [
    { value: 'layout', label: 'Page layout and visibility' },
    ...Object.entries(slots).map(([value, label]) => ({ value, label })),
    { value: 'collections', label: 'Collections section' },
    ...categoryOrder.map((name) => ({ value: 'tile:' + name, label: name + ' tile' })),
    { value: 'featured', label: 'Featured products' },
    ...Object.entries(shortcuts).map(([key, label]) => ({ value: 'shortcut:' + key, label })),
  ]
  const selected = sections.find(({ value }) => value === selection)
  const categoryOptions = [{ value: '', label: 'Choose a category' }, ...categories.map((name) => ({ value: name, label: name }))]
  const productOptions = [{ value: '', label: 'Choose a product' }, ...products.map(({ slug, name }) => ({ value: slug, label: name }))]

  function edit(change: (current: HomepageSettings) => HomepageSettings) {
    setDraft((current) => change(current ?? saved))
    setNotice('')
    setError('')
  }

  function update(patch: Partial<HomepageSettings>) {
    edit((current) => ({ ...current, ...patch }))
  }

  async function upload(key: string, file: File, apply: (patch: Partial<HomepagePromotion>) => void) {
    if (pending || uploading) return
    setUploading(key)
    setError('')
    try {
      const form = new FormData()
      form.set('image', file)
      const result = await uploadHomepageImage({ data: form })
      if (result.ok) apply({ image: result.value.url })
      else setError(result.message)
    } catch {
      setError('Could not upload the image. Try again.')
    } finally {
      setUploading('')
    }
  }

  async function save() {
    if (!draft || pending || uploading) return
    const linkBlocks = [
      ...Object.keys(slots).map((key) => ({ key, content: settings[key as keyof typeof slots] })),
      ...Object.entries(settings.category_tiles).map(([name, content]) => ({ key: 'tile:' + name, content })),
      ...Object.entries(settings.shortcuts).map(([key, content]) => ({ key: 'shortcut:' + key, content })),
      { key: 'collections', content: settings.collections_link },
      { key: 'featured', content: settings.featured_link },
    ]
    const incomplete = linkBlocks.find(({ content }) => ['category', 'product'].includes(content.destination) && !content.destination_value)
    if (incomplete) {
      setPreviewOnly(false)
      setSelection(incomplete.key)
      setError('Choose a category or product for the selected link.')
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await adminAction({ data: { type: 'homepage-save', settings } })
      if (!result.ok) {
        setError(result.message)
        return
      }
      await router.invalidate()
      setDraft(undefined)
      setNotice('Homepage published.')
    } catch {
      setError('Could not save the homepage. Try again.')
    } finally {
      setPending(false)
    }
  }

  function linkFields(content: HomepagePromotion, apply: (patch: Partial<HomepagePromotion>) => void) {
    return <>
      <Dropdown label="Link destination" value={content.destination} options={destinations}
        onChange={(destination) => apply({ destination, destination_value: '' })} />
      {content.destination === 'category' && <Dropdown label="Link category" value={content.destination_value}
        options={categoryOptions} onChange={(destination_value) => apply({ destination_value })} />}
      {content.destination === 'product' && <Dropdown label="Link product" value={content.destination_value}
        options={productOptions} onChange={(destination_value) => apply({ destination_value })} />}
    </>
  }

  function artwork(label: string, content: HomepagePromotion, apply: (patch: Partial<HomepagePromotion>) => void) {
    return <Artwork label={label} content={content} onEdit={apply}
      onUpload={(file) => void upload(selection, file, apply)} uploading={uploading === selection} disabled={pending || !!uploading} />
  }

  function buttonFields(content: HomepagePromotion, apply: (patch: Partial<HomepagePromotion>) => void) {
    return <>
      <Toggle label="Show section link" checked={content.enabled} onChange={(enabled) => apply({ enabled })} />
      {content.enabled && <>
        <TextField label="Link label" value={content.action_label} limit={60} onChange={(action_label) => apply({ action_label })} />
        {linkFields(content, apply)}
      </>}
    </>
  }

  function inspector() {
    if (selection === 'layout') return <>
      <Dropdown label="Homepage layout" options={layouts} value={settings.layout} onChange={(layout) => update({ layout, section_order: [] })} />
      <h3>Section order</h3>
      <OrderList label="Homepage section order" items={order.map((value) => ({ value, label: homepageSections.find(({ id }) => id === value)?.label ?? value }))}
        onMove={(index, delta) => update({ section_order: moved(order, index, delta) })} />
      {settings.section_order.length > 0 && <button type="button" className="text-button admin-back" onClick={() => update({ section_order: [] })}>Reset section order</button>}
      <h3>Section visibility</h3>
      <Toggle label="Show collections" checked={settings.show_collections} onChange={(show_collections) => update({ show_collections })} />
      <Toggle label="Show featured products" checked={settings.show_featured} onChange={(show_featured) => update({ show_featured })} />
      <Toggle label="Show shopping shortcuts" checked={settings.show_services} onChange={(show_services) => update({ show_services })} />
    </>
    if (selection === 'collections') return <>
      <Toggle label="Show collections" checked={settings.show_collections} onChange={(show_collections) => update({ show_collections })} />
      <TextField label="Collections heading" value={settings.collections_title} placeholder="Explore the collections" onChange={(collections_title) => update({ collections_title })} />
      <TextField label="Collections eyebrow" value={settings.collections_eyebrow} limit={60} placeholder="Shop by category" onChange={(collections_eyebrow) => update({ collections_eyebrow })} />
      {buttonFields(settings.collections_link, (patch) => edit((current) => ({ ...current, collections_link: { ...current.collections_link, ...patch } })))}
      <h3>Tile order</h3>
      <OrderList label="Collection tile order" items={categoryOrder.map((value) => ({ value, label: value }))}
        onMove={(index, delta) => update({ category_order: moved(categoryOrder, index, delta) })} />
      {settings.category_order.length > 0 && <button type="button" className="text-button admin-back" onClick={() => update({ category_order: [] })}>Reset tile order</button>}
      <Link className="text-button admin-back" to="/admin/categories">Manage categories and icons</Link>
    </>
    if (selection === 'featured') {
      const chosen = settings.featured_products
      const remaining = products.filter((product) => product.show_on_home !== false && isInStock(product) && !chosen.includes(product.slug))
      return <>
        <Toggle label="Show featured products" checked={settings.show_featured} onChange={(show_featured) => update({ show_featured })} />
        <TextField label="Featured section heading" value={settings.featured_title} placeholder="Featured pieces" onChange={(featured_title) => update({ featured_title })} />
        {buttonFields(settings.featured_link, (patch) => edit((current) => ({ ...current, featured_link: { ...current.featured_link, ...patch } })))}
        <Dropdown label="Featured product count" value={String(settings.featured_count)}
          options={Array.from({ length: 7 }, (_, index) => ({ value: String(index + 2), label: String(index + 2) }))}
          onChange={(value) => update({ featured_count: Number(value) })} />
        <h3>Pinned products</h3>
        <p className="muted">Pinned products appear first when available. Velune fills any remaining slots from the catalog.</p>
        <OrderList label="Pinned product order" items={chosen.map((value) => ({ value, label: products.find(({ slug }) => slug === value)?.name ?? value }))}
          onMove={(index, delta) => update({ featured_products: moved(chosen, index, delta) })}
          onRemove={(slug) => update({ featured_products: chosen.filter((value) => value !== slug) })} />
        {chosen.length < 8 && remaining.length > 0 && <Dropdown label="Pin an in-stock product" value=""
          options={[{ value: '', label: 'Choose a product' }, ...remaining.map(({ slug, name }) => ({ value: slug, label: name }))]}
          onChange={(slug) => { if (slug) update({ featured_products: [...chosen, slug] }) }} />}
        <Link className="text-button admin-back" to="/admin/products">Manage product details and photos</Link>
      </>
    }
    if (selection.startsWith('tile:')) {
      const name = selection.slice(5)
      const tile = Object.hasOwn(settings.category_tiles, name) ? settings.category_tiles[name] : defaultPromotion
      const apply = (patch: Partial<HomepagePromotion>) => edit((current) => ({
        ...current, category_tiles: { ...current.category_tiles, [name]: {
          ...(Object.hasOwn(current.category_tiles, name) ? current.category_tiles[name] : defaultPromotion), ...patch,
        } },
      }))
      return <>
        <Toggle label="Show this collection tile" checked={tile.enabled} onChange={(enabled) => apply({ enabled })} />
        {artwork(name + ' tile', tile, apply)}
        {linkFields(tile, apply)}
      </>
    }
    if (selection.startsWith('shortcut:')) {
      const key = selection.slice(9) as HomepageShortcut
      const content = settings.shortcuts[key] ?? defaultPromotion
      const apply = (patch: Partial<HomepagePromotion>) => edit((current) => ({
        ...current, shortcuts: { ...current.shortcuts, [key]: { ...(current.shortcuts[key] ?? defaultPromotion), ...patch } },
      }))
      return <>
        <Toggle label="Show this shortcut" checked={content.enabled} onChange={(enabled) => apply({ enabled })} />
        <TextField label="Shortcut title" value={content.title} placeholder={shortcuts[key]} onChange={(title) => apply({ title })} />
        <label className="field">Shortcut text<textarea value={content.text} rows={2} maxLength={300} placeholder="Use storefront default" onChange={(event) => apply({ text: event.target.value })} /></label>
        {linkFields(content, apply)}
      </>
    }
    if (Object.hasOwn(slots, selection)) {
      const key = selection as keyof typeof slots
      const content = settings[key]
      const apply = (patch: Partial<HomepagePromotion>) => edit((current) => ({ ...current, [key]: { ...current[key], ...patch } }))
      return <>
        <Toggle label={'Show ' + slots[key].toLowerCase()} checked={content.enabled} onChange={(enabled) => apply({ enabled })} />
        <TextField label="Eyebrow" limit={60} value={content.eyebrow} onChange={(eyebrow) => apply({ eyebrow })} />
        {artwork(slots[key], content, apply)}
        <TextField label="Button label" limit={60} value={content.action_label} onChange={(action_label) => apply({ action_label })} />
        {linkFields(content, apply)}
      </>
    }
  }

  return <div className="homepage-builder">
    <div className="admin-page-heading"><div><h1>Homepage</h1><p className="muted">Select a block on the storefront preview to edit it.</p></div></div>
    <div className="homepage-builder-toolbar">
      <div className="homepage-builder-tools">
        <button type="button" className="button secondary" onClick={() => { setPreviewOnly(false); setSelection('layout') }}><LayoutTemplate size={17} /> Layout</button>
        {!previewOnly && <Dropdown compact label="Edit homepage block" options={[{ value: '', label: 'Select a block' }, ...sections]} value={selected?.value ?? ''} onChange={setSelection} />}
        <button type="button" className="button secondary" aria-pressed={previewOnly} onClick={() => setPreviewOnly(!previewOnly)}>
          {previewOnly ? <Pencil size={17} /> : <Eye size={17} />}{previewOnly ? 'Back to editing' : 'Preview only'}
        </button>
      </div>
      <div className="homepage-builder-publish">
        <span className="muted" role="status">{notice || (draft ? 'Unsaved changes' : 'Published')}</span>
        <button type="button" className="button primary" disabled={!draft || pending || !!uploading} onClick={() => void save()}>{pending ? 'Saving…' : 'Save homepage'}</button>
      </div>
      {error && <p className="error homepage-builder-message" role="alert">{error}</p>}
    </div>
    <div className="homepage-builder-preview" aria-label="Storefront homepage preview" data-editing={!previewOnly}
      onClickCapture={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (previewOnly || !(event.target instanceof Element)) return
        const block = event.target.closest<HTMLElement>('[data-home-block]')?.dataset.homeBlock
        if (block) setSelection(block)
      }}
      onAuxClickCapture={(event) => event.preventDefault()}>
      <div inert={previewOnly}>
        <CategoryIcons.Provider value={data.categoryIcons}>
          <ShopProvider {...data} account={null} preview>
            <StorefrontHomepage settings={settings} preview selectedBlock={previewOnly ? undefined : selection} />
          </ShopProvider>
        </CategoryIcons.Provider>
      </div>
    </div>
    {!previewOnly && selected && <aside className="homepage-inspector" aria-labelledby="homepage-inspector-title">
      <div className="homepage-inspector-heading">
        <h2 id="homepage-inspector-title">{selected.label}</h2>
        <button className="icon-button" type="button" aria-label="Close block editor" onClick={() => setSelection('')}><X size={19} /></button>
      </div>
      <fieldset key={selection} className="homepage-inspector-fields" disabled={pending} aria-label={selected.label + ' settings'}>
        {inspector()}
      </fieldset>
    </aside>}
  </div>
}

function moved<Value>(items: Value[], index: number, delta: number) {
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(index + delta, 0, item)
  return next
}

function OrderList({ label, items, onMove, onRemove }: {
  label: string; items: { value: string; label: string }[]; onMove: (index: number, delta: number) => void; onRemove?: (value: string) => void
}) {
  if (!items.length) return null
  return <ol className="homepage-section-order" aria-label={label}>{items.map((item, index) => <li key={item.value}>
    <strong>{item.label}</strong>
    <div className="admin-actions">
      <button type="button" className="icon-button" disabled={index === 0} aria-label={'Move ' + item.label + ' up'} onClick={() => onMove(index, -1)}><ArrowUp size={16} /></button>
      <button type="button" className="icon-button" disabled={index === items.length - 1} aria-label={'Move ' + item.label + ' down'} onClick={() => onMove(index, 1)}><ArrowDown size={16} /></button>
      {onRemove && <button type="button" className="icon-button" aria-label={'Unpin ' + item.label} onClick={() => onRemove(item.value)}><X size={16} /></button>}
    </div>
  </li>)}</ol>
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="admin-checkbox"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /> {label}</label>
}

function TextField({ label, value, onChange, limit = 120, placeholder = 'Use storefront default' }: {
  label: string; value: string; onChange: (value: string) => void; limit?: number; placeholder?: string
}) {
  return <label className="field">{label}<input value={value} maxLength={limit} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>
}

function Artwork({ label, content, onEdit, onUpload, uploading, disabled }: {
  label: string; content: HomepagePromotion; onEdit: (patch: Partial<HomepagePromotion>) => void
  onUpload: (file: File) => void; uploading: boolean; disabled: boolean
}) {
  return <>
    <TextField label={label + ' title'} value={content.title} onChange={(title) => onEdit({ title })} />
    <label className="field">{label} text<textarea value={content.text} maxLength={300} rows={2} placeholder="Use storefront default" onChange={(event) => onEdit({ text: event.target.value })} /></label>
    <div className="homepage-artwork">
      {content.image ? <img src={content.image} alt={content.image_alt} /> : <div><Image size={24} aria-hidden="true" /><span>Default artwork</span></div>}
      <div>
        <TextField label="Image description" value={content.image_alt} placeholder="Describe the artwork" onChange={(image_alt) => onEdit({ image_alt })} />
        <label className="admin-file-picker"><Upload size={17} aria-hidden="true" /><span>{uploading ? 'Uploading…' : 'Choose image'}</span>
          <input type="file" aria-label={label + ' image'} accept="image/jpeg,image/png,image/webp" disabled={disabled}
            onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) onUpload(file) }} />
        </label>
        {content.image && <button type="button" className="text-button admin-back" disabled={disabled} onClick={() => onEdit({ image: null, image_alt: '' })}>Restore default image</button>}
      </div>
    </div>
  </>
}
