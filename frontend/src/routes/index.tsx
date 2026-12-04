import { createFileRoute, redirect } from '@tanstack/react-router'
import { loadHomepage } from '../api/store'
import { catalogSorts } from '../shop/catalog'
import { StorefrontHomepage } from '../shop/homepage'

type LegacyCatalogSearch = { category?: string; sort?: (typeof catalogSorts)[number]['value']; available?: true }

export const Route = createFileRoute('/')({
  validateSearch: (search): LegacyCatalogSearch => ({
    category: typeof search.category === 'string' ? search.category.trim().slice(0, 120) || undefined : undefined,
    sort: catalogSorts.find(({ value }) => value === search.sort)?.value,
    available: search.available === true ? true : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (search.category || search.sort || search.available) throw redirect({
      to: '/search', search: { categories: search.category ? [search.category] : undefined, sort: search.sort, available: search.available }, replace: true,
    })
  },
  loader: () => loadHomepage(),
  component: Home,
})

function Home() {
  return <StorefrontHomepage settings={Route.useLoaderData()} />
}
