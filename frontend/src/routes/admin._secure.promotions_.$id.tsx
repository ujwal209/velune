import { createFileRoute } from '@tanstack/react-router'
import { PromotionForm } from '../admin/promotion-form'
import { adminPromotion } from '../api/admin'

export const Route = createFileRoute('/admin/_secure/promotions_/$id')({
  loader: ({ params }) => adminPromotion({ data: params.id }),
  head: () => ({ meta: [{ title: 'Edit promo code — Velune Admin' }] }),
  component: PromotionPage,
})

function PromotionPage() {
  const promotion = Route.useLoaderData()
  return <PromotionForm key={promotion.id} promotion={promotion} />
}
