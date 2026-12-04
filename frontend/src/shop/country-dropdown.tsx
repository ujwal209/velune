import { AE, AU, CA, DE, FR, GB, IN, SG, US } from 'country-flag-icons/react/3x2'
import { useState } from 'react'
import type { Market } from '../api/store'
import { Dropdown } from './dropdown'
import { useShop } from './state'

const flags = { AE, AU, CA, DE, FR, GB, IN, SG, US }

export function CountryFlag({ code }: { code: string }) {
  const Flag = flags[code as keyof typeof flags]
  return Flag ? <Flag className="country-flag" aria-hidden="true" focusable="false" /> : null
}

export function CountryDropdown({ defaultValue, label = 'Country' }: { defaultValue: string; label?: string }) {
  const { markets } = useShop()
  return <CountryField key={defaultValue} defaultValue={defaultValue} label={label} markets={markets} />
}

function CountryField({ defaultValue, label, markets }: { defaultValue: string; label: string; markets: Market[] }) {
  const [country, setCountry] = useState(defaultValue)
  return <CountryPicker value={country} onChange={setCountry} label={label} markets={markets} name="country" />
}

export function CountryPicker({ value, onChange, label, markets, name }: {
  value: string; onChange: (value: string) => void; label: string; markets: Market[]; name?: string
}) {
  const options = markets.map((market) => ({
    value: market.code, label: market.name, detail: market.currency, icon: <CountryFlag code={market.code} />,
  }))
  return <Dropdown name={name} label={label} options={options} value={value} onChange={onChange} />
}
