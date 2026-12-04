import type { Market } from '../api/store'

const decimal = /\p{Decimal_Number}/u

export function normalizePostcode(country: string, value: string) {
  const clean = value.normalize('NFKC').toUpperCase().replace(/[‐‑‒–—−]/gu, '-').replace(/\p{Decimal_Number}/gu, (digit) => {
    const code = digit.codePointAt(0)!
    if (code <= 0x39) return digit
    let first = code
    while (decimal.test(String.fromCodePoint(first - 1))) first--
    return String((code - first) % 10)
  })
  const compact = clean.replace(/\s+/gu, '')
  if ((country === 'GB' || country === 'CA') && compact.length > 3) return compact.slice(0, -3) + ' ' + compact.slice(-3)
  if (country === 'US' && /^[0-9]{9}$/.test(compact)) return compact.slice(0, 5) + '-' + compact.slice(5)
  return country === 'AE' ? clean.trim() : compact
}

export function postcodeError(market: Market, postcode: string) {
  if (!market.postcode || new RegExp(market.postcode).test(postcode)) return ''
  return market.code === 'IN' ? 'Enter a 6-digit PIN code for India, such as 560001.'
    : `Enter a postal code for ${market.name}${market.postcode_example ? `, such as ${market.postcode_example}` : ''}.`
}
