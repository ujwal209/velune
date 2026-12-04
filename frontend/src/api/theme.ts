import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'

export type Theme = 'light' | 'dark'
export const themeCookie = 'velune_theme'

export const loadTheme = createServerFn().handler((): Theme | undefined => {
  const value = getCookie(themeCookie)
  return value === 'light' || value === 'dark' ? value : undefined
})
