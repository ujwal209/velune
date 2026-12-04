import { Flower2, Footprints, Gem, Gift, Glasses, Grid2X2, Handbag, Heart, Shirt, Sparkles, Watch } from 'lucide-react'
import { createContext, useContext } from 'react'
import { catalogText } from './catalog'

const icons = { grid: Grid2X2, shirt: Shirt, bag: Handbag, gem: Gem, sparkles: Sparkles, heart: Heart,
  flower: Flower2, watch: Watch, sunglasses: Glasses, footprints: Footprints, gift: Gift }
const labels = { auto: 'Automatic', grid: 'Grid', shirt: 'Clothing', bag: 'Handbag', gem: 'Gem', sparkles: 'Sparkles',
  heart: 'Heart', flower: 'Flower', watch: 'Watch', sunglasses: 'Glasses', footprints: 'Footprints', gift: 'Gift' }
export const CategoryIcons = createContext<Record<string, string>>({})
export const categoryIconOptions = Object.entries(labels).map(([value, label]) => ({
  value, label, icon: <CategoryIcon category="" icon={value} />,
}))

export function CategoryIcon({ category, size = 17, icon }: { category: string; size?: number; icon?: string }) {
  const stored = useContext(CategoryIcons)
  const choice = icon ?? stored[category]
  const name = catalogText(category)
  const automatic = /\b(clothing|fashion|apparel|dresses|tops|activewear)\b/.test(name) ? Shirt
    : /\b(accessories|bags|handbags|wallets)\b/.test(name) ? Handbag
    : /\b(jewellery|jewelry|earrings|necklaces|rings)\b/.test(name) ? Gem
    : /\b(beauty|skincare|makeup|cosmetics|fragrance)\b/.test(name) ? Sparkles : Grid2X2
  const Icon = choice && Object.hasOwn(icons, choice) ? icons[choice as keyof typeof icons] : automatic
  return <Icon size={size} strokeWidth={1.8} className="category-icon" aria-hidden="true" />
}
