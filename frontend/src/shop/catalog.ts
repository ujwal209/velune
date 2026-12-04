import type { Product } from '../api/store'

export const catalogSorts = [
  { value: 'featured', label: 'Featured' },
  { value: 'price-low', label: 'Price: low to high' },
  { value: 'price-high', label: 'Price: high to low' },
  { value: 'name', label: 'Name: A to Z' },
] as const

export function isInStock(product: Product) {
  return product.variants.some(({ stock }) => stock > 0)
}

export function isOnSale(product: Product) {
  return product.previous_price !== null && product.previous_price > product.price
}

export function catalogText(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function searchTerms(value: string) {
  const query = catalogText(value)
  return { query, terms: query ? query.split(' ') : [] }
}

export function catalogScore(product: Product, { query, terms }: ReturnType<typeof searchTerms>) {
  if (!terms.length) return 0
  const title = catalogText(product.name)
  const descriptors = catalogText([product.category, product.color, product.description, product.slug].join(' '))
  if (!terms.every((term) => title.includes(term) || descriptors.includes(term))) return -1
  return Number(title.startsWith(query)) * 10 + Number(title.includes(query)) * 5
    + terms.filter((term) => title.includes(term)).length
}

export function sortCatalog(products: Product[], sort?: string) {
  if (sort === 'price-low') products.sort((a, b) => a.price - b.price)
  if (sort === 'price-high') products.sort((a, b) => b.price - a.price)
  if (sort === 'name') products.sort((a, b) => a.name.localeCompare(b.name))
  return products
}
