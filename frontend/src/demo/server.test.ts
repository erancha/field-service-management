import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { apiUpload } from '../api/client.ts'
import { streamAssistReply } from '../api/assist.ts'
import { createDemoClock } from './clock.ts'
import type { Pace } from './pace.ts'
import { PACE } from './pace.ts'
import { SAMPLE } from './sampleFixture.ts'
import { createDemoServer, DEMO_UNAVAILABLE_EVENT } from './server.ts'
import type { DemoServer } from './server.ts'

let server: DemoServer
let clock: ReturnType<typeof createDemoClock>

const ZERO_PACE: Pace = { ...PACE, quietMs: 0, typingMs: 0 }

beforeEach(() => {
  clock = createDemoClock()
  server = createDemoServer(SAMPLE, clock, ZERO_PACE)
  server.reset(1)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const stubTransports = () => {
  vi.stubGlobal('fetch', server.fetch)
  vi.stubGlobal('XMLHttpRequest', server.XMLHttpRequest)
}

async function json(path: string, init?: RequestInit) {
  const res = await server.fetch(path, init)
  return { status: res.status, body: await res.json() }
}

const post = (path: string, body: unknown = {}) =>
  json(path, { method: 'POST', body: JSON.stringify(body) })

test('/auth/me is 401 signed out and the person signed in', async () => {
  expect((await json('/auth/me')).status).toBe(401)
  server.signIn('backoffice')
  const me = await json('/auth/me')
  expect(me.status).toBe(200)
  expect(me.body.email).toBe(SAMPLE.people.backoffice.email)
})

test('PATCH /auth/me changes later /auth/me answers', async () => {
  server.signIn('customer')
  await json('/auth/me', { method: 'PATCH', body: JSON.stringify({ phone: '050-1' }) })
  expect((await json('/auth/me')).body.phone).toBe('050-1')
})

test('the assist disclaimer is accepted at the fixture time', async () => {
  server.signIn('customer')
  const res = await post('/auth/me/assist-disclaimer')
  expect(res.body.assist_disclaimer_accepted_at).toBe(
    SAMPLE.people.customer.assist_disclaimer_accepted_at,
  )
})

test('a pending technician signing in queues one request and emits it to admins', async () => {
  server.signIn('technician')
  server.signOut()
  server.signIn('technician')
  expect(server.state().requests).toHaveLength(1)
  const requested = server.emitted().filter((e) => e.type === 'technician_access.requested')
  expect(requested).toHaveLength(1)
  expect(requested[0].to).toBe('admins')
})

test('approve empties the queue; deliverDecision emits and clears the pending flag', async () => {
  server.signIn('technician')
  server.signOut()
  server.signIn('backoffice')
  const { user_id } = SAMPLE.people.technician
  expect((await json('/api/back-office/technician-requests')).body).toHaveLength(1)
  const approved = await post(`/api/back-office/technician-requests/${user_id}/approve`)
  expect(approved.body).toEqual({ user_id, role: 'TECHNICIAN', role_status: 'APPROVED' })
  expect(server.state().requests).toEqual([])
  expect(server.state().decisionPending).toBe(true)
  server.deliverDecision()
  expect(server.state().decisionPending).toBe(false)
  expect(server.emitted().at(-1)).toEqual({
    to: 'technician',
    type: 'technician_access.decided',
    data: { type: 'technician_access.decided', decision: 'approved', user_id, role: 'TECHNICIAN', role_status: 'APPROVED' },
  })
})

test('the approved technician reads as pending until the decision is delivered', async () => {
  server.reset(4)
  server.signIn('technician')
  expect((await json('/auth/me')).body.role_status).toBe('PENDING')
  server.deliverDecision()
  expect((await json('/auth/me')).body.role_status).toBe('APPROVED')
})

test('calendar status follows connectCalendar', async () => {
  server.signIn('technician')
  expect((await json('/calendar/status')).body).toEqual({ connected: false, fsm_calendar_id: null })
  server.connectCalendar()
  expect((await json('/calendar/status')).body).toEqual({
    connected: true,
    fsm_calendar_id: SAMPLE.calendar_id,
  })
})

test('a second POST /api/assist/conversations returns the same conversation', async () => {
  server.signIn('customer')
  const first = await post('/api/assist/conversations')
  const second = await post('/api/assist/conversations')
  expect(second.body.id).toBe(first.body.id)
  expect((await json(`/api/assist/conversations/${first.body.id}`)).body.id).toBe(first.body.id)
})

test('booking sets the appointment and emits appointment.changed to all three', async () => {
  server.signIn('customer')
  expect((await json('/api/appointments/upcoming?limit=3')).body).toEqual({ items: [] })
  const booked = await post('/api/appointments', {})
  expect(booked.body).toEqual(SAMPLE.appointment)
  expect((await json('/api/appointments/upcoming?limit=3')).body).toEqual({
    items: [SAMPLE.upcoming],
  })
  expect(server.emitted().filter((e) => e.type === 'appointment.changed').map((e) => e.to)).toEqual([
    'customer',
    'technician',
    'admins',
  ])
})

test('an unknown GET rejects with the path in the message', async () => {
  server.signIn('customer')
  await expect(server.fetch('/api/nothing?x=1')).rejects.toThrow('the demo serves no GET /api/nothing')
})

test('an unavailable write answers 409 and fires the event', async () => {
  server.signIn('customer')
  const seen = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  const res = await post('/api/appointments/x/cancel')
  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  expect(res).toEqual({ status: 409, body: { detail: 'Not available in the demo' } })
  expect(seen).toHaveBeenCalledOnce()
})

test('logout signs out', async () => {
  server.signIn('customer')
  expect((await post('/auth/logout')).body).toEqual({ status: 'logged out' })
  expect(server.state().signedIn).toBeNull()
})

test('reset replaces the state and clears the emitted list', async () => {
  server.signIn('technician')
  server.reset(4)
  expect(server.emitted()).toEqual([])
  expect(server.state().decisionPending).toBe(true)
})

test('a route that needs a person answers 401 when nobody is signed in', async () => {
  expect(await json('/api/kb/status')).toEqual({
    status: 401,
    body: { detail: 'Not authenticated' },
  })
})

test('the assist disclaimer is refused for anyone but the customer', async () => {
  server.signIn('technician')
  expect(await post('/auth/me/assist-disclaimer')).toEqual({
    status: 403,
    body: { detail: 'Not a customer' },
  })
})

test('a conversation that does not exist answers 404', async () => {
  server.signIn('customer')
  expect((await json('/api/assist/conversations/conv-0001')).status).toBe(404)
  const started = await post('/api/assist/conversations')
  expect(await json('/api/assist/conversations/other')).toEqual({
    status: 404,
    body: { detail: 'Conversation not found' },
  })
  expect((await json(`/api/assist/conversations/${started.body.id}`)).status).toBe(200)
})

const uploadForm = () => {
  const form = new FormData()
  form.append('file', new File(['x'], 'ac-service-manual.pdf'))
  return form
}

const photoForm = () => {
  const form = new FormData()
  form.append('file', new File(['x'], SAMPLE.photo.filename, { type: 'image/jpeg' }))
  return form
}

const photosPath = (conversationId: string) => `/api/assist/conversations/${conversationId}/photos`

/** Starts the chat as the customer and attaches the run's photo, as the chat screen does. */
async function startWithPhoto(): Promise<string> {
  stubTransports()
  server.signIn('customer')
  const started = await post('/api/assist/conversations')
  await apiUpload(photosPath(started.body.id), photoForm())
  return started.body.id
}

const openSource = () => {
  const source = new server.EventSource('/api/events')
  const seen: unknown[] = []
  source.addEventListener('kb.ingest.progress', (event) =>
    seen.push(JSON.parse((event as MessageEvent).data)),
  )
  return { source, seen }
}

test('an upload reports progress, emits each ingest step and resolves with the document', async () => {
  stubTransports()
  server.signIn('backoffice')
  const { seen } = openSource()
  const fractions: number[] = []
  const uploaded = SAMPLE.documents[SAMPLE.documents.length - 1]
  const result = await apiUpload<Record<string, unknown>>(
    '/api/kb/documents',
    uploadForm(),
    (fraction) => fractions.push(fraction),
  )
  expect(fractions).toEqual([0.5, 1])
  expect(seen).toHaveLength(SAMPLE.upload.progress.length)
  expect(seen[0]).toEqual({
    type: 'kb.ingest.progress',
    filename: uploaded.filename,
    ...SAMPLE.upload.progress[0],
  })
  expect(result).toEqual({ ...uploaded, phase_seconds: SAMPLE.upload.phase_seconds })
  expect(server.state().documents.at(-1)).toEqual(uploaded)
})

test('a repeat upload and any other upload target answer 409 and fire the event', async () => {
  stubTransports()
  server.signIn('backoffice')
  await apiUpload('/api/kb/documents', uploadForm())
  const seen = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  await expect(apiUpload('/api/kb/documents', uploadForm())).rejects.toMatchObject({ status: 409 })
  await expect(apiUpload('/api/assist/conversations/c/files', uploadForm())).rejects.toMatchObject({
    status: 409,
  })
  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  expect(seen).toHaveBeenCalledTimes(2)
  expect(server.state().documents).toHaveLength(SAMPLE.documents.length)
})

test('a photo upload resolves with the fixture photo and leaves it pending in the chat', async () => {
  stubTransports()
  server.signIn('customer')
  const started = await post('/api/assist/conversations')
  const fractions: number[] = []
  const result = await apiUpload(photosPath(started.body.id), photoForm(), (f) => fractions.push(f))
  expect(result).toEqual(SAMPLE.photo)
  expect(fractions).toEqual([0.5, 1])
  expect(server.state().conversation?.pending_photos).toEqual([SAMPLE.photo])
  const conversation = await json(`/api/assist/conversations/${started.body.id}`)
  expect(conversation.body.pending_photos).toEqual([SAMPLE.photo])
})

test('a photo upload outside the run answers 409 and fires the event', async () => {
  stubTransports()
  const seen = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  server.signIn('customer')
  const started = await post('/api/assist/conversations')
  const path = photosPath(started.body.id)
  await apiUpload(path, photoForm())
  // A second photo, a photo for another conversation and a photo as another role.
  await expect(apiUpload(path, photoForm())).rejects.toMatchObject({ status: 409 })
  await expect(apiUpload(photosPath('other'), photoForm())).rejects.toMatchObject({ status: 409 })
  server.signOut()
  server.signIn('backoffice')
  await expect(apiUpload(path, photoForm())).rejects.toMatchObject({ status: 409 })
  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  expect(seen).toHaveBeenCalledTimes(3)
})

test('photoSource gives the bundled image for the run photo in either photo route only', () => {
  const { id } = SAMPLE.photo
  const bundled = server.photoSource(`/api/assist/conversations/conv-0001/photos/${id}?variant=preview`)
  expect(bundled).toEqual(expect.any(String))
  expect(server.photoSource(`/api/service-calls/call-0001/photos/${id}?variant=original`)).toBe(
    bundled,
  )
  expect(server.photoSource('/api/assist/conversations/conv-0001/photos/other?variant=preview')).toBeNull()
  expect(server.photoSource(bundled as string)).toBeNull()
})

test('a cancelled upload leaves the documents unchanged', async () => {
  vi.useFakeTimers()
  const slow = createDemoServer(SAMPLE, clock, PACE)
  slow.reset(1)
  slow.signIn('backoffice')
  const onload = vi.fn()
  const onerror = vi.fn()
  const xhr = new slow.XMLHttpRequest()
  xhr.open('POST', '/api/kb/documents')
  xhr.onload = onload
  xhr.onerror = onerror
  xhr.send(uploadForm())
  await vi.advanceTimersByTimeAsync(PACE.quietMs)
  clock.cancelAll()
  await vi.advanceTimersByTimeAsync(PACE.quietMs * 10)
  expect(onload).not.toHaveBeenCalled()
  expect(onerror).not.toHaveBeenCalled()
  expect(slow.state().documents).toHaveLength(SAMPLE.documents.length - 1)
})

test('the reply streams as fragments that join to the text and returns the turn done', async () => {
  const conversationId = await startWithPhoto()
  const tokens: string[] = []
  const turn = SAMPLE.turns[0]
  const result = await streamAssistReply(conversationId, turn.customer_text, [SAMPLE.photo.id], (t) =>
    tokens.push(t),
  )
  expect(tokens.join('')).toBe(turn.reply)
  expect(tokens[0]).toHaveLength(ZERO_PACE.typedChars)
  expect(result).toEqual(turn.done)
  expect(server.state().turnsSent).toBe(1)
  const { conversation } = server.state()
  expect(conversation?.messages.map((m) => m.text)).toEqual([turn.customer_text, turn.reply])
  expect(conversation?.messages[0].photos).toEqual([SAMPLE.photo])
  expect(conversation?.pending_photos).toEqual([])
})

test('the last turn escalates the conversation with its service call', async () => {
  const conversationId = await startWithPhoto()
  for (const [i, turn] of SAMPLE.turns.entries()) {
    const photoIds = i === 0 ? [SAMPLE.photo.id] : []
    await streamAssistReply(conversationId, turn.customer_text, photoIds, () => {})
  }
  const conversation = server.state().conversation
  expect(conversation?.status).toBe('ESCALATED')
  expect(conversation?.service_call_id).toBe(SAMPLE.turns.at(-1)?.done.service_call?.id)
})

test('a first line sent without its photo answers 409 and fires the event', async () => {
  const conversationId = await startWithPhoto()
  const seen = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  const res = await post(`/api/assist/conversations/${conversationId}/messages`, {
    text: SAMPLE.turns[0].customer_text,
    photo_ids: [],
  })
  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  expect(res.status).toBe(409)
  expect(seen).toHaveBeenCalledOnce()
  expect(server.state().turnsSent).toBe(0)
})

test('a chat text other than the next turn answers 409 and fires the event', async () => {
  server.signIn('customer')
  const started = await post('/api/assist/conversations')
  const seen = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  const res = await post(`/api/assist/conversations/${started.body.id}/messages`, {
    text: 'something else',
    photo_ids: [],
  })
  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, seen)
  expect(res).toEqual({ status: 409, body: { detail: 'Not available in the demo' } })
  expect(seen).toHaveBeenCalledOnce()
  expect(server.state().turnsSent).toBe(0)
})

test('a cancelled reply does not record the turn', async () => {
  vi.useFakeTimers()
  const slow = createDemoServer(SAMPLE, clock, PACE)
  slow.reset(1)
  slow.signIn('customer')
  const created = await (await slow.fetch('/api/assist/conversations', { method: 'POST' })).json()
  const state = slow.state()
  if (state.conversation === null) throw new Error('the conversation was not started')
  state.conversation.pending_photos = [SAMPLE.photo]
  const turn = SAMPLE.turns[0]
  const res = await slow.fetch(`/api/assist/conversations/${created.id}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text: turn.customer_text, photo_ids: [SAMPLE.photo.id] }),
  })
  const reader = res.body!.getReader()
  const first = reader.read()
  await vi.advanceTimersByTimeAsync(PACE.typingMs)
  await first
  const rest = expect(reader.read()).rejects.toThrow('The demo was cancelled')
  clock.cancelAll()
  await rest
  expect(slow.state().turnsSent).toBe(0)
  expect(slow.state().conversation?.messages).toEqual([])
  expect(slow.state().conversation?.pending_photos).toEqual([SAMPLE.photo])
})

test('an event for a person who is not signed in is recorded and reaches no listener', () => {
  server.reset(4)
  server.signIn('backoffice')
  const { source } = openSource()
  const decided = vi.fn()
  source.addEventListener('technician_access.decided', decided)
  server.deliverDecision()
  expect(decided).not.toHaveBeenCalled()
  expect(server.emitted().at(-1)?.to).toBe('technician')
})

test('an event for the signed-in person reaches the listeners of an open source', () => {
  server.reset(4)
  server.signIn('technician')
  const source = new server.EventSource('/api/events')
  const decided = vi.fn()
  source.addEventListener('technician_access.decided', decided)
  server.deliverDecision()
  expect(decided).toHaveBeenCalledOnce()
})

test('an event for the signed-in person waits for a source that listens for its type', async () => {
  server.reset(4)
  server.signIn('technician')
  server.deliverDecision()
  const source = new server.EventSource('/api/events')
  const decided = vi.fn()
  source.addEventListener('technician_access.decided', decided)
  await Promise.resolve()
  expect(decided).toHaveBeenCalledOnce()
  const later = vi.fn()
  source.addEventListener('technician_access.decided', later)
  await Promise.resolve()
  expect(later).not.toHaveBeenCalled()
})

test('a held event is dropped when its addressee is no longer signed in', async () => {
  server.reset(4)
  server.signIn('technician')
  server.deliverDecision()
  server.signOut()
  server.signIn('backoffice')
  const source = new server.EventSource('/api/events')
  const decided = vi.fn()
  source.addEventListener('technician_access.decided', decided)
  await Promise.resolve()
  expect(decided).not.toHaveBeenCalled()
})

test('a sign-out discards the events held for the person who signed out', async () => {
  server.reset(4)
  server.signIn('technician')
  server.deliverDecision()
  server.signOut()
  server.signIn('technician')
  const source = new server.EventSource('/api/events')
  const decided = vi.fn()
  source.addEventListener('technician_access.decided', decided)
  await Promise.resolve()
  expect(decided).not.toHaveBeenCalled()
})

test('a closed source receives nothing and the source opens in a microtask', async () => {
  server.reset(4)
  server.signIn('technician')
  const source = new server.EventSource('/api/events')
  const opened = vi.fn()
  source.onopen = opened
  expect(opened).not.toHaveBeenCalled()
  await Promise.resolve()
  expect(opened).toHaveBeenCalledOnce()
  const decided = vi.fn()
  source.addEventListener('technician_access.decided', decided)
  source.close()
  server.deliverDecision()
  expect(decided).not.toHaveBeenCalled()
  expect(source.readyState).toBe(server.EventSource.CLOSED)
})

test('an event source for another URL throws', () => {
  expect(() => new server.EventSource('/api/other')).toThrow('the demo streams no /api/other')
})

test('the availability pool answers the fixture slots whatever the query', async () => {
  server.signIn('customer')
  expect((await json('/api/availability/pool?from=2026-12-07')).body).toEqual({
    slots: SAMPLE.slots,
  })
})

test('switchTo hands the session to a person without signing them in again', async () => {
  server.signIn('technician')
  server.switchTo('backoffice')
  expect((await json('/auth/me')).body.email).toBe(SAMPLE.people.backoffice.email)
  server.switchTo('technician')

  expect((await json('/auth/me')).body.email).toBe(SAMPLE.people.technician.email)
  expect(server.state().requests).toHaveLength(1)
  expect(server.emitted().filter((e) => e.type === 'technician_access.requested')).toHaveLength(1)
})

test('subscribers hear of the booking and of a reset', async () => {
  server.reset(5)
  server.signIn('customer')
  const heard = vi.fn()
  const unsubscribe = server.subscribe(heard)

  await post('/api/appointments')
  expect(heard).toHaveBeenCalledTimes(1)
  server.reset(1)
  expect(heard).toHaveBeenCalledTimes(2)
  unsubscribe()
  server.reset(6)

  expect(heard).toHaveBeenCalledTimes(2)
})
