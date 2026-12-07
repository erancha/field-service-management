import { expect, test } from 'vitest'
import { rolesOf, stillOf } from './DemoStage.tsx'

test('the back office and the technician share a scene; the customer has the other', () => {
  expect(rolesOf('access')).toEqual(['backoffice', 'technician'])
  expect(rolesOf('booking')).toEqual(['customer'])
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
