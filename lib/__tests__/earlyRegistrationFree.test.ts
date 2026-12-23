import { describe, expect, it } from 'vitest'
import {
  earlyRegistrationFreeFormValues,
  earlyRegistrationFreePayload,
  getEarlyRegistrationFreeCutoff,
  getPerformerCreditsRequiredNow,
  isEarlyRegistrationFree,
} from '@/lib/earlyRegistrationFree'

const eventStart = '2026-12-10T20:00:00.000Z'

const paidOpenMic = {
  event_type: 'open_mic' as const,
  date: eventStart,
  credits_required: 5,
  early_registration_free_enabled: true,
  early_registration_free_days: 4,
}

describe('early registration free spots', () => {
  it('waives credits before the cutoff and charges after', () => {
    const cutoff = getEarlyRegistrationFreeCutoff(paidOpenMic)
    expect(cutoff?.toISOString()).toBe('2026-12-06T20:00:00.000Z')

    const before = new Date('2026-12-06T19:59:00.000Z')
    const after = new Date('2026-12-06T20:00:00.000Z')

    expect(isEarlyRegistrationFree(paidOpenMic, before)).toBe(true)
    expect(getPerformerCreditsRequiredNow(paidOpenMic, before)).toBe(0)
    expect(isEarlyRegistrationFree(paidOpenMic, after)).toBe(false)
    expect(getPerformerCreditsRequiredNow(paidOpenMic, after)).toBe(5)
  })

  it('does nothing when the option is off', () => {
    const event = { ...paidOpenMic, early_registration_free_enabled: false }
    expect(getPerformerCreditsRequiredNow(event, new Date('2026-12-01T00:00:00.000Z'))).toBe(5)
  })

  it('loads saved early-registration values back into the edit form', () => {
    expect(earlyRegistrationFreeFormValues(paidOpenMic)).toEqual({
      early_registration_free_enabled: true,
      early_registration_free_days: '4',
    })
    expect(earlyRegistrationFreePayload({
      eventType: 'open_mic',
      enabled: true,
      days: '7',
    })).toEqual({
      early_registration_free_enabled: true,
      early_registration_free_days: 7,
    })
  })
})
