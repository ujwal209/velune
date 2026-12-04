import { BriefcaseBusiness, House, MapPin } from 'lucide-react'
import { useId, useState } from 'react'

const presets = [
  { name: 'Home', Icon: House },
  { name: 'Work', Icon: BriefcaseBusiness },
  { name: 'Other', Icon: MapPin },
] as const

function presetFor(label: string) {
  return presets.slice(0, 2).find(({ name }) => name.toLowerCase() === label.trim().toLowerCase())
}

export function AddressLabelIcon({ label, size = 18 }: { label: string; size?: number }) {
  const Icon = presetFor(label)?.Icon ?? MapPin
  return <Icon size={size} aria-hidden="true" />
}

export function AddressLabelPicker({ value, onChange, required = false }: {
  value: string; onChange: (value: string) => void; required?: boolean
}) {
  const id = useId()
  const [mode, setMode] = useState(() => presetFor(value)?.name ?? (value ? 'Other' : ''))
  const [custom, setCustom] = useState(() => presetFor(value) ? '' : value)
  return <fieldset className="address-label-picker">
    <legend>Address label</legend>
    <div className="address-label-options">
      {presets.map(({ name, Icon }) => <label key={name} className="address-label-option">
        <input type="radio" name={id} checked={mode === name} required={required} onChange={() => {
          setMode(name)
          onChange(name === 'Other' ? custom : name)
        }} />
        <Icon size={18} aria-hidden="true" /><span>{name}</span>
      </label>)}
    </div>
    {mode === 'Other' && <label className="field">Custom label
      <input value={custom} onChange={(event) => { setCustom(event.target.value); onChange(event.target.value) }}
        maxLength={40} placeholder="For example, Parents’ house" required={required} />
    </label>}
  </fieldset>
}
