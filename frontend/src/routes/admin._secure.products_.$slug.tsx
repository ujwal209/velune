import { createFileRoute } from '@tanstack/react-router'
import { ProductForm } from '../admin/product-form'
import { adminCategories, adminProduct } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/products_/$slug')({
  loader: async ({ params }) => {
    const [product, categories] = await Promise.all([adminProduct({ data: params.slug }), adminCategories()])
    return { product, categories }
  },
  head: () => ({ meta: [{ title: 'Edit product — Velune Admin' }] }),
  component: ProductPage,
})

function ProductPage() {
  const { product, categories } = Route.useLoaderData()
  return <ProductForm key={product.slug} product={product} categories={categories} />
}
