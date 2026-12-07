import { describe, expect, it } from 'vitest'
import { assertFixture } from './fixture.ts'
import recorded from './fixture.json'
import { SAMPLE } from './sampleFixture.ts'

describe('assertFixture', () => {
  it('returns a well-formed fixture unchanged', () => {
    expect(assertFixture(SAMPLE)).toBe(SAMPLE)
  })

  it('names a missing field', () => {
    const { turns: _turns, ...without } = SAMPLE
    expect(() => assertFixture(without)).toThrow(/turns/)
  })

  it('names a mistyped nested field', () => {
    const broken = { ...SAMPLE, slots: [{ ...SAMPLE.slots[0], start: 5 }] }
    expect(() => assertFixture(broken)).toThrow(/slots\[0\]\.start/)
  })

  it('refuses an email address outside the demo domain, naming it', () => {
    const real = { ...SAMPLE, people: { ...SAMPLE.people, customer: { ...SAMPLE.people.customer, email: 'someone@gmail.com' } } }
    expect(() => assertFixture(real)).toThrow(/someone@gmail\.com/)
  })

  it('accepts the recorded fixture.json', () => {
    expect(() => assertFixture(recorded)).not.toThrow()
  })
})
