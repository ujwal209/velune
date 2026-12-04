import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { Mail, ShieldCheck, UserPlus } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { readListSearch } from '../admin/orders'
import { AdminPagination } from '../admin/pagination'
import { adminAction, adminStaff } from '../api/admin'
import type { AdminPermission, StaffDraft, StaffMember } from '../api/admin'
import { Dropdown } from '../shop/dropdown'

const permissions = [
  { key: 'catalog', title: 'Catalog', details: 'Products, categories, inventory and homepage' },
  { key: 'orders', title: 'Operations', details: 'Orders, fulfillment, customers and delivery markets' },
  { key: 'marketing', title: 'Marketing', details: 'Promotions, email campaigns and history' },
  { key: 'reports', title: 'Sales analytics', details: 'Sales reports and breakdowns' },
] as const
const roles = [{ value: 'manager', label: 'Store manager' }, { value: 'owner', label: 'Store owner' }] as const
const statusLabels = { active: 'Active', invited: 'Invited', expired: 'Invite expired', disabled: 'Disabled' }

export const Route = createFileRoute('/admin/_secure/staff')({
  validateSearch: (search): { page?: number } => ({ page: readListSearch(search).page }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: ({ deps }) => adminStaff({ data: deps.page }),
  component: StaffPage,
})

function StaffPage() {
  const { staff, has_more: hasMore } = Route.useLoaderData()
  const { page = 1 } = Route.useSearch()
  const { admin } = Route.useRouteContext()
  const navigate = useNavigate({ from: '/admin/staff' })
  const router = useRouter()
  const [editing, setEditing] = useState<StaffMember | 'invite'>()
  const [notice, setNotice] = useState('')

  return <>
    <div className="admin-page-heading"><div><h1>Staff access</h1><p className="muted">Invite owners and managers, manage permissions, and see who gets new-order notifications.</p></div>
      <button type="button" className="button primary" onClick={() => { setEditing('invite'); setNotice('') }}><UserPlus size={18} aria-hidden="true" /> Invite staff</button></div>
    {notice && <p className="account-notice" role="status">{notice}</p>}
    {editing && <StaffForm key={editing === 'invite' ? 'invite' : editing.email} member={editing === 'invite' ? undefined : editing}
      close={() => setEditing(undefined)} saved={async (message) => { setEditing(undefined); setNotice(message); await router.invalidate() }} />}
    <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th>Staff email</th><th>Role</th><th>Access</th><th>Order emails</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{staff.map((member) => <tr key={member.email}>
        <th scope="row">{member.email}{member.primary && <small className="admin-cell-note">Primary account</small>}</th>
        <td>{member.role === 'owner' ? 'Owner' : 'Manager'}</td>
        <td>{member.role === 'owner' ? 'Full access' : permissions.filter((item) => member.permissions.includes(item.key)).map((item) => item.title).join(', ') || 'Overview only'}</td>
        <td>{member.status === 'active' ? <span className="admin-section-icon"><Mail size={15} aria-hidden="true" /> On</span> : '—'}</td>
        <td><span className={'admin-status' + (member.status === 'active' ? ' good' : '')}>{statusLabels[member.status]}</span></td>
        <td>{!member.primary && member.email !== admin.email && <button className="button secondary" type="button" onClick={() => setEditing(member)}>
          {member.status === 'invited' || member.status === 'expired' ? 'Resend invite' : 'Edit access'}
        </button>}</td>
      </tr>)}</tbody>
    </table></div>
    <AdminPagination page={page} hasMore={hasMore} onPage={(next) => void navigate({ search: { page: next }, resetScroll: false })} />
  </>
}

function StaffForm({ member, close, saved }: { member?: StaffMember; close: () => void; saved: (message: string) => Promise<void> }) {
  const invitation = !member || member.status === 'invited' || member.status === 'expired'
  const [role, setRole] = useState<StaffDraft['role']>(member?.role ?? 'manager')
  const [access, setAccess] = useState<AdminPermission[]>(member?.permissions ?? permissions.map((item) => item.key))
  const [enabled, setEnabled] = useState(member?.status !== 'disabled')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim()
    const data = { email, role, permissions: access }
    setPending(true); setError('')
    try {
      const result = await adminAction({ data: invitation ? { type: 'staff-invite', member: data } : { type: 'staff-update', member: data, enabled } })
      if (!result.ok) { setError(result.message); return }
      await saved(invitation ? 'Invitation accepted by the email relay.' : 'Staff access updated.')
    } catch { setError('Could not save staff access. Try again.') }
    finally { setPending(false) }
  }

  return <form className="admin-record admin-form-section staff-form" onSubmit={submit} method="post">
    <h2 className="admin-section-icon"><ShieldCheck size={19} aria-hidden="true" />{invitation ? 'Invite staff' : 'Edit staff access'}</h2>
    <label className="field">Staff email<input type="email" name="email" placeholder="name@example.com" defaultValue={member?.email} readOnly={!!member} required maxLength={254} /></label>
    <Dropdown<StaffDraft['role']> label="Role" options={roles} value={role} onChange={setRole} />
    {role === 'owner' ? <p>Owners have access to every admin section and can manage staff permissions.</p> : <fieldset className="staff-permissions">
      <legend>Manager permissions</legend>
      {permissions.map(({ key, title, details }) => <label key={key}>
        <input type="checkbox" checked={access.includes(key)} onChange={(event) => {
          setAccess((selected) => event.target.checked ? [...selected, key] : selected.filter((item) => item !== key))
        }} /><span><strong>{title}</strong><small>{details}</small></span>
      </label>)}
    </fieldset>}
    {!invitation && <label className="admin-checkbox"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Account enabled</label>}
    <p className="muted">{invitation ? 'The invitation link expires after 48 hours. Staff choose their own password.' : 'Disabled accounts lose admin access and stop receiving automatic order notifications.'}</p>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="admin-actions"><button className="button primary" disabled={pending}>{pending ? 'Saving…' : invitation ? 'Send invitation' : 'Save access'}</button>
      <button type="button" className="button secondary" disabled={pending} onClick={close}>Cancel</button></div>
  </form>
}
