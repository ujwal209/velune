import { Link, useMatch, useRouterState } from '@tanstack/react-router'
import { ChevronDown, Grid2X2, Tag } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isOnSale } from './catalog'
import { CategoryIcon } from './category-icon'
import { useShop } from './state'

export function CategoryNav() {
  const { categories, products } = useShop()
  const current = useMatch({ from: '/search', shouldThrow: false })?.search
  const location = useRouterState({ select: (state) => state.location.href })
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const hasOffers = products.some(isOnSale)

  useEffect(() => { setOpen(false) }, [location])
  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !panel.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  return <nav className="category-strip" aria-label="Shop categories">
    <div className="frame category-inner">
      <div className="category-menu" ref={panel} onKeyDown={(event) => {
        if (event.key === 'Escape' && open) { setOpen(false); trigger.current?.focus() }
      }}>
        <button type="button" ref={trigger} aria-controls="category-panel" aria-expanded={open} className="category-trigger" onClick={() => setOpen(!open)}>
          <Grid2X2 size={17} aria-hidden="true" /> <span>All categories</span> <ChevronDown size={15} aria-hidden="true" />
        </button>
        <div id="category-panel" className="category-panel" hidden={!open}>
          <Link to="/search" search={{}} onClick={() => setOpen(false)}><Grid2X2 size={17} aria-hidden="true" /> Shop all products</Link>
          {categories.map((category) => <Link key={category} to="/search" search={{ categories: [category] }} onClick={() => setOpen(false)}><CategoryIcon category={category} /> {category}</Link>)}
          {hasOffers && <Link to="/search" search={{ sale: true }} onClick={() => setOpen(false)}><Tag size={17} aria-hidden="true" /> Offers</Link>}
        </div>
      </div>
      <div className="category-links">
        {categories.map((category) => <Link key={category} to="/search" search={{ categories: [category] }}
          aria-current={current?.categories?.length === 1 && current.categories[0] === category && !current.q ? 'page' : undefined}><CategoryIcon category={category} /> {category}</Link>)}
        {hasOffers && <Link to="/search" search={{ sale: true }} className="category-offers" aria-current={current?.sale ? 'page' : undefined}><Tag size={15} aria-hidden="true" /> Offers</Link>}
      </div>
    </div>
  </nav>
}
