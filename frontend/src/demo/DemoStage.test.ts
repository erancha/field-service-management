import { expect, test } from 'vitest'
import { actsOf } from './acts.ts'
import { rolesOf, stillOf } from './DemoStage.tsx'
import { SAMPLE } from './sampleFixture.ts'

test('a person joins their scene on their first act; the customer has the other scene', () => {
  const acts = actsOf(SAMPLE)

  expect(rolesOf(acts, 1)).toEqual(['backoffice'])
  expect(rolesOf(acts, 2)).toEqual(['backoffice', 'technician'])
  expect(rolesOf(acts, 4)).toEqual(['backoffice', 'technician'])
  expect(rolesOf(acts, 5)).toEqual(['customer'])
  expect(rolesOf(acts, 6)).toEqual(['customer'])
})

test('a still keeps the screen’s markup but no id or label target', () => {
  const screen = document.createElement('div')
  screen.innerHTML = '<label for="phone">Phone:</label><input id="phone" value="1">'

  const still = stillOf(screen)

  expect(still).toContain('Phone:')
  expect(still).not.toContain('id=')
  expect(still).not.toContain('for=')
  expect(screen.innerHTML).toContain('id="phone"')
})
