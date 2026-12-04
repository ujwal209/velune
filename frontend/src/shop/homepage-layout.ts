import type { HomepageSection, HomepageSettings } from '../api/store'

export const homepageSections: { id: HomepageSection; label: string }[] = [
  { id: 'promotions', label: 'Banners and promotions' },
  { id: 'collections', label: 'Collections' },
  { id: 'featured', label: 'Featured products' },
  { id: 'services', label: 'Shopping shortcuts' },
]

export function homepageSectionOrder(settings: HomepageSettings): HomepageSection[] {
  if (settings.section_order.length) return settings.section_order
  return settings.layout === 'catalog'
    ? ['featured', 'promotions', 'collections', 'services']
    : homepageSections.map(({ id }) => id)
}

export function orderedCategories(settings: HomepageSettings, categories: string[]) {
  return [...new Set([...settings.category_order.filter((category) => categories.includes(category)), ...categories])]
}
