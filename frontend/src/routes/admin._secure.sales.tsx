import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AdminPagination } from '../admin/pagination'
import { stageLabels } from '../admin/orders'
import { adminDeliveryMarkets, adminSales } from '../api/admin'
import type { Fulfillment, SalesFilters } from '../api/admin'
import { Dropdown } from '../shop/dropdown'
import { formatMoney } from '../shop/state'
import { useState } from 'react'

const dateValue = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined

export const Route = createFileRoute('/admin/_secure/sales')({
  validateSearch: (search): Partial<SalesFilters> => ({
    start: dateValue(search.start), end: dateValue(search.end),
    currency: typeof search.currency === 'string' && /^[A-Z]{3}$/.test(search.currency) ? search.currency : undefined,
    group: search.group === 'year' ? 'year' : undefined,
    stage: typeof search.stage === 'string' && Object.hasOwn(stageLabels, search.stage) ? search.stage as Fulfillment : undefined,
    page: typeof search.page === 'number' && Number.isSafeInteger(search.page) && search.page > 1 ? search.page : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const now = new Date()
    const filters: SalesFilters = {
      ...deps, start: deps.start ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)).toISOString().slice(0, 10),
      end: deps.end ?? now.toISOString().slice(0, 10), currency: deps.currency ?? 'INR', group: deps.group ?? 'month',
    }
    const [report, markets] = await Promise.all([adminSales({ data: filters }), adminDeliveryMarkets()])
    return { report, filters, currencies: [...new Set(markets.map((market) => market.currency))] }
  },
  head: () => ({ meta: [{ title: 'Sales analytics — Velune Admin' }] }),
  component: SalesPage,
})

function SalesPage() {
  const { report, filters, currencies } = Route.useLoaderData()
  const navigate = useNavigate({ from: '/admin/sales' })
  const [currency, setCurrency] = useState(filters.currency)
  const [group, setGroup] = useState(filters.group)
  const [stage, setStage] = useState<Fulfillment | ''>(filters.stage ?? '')
  const [error, setError] = useState('')
  const money = (value: number) => formatMoney(value, filters.currency)
  const { totals } = report
  const metrics = [
    ['Order sales', money(totals.sales)], ['Orders', totals.orders], ['Units sold', totals.units],
    ['Average order', money(totals.orders ? Math.round(totals.sales / totals.orders) : 0)], ['Discounts', money(totals.discount)],
    ['Shipping', money(totals.shipping)], ['Cancelled', totals.cancelled],
  ]
  return <>
    <div className="admin-page-heading"><div><h1>Sales analytics</h1><p className="muted">Order totals include shipping and discounts. Cancelled orders are counted separately.</p></div></div>
    <form className="admin-toolbar sales-filters" onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const start = String(form.get('start'))
      const end = String(form.get('end'))
      if (start > end || Date.parse(end) - Date.parse(start) > 3660 * 86400000) { setError('Choose a date range of up to ten years.'); return }
      setError('')
      void navigate({ search: { start, end, currency, group, stage: stage || undefined } })
    }}>
      <label className="field">From (UTC)<input type="date" name="start" defaultValue={filters.start} required /></label>
      <label className="field">To (UTC)<input type="date" name="end" defaultValue={filters.end} required /></label>
      <Dropdown compact label="Group by" options={[{ value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} value={group} onChange={setGroup} />
      <Dropdown compact label="Currency" options={currencies.map((code) => ({ value: code, label: code }))} value={currency} onChange={setCurrency} />
      <Dropdown<Fulfillment | ''> compact label="Fulfillment" options={[{ value: '', label: 'All statuses' }, ...Object.entries(stageLabels).map(([value, label]) => ({ value: value as Fulfillment, label }))]} value={stage} onChange={setStage} />
      <button className="button primary">Apply filters</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="sales-metrics">{metrics.map(([label, value]) => <div className="admin-record" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <section className="admin-record sales-chart"><h2>{filters.group === 'year' ? 'Yearly' : 'Monthly'} sales</h2>
      <div className="sales-chart-plot">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={report.trend} margin={{ top: 16, right: 8, left: 8, bottom: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="period" tick={{ fill: 'var(--muted)', fontSize: 12 }} minTickGap={20} />
            <YAxis width={72} tickFormatter={(value: number) => Intl.NumberFormat('en', { notation: 'compact' }).format(value / 100)} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
            <Tooltip formatter={(value) => money(Number(value))} contentStyle={{ background: 'var(--surface)', borderColor: 'var(--line)', color: 'var(--ink)' }} />
            <Bar dataKey="sales" name="Sales" fill="var(--plum)" radius={[4, 4, 0, 0]} maxBarSize={48} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
    <section className="admin-record admin-form-section sales-breakdown"><h2>Period breakdown</h2>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Period</th><th>Orders</th><th>Units</th><th>Sales</th><th>Discounts</th><th>Shipping</th><th>Cancelled</th></tr></thead>
        <tbody>{report.periods.map((row) => <tr key={row.period}><th scope="row">{row.period}</th><td>{row.orders}</td><td>{row.units}</td><td>{money(row.sales)}</td><td>{money(row.discount)}</td><td>{money(row.shipping)}</td><td>{row.cancelled}</td></tr>)}</tbody></table></div>
      <AdminPagination page={filters.page ?? 1} hasMore={report.has_more} onPage={(page) => void navigate({ search: { ...filters, page }, resetScroll: false })} />
    </section>
    <section className="admin-record admin-form-section sales-breakdown"><h2>Top products by item sales</h2>
      {report.top_products.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Product</th><th>Units</th><th>Item sales before discounts</th></tr></thead>
        <tbody>{report.top_products.map((item) => <tr key={item.slug}><th scope="row">{item.name}</th><td>{item.units}</td><td>{money(item.sales)}</td></tr>)}</tbody></table></div>
        : <p className="muted">No sales match these filters.</p>}
    </section>
  </>
}
