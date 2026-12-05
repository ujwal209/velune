import { Link, Outlet, createFileRoute, linkOptions, redirect, useRouterState } from '@tanstack/react-router'
import { ArrowUpRight, Boxes, ChartColumn, ChevronRight, ClipboardList, Flower2, FolderTree, History, LayoutDashboard, LogOut, Mail, MapPinned, Menu, PanelsTopLeft, Package, ShieldCheck, Store, Tags, Users, X } from 'lucide-react'
import { useState } from 'react'
import { adminAction, adminIdentity } from '../api/admin'
import type { AdminIdentity, AdminPermission } from '../api/admin'
import { isAdminPath } from '../admin/path'
import { AdminLoadingScreen, LoadingScreen } from '../shop/loading-screen'
import { ThemeToggle } from '../shop/theme'

export const Route = createFileRoute('/admin/_secure')({
  beforeLoad: async ({ location }) => {
    const admin = await adminIdentity()
    if (!admin) throw redirect({ to: '/admin/login' })
    const current = currentNavigation(location.pathname)
    if (!canSee(admin, current?.permission)) throw redirect({ to: '/admin' })
    return { admin }
  },
  staleTime: 0,
  preloadStaleTime: 0,
  pendingComponent: AdminLoadingScreen,
  pendingMs: 0,
  pendingMinMs: 0,
  component: AdminLayout,
  errorComponent: () => <main className="frame empty-page"><h1>Admin page unavailable</h1><p>Check your session or try loading the page again.</p><Link to="/admin/login" className="button primary">Admin sign-in</Link></main>,
})

const navigation = [
  { name: 'Workspace', links: [
    { label: 'Overview', icon: LayoutDashboard, options: linkOptions({ to: '/admin', activeOptions: { exact: true } }) },
    { label: 'Sales analytics', permission: 'reports', icon: ChartColumn, options: linkOptions({ to: '/admin/sales', search: {} }) },
  ] },
  { name: 'Operations', links: [
    { label: 'Orders', permission: 'orders', icon: ClipboardList, options: linkOptions({ to: '/admin/orders', search: {} }) },
    { label: 'Customers', permission: 'orders', icon: Users, options: linkOptions({ to: '/admin/customers', search: {} }) },
    { label: 'Delivery markets', permission: 'orders', icon: MapPinned, options: linkOptions({ to: '/admin/delivery' }) },
  ] },
  { name: 'Catalog', links: [
    { label: 'Products', permission: 'catalog', icon: Package, options: linkOptions({ to: '/admin/products' }) },
    { label: 'Categories', permission: 'catalog', icon: FolderTree, options: linkOptions({ to: '/admin/categories' }) },
    { label: 'Inventory', permission: 'catalog', icon: Boxes, options: linkOptions({ to: '/admin/inventory', search: {} }) },
  ] },
  { name: 'Marketing', links: [
    { label: 'Homepage', permission: 'catalog', icon: Store, options: linkOptions({ to: '/admin/homepage' }) },
    { label: 'Promotions', permission: 'marketing', icon: Tags, options: linkOptions({ to: '/admin/promotions' }) },
    { label: 'Email campaigns', permission: 'marketing', icon: Mail, options: linkOptions({ to: '/admin/email', activeOptions: { exact: true } }) },
    { label: 'Campaign history', permission: 'marketing', icon: History, options: linkOptions({ to: '/admin/email/history', search: {} }) },
  ] },
  { name: 'Settings', links: [
    { label: 'Sign-in appearance', permission: 'catalog', icon: PanelsTopLeft, options: linkOptions({ to: '/admin/sign-in-appearance' }) },
    { label: 'Staff access', permission: 'owner', icon: ShieldCheck, options: linkOptions({ to: '/admin/staff', search: {} }) },
  ] },
] as const

function canSee(admin: AdminIdentity, permission?: AdminPermission | 'owner') {
  return admin.role === 'owner' || !permission || (permission !== 'owner' && admin.permissions.includes(permission))
}

function currentNavigation(pathname: string) {
  return navigation.flatMap(({ links }) => links.map((link) => ({
    label: link.label, path: link.options.to, permission: 'permission' in link ? link.permission : undefined,
  }))).filter(({ path }) => pathname === path || (path !== '/admin' && pathname.startsWith(path + '/')))
    .sort((a, b) => b.path.length - a.path.length)[0]
}

function AdminLayout() {
  const { admin } = Route.useRouteContext()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const navigating = useRouterState({
    select: (state) => state.isLoading && isAdminPath(state.location.pathname)
      && state.location.href !== state.resolvedLocation?.href,
  })
  const current = currentNavigation(pathname)
  const visible = navigation.map(({ name, links }) => ({
    name, links: links.filter((link) => canSee(admin, 'permission' in link ? link.permission : undefined)),
  })).filter(({ links }) => links.length)
  const section = current?.label ?? 'Overview'
  const [menuOpen, setMenuOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function signOut() {
    setPending(true)
    setError('')
    try {
      const result = await adminAction({ data: { type: 'logout' } })
      if (result.ok) window.location.replace('/admin/login')
      else setError(result.message)
    } catch {
      setError('Could not sign out. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="admin-shell">
      <a href="#admin-content" className="skip-link">Skip to content</a>
      <aside className="admin-sidebar" data-menu-open={menuOpen}>
        <Link to="/admin" className="admin-brand"><span className="admin-brand-icon"><Flower2 size={23} strokeWidth={1.4} /></span><span>Velune<small>Store admin</small></span></Link>
        <button className="icon-button admin-menu-toggle" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="admin-sidebar-nav" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={21} /> : <Menu size={21} />}</button>
        <nav id="admin-sidebar-nav" className="admin-nav" aria-label="Admin navigation">
          {visible.map(({ name, links }) => <section className="admin-nav-group" key={name} aria-labelledby={'admin-nav-' + name}>
            <h2 id={'admin-nav-' + name}>{name}</h2>
            {links.map(({ label, icon: Icon, options }) => <Link key={label} {...options} preload={false} onClick={() => setMenuOpen(false)}>
              <Icon size={17} aria-hidden="true" /><span>{label}</span><ChevronRight className="admin-nav-indicator" size={14} aria-hidden="true" />
            </Link>)}
          </section>)}
          <Link to="/" className="admin-store-link" onClick={() => setMenuOpen(false)}><Store size={17} aria-hidden="true" /><span>View storefront</span><ArrowUpRight size={15} aria-hidden="true" /></Link>
        </nav>
        <div className="admin-current">
          <span className="admin-avatar" aria-hidden="true">{admin.email.charAt(0).toUpperCase()}</span>
          <div><strong>{admin.role === 'owner' ? 'Store owner' : 'Store manager'}</strong><small>{admin.email}</small></div>
          <button type="button" disabled={pending} className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut size={18} /></button>
        </div>
      </aside>
      <div className="admin-body">
        <header className="admin-topbar"><span className="admin-breadcrumb">Store admin <ChevronRight size={14} aria-hidden="true" /> <strong>{section}</strong></span><div className="admin-topbar-controls"><ThemeToggle /></div></header>
        <main id="admin-content" className="admin-main">
          {error && <p className="error" role="alert">{error}</p>}
          {navigating ? <div className="admin-route-loading"><LoadingScreen inline message={'Loading ' + section.toLowerCase()} /></div> : <Outlet />}
        </main>
      </div>
    </div>
  )
}
