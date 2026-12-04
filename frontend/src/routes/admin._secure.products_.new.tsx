import { createFileRoute } from '@tanstack/react-router'
import { ProductForm } from '../admin/product-form'
import { adminCategories } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/products_/new')({
  head: () => ({ meta: [{ title: 'New product — Velune Admin' }] }),
  loader: () => adminCategories(),
  component: NewProduct,
})

function NewProduct() {
  return <ProductForm categories={Route.useLoaderData()} />
}
