import { describe, expect, it } from 'vitest'
import {
  REGULAR_USER_EVENT_LIMIT,
  buildEventCreationQuota,
  countsTowardEventLimit,
  describeEventCreationError,
  hasUnlimitedEventCreation,
} from '@/lib/eventCreationLimit'

describe('event creation limit', () => {
  it('gives platform event creators and admins unlimited events', () => {
    expect(hasUnlimitedEventCreation({ platformRole: 'event_creator' })).toBe(true)
    expect(hasUnlimitedEventCreation({ platformRole: 'admin' })).toBe(true)
  })

  it('gives community event organisers unlimited events', () => {
    expect(hasUnlimitedEventCreation({ platformRole: 'performer', communityRoles: ['member', 'co_admin'] })).toBe(true)
    expect(hasUnlimitedEventCreation({ platformRole: 'performer', communityRoles: ['event_creator'] })).toBe(true)
  })

  it('limits everyone else', () => {
    expect(hasUnlimitedEventCreation({ platformRole: 'performer' })).toBe(false)
    expect(hasUnlimitedEventCreation({ platformRole: 'audience', communityRoles: ['member'] })).toBe(false)
    expect(hasUnlimitedEventCreation({ platformRole: null, communityRoles: null })).toBe(false)
  })

  it('does not count cancelled events', () => {
    expect(countsTowardEventLimit({ status: 'cancelled' })).toBe(false)
    expect(countsTowardEventLimit({ status: 'active' })).toBe(true)
    expect(countsTowardEventLimit({ status: 'pending_approval' })).toBe(true)
    expect(countsTowardEventLimit({})).toBe(true)
  })

  it('reports what a regular user has left', () => {
    expect(buildEventCreationQuota({ unlimited: false, used: 3 })).toEqual({
      unlimited: false,
      limit: REGULAR_USER_EVENT_LIMIT,
      used: 3,
      remaining: REGULAR_USER_EVENT_LIMIT - 3,
      canCreate: true,
    })
  })

  it('blocks a regular user at the limit and never goes negative', () => {
    const atLimit = buildEventCreationQuota({ unlimited: false, used: REGULAR_USER_EVENT_LIMIT })
    expect(atLimit.canCreate).toBe(false)
    expect(atLimit.remaining).toBe(0)

    const overLimit = buildEventCreationQuota({ unlimited: false, used: REGULAR_USER_EVENT_LIMIT + 5 })
    expect(overLimit.canCreate).toBe(false)
    expect(overLimit.remaining).toBe(0)
  })

  it('never blocks an unlimited creator', () => {
    const quota = buildEventCreationQuota({ unlimited: true, used: 250 })
    expect(quota.canCreate).toBe(true)
    expect(quota.limit).toBeNull()
    expect(quota.remaining).toBeNull()
  })

  it('explains limit and permission failures, and ignores unrelated errors', () => {
    expect(describeEventCreationError({ message: 'EVENT_LIMIT_REACHED: 10 events' })).toMatch(/limit of 10 events/)
    expect(describeEventCreationError({ code: '42501', message: 'new row violates row-level security policy' })).toMatch(
      /open_event_creation_migration\.sql/,
    )
    expect(describeEventCreationError({ code: '23505', message: 'duplicate key' })).toBeNull()
    expect(describeEventCreationError(null)).toBeNull()
  })
})
