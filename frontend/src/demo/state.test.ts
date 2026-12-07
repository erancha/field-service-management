import { expect, test } from 'vitest'
import { SAMPLE } from './sampleFixture.ts'
import { stateAt } from './state.ts'

test('act 1: nobody signed in, first-visit profiles, all documents but the last', () => {
  const state = stateAt(SAMPLE, 1)
  expect(state.signedIn).toBeNull()
  expect(state.people.technician.role_status).toBe('PENDING')
  expect(state.people.technician.phone).toBeNull()
  expect(state.people.customer.address).toBeNull()
  expect(state.people.customer.phone).toBeNull()
  expect(state.people.customer.assist_disclaimer_accepted_at).toBeNull()
  expect(state.people.customer.name).toBe(SAMPLE.people.customer.name)
  expect(state.documents).toEqual(SAMPLE.documents.slice(0, -1))
  expect(state.requests).toEqual([])
  expect(state.decisionPending).toBe(false)
  expect(state.calendarConnected).toBe(false)
  expect(state.conversation).toBeNull()
  expect(state.turnsSent).toBe(0)
  expect(state.appointment).toBeNull()
})

test('act 2: all documents', () => {
  expect(stateAt(SAMPLE, 2).documents).toEqual(SAMPLE.documents)
})

test('act 3: the technician request is queued', () => {
  const { technician } = SAMPLE.people
  expect(stateAt(SAMPLE, 3).requests).toEqual([
    { user_id: technician.user_id, email: technician.email, name: technician.name },
  ])
})

test('act 4: technician approved, decision pending, queue empty', () => {
  const state = stateAt(SAMPLE, 4)
  expect(state.people.technician.role_status).toBe('APPROVED')
  expect(state.people.technician.phone).toBeNull()
  expect(state.decisionPending).toBe(true)
  expect(state.requests).toEqual([])
})

test('act 5: technician phone set and calendar connected', () => {
  const state = stateAt(SAMPLE, 5)
  expect(state.people.technician.phone).toBe(SAMPLE.people.technician.phone)
  expect(state.calendarConnected).toBe(true)
  expect(state.decisionPending).toBe(false)
})

test('acts 1 to 5 hold no conversation, so no photo is attached before the customer chooses it', () => {
  for (const act of [1, 2, 3, 4, 5] as const) expect(stateAt(SAMPLE, act).conversation).toBeNull()
})

test('act 6: customer profile, escalated conversation, booked appointment', () => {
  const state = stateAt(SAMPLE, 6)
  expect(state.people.customer).toEqual(SAMPLE.people.customer)
  expect(state.conversation?.status).toBe('ESCALATED')
  expect(state.conversation?.id).toBe(SAMPLE.conversation_id)
  expect(state.conversation?.service_call_id).toBe('call-0001')
  expect(state.conversation?.messages.map((m) => m.role)).toEqual([
    'CUSTOMER',
    'ASSISTANT',
    'CUSTOMER',
    'ASSISTANT',
  ])
  expect(state.conversation?.messages[0].photos).toEqual([SAMPLE.photo])
  expect(state.conversation?.messages.slice(1).map((m) => m.photos)).toEqual([
    undefined,
    undefined,
    undefined,
  ])
  expect(state.conversation?.pending_photos).toEqual([])
  expect(state.turnsSent).toBe(SAMPLE.turns.length)
  expect(state.appointment).toEqual(SAMPLE.upcoming)
})
