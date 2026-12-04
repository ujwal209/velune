import { useMatch, useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { Product } from '../api/store'
import { CategoryIcon } from './category-icon'
import { catalogScore, catalogText, isInStock, searchTerms } from './catalog'
import { formatMoney, marketAmount, useShop } from './state'

type Suggestion = { type: 'category'; name: string } | { type: 'product'; product: Product } | { type: 'search'; query: string }

export function HeaderSearch() {
  const query = useMatch({ from: '/search', shouldThrow: false })?.search.q ?? ''
  const navigate = useNavigate()
  const { products, categories, market } = useShop()
  const [draft, setDraft] = useState(query)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const value = draft.trim()
  const suggestions = useMemo(() => {
    const text = searchTerms(value)
    const matches: Suggestion[] = categories
      .filter((category) => text.terms.every((term) => catalogText(category).includes(term)))
      .slice(0, text.terms.length ? 3 : 6)
      .map((name) => ({ type: 'category', name }))
    if (text.terms.length) {
      const previews: Suggestion[] = products
        .map((product) => ({ product, score: catalogScore(product, text) }))
        .filter(({ score }) => score >= 0)
        .sort((a, b) => b.score - a.score || Number(isInStock(b.product)) - Number(isInStock(a.product)))
        .slice(0, 5)
        .map(({ product }) => ({ type: 'product', product }))
      matches.push(...previews)
    }
    if (value) matches.push({ type: 'search', query: value })
    return matches
  }, [value, categories, products])
  const expanded = open && suggestions.length > 0

  useEffect(() => { setDraft(query); setActive(-1); setOpen(false) }, [query])
  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, expanded, id])

  function choose(suggestion: Suggestion) {
    setOpen(false)
    setActive(-1)
    field.current?.blur()
    if (suggestion.type === 'product') {
      setDraft('')
      void navigate({ to: '/products/$slug', params: { slug: suggestion.product.slug } })
    } else if (suggestion.type === 'category') {
      setDraft('')
      void navigate({ to: '/search', search: { categories: [suggestion.name] } })
    } else {
      void navigate({ to: '/search', search: suggestion.query ? { q: suggestion.query } : {} })
    }
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      setOpen(false)
      setActive(-1)
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
      event.preventDefault()
      setOpen(true)
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((prior) => prior === -1 ? (step === 1 ? 0 : suggestions.length - 1) : (prior + step + suggestions.length) % suggestions.length)
    }
  }

  return <div className="header-search-wrap">
    <form className="header-search" action="/search" method="get" role="search" onSubmit={(event) => {
      event.preventDefault()
      choose((expanded && suggestions[active]) || { type: 'search', query: value })
    }}>
      <label className="sr-only" htmlFor={id}>Search Velune products</label>
      <input ref={field} id={id} name="q" type="search" role="combobox" value={draft} maxLength={100}
        autoComplete="off" aria-autocomplete="list" aria-expanded={expanded} aria-controls={id + '-suggestions'}
        aria-activedescendant={expanded && suggestions[active] ? id + '-' + active : undefined}
        placeholder="Search products and categories" onKeyDown={handleKey}
        onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1) }}
        onChange={(event) => { setDraft(event.currentTarget.value); setActive(-1); setOpen(true) }} />
      <button type="submit" aria-label="Search products"><Search size={21} aria-hidden="true" /></button>
    </form>
    <ul className="search-suggestions" id={id + '-suggestions'} role="listbox" aria-label="Search suggestions" hidden={!expanded}>
      {expanded && suggestions.map((suggestion, index) => {
        const key = suggestion.type === 'category' ? suggestion.name : suggestion.type === 'product' ? suggestion.product.slug : suggestion.query
        return <li id={id + '-' + index} key={suggestion.type + key} role="option" aria-selected={index === active} className="search-suggestion"
          onMouseDown={(event) => event.preventDefault()} onClick={() => choose(suggestion)}>
          {suggestion.type === 'product' ? <>
            <img src={suggestion.product.image} alt="" width="39" height="44" />
            <span><strong>{suggestion.product.name}</strong><small>{suggestion.product.category}</small></span>
            <small>{formatMoney(marketAmount(suggestion.product.price, market), market.currency)}</small>
          </> : suggestion.type === 'category' ? <>
            <CategoryIcon category={suggestion.name} /><span><strong>{suggestion.name}</strong><small>Category</small></span><ArrowUpRight size={16} aria-hidden="true" />
          </> : <>
            <Search size={17} aria-hidden="true" /><span><strong>See all results for “{suggestion.query}”</strong></span><ArrowUpRight size={16} aria-hidden="true" />
          </>}
        </li>
      })}
    </ul>
  </div>
}
