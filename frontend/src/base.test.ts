import { describe, expect, it } from 'vitest'
import { FAVICON_URL } from './constants.ts'

describe('FAVICON_URL', () => {
  it('is rooted at the default base', () => {
    expect(FAVICON_URL).toBe('/favicon.svg')
  })
})
