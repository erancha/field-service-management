/**
 * The six acts of the recorded run as lists of steps, which the player performs on the real
 * page. Every value a step types or looks for comes from the fixture.
 *
 * The acts play in two scenes. In the first, the back office's tablet stands alone while the
 * knowledge base loads, and the technician's phone joins it while the technician gets access; in
 * the second, the customer's phone stands beside the technician's and the customer's calendars
 * while the customer books a visit. Each act opens by handing the screen to the person it is
 * about; a person signs in on their first act only, and nobody signs out.
 *
 * Building blocks: the Scene, Step and GoogleCardProps types, DEVICES (each person's device and
 * scene), and actsOf, which builds the six acts.
 */
import type { Act } from './state.ts'
import type { Fixture, RoleKey } from './fixture.ts'

export type GoogleCardProps = { kind: 'chooser'; role: RoleKey; email: string } | { kind: 'consent' }

export type Scene = 'access' | 'booking'

/** The device each person works on, and the scene they appear in. */
export const DEVICES: Record<RoleKey, { device: 'tablet' | 'phone'; scene: Scene }> = {
  backoffice: { device: 'tablet', scene: 'access' },
  technician: { device: 'phone', scene: 'access' },
  customer: { device: 'phone', scene: 'booking' },
}

export type Step =
  | { do: 'switch'; role: RoleKey; signedIn: boolean }
  | { do: 'signIn'; role: RoleKey }
  | { do: 'click'; role: 'button' | 'link' | 'checkbox'; name: string }
  | { do: 'type'; label: string; text: string }
  | { do: 'file'; label: string; filename: string; mediaType: string }
  | { do: 'see'; text: string }
  | { do: 'read'; chars: number }
  | { do: 'hold' }
  | { do: 'scrollToEnd' }
  | { do: 'calendars' }
  | { do: 'server'; call: 'deliverDecision' }

export interface ActScript {
  act: Act
  title: string
  scene: Scene
  steps: Step[]
}

const present = (value: string | null, what: string): string => {
  if (value === null) throw new Error(`The fixture has no ${what}`)
  return value
}

const button = (name: string): Step => ({ do: 'click', role: 'button', name })

/** The top of the open appointment stays a moment, then the screen scrolls to its end. */
const readAppointment: Step[] = [{ do: 'read', chars: 0 }, { do: 'scrollToEnd' }]

/** The first act of a person: their screen opens on the sign-in page, and they sign in. */
const firstAppearance = (role: RoleKey): Step[] => [
  { do: 'switch', role, signedIn: false },
  { do: 'signIn', role },
]

/** How many of a reply's last words show that it has finished streaming. */
const REPLY_END_WORDS = 4

/**
 * The last words of a reply, as one element shows them both while the reply streams and once it
 * is a turn of the chat. The chat sets a reply's question apart in an element of its own, so the
 * words come from after the question, or from the question when it ends the reply.
 */
function replyEnd(turn: Fixture['turns'][number]): string {
  const { reply } = turn
  const { question } = turn.done
  let shown = reply
  if (question !== null) {
    const after = reply.slice(question.end).trim()
    shown = after !== '' ? after : reply.slice(question.start, question.end)
  }
  return shown.trim().split(/\s+/).slice(-REPLY_END_WORDS).join(' ')
}

export function actsOf(fixture: Fixture): ActScript[] {
  const { technician, customer } = fixture.people
  const { upcoming } = fixture
  const lastDocument = fixture.documents.at(-1)
  if (lastDocument === undefined) throw new Error('The fixture has no documents')

  // The composer stays open while a reply streams, so the turn after a reply first waits for it
  // to end, then leaves it on screen to be read.
  const readReply = (turn: Fixture['turns'][number]): Step[] => [
    { do: 'see', text: replyEnd(turn) },
    { do: 'read', chars: turn.reply.length },
  ]
  const turns: Step[] = fixture.turns.flatMap((turn, i): Step[] => {
    const previous = i > 0 ? fixture.turns[i - 1] : null
    const asked = previous !== null && previous.done.question !== null
    if (asked && (turn.customer_text === 'Yes' || turn.customer_text === 'No')) {
      return [...readReply(previous), button(turn.customer_text)]
    }
    const typed: Step[] = [
      { do: 'type', label: 'Your message:', text: turn.customer_text },
      button('Send'),
    ]
    if (previous !== null) return [...readReply(previous), ...typed]
    return [
      button('Attach photos'),
      {
        do: 'file',
        label: 'Attach photos',
        filename: fixture.photo.filename,
        mediaType: 'image/jpeg',
      },
      { do: 'see', text: 'Attached' },
      ...typed,
    ]
  })

  return [
    {
      act: 1,
      title: 'Back office loads the knowledge base',
      scene: 'access',
      steps: [
        ...firstAppearance('backoffice'),
        {
          do: 'file',
          label: 'Upload document',
          filename: lastDocument.filename,
          mediaType: 'application/pdf',
        },
        { do: 'see', text: 'Done in' },
        button(`Documents (${fixture.documents.length})`),
        { do: 'hold' },
      ],
    },
    {
      act: 2,
      title: 'Technician asks for access',
      scene: 'access',
      steps: [...firstAppearance('technician'), { do: 'see', text: 'Awaiting approval' }, { do: 'hold' }],
    },
    {
      act: 3,
      title: 'Back office approves the technician',
      scene: 'access',
      // The pending request stays on screen before it is approved, then the emptied list.
      steps: [
        { do: 'switch', role: 'backoffice', signedIn: true },
        { do: 'see', text: technician.name },
        { do: 'hold' },
        button('Approve'),
        { do: 'see', text: 'No pending requests.' },
        { do: 'hold' },
      ],
    },
    {
      act: 4,
      title: 'Technician connects the calendar',
      scene: 'access',
      // The phone comes back on the waiting screen, and the approval arrives on it live.
      steps: [
        { do: 'switch', role: 'technician', signedIn: true },
        { do: 'see', text: 'Awaiting approval' },
        { do: 'server', call: 'deliverDecision' },
        { do: 'type', label: 'Phone:', text: present(technician.phone, 'technician phone') },
        button('Save'),
        { do: 'click', role: 'link', name: 'Connect Google Calendar' },
        { do: 'see', text: 'Google Calendar connected' },
        { do: 'hold' },
      ],
    },
    {
      act: 5,
      title: 'Customer books a visit',
      scene: 'booking',
      steps: [
        ...firstAppearance('customer'),
        {
          do: 'click',
          role: 'checkbox',
          name: 'I have read this and understand the assistant’s limits.',
        },
        button('Continue'),
        {
          do: 'type',
          label: 'Service address:',
          text: present(customer.address, 'customer address'),
        },
        { do: 'type', label: 'Phone:', text: present(customer.phone, 'customer phone') },
        button('Save'),
        ...turns,
        button('Book Selected Slot'),
        { do: 'see', text: upcoming.headline },
        button('Expand appointment'),
        ...readAppointment,
        { do: 'hold' },
      ],
    },
    {
      act: 6,
      title: 'The visit lands in both calendars',
      scene: 'booking',
      steps: [
        { do: 'switch', role: 'customer', signedIn: true },
        { do: 'see', text: upcoming.headline },
        ...readAppointment,
        { do: 'calendars' },
        { do: 'hold' },
      ],
    },
  ]
}
