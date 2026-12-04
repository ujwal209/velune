import * as motion from 'motion/react-m'
import { Check, ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

export type DropdownOption<Value extends string> = {
  value: Value
  label: string
  icon?: ReactNode
  detail?: string
}

type DropdownProps<Value extends string> = {
  label: string
  options: readonly DropdownOption<Value>[]
  value: Value
  onChange: (value: Value) => void
  name?: string
  leading?: ReactNode
  compact?: boolean
}

export function Dropdown<Value extends string>({
  label, options, value, onChange, name, leading, compact,
}: DropdownProps<Value>) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const search = useRef({ term: '', at: 0 })
  const [popup, setPopup] = useState<{ side: 'above' | 'below'; height: number }>()
  const [active, setActive] = useState(0)
  const selected = options.findIndex((item) => item.value === value)
  const current = options[selected] ?? options[0]
  const listId = id + '-options'
  const optionId = (index: number) => listId + '-' + index

  const dismiss = useCallback(() => {
    search.current.term = ''
    setPopup(undefined)
  }, [])

  useEffect(() => {
    if (!popup) return
    function handleOutsidePress(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) dismiss()
    }
    document.addEventListener('pointerdown', handleOutsidePress)
    return () => document.removeEventListener('pointerdown', handleOutsidePress)
  }, [popup, dismiss])

  useEffect(() => {
    const menu = list.current
    const option = menu?.children[active] as HTMLElement | undefined
    if (!menu || !option) return
    const top = option.offsetTop
    const bottom = top + option.offsetHeight
    if (top < menu.scrollTop) menu.scrollTop = top
    if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
  }, [active, popup])

  function open(trigger: HTMLButtonElement, index: number) {
    const bounds = trigger.getBoundingClientRect()
    const below = window.innerHeight - bounds.bottom
    const above = bounds.top
    const side = below < 225 && above > below ? 'above' : 'below'
    setActive(index)
    setPopup({ side, height: Math.max(56, Math.min(320, (side === 'above' ? above : below) - 16)) })
  }

  function commit(index: number) {
    const option = options[index]
    if (option && option.value !== value) onChange(option.value)
    dismiss()
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key
    if (popup && key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismiss()
      return
    }
    if (popup && key === 'Tab') {
      commit(active)
      return
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      if (popup) commit(active)
      else open(event.currentTarget, Math.max(0, selected))
      return
    }
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault()
      const next = key === 'Home' ? 0 : key === 'End' ? options.length - 1
        : popup ? Math.max(0, Math.min(options.length - 1, active + (key === 'ArrowDown' ? 1 : -1)))
        : Math.max(0, selected)
      if (popup) setActive(next)
      else open(event.currentTarget, next)
      return
    }
    if (key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return

    event.preventDefault()
    const now = Date.now()
    const character = key.toLocaleLowerCase()
    const term = (now - search.current.at < 650 ? search.current.term : '') + character
    search.current = { term, at: now }
    const repeated = term.length > 1 && [...term].every((letter) => letter === character)
    const first = popup ? active + 1 : 0
    const order = repeated ? [...options.slice(first), ...options.slice(0, first)] : options
    const found = order.find((option) => option.label.toLocaleLowerCase().startsWith(repeated ? character : term))
    if (!found) return
    const next = options.indexOf(found)
    if (popup) setActive(next)
    else open(event.currentTarget, next)
  }

  return (
    <div ref={root} className={`dropdown ${compact ? 'dropdown-compact' : 'field'}`}>
      <span id={id + '-label'} className={compact ? 'sr-only' : undefined}>{label}</span>
      {name && <input type="hidden" name={name} value={current?.value ?? ''} />}
      <div className="dropdown-control">
        <button
          type="button" role="combobox" className="dropdown-trigger"
          aria-labelledby={id + '-label'} aria-describedby={popup ? undefined : id + '-value'}
          aria-expanded={!!popup} aria-controls={popup ? listId : undefined}
          aria-activedescendant={popup ? optionId(active) : undefined}
          disabled={!current}
          onClick={(event) => popup ? dismiss() : open(event.currentTarget, Math.max(0, selected))}
          onKeyDown={handleKey}
          onBlur={dismiss}
        >
          {leading ?? current?.icon}
          <span id={id + '-value'} className="dropdown-label">{current?.label ?? 'Unavailable'}</span>
          {current?.detail && <span className="dropdown-detail">{current.detail}</span>}
          <ChevronDown size={17} className="dropdown-chevron" aria-hidden="true" />
        </button>
        {popup && <motion.ul initial={{ opacity: 0, y: popup.side === 'above' ? 5 : -5 }} animate={{ opacity: 1, y: 0 }} ref={list} id={listId} role="listbox" aria-labelledby={id + '-label'} className="dropdown-list" data-side={popup.side} style={{ maxHeight: popup.height }}>
          {options.map((option, index) => (
            <li
              key={option.value} id={optionId(index)} role="option" aria-selected={index === selected}
              className="dropdown-option" data-active={index === active}
              onMouseDown={(event) => event.preventDefault()} onClick={() => commit(index)}
            >
              {option.icon}
              <span className="dropdown-label">{option.label}</span>
              {option.detail && <span className="dropdown-detail">{option.detail}</span>}
              <Check size={16} className="dropdown-check" aria-hidden="true" />
            </li>
          ))}
        </motion.ul>}
      </div>
    </div>
  )
}
