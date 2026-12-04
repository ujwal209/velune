import { Link } from '@tanstack/react-router'
import { Cookie, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CookieChoice } from '../api/store'
import { useShop } from './state'

export function CookieBanner() {
  const { cookieChoice, cookieSettingsOpen, closeCookieSettings, saveCookieChoice } = useShop()
  const panel = useRef<HTMLElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!cookieSettingsOpen) return
    const previous = document.activeElement
    panel.current?.focus()
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus() }
  }, [cookieSettingsOpen])

  if (cookieChoice && !cookieSettingsOpen) return null

  async function save(choice: CookieChoice) {
    setPending(true)
    setError('')
    try {
      await saveCookieChoice(choice)
    } catch {
      setError('Your cookie choice couldn’t be saved. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <aside ref={panel} tabIndex={-1} className="cookie-banner" aria-labelledby="cookie-title">
      <div className="cookie-heading">
        <span className="cookie-icon"><Cookie size={19} aria-hidden="true" /></span>
        <h2 id="cookie-title">{cookieSettingsOpen ? 'Cookie settings' : 'Your cookie choices'}</h2>
        {cookieChoice && <button type="button" className="icon-button" aria-label="Close cookie settings" onClick={closeCookieSettings}><X size={18} /></button>}
      </div>
      <p>Essential cookies support sign-in and save your choice. With your permission, Velune can also remember your country and currency.</p>
      {cookieSettingsOpen && cookieChoice && <p className="cookie-current">Current choice {cookieChoice === 'preferences' ? 'allows preferences.' : 'uses essentials only.'}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="cookie-actions">
        <button type="button" className="button secondary" disabled={pending} onClick={() => void save('essential')}>Essential only</button>
        <button type="button" className="button secondary" disabled={pending} onClick={() => void save('preferences')}>Allow preferences</button>
      </div>
      <Link to="/privacy" className="cookie-policy">Privacy policy</Link>
    </aside>
  )
}
