import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { DemoApp } from './DemoApp.tsx'
import { assertFixture } from './fixture.ts'
import recorded from './fixture.json'
import { appRoot, playsToTheEnd, RUN_MS, ZERO_PACE } from './replayHarness.ts'
import { SAMPLE } from './sampleFixture.ts'

test('plays all six acts to the end', async () => {
  await playsToTheEnd(SAMPLE)
})

test('the recorded run replays to the end', async () => {
  await playsToTheEnd(assertFixture(recorded))
})

test('holds the app and leaves the bar live', async () => {
  render(<DemoApp fixture={SAMPLE} pace={ZERO_PACE} autoplay />)
  expect(appRoot()).toHaveClass('demo-held')

  fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(screen.getByRole('button', { name: 'Resume' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument()
  expect(screen.queryByText("Google's screen")).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }))

  await waitFor(() => expect(appRoot()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  expect(screen.getByRole('button', { name: 'Replay' })).toBeEnabled()
  expect(screen.getByText(/ \/ /).textContent).toMatch(/^(\d+:\d\d) \/ \1$/)
})

test('keys pressed while the run plays reach neither the app nor the run', async () => {
  render(<DemoApp fixture={SAMPLE} pace={ZERO_PACE} autoplay />)
  // Stands in for any control inside the app that a visitor could focus.
  const control = document.createElement('button')
  appRoot().append(control)
  const reached = vi.fn()
  appRoot().addEventListener('keydown', reached)
  appRoot().addEventListener('keyup', reached)

  const sent = [
    fireEvent.keyDown(appRoot(), { key: 'Enter' }),
    fireEvent.keyUp(appRoot(), { key: 'Enter' }),
    fireEvent.keyDown(control, { key: ' ' }),
  ]

  expect(sent).toEqual([false, false, false])
  expect(reached).not.toHaveBeenCalled()
  await waitFor(() => expect(appRoot()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  expect(screen.queryByRole('alert')).toBeNull()
  // The app has moved to another person's device since, so it listens on its element of now.
  const reachedAfter = vi.fn()
  appRoot().addEventListener('keydown', reachedAfter)
  fireEvent.keyDown(appRoot(), { key: 'Enter' })
  expect(reachedAfter).toHaveBeenCalledTimes(1)
})

test('Tab and Shift+Tab move focus out of the held app; every other key is refused', () => {
  render(<DemoApp fixture={SAMPLE} pace={ZERO_PACE} autoplay />)
  const control = document.createElement('button')
  appRoot().append(control)

  expect(fireEvent.keyDown(control, { key: 'Tab' })).toBe(true)
  expect(fireEvent.keyDown(control, { key: 'Tab', shiftKey: true })).toBe(true)
  expect(fireEvent.keyDown(control, { key: 'Escape' })).toBe(false)
})

test('the playback bar takes keys while the run plays', () => {
  render(<DemoApp fixture={SAMPLE} pace={ZERO_PACE} autoplay />)

  const delivered = fireEvent.keyDown(screen.getByRole('button', { name: 'Pause' }), {
    key: 'Enter',
  })

  expect(delivered).toBe(true)
})

test('jumping mid-chat', async () => {
  // The reply streams for over a second, so the jump lands while it is still typing.
  render(
    <DemoApp fixture={SAMPLE} pace={{ ...ZERO_PACE, typingMs: 50, typedChars: 2 }} autoplay />,
  )
  await waitFor(() => expect(appRoot().querySelector('li[aria-live="polite"]')).not.toBeNull(), {
    timeout: RUN_MS,
  })

  // Chat turns seen while act 6 plays, after the jump has replaced the page.
  let chatTurns = 0
  let jumped = false
  const observer = new MutationObserver(() => {
    if (!jumped) return
    chatTurns += appRoot().querySelectorAll('.chat__turn').length
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  jumped = true
  fireEvent.click(screen.getByRole('button', { name: 'Next act' }))

  await waitFor(() => expect(appRoot()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  observer.disconnect()

  expect(chatTurns).toBe(0)
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a source link shows the notice', () => {
  render(<DemoApp fixture={SAMPLE} pace={ZERO_PACE} autoplay={false} />)
  // Stands in for the link the chat renders under a reply to a document's page.
  const link = document.createElement('a')
  link.href = '/api/kb/documents/doc-0002/content#page=12'
  link.textContent = 'ac-service-manual.pdf, page 12'
  appRoot().append(link)

  const opened = fireEvent.click(link)

  expect(opened).toBe(false)
  expect(screen.getByRole('status')).toHaveTextContent('Not available in the demo.')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByText('Not available in the demo.')).toBeNull()
})

test('a failed step shows the alert and releases the app', async () => {
  render(<DemoApp fixture={{ ...SAMPLE, slots: [] }} pace={ZERO_PACE} autoplay={false} />)
  fireEvent.click(screen.getByRole('button', { name: '2×' }))
  for (let act = 1; act < 5; act += 1) fireEvent.click(screen.getByRole('button', { name: 'Next act' }))
  expect(appRoot()).toHaveClass('demo-held')

  const alert = await screen.findByRole('alert', {}, { timeout: RUN_MS })

  expect(alert).toHaveTextContent('The demo stopped:')
  expect(alert).toHaveTextContent('"Book Selected Slot"')
  expect(appRoot()).not.toHaveClass('demo-held')
})

test('a typed turn waits for the reply before it to finish', async () => {
  const [first, second] = SAMPLE.turns
  const fixture = {
    ...SAMPLE,
    turns: [
      { ...first, done: { ...first.done, question: null } },
      { ...second, customer_text: 'It still blows warm air' },
    ],
  }
  render(
    <DemoApp fixture={fixture} pace={{ ...ZERO_PACE, typingMs: 20, typedChars: 3 }} autoplay />,
  )

  // Text in the composer while a reply is still streaming above it.
  const typedDuringReply: string[] = []
  const observer = new MutationObserver(() => {
    const draft = document.querySelector<HTMLTextAreaElement>('#chat-draft')
    const streaming = appRoot().querySelector('li[aria-live="polite"]') !== null
    if (streaming && draft !== null && draft.value !== '') typedDuringReply.push(draft.value)
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })

  await waitFor(() => expect(appRoot()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  observer.disconnect()

  expect(screen.queryByRole('alert')).toBeNull()
  expect(typedDuringReply).toEqual([])
})

test('the photo is attached in act 5 and shown in the chat once the first line is sent', async () => {
  const strip = new Set<HTMLImageElement>()
  const turn = new Set<HTMLImageElement>()
  const observer = new MutationObserver(() => {
    const alt = `img[alt="${SAMPLE.photo.filename}"]`
    appRoot()
      .querySelectorAll<HTMLImageElement>(`.chat__photo-strip ${alt}`)
      .forEach((image) => strip.add(image))
    appRoot()
      .querySelectorAll<HTMLImageElement>(`.chat__turn-photos ${alt}`)
      .forEach((image) => turn.add(image))
  })
  render(<DemoApp fixture={SAMPLE} pace={ZERO_PACE} autoplay />)
  observer.observe(document.body, { subtree: true, childList: true })

  await waitFor(() => expect(appRoot()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  observer.disconnect()

  expect(screen.queryByRole('alert')).toBeNull()
  expect(strip.size).toBeGreaterThan(0)
  expect(turn.size).toBeGreaterThan(0)
  // The images show the bundled file, not a server address.
  for (const image of [...strip, ...turn]) {
    expect(image.getAttribute('src')).toMatch(/fixture-photo\.jpg$/)
  }
})
