import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Download, FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'
import { importWorkbook } from '../api/admin'
import type { ImportResult } from '../api/admin'
import { AdminPagination, useAdminPage } from '../admin/pagination'

export const Route = createFileRoute('/admin/_secure/products_/import')({
  head: () => ({ meta: [{ title: 'Import products — Velune Admin' }] }),
  component: ProductImport,
})

function ProductImport() {
  const router = useRouter()
  const [file, setFile] = useState<File>()
  const [result, setResult] = useState<ImportResult>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const errors = useAdminPage(result?.errors ?? [])
  async function upload(commit: boolean) {
    if (!file || pending) return
    setPending(true); setError('')
    try {
      const data = new FormData()
      data.set('workbook', file)
      if (commit) data.set('commit', '1')
      const reply = await importWorkbook({ data })
      if (!reply.ok) { setError(reply.message); return }
      errors.setPage(1)
      setResult(reply.value)
      if (reply.value.imported) await router.invalidate()
    } catch { setError('Could not read the workbook. Try again.') }
    finally { setPending(false) }
  }
  return <>
    <Link to="/admin/products" className="admin-back">Products</Link>
    <div className="admin-page-heading"><div><h1>Import products</h1><p className="muted">Check an Excel workbook before adding new listings and stock.</p></div>
      <a href="/templates/velune-product-import.xlsx" download className="button secondary"><Download size={17} /> Excel template</a>
    </div>
    <section className="admin-record admin-form-section">
      <h2>Upload a workbook</h2>
      <p>Use existing category names, whole INR prices, and Cloudinary image URLs. For a product with several variants, repeat the product details on each variant row. Use a new slug for each new product.</p>
      <label className="admin-file-picker"><FileSpreadsheet size={20} /><span><strong>{file?.name ?? 'Choose an Excel file'}</strong><small>.xlsx · up to 2 MB and 500 variant rows</small></span>
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={pending} onChange={(event) => {
          setFile(event.target.files?.[0]); setResult(undefined); setError('')
        }} /></label>
      <div className="admin-actions"><button className="button secondary" disabled={!file || pending} onClick={() => void upload(false)}>Validate workbook</button>
        {result && !result.errors.length && !result.imported && <button className="button primary" disabled={pending} onClick={() => void upload(true)}>Import {result.products} {result.products === 1 ? 'product' : 'products'}</button>}</div>
      {pending && <p role="status">Working…</p>}{error && <p className="error" role="alert">{error}</p>}
      {result && <p className="account-notice" role="status">{result.imported ? `Imported ${result.imported} ${result.imported === 1 ? 'product' : 'products'} with ${result.variants} ${result.variants === 1 ? 'variant' : 'variants'}.`
        : result.errors.length ? `${result.errors.length} issues to fix. No products imported.` : `${result.products} ${result.products === 1 ? 'product' : 'products'} and ${result.variants} ${result.variants === 1 ? 'variant' : 'variants'} are ready to import.`}</p>}
      {errors.rows.length > 0 && <><ul className="import-errors">{errors.rows.map((issue, index) => <li key={issue.row + ':' + index}><strong>Row {issue.row}</strong> {issue.message}</li>)}</ul>
        <AdminPagination page={errors.page} hasMore={errors.hasMore} onPage={errors.setPage} /></>}
    </section>
  </>
}
