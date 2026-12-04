import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { CategoryIcon } from '../shop/category-icon'
import { useShop } from '../shop/state'

export const Route = createFileRoute('/about')({
  head: () => ({ meta: [
    { title: 'About Velune' },
    { name: 'description', content: 'Meet Velune and explore our edit of women’s clothing, accessories, jewellery and beauty.' },
  ] }),
  component: About,
})

function About() {
  const { categories } = useShop()

  return <main id="main-content" className="frame about-page">
    <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><span>About Velune</span></nav>
    <section className="about-opening" aria-labelledby="about-title">
      <div className="about-copy">
        <p className="eyebrow">Our story</p>
        <h1 id="about-title">About Velune</h1>
        <p>Velune brings women’s fashion, accessories, jewellery and beauty into one place. The edit starts with the pieces you reach for most, from a shirt you can wear throughout the week to the bag or jewellery that makes an outfit feel like yours.</p>
        <Link to="/search" search={{}} className="button primary">Explore the edit <ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
      <div className="about-image"><img src="/images/hero.jpg" alt="Detail of a warm-toned coat, ivory knit and handbag" width={1500} height={2667} /></div>
    </section>
    <section className="about-collections" aria-labelledby="about-collections">
      <div><h2 id="about-collections">How we build the edit</h2><p>We start with how you’ll use each piece. Clothing is about layers and shapes you can wear again. Accessories and jewellery are chosen to work across outfits. Beauty sits alongside them as part of a daily routine.</p></div>
      {categories.length > 0 && <nav aria-label="Explore the collections">{categories.map((category) => <Link to="/search" key={category} search={{ categories: [category] }}>
        <CategoryIcon category={category} size={20} /><span>{category}</span><ArrowRight size={16} aria-hidden="true" />
      </Link>)}</nav>}
    </section>
  </main>
}
