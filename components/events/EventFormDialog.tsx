'use client'

import type { FormEvent, ReactNode } from 'react'
import { X } from 'lucide-react'

type Props = {
  title: string
  subtitle?: string
  submitLabel: string
  submittingLabel: string
  submitting: boolean
  onSubmit: (event: FormEvent) => void
  onClose: () => void
  children: ReactNode
}

/**
 * The window around the create / edit event form.
 * The header and the action buttons stay in view while the fields scroll, so
 * "Create event" is always one tap away however long the form gets.
 */
export function EventFormDialog({
  title,
  subtitle,
  submitLabel,
  submittingLabel,
  submitting,
  onSubmit,
  onClose,
  children,
}: Props) {
  return (
    <div className="app-modal-scrim fixed inset-0 flex items-start justify-center bg-black bg-opacity-50 px-3 pt-3 sm:items-center sm:px-4 sm:pt-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex w-full max-w-2xl flex-col rounded-lg bg-white shadow-xl"
        style={{ maxHeight: 'calc(100dvh - 1.5rem - var(--app-safe-bottom, 0px))' }}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
            <div>
              <h3 className="text-xl font-bold text-gray-900">{title}</h3>
              {subtitle && <p className="mt-0.5 text-sm text-gray-600">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>

          <div className="flex gap-3 border-t border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-gray-300 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-400 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed font-semibold"
            >
              {submitting ? submittingLabel : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
