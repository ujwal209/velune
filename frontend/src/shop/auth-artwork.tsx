import type { AuthAppearance } from '../api/store'

export function AuthArtwork({ appearance }: { appearance: AuthAppearance }) {
  if (appearance.layout === 'form-only') return null
  return <div className="auth-artwork">
    <img src={appearance.image ?? '/images/hero.jpg'} alt={appearance.image_alt} style={{ objectPosition: appearance.focal_point }} />
    {(appearance.heading || appearance.caption) && <div className="auth-artwork-copy">
      {appearance.heading && <p className="auth-artwork-heading">{appearance.heading}</p>}
      {appearance.caption && <p>{appearance.caption}</p>}
    </div>}
  </div>
}
