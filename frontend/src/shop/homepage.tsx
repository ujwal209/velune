import { Link, linkOptions } from '@tanstack/react-router'
import { ArrowRight, Flower2, Heart, PackageCheck, ShoppingBag, Tag, Truck } from 'lucide-react'
import { Fragment } from 'react'
import type { HomepagePromotion, HomepageSettings } from '../api/store'
import { defaultPromotion } from '../api/store'
import { isInStock, isOnSale } from './catalog'
import { CategoryIcon } from './category-icon'
import { ProductCard } from './components'
import { homepageSectionOrder, orderedCategories } from './homepage-layout'
import { formatMoney, useShop } from './state'

type PromoSearch = { sale?: true; available?: true; categories?: string[] }

const collectionCopy: Record<string, string> = {
  clothing: 'Easy layers, everyday staples and pieces for after hours.',
  accessories: 'Bags and finishing touches for wherever the day goes.',
  jewellery: 'Pieces to wear alone, layer together and give as gifts.',
  beauty: 'Beauty essentials for a routine that feels like your own.',
}

function promotionLink(content: HomepagePromotion, fallback: PromoSearch, products: Set<string>, categories: string[]) {
  switch (content.destination) {
    case 'catalog': return linkOptions({ to: '/search', search: {} })
    case 'offers': return linkOptions({ to: '/search', search: { sale: true } })
    case 'in-stock': return linkOptions({ to: '/search', search: { available: true } })
    case 'about': return linkOptions({ to: '/about' })
    case 'category':
      if (categories.includes(content.destination_value)) return linkOptions({ to: '/search', search: { categories: [content.destination_value] } })
      break
    case 'product':
      if (products.has(content.destination_value)) return linkOptions({ to: '/products/$slug', params: { slug: content.destination_value } })
      break
  }
  return linkOptions({ to: '/search', search: fallback })
}

export function StorefrontHomepage({ settings, preview = false, selectedBlock }: { settings: HomepageSettings; preview?: boolean; selectedBlock?: string }) {
  const { products, categories, market } = useShop()
  const { hero, offer: offerContent, collection } = settings
  const slugs = new Set(products.map((product) => product.slug))
  const featured = orderedCategories(settings, categories).map((category) => {
    const pieces = products.filter((product) => product.category === category && product.show_on_home !== false)
    const tile = Object.hasOwn(settings.category_tiles, category) ? settings.category_tiles[category] : undefined
    const cover = pieces.find(isInStock) ?? pieces[0]
    return { category, cover, tile, description: tile?.text || collectionCopy[category.toLowerCase()] }
  })
  const visibleCollections = featured.filter(({ tile }) => tile?.enabled !== false)
  const available = products.filter((product) => product.show_on_home !== false && isInStock(product))
  const priority = available.filter((product) => (product.homepage_priority ?? 0) > 0)
    .sort((a, b) => (b.homepage_priority ?? 0) - (a.homepage_priority ?? 0))
  const automatic = available.filter((product) => !product.homepage_priority)
  const firstByCategory = new Map<string, (typeof available)[number]>()
  for (const product of automatic) {
    if (!firstByCategory.has(product.category)) firstByCategory.set(product.category, product)
  }
  const ranked = [...priority, ...firstByCategory.values(), ...automatic.filter((product) => firstByCategory.get(product.category) !== product)]
  const availableBySlug = new Map(available.map((product) => [product.slug, product]))
  const curated = settings.featured_products.flatMap((slug) => availableBySlug.get(slug) ?? [])
  const spotlight = [...new Set([...curated, ...ranked])].slice(0, settings.featured_count)
  const collectionSpotlight = visibleCollections.find(({ cover }) => cover && cover.category !== spotlight[0]?.category) ?? visibleCollections[0]
  const deals = available.filter(isOnSale)
  const offer = deals[0]
  const discount = deals.reduce((largest, product) => Math.max(largest, Math.floor((1 - product.price / (product.previous_price ?? product.price)) * 100)), 0)
  const showCollection = collection.enabled && !!(collectionSpotlight || collection.title || collection.text || collection.image)
  const promotion = Boolean(offer || offerContent.title || offerContent.text || offerContent.image)
  const offerImage = offerContent.image || offer?.image
  const collectionImage = collection.image || collectionSpotlight?.tile?.image || collectionSpotlight?.cover?.image

  const shortcuts = [
    { key: 'delivery', title: 'Delivery', text: 'Free shipping from ' + formatMoney(market.free_from, market.currency) + ' in ' + market.name, icon: Truck, link: linkOptions({ to: '/checkout' }) },
    { key: 'orders', title: 'Track orders', text: 'See delivery updates and receipts', icon: PackageCheck, link: linkOptions({ to: '/orders', search: {} }) },
    { key: 'favourites', title: 'Save favourites', text: 'Keep the pieces you want to revisit', icon: Heart, link: linkOptions({ to: '/favourites' }) },
  ] as const
  const visibleShortcuts = shortcuts.filter(({ key }) => settings.shortcuts[key]?.enabled !== false)
  const collectionsLink = settings.collections_link
  const featuredLink = settings.featured_link

  function editable(block: string) {
    return preview ? { 'data-home-block': block, 'data-home-selected': selectedBlock === block || undefined } : {}
  }

  const sections = {
    promotions: (hero.enabled || offerContent.enabled || showCollection) && <section className="market-promotions" aria-label="Velune collections and offers">
      {hero.enabled && <div className="market-feature" {...editable('hero')}>
        <div className="market-feature-copy">
          <p className="eyebrow">{hero.eyebrow || 'The everyday edit'}</p>
          <h1>{hero.title || <>Get dressed<br />for <em>your day.</em></>}</h1>
          <p>{hero.text || 'Explore Velune’s collections across clothing, accessories, jewellery and beauty.'}</p>
          <Link {...promotionLink(hero, {}, slugs, categories)} className="button primary">{hero.action_label || 'Shop the edit'} <ArrowRight size={17} aria-hidden="true" /></Link>
        </div>
        <div className="market-feature-image"><img src={hero.image ?? '/images/hero.jpg'} alt={hero.image ? hero.image_alt : 'Woman in a warm-toned coat and ivory trousers holding a handbag'} width={1500} height={2667} fetchPriority="high" /></div>
      </div>}
      {(offerContent.enabled || showCollection) && <div className="market-promo-stack">
        {offerContent.enabled && <Link {...promotionLink(offerContent, { sale: offer ? true : undefined, available: true }, slugs, categories)} className="market-promo market-promo-offer" {...editable('offer')}>
          <span><small>{promotion ? <Tag size={14} aria-hidden="true" /> : <ShoppingBag size={14} aria-hidden="true" />}
            {offerContent.eyebrow || (promotion ? 'Current offers' : 'Ready to shop')}</small>
            <strong>{offerContent.title || (discount ? 'Save up to ' + discount + '%' : promotion ? 'Selected pieces on offer' : 'In stock now')}</strong>
            {offerContent.text && <p>{offerContent.text}</p>}
            <span>{offerContent.action_label || (promotion ? 'Shop offers' : 'Browse available pieces')} <ArrowRight size={15} aria-hidden="true" /></span></span>
          {offerImage && <div className="market-promo-image"><img src={offerImage} alt={offerContent.image ? offerContent.image_alt : ''} width={200} height={200} /></div>}
        </Link>}
        {showCollection && <Link {...promotionLink(collection, { categories: collectionSpotlight ? [collectionSpotlight.category] : undefined }, slugs, categories)} className="market-promo market-promo-collection" {...editable('collection')}>
          <span><small>{collectionSpotlight ? <CategoryIcon category={collectionSpotlight.category} size={14} /> : <Flower2 size={14} aria-hidden="true" />}
            {collection.eyebrow || 'Collection spotlight'}</small>
            <strong>{collection.title || collectionSpotlight?.tile?.title || collectionSpotlight?.category || 'Explore the collection'}</strong>
            {collection.text && <p>{collection.text}</p>}
            <span>{collection.action_label || 'Shop collection'} <ArrowRight size={15} aria-hidden="true" /></span></span>
          {collectionImage && <div className="market-promo-image"><img src={collectionImage} alt={collection.image ? collection.image_alt : collectionSpotlight?.tile?.image_alt ?? ''} width={200} height={200} /></div>}
        </Link>}
      </div>}
    </section>,
    collections: settings.show_collections && visibleCollections.length > 0 && <section className="market-collections" id="catalog" aria-labelledby="collections-title">
      <div className="market-section-heading" {...editable('collections')}>
        <div><p className="eyebrow">{settings.collections_eyebrow || 'Shop by category'}</p><h2 id="collections-title">{settings.collections_title || 'Explore the collections'}</h2></div>
        {collectionsLink.enabled && <Link {...promotionLink(collectionsLink, {}, slugs, categories)} className="market-see-all">{collectionsLink.action_label || 'Shop all products'} <ArrowRight size={17} aria-hidden="true" /></Link>}
      </div>
      <div className="market-collection-grid">{visibleCollections.map(({ category, cover, tile, description }) => {
        const image = tile?.image || cover?.image
        return <Link key={category} {...promotionLink(tile ?? defaultPromotion, { categories: [category] }, slugs, categories)}
          className="market-collection" {...editable('tile:' + category)}>
          <div className="market-collection-image">
            {image ? <img src={image} alt={tile?.image ? tile.image_alt : ''} width={560} height={420} loading="lazy" /> : <Flower2 size={38} strokeWidth={1.1} aria-hidden="true" />}
          </div>
          <div className="market-collection-copy"><strong><CategoryIcon category={category} size={18} />{tile?.title || category}</strong><ArrowRight size={18} aria-hidden="true" />{description && <p>{description}</p>}</div>
        </Link>
      })}</div>
    </section>,
    featured: settings.show_featured && spotlight.length > 0 && <section className="market-spotlight" {...editable('featured')} aria-labelledby="spotlight-title">
      <div className="market-section-heading">
        <h2 id="spotlight-title">{settings.featured_title || 'Featured pieces'}</h2>
        {featuredLink.enabled && <Link {...promotionLink(featuredLink, { available: true }, slugs, categories)} className="market-see-all">{featuredLink.action_label || 'Shop in-stock pieces'} <ArrowRight size={17} aria-hidden="true" /></Link>}
      </div>
      <div className="product-grid market-products">{spotlight.map((product) => <ProductCard key={product.slug} product={product} />)}</div>
    </section>,
    services: settings.show_services && visibleShortcuts.length > 0 && <nav className="market-services" aria-label="Shopping services">
      {visibleShortcuts.map(({ key, title, text, icon: Icon, link }) => {
        const content = settings.shortcuts[key]
        const destination = content && content.destination !== 'auto' ? promotionLink(content, {}, slugs, categories) : link
        return <Link key={key} {...destination} {...editable('shortcut:' + key)}>
          <Icon size={21} aria-hidden="true" /><span><strong>{content?.title || title}</strong><small>{content?.text || text}</small></span>
        </Link>
      })}
    </nav>,
  }

  const Container = preview ? 'div' : 'main'
  return <Container id={preview ? undefined : 'main-content'} className="frame market-home" data-layout={settings.layout}>
    {preview && !Object.values(sections).some(Boolean) && <p className="homepage-builder-empty muted">No homepage blocks are visible. Use Layout or select a block to show it.</p>}
    {!hero.enabled && !preview && <h1 className="sr-only">Shop Velune</h1>}
    {homepageSectionOrder(settings).map((section) => <Fragment key={section}>{sections[section]}</Fragment>)}
  </Container>
}
