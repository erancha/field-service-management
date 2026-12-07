import { afterEach, describe, expect, it } from 'vitest'
import { now, setNow } from './now.ts'

describe('now', () => {
  afterEach(() => setNow(null))

  it('returns the source date after setNow', () => {
    const fixed = new Date('2030-01-02T03:04:05Z')
    setNow(() => fixed)
    expect(now()).toEqual(fixed)
    expect(now()).not.toBe(fixed)
  })

  it('returns the real time after setNow(null)', () => {
    setNow(() => new Date('2030-01-02T03:04:05Z'))
    setNow(null)
    expect(Math.abs(now().getTime() - Date.now())).toBeLessThan(1000)
  })
})
