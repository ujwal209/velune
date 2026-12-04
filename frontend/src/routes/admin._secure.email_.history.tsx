import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { Mail, Plus, RotateCw } from 'lucide-react'
import { useState } from 'react'
import { dateLabel, readListSearch } from '../admin/orders'
import { AdminPagination } from '../admin/pagination'
import { adminEmail } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/email_/history')({
  validateSearch: (search): { page?: number } => ({ page: readListSearch(search).page }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: ({ deps }) => adminEmail({ data: deps.page }),
  head: () => ({ meta: [{ title: 'Campaign history — Velune Admin' }] }),
  component: CampaignHistory,
})

function CampaignHistory() {
  const { campaigns, has_more: hasMore } = Route.useLoaderData()
  const { page = 1 } = Route.useSearch()
  const navigate = useNavigate({ from: '/admin/email/history' })
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  async function refresh() {
    setRefreshing(true)
    setError('')
    try { await router.invalidate() }
    catch { setError('Could not refresh campaign status. Try again.') }
    finally { setRefreshing(false) }
  }

  return <>
    <div className="admin-page-heading">
      <div><h1>Campaign history</h1><p className="muted">Track queued messages, relay acceptance, skips, and failures.</p></div>
      <div className="admin-actions">
        <button type="button" className="button secondary" disabled={refreshing} onClick={() => void refresh()}>
          <RotateCw size={16} aria-hidden="true" />{refreshing ? 'Refreshing…' : 'Refresh status'}
        </button>
        <Link to="/admin/email" className="button primary"><Plus size={17} aria-hidden="true" /> New campaign</Link>
      </div>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {campaigns.length ? <div className="admin-table-wrap campaign-history">
      <table className="admin-table">
        <thead><tr><th>Campaign</th><th>Status</th><th>Recipients</th><th>Queued or sending</th><th>Accepted</th><th>Skipped</th><th>Failed</th></tr></thead>
        <tbody>{campaigns.map((campaign) => {
          const remaining = campaign.total - campaign.sent - campaign.skipped - campaign.failed
          const status = remaining ? 'In progress' : campaign.failed ? 'Completed with failures' : 'Completed'
          return <tr key={campaign.id}>
            <th scope="row"><span className="campaign-history-title"><Mail size={19} aria-hidden="true" /><span>{campaign.title}<small className="admin-cell-note">{dateLabel(campaign.created_at)}</small></span></span></th>
            <td><span className={'admin-status' + (!remaining && !campaign.failed ? ' good' : '')} data-stage={campaign.failed && !remaining ? 'cancelled' : undefined}>{status}</span></td>
            <td>{campaign.total}</td><td>{remaining}</td><td>{campaign.sent}</td><td>{campaign.skipped}</td><td>{campaign.failed}</td>
          </tr>
        })}</tbody>
      </table>
    </div> : <div className="admin-record admin-empty"><p>{page > 1 ? 'No campaigns on this page.' : 'No campaigns queued yet.'}</p></div>}
    <AdminPagination page={page} hasMore={hasMore} onPage={(next) => void navigate({ search: { page: next }, resetScroll: false })} />
  </>
}
