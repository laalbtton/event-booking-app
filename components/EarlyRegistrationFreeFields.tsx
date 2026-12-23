type Props = {
  enabled: boolean
  days: string
  visible: boolean
  onChange: (next: { enabled: boolean; days: string }) => void
}

export function EarlyRegistrationFreeFields({ enabled, days, visible, onChange }: Props) {
  if (!visible) return null

  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) =>
            onChange({
              enabled: e.target.checked,
              days: e.target.checked ? (days || '4') : days,
            })
          }
          className="mt-0.5 h-4 w-4 text-blue-600 focus:ring-blue-500"
        />
        <span>
          Free if they register early
          <span className="block text-xs text-gray-500 font-normal mt-0.5">
            Performer spots are free until this many days before the event, then credits apply.
          </span>
        </span>
      </label>
      <div className="ml-6 max-w-[12rem]">
        <label className="block text-sm font-medium text-gray-700 mb-1">Days before event</label>
        <input
          type="number"
          min="1"
          value={days}
          onChange={(e) =>
            onChange({
              enabled: true,
              days: e.target.value,
            })
          }
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>
    </div>
  )
}
