import { ChevronLeft, ChevronRight, Maximize2, Minus, Plus, X, ZoomIn } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { Product } from '../api/store'
import { productPhotos } from './product-photos'

const zoomLevels = [1, 1.5, 2, 3]

export function ProductGallery({ product }: { product: Product }) {
  const photos = productPhotos(product)
  const [selected, setSelected] = useState(0)
  const [zoomIndex, setZoomIndex] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const title = useId()
  const drag = useRef<{ x: number; y: number; left: number; top: number }>(null)
  const zoom = zoomLevels[zoomIndex]
  const shown = Math.min(selected, photos.length - 1)
  const photo = photos[shown]
  const alt = photo?.alt || product.name + ' view ' + (shown + 1)

  useEffect(() => {
    const stage = viewport.current
    if (stage && dialog.current?.open) {
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2
    }
  }, [zoom, shown])

  function select(index: number) {
    setSelected((index + photos.length) % photos.length)
    setZoomIndex(0)
  }

  function adjust(step: number) {
    setZoomIndex((index) => Math.max(0, Math.min(zoomLevels.length - 1, index + step)))
  }

  function handleKey(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault()
      adjust(event.key === '-' ? -1 : 1)
    }
    if (zoom !== 1 || photos.length < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    select(shown + (event.key === 'ArrowLeft' ? -1 : 1))
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (zoom === 1 || event.pointerType !== 'mouse' || event.button !== 0) return
    const stage = event.currentTarget
    drag.current = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop }
    stage.setPointerCapture(event.pointerId)
  }

  if (!photo) return null
  return <div className="product-gallery">
    <button className="detail-photo product-zoom-trigger" type="button" aria-label="Open product image viewer" aria-description={alt} onClick={() => dialog.current?.showModal()}>
      <img src={photo.url} alt={alt} width={750} height={900} />
      <span><ZoomIn size={18} aria-hidden="true" /> Zoom image</span>
    </button>
    {photo.caption && <p className="product-photo-caption" aria-live="polite">{photo.caption}</p>}
    {photos.length > 1 && <div className="gallery-thumbs" role="group" aria-label="Product photos">{photos.map(({ url, alt }, index) => (
      <button type="button" key={url} aria-label={`Show photo ${index + 1}`} aria-description={alt || undefined} aria-pressed={index === shown} onClick={() => select(index)}>
        <img src={url} alt="" width={68} height={68} />
      </button>
    ))}</div>}
    <dialog ref={dialog} className="product-lightbox" aria-labelledby={title} onKeyDown={handleKey} onClose={() => setZoomIndex(0)}>
      <header><div><h2 id={title}>{product.name}</h2><p className="muted">Photo {shown + 1} of {photos.length}</p>{photo.caption && <p className="product-photo-caption">{photo.caption}</p>}</div>
        <button type="button" className="icon-button" aria-label="Close image viewer" onClick={() => dialog.current?.close()}><X size={23} /></button>
      </header>
      <div className="product-lightbox-stage" data-zoomed={zoom > 1} ref={viewport} tabIndex={0} role="region" aria-label="Product photo. Scroll or drag to pan when zoomed."
        onPointerDown={startDrag} onPointerMove={(event) => {
          if (!drag.current) return
          event.currentTarget.scrollLeft = drag.current.left - (event.clientX - drag.current.x)
          event.currentTarget.scrollTop = drag.current.top - (event.clientY - drag.current.y)
        }} onPointerUp={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }}
        onDoubleClick={() => setZoomIndex((index) => index ? 0 : 2)}>
        <div className="product-lightbox-canvas" style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}>
          <img src={photo.url} alt={alt} draggable={false} />
        </div>
      </div>
      <footer>
        {photos.length > 1 && <div className="lightbox-controls" role="group" aria-label="Browse photos">
          <button type="button" className="icon-button" aria-label="Previous photo" onClick={() => select(shown - 1)}><ChevronLeft size={22} /></button>
          <button type="button" className="icon-button" aria-label="Next photo" onClick={() => select(shown + 1)}><ChevronRight size={22} /></button>
        </div>}
        <div className="lightbox-controls" role="group" aria-label="Zoom controls">
          <button type="button" className="icon-button" aria-label="Zoom out" aria-disabled={zoomIndex === 0} onClick={() => adjust(-1)}><Minus size={20} /></button>
          <span aria-live="polite">{zoom * 100}%</span>
          <button type="button" className="icon-button" aria-label="Zoom in" aria-disabled={zoomIndex === zoomLevels.length - 1} onClick={() => adjust(1)}><Plus size={20} /></button>
          <button type="button" className="icon-button" aria-label="Reset zoom" aria-disabled={zoomIndex === 0} onClick={() => setZoomIndex(0)}><Maximize2 size={18} /></button>
        </div>
      </footer>
    </dialog>
  </div>
}
