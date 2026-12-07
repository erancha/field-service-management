import { afterEach, describe, expect, it } from 'vitest'
import { searchWindow } from './slots.ts'
import { setNow } from './now.ts'

describe('searchWindow', () => {
  afterEach(() => setNow(null))

  it('leaves a shared simulated clock date unchanged', () => {
    const shared = new Date(2030, 0, 10, 12)
    setNow(() => shared)
    expect(searchWindow()).toEqual({ date_from: '2030-01-10', date_to: '2030-01-16' })
    expect(shared).toEqual(new Date(2030, 0, 10, 12))
  })
})
