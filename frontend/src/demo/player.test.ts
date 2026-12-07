import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEMO_UNAVAILABLE_EVENT } from './server.ts'
import { CALENDAR_CONNECT_PATH, leaveFor, setLeaveHandler, SIGN_IN_PATH } from '../navigation.ts'
import type { ActScript } from './acts.ts'
import { createDemoClock } from './clock.ts'
import type { Pace } from './pace.ts'
import { createPlayer } from './player.ts'
import type { DemoServer } from './server.ts'

const PACE: Pace = {
  quietMs: 0,
  typingMs: 10,
  typedChars: 2,
  cardMs: 500,
  resultMs: 300,
  readMsPerChar: 10,
  readMinMs: 50,
  uploadMsPerSecond: 0,
  clickMs: 200,
}

const log: string[] = []

function addButton(name: string, onClick?: () => void) {
  const button = document.createElement('button')
  button.textContent = name
  button.addEventListener('click', () => {
    log.push(name)
    onClick?.()
  })
  document.body.append(button)
}

function setup(acts: ActScript[]) {
  const clock = createDemoClock()
  const server = {
    reset: vi.fn((act: number) => log.push(`reset ${act}`)),
    signIn: vi.fn((role: string) => log.push(`signIn ${role}`)),
    switchTo: vi.fn((role: string) => log.push(`switchTo ${role}`)),
    signOut: vi.fn(() => log.push('signOut')),
    connectCalendar: vi.fn(),
    state: () => ({ people: { technician: { email: 'tech@demo.example' } } }),
  } as unknown as DemoServer
  const showCard = vi.fn()
  const remount = vi.fn()
  const onError = vi.fn()
  const stage = {
    show: vi.fn((role: string) => log.push(`show ${role}`)),
    spotlightCalendars: vi.fn((on: boolean) => log.push(`calendars ${on}`)),
    reset: vi.fn(),
    appRoot: () => document.body,
  }
  const player = createPlayer({ server, clock, pace: PACE, acts, stage, showCard, remount, onError })
  player.attach()
  return { player, server, stage, showCard, remount, onError }
}

const click = (name: string) => ({ do: 'click', role: 'button', name }) as const

beforeEach(() => {
  vi.useFakeTimers()
  log.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  setLeaveHandler(null)
  document.body.replaceChildren()
})

test('steps run in order, each control marked for clickMs before its click', async () => {
  addButton('A')
  addButton('B')
  addButton('C')
  const { player } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [click('A'), click('B')] },
    { act: 2, title: 'two', scene: 'access', steps: [click('C')] },
  ])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(199)
  expect(log).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  expect(log).toEqual(['A'])
  await vi.advanceTimersByTimeAsync(200)
  expect(log).toEqual(['A', 'B'])
  await vi.advanceTimersByTimeAsync(200)
  await played

  expect(log).toEqual(['A', 'B', 'C'])
  expect(player.current()).toBe(2)
})

test('a switch step hands the session over, then the screen', async () => {
  const { player } = setup([
    {
      act: 1,
      title: 'one',
      scene: 'access',
      steps: [
        { do: 'switch', role: 'technician', signedIn: false },
        { do: 'switch', role: 'backoffice', signedIn: true },
      ],
    },
  ])

  await player.play()

  expect(log).toEqual(['signOut', 'show technician', 'switchTo backoffice', 'show backoffice'])
})

test('a calendars step spotlights the calendars for cardMs', async () => {
  const { player } = setup([
    { act: 1, title: 'one', scene: 'booking', steps: [{ do: 'calendars' }] },
  ])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(499)
  expect(log).toEqual(['calendars true'])
  await vi.advanceTimersByTimeAsync(1)
  await played

  expect(log).toEqual(['calendars true', 'calendars false'])
})

test('a jump forgets the stills before the run restarts', async () => {
  const { player, stage } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [] },
    { act: 2, title: 'two', scene: 'access', steps: [] },
  ])

  player.jump(2)
  await vi.advanceTimersByTimeAsync(100)

  expect(stage.reset).toHaveBeenCalledTimes(1)
})

test('a read step waits readMsPerChar a character, and at least readMinMs', async () => {
  addButton('A')
  const { player } = setup([
    {
      act: 1,
      title: 'one',
      scene: 'access',
      steps: [{ do: 'read', chars: 3 }, { do: 'read', chars: 20 }, click('A')],
    },
  ])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(50 + 200 + 199)
  expect(log).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  await played

  expect(log).toEqual(['A'])
})

test('jump(3) resets the server to act 3, remounts and plays from there', async () => {
  addButton('A')
  addButton('C')
  const { player, server, remount } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [click('A')] },
    { act: 2, title: 'two', scene: 'access', steps: [] },
    { act: 3, title: 'three', scene: 'access', steps: [click('C')] },
  ])

  player.jump(3)
  await vi.advanceTimersByTimeAsync(1000)

  expect(server.reset).toHaveBeenCalledWith(3)
  expect(remount).toHaveBeenCalledTimes(1)
  expect(log).toEqual(['reset 3', 'C'])
  expect(player.current()).toBe(3)
})

test('a cancelled run performs no further step, and settles quietly', async () => {
  addButton('A')
  addButton('B')
  addButton('C')
  const { player } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [click('A'), click('B')] },
    { act: 2, title: 'two', scene: 'access', steps: [click('C')] },
  ])

  const first = player.play()
  await vi.advanceTimersByTimeAsync(200)
  expect(log).toEqual(['A'])
  player.jump(2)
  await vi.advanceTimersByTimeAsync(2000)

  await expect(first).resolves.toBeUndefined()
  expect(log).toEqual(['A', 'reset 2', 'C'])
})

test('play on a player that is playing jumps', async () => {
  addButton('A')
  const { player, server } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [click('A')] },
    { act: 2, title: 'two', scene: 'access', steps: [click('A')] },
  ])

  void player.play()
  await vi.advanceTimersByTimeAsync(100)
  const again = player.play(2)
  await vi.advanceTimersByTimeAsync(1000)
  await again

  expect(server.reset).toHaveBeenCalledWith(2)
})

test('a signIn step shows the chooser card for cardMs, then signs in and remounts', async () => {
  addButton('Sign in with Google', () => leaveFor(SIGN_IN_PATH))
  const { player, server, showCard, remount } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [{ do: 'signIn', role: 'technician' }] },
  ])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(200)
  expect(showCard).toHaveBeenLastCalledWith({
    kind: 'chooser',
    role: 'technician',
    email: 'tech@demo.example',
  })
  await vi.advanceTimersByTimeAsync(499)
  expect(server.signIn).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await played

  expect(server.signIn).toHaveBeenCalledWith('technician')
  expect(showCard).toHaveBeenLastCalledWith(null)
  expect(remount).toHaveBeenCalledTimes(1)
})

test('the calendar link shows the consent card, then connects and remounts', async () => {
  const link = document.createElement('a')
  link.href = '#'
  link.textContent = 'Connect Google Calendar'
  link.addEventListener('click', (e) => {
    e.preventDefault()
    leaveFor(CALENDAR_CONNECT_PATH)
  })
  document.body.append(link)
  const { player, server, showCard, remount } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [{ do: 'click', role: 'link', name: 'Connect Google Calendar' }] },
  ])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(200)
  expect(showCard).toHaveBeenLastCalledWith({ kind: 'consent' })
  await vi.advanceTimersByTimeAsync(500)
  await played

  expect(server.connectCalendar).toHaveBeenCalledTimes(1)
  expect(remount).toHaveBeenCalledTimes(1)
})

test('any other path throws', () => {
  setup([{ act: 1, title: 'one', scene: 'access', steps: [] }])

  expect(() => leaveFor('/elsewhere')).toThrow('/elsewhere')
})

test('a failed step after a jump reaches onError once and rejects nothing', async () => {
  const { player, onError } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [] },
    { act: 2, title: 'two', scene: 'access', steps: [click('Missing')] },
  ])

  player.jump(2)
  await vi.advanceTimersByTimeAsync(10_000)

  expect(onError).toHaveBeenCalledTimes(1)
  expect(onError.mock.calls[0][0].message).toContain('"Missing"')
  expect(player.playing()).toBe(false)
})

test('a failed card-and-return reaches onError once and play still resolves', async () => {
  addButton('Sign in with Google', () => leaveFor(SIGN_IN_PATH))
  const { player, server, onError } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [{ do: 'signIn', role: 'technician' }] },
  ])
  vi.mocked(server.signIn).mockImplementation(() => {
    throw new Error('Google refused')
  })

  const played = player.play()
  await vi.advanceTimersByTimeAsync(1000)

  await expect(played).resolves.toBeUndefined()
  expect(onError).toHaveBeenCalledTimes(1)
  expect(onError.mock.calls[0][0].message).toBe('Google refused')
})

test('a cancelled run never reaches onError', async () => {
  addButton('A')
  const { player, onError } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [click('A'), click('A')] },
    { act: 2, title: 'two', scene: 'access', steps: [] },
  ])

  void player.play()
  await vi.advanceTimersByTimeAsync(100)
  player.jump(2)
  await vi.advanceTimersByTimeAsync(1000)

  expect(onError).not.toHaveBeenCalled()
})

test('play on a finished player replays from act 1', async () => {
  addButton('A')
  const { player, server } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [click('A')] },
    { act: 2, title: 'two', scene: 'access', steps: [click('A')] },
  ])

  const first = player.play()
  await vi.advanceTimersByTimeAsync(1000)
  await first
  log.length = 0
  const second = player.play()
  await vi.advanceTimersByTimeAsync(1000)
  await second

  expect(server.reset).toHaveBeenCalledWith(1)
  expect(log).toEqual(['reset 1', 'A', 'A'])
})

test('playing tells subscribers when a run starts and ends', async () => {
  addButton('A')
  const { player } = setup([{ act: 1, title: 'one', scene: 'access', steps: [click('A')] }])
  const seen: boolean[] = []
  player.subscribe(() => seen.push(player.playing()))

  const played = player.play()
  await vi.advanceTimersByTimeAsync(1000)
  await played

  expect(seen.at(0)).toBe(true)
  expect(seen.at(-1)).toBe(false)
})

test('stop cancels the run and lets go of the leave handler', async () => {
  addButton('A')
  addButton('B')
  const { player } = setup([{ act: 1, title: 'one', scene: 'access', steps: [click('A'), click('B')] }])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(200)
  player.stop()
  await vi.advanceTimersByTimeAsync(1000)
  await played

  expect(log).toEqual(['A'])
  expect(player.playing()).toBe(false)
  const assign = vi.fn()
  vi.stubGlobal('location', { assign })
  leaveFor('/elsewhere')
  vi.unstubAllGlobals()
  expect(assign).toHaveBeenCalledWith('/elsewhere')
})

test('leaving for Google with no run playing is announced as unavailable', () => {
  setup([{ act: 1, title: 'one', scene: 'access', steps: [] }])
  const unavailable = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, unavailable)

  leaveFor(SIGN_IN_PATH)

  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, unavailable)
  expect(unavailable).toHaveBeenCalledTimes(1)
})

test('a player that stopped takes the leave handler again when it plays', async () => {
  addButton('Sign in with Google', () => leaveFor(SIGN_IN_PATH))
  const { player, showCard } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [{ do: 'signIn', role: 'technician' }] },
  ])
  player.stop()

  const played = player.play()
  await vi.advanceTimersByTimeAsync(200)
  expect(showCard).toHaveBeenLastCalledWith({
    kind: 'chooser',
    role: 'technician',
    email: 'tech@demo.example',
  })
  await vi.advanceTimersByTimeAsync(500)
  await played
})

test('a player that stopped takes the leave handler again when attached', () => {
  const { player } = setup([{ act: 1, title: 'one', scene: 'access', steps: [] }])
  player.stop()
  player.attach()
  const unavailable = vi.fn()
  window.addEventListener(DEMO_UNAVAILABLE_EVENT, unavailable)

  leaveFor(SIGN_IN_PATH)

  window.removeEventListener(DEMO_UNAVAILABLE_EVENT, unavailable)
  expect(unavailable).toHaveBeenCalledTimes(1)
})

test('a hold step waits resultMs', async () => {
  addButton('A')
  const { player } = setup([{ act: 1, title: 'one', scene: 'access', steps: [{ do: 'hold' }, click('A')] }])

  const played = player.play()
  await vi.advanceTimersByTimeAsync(300 + 199)
  expect(log).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  await played

  expect(log).toEqual(['A'])
})

test('a scrollToEnd step scrolls the screen in use to its end', async () => {
  const { player } = setup([
    { act: 1, title: 'one', scene: 'access', steps: [{ do: 'scrollToEnd' }] },
  ])
  Object.defineProperty(document.body, 'scrollHeight', { value: 900, configurable: true })

  await player.play()

  expect(document.body.scrollTop).toBe(900)
})
