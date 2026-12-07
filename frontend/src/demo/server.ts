/**
 * The demo's stand-in for the backend: answers the app's `fetch` requests from the run's
 * in-memory state, and gives the player the controls the recording needs (sign in, sign out,
 * connect the calendar, deliver the approval).
 *
 * - routes maps a method and path to a handler that answers from the state of the signed-in
 *   person; a GET without a route throws, any other unrouted write answers 409 and fires
 *   DEMO_UNAVAILABLE_EVENT.
 * - emit records each event the backend would push and delivers it to the open EventSources when
 *   its addressee is the signed-in person. While no open source listens for its type yet (the
 *   app subscribes from an effect that runs after the screen shows), the event is held and
 *   delivered when a source starts listening, if its addressee is still signed in.
 * - DemoXMLHttpRequest stands in for the document upload and the customer's photo upload, and
 *   DemoEventSource for the live events; the streamed chat reply is a fetch route whose body is a
 *   stream of SSE frames.
 * - The photo's image is shown by <img> elements, which no fetch reaches; photoSource gives the
 *   bundled image for the address of an <img> that shows the run's photo.
 * - Every wait of the upload and the reply runs on the demo clock, so pause and speed apply and a
 *   cancelled wait abandons the upload or the reply without recording it.
 */
import { DemoCancelled } from './clock.ts'
import type { DemoClock } from './clock.ts'
import photoImage from './fixture-photo.jpg'
import type { Fixture, IngestStep, RoleKey } from './fixture.ts'
import type { Pace } from './pace.ts'
import { conversationAfterTurns, photosOfTurn, stateAt } from './state.ts'
import type { Act, DemoState } from './state.ts'

export const DEMO_UNAVAILABLE_EVENT = 'fsm:demo-unavailable'

/** Tells the banner that the visitor tried something only a server could do. */
export function announceUnavailable(): void {
  window.dispatchEvent(new Event(DEMO_UNAVAILABLE_EVENT))
}

export interface DemoEvent {
  to: RoleKey | 'admins'
  type: string
  data: object
}

export interface DemoServer {
  fetch: typeof window.fetch
  XMLHttpRequest: typeof window.XMLHttpRequest
  EventSource: typeof window.EventSource
  state(): DemoState
  emitted(): DemoEvent[]
  reset(act: Act): void
  /** What Google's return does; a pending technician's request is queued and announced. */
  signIn(role: RoleKey): void
  /** Hands the session to a person who signed in earlier, as their own device would hold it. */
  switchTo(role: RoleKey): void
  signOut(): void
  /** Tells the listener of every change to the booked appointment; returns the unsubscribe. */
  subscribe(listener: () => void): () => void
  connectCalendar(): void
  /** Delivers technician_access.decided to the technician. */
  deliverDecision(): void
  /** The bundled image for the address of the run's photo in either of the app's photo routes. */
  photoSource(address: string): string | null
}

type Handler = (match: RegExpMatchArray, body: Record<string, unknown>) => unknown

interface Route {
  method: string
  pattern: RegExp
  handler: Handler
}

class HttpError extends Error {
  readonly status: number
  readonly detail: string
  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
    this.detail = detail
  }
}

const UNAVAILABLE_DETAIL = 'Not available in the demo'
const KB_DOCUMENTS = '/api/kb/documents'
const EVENTS_PATH = '/api/events'
const CONVERSATION_PHOTOS = /^\/api\/assist\/conversations\/([^/]+)\/photos$/
const SERVED_PHOTO = /^\/api\/(?:assist\/conversations|service-calls)\/[^/]+\/photos\/([^/?]+)\?/

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export function createDemoServer(fixture: Fixture, clock: DemoClock, pace: Pace): DemoServer {
  let state = stateAt(fixture, 1)
  let emitted: DemoEvent[] = []
  let held: DemoEvent[] = []
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }

  const sources = new Set<DemoEventSource>()

  const reachable = (to: DemoEvent['to']) =>
    to === 'admins' ? state.signedIn === 'backoffice' : state.signedIn === to

  const emit = (to: DemoEvent['to'], type: string, data: object) => {
    const event = { to, type, data: { type, ...data } }
    emitted.push(event)
    if (!reachable(to)) return
    const listening = [...sources].filter((source) => source.listensFor(type))
    if (listening.length === 0) held.push(event)
    for (const source of listening) source.deliver(type, event.data)
  }

  /** Delivers to the source the held events of a type it has just started listening for. */
  const release = (source: DemoEventSource, type: string) => {
    const due = held.filter((event) => event.type === type)
    held = held.filter((event) => event.type !== type)
    for (const event of due) {
      if (reachable(event.to)) source.deliver(type, event.data)
    }
  }

  const unavailable = () => {
    announceUnavailable()
    return new HttpError(409, UNAVAILABLE_DETAIL)
  }

  const encoder = new TextEncoder()
  const frame = (name: string, data: object) =>
    encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)

  const streamReply = (turn: Fixture['turns'][number]) =>
    new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            for (let at = 0; at < turn.reply.length; at += pace.typedChars) {
              await clock.wait(pace.typingMs)
              controller.enqueue(frame('token', { text: turn.reply.slice(at, at + pace.typedChars) }))
            }
          } catch (error) {
            if (!(error instanceof DemoCancelled)) throw error
            controller.error(error)
            return
          }
          state.turnsSent += 1
          state.conversation = conversationAfterTurns(fixture, state.turnsSent)
          controller.enqueue(frame('done', turn.done))
          controller.close()
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    )

  type Listener = (event: MessageEvent) => void

  /** The app's one live-event connection; it receives what emit delivers while it is open. */
  class DemoEventSource {
    static readonly CLOSED = 2
    readyState = 1
    onopen: ((event: Event) => void) | null = null
    private readonly typed = new Map<string, Listener[]>()

    constructor(url: string) {
      if (url !== EVENTS_PATH) throw new Error(`the demo streams no ${url}`)
      sources.add(this)
      queueMicrotask(() => {
        if (this.readyState !== DemoEventSource.CLOSED) this.onopen?.(new Event('open'))
      })
    }

    addEventListener(type: string, listener: Listener) {
      this.typed.set(type, [...(this.typed.get(type) ?? []), listener])
      queueMicrotask(() => {
        if (this.readyState !== DemoEventSource.CLOSED) release(this, type)
      })
    }

    listensFor(type: string): boolean {
      return (this.typed.get(type) ?? []).length > 0
    }

    removeEventListener(type: string, listener: Listener) {
      this.typed.set(
        type,
        (this.typed.get(type) ?? []).filter((kept) => kept !== listener),
      )
    }

    close() {
      this.readyState = DemoEventSource.CLOSED
      sources.delete(this)
    }

    deliver(type: string, data: object) {
      const message = new MessageEvent(type, { data: JSON.stringify(data) })
      for (const listener of this.typed.get(type) ?? []) listener(message)
    }
  }

  /**
   * The upload's request: the knowledge base document or the chat photo; any other target is
   * answered as unavailable.
   */
  class DemoXMLHttpRequest {
    readonly upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    withCredentials = false
    status = 0
    responseText = ''
    private method = ''
    private path = ''

    open(method: string, path: string) {
      this.method = method
      this.path = path
    }

    send() {
      void this.run()
    }

    private finish(status: number, body: unknown) {
      this.status = status
      this.responseText = JSON.stringify(body)
      this.onload?.()
    }

    private progress(loaded: number) {
      const event = new ProgressEvent('progress', { lengthComputable: true, loaded, total: 100 })
      this.upload.onprogress?.(event)
    }

    private async run() {
      const photoUpload = this.path.match(CONVERSATION_PHOTOS)
      if (photoUpload !== null) await this.uploadPhoto(photoUpload[1])
      else await this.uploadDocument()
    }

    private async uploadPhoto(conversationId: string) {
      const { conversation } = state
      if (
        this.method !== 'POST' ||
        state.signedIn !== 'customer' ||
        conversation?.id !== conversationId ||
        state.turnsSent !== 0 ||
        conversation.pending_photos.length !== 0
      ) {
        this.finish(409, { detail: unavailable().detail })
        return
      }
      this.progress(50)
      this.progress(100)
      try {
        await clock.wait(pace.quietMs)
      } catch (error) {
        if (error instanceof DemoCancelled) return
        throw error
      }
      conversation.pending_photos = [fixture.photo]
      this.finish(201, fixture.photo)
    }

    private async uploadDocument() {
      const uploaded = fixture.documents[fixture.documents.length - 1]
      const available =
        this.method === 'POST' &&
        this.path === KB_DOCUMENTS &&
        state.signedIn === 'backoffice' &&
        !state.documents.some((document) => document.id === uploaded.id)
      if (!available) {
        this.finish(409, { detail: unavailable().detail })
        return
      }
      this.progress(50)
      this.progress(100)
      // Each phase takes the seconds the answer reports for it, so the panel's own clock, which
      // shows the rest of the upload's time as network time, never comes out below zero.
      const { progress, phase_seconds: seconds } = fixture.upload
      const phaseMs = {
        extracting: seconds.extract * pace.uploadMsPerSecond,
        indexing: seconds.index * pace.uploadMsPerSecond,
      }
      const stepsOf = (phase: IngestStep['phase']) =>
        progress.filter((step) => step.phase === phase).length
      try {
        for (const step of progress) {
          await clock.wait(phaseMs[step.phase] / stepsOf(step.phase))
          emit('admins', 'kb.ingest.progress', { filename: uploaded.filename, ...step })
        }
        await clock.wait(pace.quietMs)
      } catch (error) {
        if (error instanceof DemoCancelled) return
        throw error
      }
      state.documents.push(uploaded)
      this.finish(201, { ...uploaded, phase_seconds: fixture.upload.phase_seconds })
    }
  }

  const person = () => {
    if (state.signedIn === null) throw new Error('nobody is signed in')
    return state.people[state.signedIn]
  }

  const route = (method: string, pattern: string, handler: Handler): Route => ({
    method,
    pattern: new RegExp(`^${pattern}$`),
    handler,
  })

  const routes: Route[] = [
    // Until the decision reaches the technician's open waiting screen, the technician reads as
    // pending, so the screen shows the approval arrive.
    route('GET', '/auth/me', () =>
      state.signedIn === 'technician' && state.decisionPending
        ? { ...person(), role_status: 'PENDING' }
        : person(),
    ),
    route('PATCH', '/auth/me', (_m, body) => {
      Object.assign(person(), body)
      return person()
    }),
    route('POST', '/auth/me/assist-disclaimer', () => {
      if (state.signedIn !== 'customer') throw new HttpError(403, 'Not a customer')
      person().assist_disclaimer_accepted_at = fixture.people.customer.assist_disclaimer_accepted_at
      return person()
    }),
    route('POST', '/auth/logout', () => {
      state.signedIn = null
      return { status: 'logged out' }
    }),
    route('GET', '/api/back-office/technician-requests', () => state.requests),
    route('POST', '/api/back-office/technician-requests/([^/]+)/approve', () => {
      const technician = state.people.technician
      technician.role_status = 'APPROVED'
      state.requests = []
      state.decisionPending = true
      return {
        user_id: technician.user_id,
        role: technician.role,
        role_status: technician.role_status,
      }
    }),
    route('GET', '/calendar/status', () => ({
      connected: state.calendarConnected,
      fsm_calendar_id: state.calendarConnected ? fixture.calendar_id : null,
    })),
    route('GET', '/api/availability/pool', () => ({ slots: fixture.slots })),
    route('GET', '/api/kb/status', () => fixture.kb_status),
    route('GET', '/api/kb/documents', () => state.documents),
    route('GET', '/api/assist/status', () => ({ enabled: true })),
    route('GET', '/api/assist/conversations', () => ({ conversations: [] })),
    route('GET', '/api/assist/conversations/([^/]+)', (match) => {
      if (state.conversation?.id !== match[1]) {
        throw new HttpError(404, 'Conversation not found')
      }
      return state.conversation
    }),
    route('POST', '/api/assist/conversations', () => {
      state.conversation ??= conversationAfterTurns(fixture, 0)
      return state.conversation
    }),
    route('POST', '/api/assist/conversations/([^/]+)/messages', (match, body) => {
      if (state.conversation?.id !== match[1]) throw new HttpError(404, 'Conversation not found')
      const turn = fixture.turns[state.turnsSent]
      const photoIds = photosOfTurn(fixture, state.turnsSent).map((photo) => photo.id)
      if (
        turn === undefined ||
        body.text !== turn.customer_text ||
        JSON.stringify(body.photo_ids) !== JSON.stringify(photoIds) ||
        state.conversation.pending_photos.length !== photoIds.length
      ) {
        throw unavailable()
      }
      return streamReply(turn)
    }),
    route('GET', '/api/appointments/upcoming', () => ({
      items: state.appointment === null ? [] : [state.appointment],
    })),
    route('POST', '/api/appointments', () => {
      state.appointment = fixture.upcoming
      notify()
      for (const to of ['customer', 'technician', 'admins'] as const) {
        emit(to, 'appointment.changed', { appointment_id: fixture.appointment.id })
      }
      return fixture.appointment
    }),
  ]

  const demoFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input !== 'string') throw new Error('the demo fetch takes a string path')
    const method = init?.method ?? 'GET'
    const path = input.split('?')[0]
    for (const candidate of routes) {
      const match = path.match(candidate.pattern)
      if (candidate.method !== method || match === null) continue
      if (state.signedIn === null) return json(401, { detail: 'Not authenticated' })
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
      try {
        const answer = candidate.handler(match, body)
        return answer instanceof Response ? answer : json(200, answer)
      } catch (error) {
        if (error instanceof HttpError) return json(error.status, { detail: error.detail })
        throw error
      }
    }
    if (method === 'GET') throw new Error(`the demo serves no GET ${path}`)
    return json(409, { detail: unavailable().detail })
  }

  return {
    fetch: demoFetch,
    XMLHttpRequest: DemoXMLHttpRequest as unknown as typeof window.XMLHttpRequest,
    EventSource: DemoEventSource as unknown as typeof window.EventSource,
    state: () => state,
    emitted: () => emitted,
    reset(act) {
      state = stateAt(fixture, act)
      emitted = []
      held = []
      notify()
    },
    signIn(role) {
      state.signedIn = role
      const user = state.people[role]
      const queued = state.requests.some((r) => r.user_id === user.user_id)
      if (role === 'technician' && user.role_status === 'PENDING' && !queued) {
        const request = { user_id: user.user_id, email: user.email, name: user.name }
        state.requests.push(request)
        emit('admins', 'technician_access.requested', request)
      }
    },
    switchTo(role) {
      state.signedIn = role
      held = []
    },
    signOut() {
      state.signedIn = null
      held = []
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    connectCalendar() {
      state.calendarConnected = true
    },
    photoSource(address) {
      return address.match(SERVED_PHOTO)?.[1] === fixture.photo.id ? photoImage : null
    },
    deliverDecision() {
      const technician = state.people.technician
      state.decisionPending = false
      emit('technician', 'technician_access.decided', {
        decision: 'approved',
        user_id: technician.user_id,
        role: technician.role,
        role_status: technician.role_status,
      })
    },
  }
}
