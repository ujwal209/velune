import { Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'

export function DeleteRecord({ title, description, onDelete }: {
  title: string; description: string; onDelete: () => Promise<string | undefined>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setPending(true)
    setError('')
    try {
      const failure = await onDelete()
      if (failure) setError(failure)
      else dialog.current?.close()
    } catch {
      setError('Deletion failed. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return <>
    <button type="button" className="button admin-danger" onClick={() => { setError(''); dialog.current?.showModal() }}><Trash2 size={16} aria-hidden="true" /> Delete</button>
    <dialog ref={dialog} className="admin-confirm" aria-labelledby={heading} onCancel={(event) => { if (pending) event.preventDefault() }}>
      <h2 id={heading}>{title}</h2>
      <p>{description}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="admin-actions">
        <button type="button" autoFocus className="button secondary" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="button admin-danger" disabled={pending} onClick={() => void remove()}>{pending ? 'Deleting…' : 'Delete permanently'}</button>
      </div>
    </dialog>
  </>
}
