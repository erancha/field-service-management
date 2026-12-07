/**
 * The demo run's mutable state, and the state each act of the recording starts from.
 *
 * `stateAt` builds the state at the start of an act, so a jump to any act needs no replay of the
 * ones before it.
 */
import type {
  CurrentUser,
  KbDocument,
  TechnicianRequest,
  TriageConversation,
  TriageMessage,
  UpcomingAppointment,
} from '../api/types.ts'
import type { Fixture, RoleKey } from './fixture.ts'

export type Act = 1 | 2 | 3 | 4 | 5 | 6

export interface DemoState {
  signedIn: RoleKey | null
  people: Record<RoleKey, CurrentUser>
  documents: KbDocument[]
  requests: TechnicianRequest[]
  /** The technician is approved and technician_access.decided is not yet delivered. */
  decisionPending: boolean
  calendarConnected: boolean
  conversation: TriageConversation | null
  turnsSent: number
  appointment: UpcomingAppointment | null
}

/** The first turn carries the run's photo; no later turn carries one. */
export function photosOfTurn(fixture: Fixture, turn: number): Fixture['photo'][] {
  return turn === 0 ? [fixture.photo] : []
}

export function conversationAfterTurns(fixture: Fixture, turns: number): TriageConversation {
  const sent = fixture.turns.slice(0, turns)
  const messages: TriageMessage[] = sent.flatMap((turn, i) => {
    const photos = photosOfTurn(fixture, i)
    return [
      {
        id: `msg-${i * 2 + 1}`,
        role: 'CUSTOMER' as const,
        text: turn.customer_text,
        created_at: fixture.recorded_at,
        ...(photos.length > 0 ? { photos } : {}),
      },
      {
        id: `msg-${i * 2 + 2}`,
        role: 'ASSISTANT' as const,
        text: turn.reply,
        created_at: fixture.recorded_at,
      },
    ]
  })
  const last = sent.at(-1)?.done
  return {
    id: fixture.conversation_id,
    status: last?.status ?? 'ACTIVE',
    service_call_id: last?.service_call?.id ?? null,
    messages,
    pending_photos: [],
  }
}

export function stateAt(fixture: Fixture, act: Act): DemoState {
  const { backoffice, technician, customer } = fixture.people
  const people: Record<RoleKey, CurrentUser> = {
    backoffice: { ...backoffice },
    technician: { ...technician, role_status: 'PENDING', phone: null },
    customer: { ...customer, address: null, phone: null, assist_disclaimer_accepted_at: null },
  }
  const state: DemoState = {
    signedIn: null,
    people,
    documents: act === 1 ? fixture.documents.slice(0, -1) : [...fixture.documents],
    requests: [],
    decisionPending: false,
    calendarConnected: false,
    conversation: null,
    turnsSent: 0,
    appointment: null,
  }
  if (act === 3) {
    state.requests = [
      { user_id: technician.user_id, email: technician.email, name: technician.name },
    ]
  }
  if (act >= 4) {
    people.technician.role_status = 'APPROVED'
    state.decisionPending = act === 4
  }
  if (act >= 5) {
    people.technician.phone = technician.phone
    state.calendarConnected = true
  }
  if (act === 6) {
    people.customer = { ...customer }
    state.conversation = conversationAfterTurns(fixture, fixture.turns.length)
    state.turnsSent = fixture.turns.length
    state.appointment = fixture.upcoming
  }
  return state
}
