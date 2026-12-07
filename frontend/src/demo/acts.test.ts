import { expect, test } from 'vitest'
import { actsOf } from './acts.ts'
import { SAMPLE } from './sampleFixture.ts'

const acts = actsOf(SAMPLE)

test('six acts hold the titles in order', () => {
  expect(acts.map((script) => [script.act, script.title])).toEqual([
    [1, 'Back office loads the knowledge base'],
    [2, 'Technician asks for access'],
    [3, 'Back office approves the technician'],
    [4, 'Technician connects the calendar'],
    [5, 'Customer books a visit'],
    [6, 'The visit lands in both calendars'],
  ])
})

test('act 5 types the first turn and answers the question of the second with a click', () => {
  const steps = acts[4].steps
  const first = steps.findIndex((step) => step.do === 'type' && step.label === 'Your message:')

  expect(steps[first]).toEqual({
    do: 'type',
    label: 'Your message:',
    text: SAMPLE.turns[0].customer_text,
  })
  expect(steps[first + 1]).toEqual({ do: 'click', role: 'button', name: 'Send' })
  expect(steps[first + 3]).toEqual({ do: 'read', chars: SAMPLE.turns[0].reply.length })
  expect(steps[first + 4]).toEqual({ do: 'click', role: 'button', name: 'No' })
  expect(steps.filter((step) => step.do === 'type' && step.label === 'Your message:')).toHaveLength(
    1,
  )
})

test('act 5 chooses the photo in the chat\'s photo control before the first line is typed', () => {
  const steps = acts[4].steps
  const first = steps.findIndex((step) => step.do === 'type' && step.label === 'Your message:')

  expect(steps.slice(first - 3, first)).toEqual([
    { do: 'click', role: 'button', name: 'Attach photos' },
    {
      do: 'file',
      label: 'Attach photos',
      filename: SAMPLE.photo.filename,
      mediaType: 'image/jpeg',
    },
    { do: 'see', text: 'Attached' },
  ])
  expect(steps.filter((step) => step.do === 'file')).toHaveLength(1)
})

test('each act opens by handing the screen to its person, who signs in on their first act only', () => {
  const opening = acts.map((script) => script.steps[0])
  const signIns = acts.map((script) =>
    script.steps.flatMap((step) => (step.do === 'signIn' ? [step.role] : [])),
  )

  expect(opening).toEqual([
    { do: 'switch', role: 'backoffice', signedIn: false },
    { do: 'switch', role: 'technician', signedIn: false },
    { do: 'switch', role: 'backoffice', signedIn: true },
    { do: 'switch', role: 'technician', signedIn: true },
    { do: 'switch', role: 'customer', signedIn: false },
    { do: 'switch', role: 'customer', signedIn: true },
  ])
  expect(signIns).toEqual([['backoffice'], ['technician'], [], [], ['customer'], []])
})

test('the technician gets access beside the back office; the customer books beside the calendars', () => {
  expect(acts.map((script) => script.scene)).toEqual([
    'access',
    'access',
    'access',
    'access',
    'booking',
    'booking',
  ])
})

test('every act ends on its result, held on screen, and the last on the calendars', () => {
  expect(acts.every((script) => script.steps.at(-1)?.do === 'hold')).toBe(true)
  expect(acts[5].steps.at(-2)).toEqual({ do: 'calendars' })
})

test('act 4 opens on the waiting screen, where the approval arrives live', () => {
  expect(acts[3].steps.slice(1, 3)).toEqual([
    { do: 'see', text: 'Awaiting approval' },
    { do: 'server', call: 'deliverDecision' },
  ])
})

test('a typed turn after a reply waits for the end of that reply', () => {
  const [first, second] = SAMPLE.turns
  const typedAfterAnswer = { ...second, customer_text: 'It still blows warm air' }
  const plain = { ...first, done: { ...first.done, question: null } }

  const typing = (turns: typeof SAMPLE.turns) => {
    const steps = actsOf({ ...SAMPLE, turns })[4].steps
    const at = steps.findIndex(
      (step) => step.do === 'type' && step.text === 'It still blows warm air',
    )
    return steps.slice(at - 2, at)
  }
  const read = { do: 'read', chars: first.reply.length }

  // A reply without a question ends in its own words; one with a question, in the question,
  // which the chat shows apart from the rest of the reply once the reply is complete.
  expect(typing([plain, typedAfterAnswer])).toEqual([
    { do: 'see', text: 'minute? Did that help?' },
    read,
  ])
  expect(typing([first, typedAfterAnswer])).toEqual([{ do: 'see', text: 'Did that help?' }, read])
})

test('act 3 holds on the pending request before approving it, then shows the emptied list', () => {
  expect(acts[2].steps).toEqual([
    { do: 'switch', role: 'backoffice', signedIn: true },
    { do: 'see', text: SAMPLE.people.technician.name },
    { do: 'hold' },
    { do: 'click', role: 'button', name: 'Approve' },
    { do: 'see', text: 'No pending requests.' },
    { do: 'hold' },
  ])
})
