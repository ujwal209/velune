import { useState } from 'react'

export function AdminPagination({ page, hasMore, onPage }: { page: number; hasMore: boolean; onPage: (page: number) => void }) {
  if (page === 1 && !hasMore) return null
  return <nav className="admin-actions admin-page-controls" aria-label="Pagination">
    <button className="button secondary" type="button" onClick={() => onPage(page - 1)} disabled={page === 1}>Previous</button>
    <span aria-live="polite">Page {page}</span>
    <button className="button secondary" type="button" onClick={() => onPage(page + 1)} disabled={!hasMore}>Next</button>
  </nav>
}

export function useAdminPage<T>(rows: T[], size = 20) {
  const [selected, setPage] = useState(1)
  const page = Math.min(selected, Math.max(1, Math.ceil(rows.length / size)))
  return { page, setPage, hasMore: page * size < rows.length, rows: rows.slice((page - 1) * size, page * size) }
}
