import { Moon, Sun } from 'lucide-react'
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { themeCookie } from '../api/theme'
import type { Theme } from '../api/theme'

const ThemeContext = createContext<{ theme?: Theme; setTheme: (theme: Theme) => void } | null>(null)

export function ThemeProvider({ theme, setTheme, children }: { theme?: Theme; setTheme: (theme: Theme) => void; children: ReactNode }) {
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}

export function ThemeToggle() {
  const preferences = useContext(ThemeContext)
  const [systemDark, setSystemDark] = useState(false)

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    function sync() { setSystemDark(query.matches) }
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  const dark = preferences?.theme ? preferences.theme === 'dark' : systemDark
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'

  return <button type="button" className="icon-button theme-toggle" title={label} aria-label={label} onClick={() => {
    const next = dark ? 'light' : 'dark'
    preferences?.setTheme(next)
    const secure = location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${themeCookie}=${next}; Path=/; Max-Age=15552000; SameSite=Lax${secure}`
  }}>{dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}</button>
}
