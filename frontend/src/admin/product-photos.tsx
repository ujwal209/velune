import { ArrowDown, ArrowUp, GripVertical, Star, Trash2 } from 'lucide-react'
import { Reorder, useDragControls } from 'motion/react'
import { useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { ProductPhoto } from '../api/store'

export function ProductPhotos({ photos, setPhotos, disabled }: {
  photos: ProductPhoto[]; setPhotos: Dispatch<SetStateAction<ProductPhoto[]>>; disabled: boolean
}) {
  const [announcement, setAnnouncement] = useState('')

  function move(from: number, to: number) {
    if (to < 0 || to >= photos.length || from === to || disabled) return
    setPhotos((items) => {
      const next = [...items]
      const [photo] = next.splice(from, 1)
      next.splice(to, 0, photo)
      return next
    })
    setAnnouncement(`Photo ${from + 1} moved to position ${to + 1}.`)
  }

  if (!photos.length) return null
  return <>
    <p className="field-note">Drag the handle or use the arrows to reorder. The first photo is the cover.</p>
    <span role="status" className="sr-only">{announcement}</span>
    <Reorder.Group as="ol" axis="y" className="admin-photo-list" values={photos.map((photo) => photo.url)}
      aria-label="Ordered product photos" onReorder={(urls) => {
        if (disabled) return
        setPhotos((items) => {
          const byUrl = new Map(items.map((photo) => [photo.url, photo]))
          return urls.flatMap((url) => byUrl.get(url) ?? [])
        })
      }}>
      {photos.map((photo, index) => <PhotoRow key={photo.url} photo={photo} index={index} last={index === photos.length - 1} disabled={disabled}
        onMove={(to) => move(index, to)}
        onChange={(change) => setPhotos((items) => items.map((item) => item.url === photo.url ? { ...item, ...change } : item))}
        onRemove={() => setPhotos((items) => items.filter((item) => item.url !== photo.url))} />)}
    </Reorder.Group>
  </>
}

function PhotoRow({ photo, index, last, disabled, onMove, onChange, onRemove }: {
  photo: ProductPhoto; index: number; last: boolean; disabled: boolean
  onMove: (to: number) => void; onChange: (change: Partial<ProductPhoto>) => void; onRemove: () => void
}) {
  const drag = useDragControls()
  const label = 'photo ' + (index + 1)
  return <Reorder.Item value={photo.url} dragListener={false} dragControls={drag} className="admin-photo-row"
    whileDrag={{ zIndex: 2, boxShadow: '0 10px 25px #25162c30' }}>
    <div className="admin-photo-preview">
      <img src={photo.url} alt="" width={100} height={110} draggable={false} />
    </div>
    <div className="admin-photo-content">
      <div className="admin-photo-head">
        <strong>Photo {index + 1}</strong>
        {index === 0 && <span className="admin-status good">Cover</span>}
        <div className="admin-photo-tools">
          <span className="admin-photo-grip" title="Drag to reorder" aria-hidden="true" onPointerDown={(event) => { if (!disabled) drag.start(event) }}><GripVertical size={20} /></span>
          <button type="button" className="icon-button" aria-label={'Move ' + label + ' up'} title="Move up" aria-disabled={disabled || index === 0} onClick={() => onMove(index - 1)}><ArrowUp size={17} /></button>
          <button type="button" className="icon-button" aria-label={'Move ' + label + ' down'} title="Move down" aria-disabled={disabled || last} onClick={() => onMove(index + 1)}><ArrowDown size={17} /></button>
          {index > 0 && <button type="button" className="icon-button" aria-label={'Make ' + label + ' the cover'} title="Make cover" disabled={disabled} onClick={() => onMove(0)}><Star size={17} /></button>}
          <button type="button" className="icon-button admin-photo-remove" aria-label={'Remove ' + label} title="Remove photo" disabled={disabled} onClick={onRemove}><Trash2 size={17} /></button>
        </div>
      </div>
      <div className="admin-photo-fields">
        <label className="field">Image description <span className="field-note">{index === 0 ? 'Required for the cover photo' : 'Optional alt text for screen readers'}</span>
          <input aria-label={'Description for ' + label} placeholder="e.g. Front view of the rosewood bag and gold clasp" value={photo.alt} maxLength={120}
            required={index === 0} disabled={disabled} onChange={(event) => onChange({ alt: event.target.value })} />
        </label>
        <label className="field">Caption <span className="field-note">Optional text shown to shoppers</span>
          <input aria-label={'Caption for ' + label} placeholder="e.g. A closer look at the adjustable strap" value={photo.caption} maxLength={240}
            disabled={disabled} onChange={(event) => onChange({ caption: event.target.value })} />
        </label>
      </div>
    </div>
  </Reorder.Item>
}
