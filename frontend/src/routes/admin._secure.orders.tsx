import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { CalendarDays, Search } from 'lucide-react'
import { useState } from 'react'
import { adminOrders } from '../api/admin'
import type { OrderSearch } from '../api/admin'
import { OrdersTable, readListSearch, stageLabels } from '../admin/orders'
import { Dropdown } from '../shop/dropdown'

const stages = Object.keys(stageLabels) as Array<keyof typeof stageLabels>
const filters = [{ value: '', label: 'All fulfillment statuses' }, ...stages.map((stage) => ({ value: stage, label: stageLabels[stage] }))] as const

const validDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined
const day = (value: Date) => value.toISOString().slice(0, 10)

export const Route = createFileRoute('/admin/_secure/orders')({
  validateSearch: (search): OrderSearch => ({ ...readListSearch(search), stage: stages.find((stage) => stage === search.stage), start: validDate(search.start), end: validDate(search.end) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => adminOrders({ data: deps }),
  head: () => ({ meta: [{ title: 'Orders — Velune Admin' }] }),
  component: AdminOrders,
})

function AdminOrders() {
  const { orders, has_more } = Route.useLoaderData()
  const search = Route.useSearch()
  const page = search.page ?? 1
  const navigate = useNavigate({ from: '/admin/orders' })
  const [error, setError] = useState('')

  return <>
    <div className="admin-page-heading"><div><h1>Orders</h1><p className="muted">Review orders and update fulfillment.</p></div></div>
    <div className="admin-toolbar">
      <form key={search.q ?? ''} className="admin-search-form" onSubmit={(event) => {
        event.preventDefault()
        const q = String(new FormData(event.currentTarget).get('q') ?? '').trim()
        void navigate({ search: { ...search, page: undefined, q: q || undefined } })
      }}>
        <label className="query-input"><Search size={18} aria-hidden="true" /><span className="sr-only">Order reference or customer email</span>
          <input name="q" type="search" defaultValue={search.q} maxLength={100} placeholder="Order reference or customer email" />
        </label>
        <button className="button secondary">Search</button>
      </form>
      <Dropdown compact label="Fulfillment" options={filters} value={search.stage ?? ''} onChange={(stage) => void navigate({ search: { ...search, page: undefined, stage: stages.find((item) => item === stage) } })} />
    </div>
    <form className="admin-toolbar order-date-filters" key={[search.start, search.end].join(':')} onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const start = String(form.get('start') || '') || undefined
      const end = String(form.get('end') || '') || undefined
      if (start && end && start > end) { setError('The start date must come before the end date.'); return }
      setError('')
      void navigate({ search: { ...search, start, end, page: undefined } })
    }}>
      <CalendarDays size={19} aria-hidden="true" />
      <label className="field">From (UTC)<input type="date" name="start" defaultValue={search.start} /></label>
      <label className="field">To (UTC)<input type="date" name="end" defaultValue={search.end} /></label>
      <button className="button secondary">Apply dates</button>
      {[['Today', 1], ['Last 7 days', 7], ['Last 30 days', 30], ['All dates', 0]].map(([label, count]) => <button key={label} type="button" className="button secondary" onClick={() => {
        const days = Number(count)
        const now = new Date()
        const start = days ? day(new Date(now.getTime() - (days - 1) * 86400000)) : undefined
        setError('')
        void navigate({ search: { ...search, start, end: days ? day(now) : undefined, page: undefined } })
      }}>{label}</button>)}
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    <OrdersTable orders={orders} />
    {(page > 1 || has_more) && <nav className="admin-pagination" aria-label="Order pages">
      {page > 1 && <Link className="button secondary" to="/admin/orders" search={{ ...search, page: page - 1 }}>Previous</Link>}
      <span>Page {page}</span>
      {has_more && <Link className="button secondary" to="/admin/orders" search={{ ...search, page: page + 1 }}>Next</Link>}
    </nav>}
  </>
}
