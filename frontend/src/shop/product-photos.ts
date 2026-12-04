import type { Product, ProductPhoto } from '../api/store'

export function productPhotos(product?: Product): ProductPhoto[] {
  if (!product) return []
  const metadata = new Map(product.photo_details?.map((photo) => [photo.url, photo]))
  const images = [...new Set([product.image, ...(product.images ?? [])])].filter(Boolean)
  return images.map((url, index) => {
    const photo = metadata.get(url)
    return { url, alt: photo?.alt || (index === 0 ? product.alt : ''), caption: photo?.caption ?? '' }
  })
}
