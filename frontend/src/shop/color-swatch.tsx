export function normaliseColor(value: string) {
  const hex = value.trim().replace(/^#/, '')
  const full = /^[a-f\d]{3}$/i.test(hex) ? [...hex].map((digit) => digit.repeat(2)).join('') : hex
  return /^[a-f\d]{6}$/i.test(full) ? '#' + full.toUpperCase() : undefined
}

export function ColorSwatch({ hex }: { hex?: string | null }) {
  const color = hex && normaliseColor(hex)
  return color ? <span className="color-swatch" style={{ backgroundColor: color }} aria-hidden="true" /> : null
}
