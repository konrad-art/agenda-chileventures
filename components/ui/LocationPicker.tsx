'use client'

// Selector segmentado "Google Meet / Presencial" para los modales de link.
// Presencial muestra un input de dirección (prefijado con la oficina).

import type { LocationType } from '@/lib/location'
import { useSlidingIndicator } from './useSlidingIndicator'

export const MAX_ADDRESS = 200
export const DEFAULT_OFFICE_ADDRESS = 'Los Militares 4611, piso 17, Las Condes'

interface Props {
  type: LocationType
  address: string
  onTypeChange: (t: LocationType) => void
  onAddressChange: (a: string) => void
}

const OPTIONS: { value: LocationType; label: string }[] = [
  { value: 'meet', label: 'Google Meet' },
  { value: 'in_person', label: 'Presencial' },
]

export default function LocationPicker({ type, address, onTypeChange, onAddressChange }: Props) {
  const segRef = useSlidingIndicator<HTMLDivElement>(type)
  return (
    <div className="ui-location">
      <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Lugar</div>
      <div ref={segRef} className="ui-seg slide-tabs" role="radiogroup" aria-label="Lugar de la reunión">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={type === o.value}
            data-active={type === o.value ? '' : undefined}
            className="slide-tab"
            onClick={() => onTypeChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {type === 'in_person' && (
        <input
          type="text"
          value={address}
          maxLength={MAX_ADDRESS}
          onChange={(e) => onAddressChange(e.target.value.slice(0, MAX_ADDRESS))}
          aria-label="Dirección"
          placeholder="Dirección de la reunión"
          className="form-input w-full text-sm mt-2"
        />
      )}
    </div>
  )
}
