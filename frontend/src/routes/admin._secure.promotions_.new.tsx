import { createFileRoute } from '@tanstack/react-router'
import { PromotionForm } from '../admin/promotion-form'

export const Route = createFileRoute('/admin/_secure/promotions_/new')({
  head: () => ({ meta: [{ title: 'New promo code — Velune Admin' }] }),
  component: PromotionForm,
})
