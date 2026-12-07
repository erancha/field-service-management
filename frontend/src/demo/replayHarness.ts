/**
 * Test helpers that replay the demo through the real app and check what the page showed on the
 * way: a zero pace, the page's milestones in run order, and a record of every failed request.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { expect } from 'vitest'
import { DemoApp } from './DemoApp.tsx'
import type { Fixture } from './fixture.ts'
import type { Pace } from './pace.ts'

export const ZERO_PACE: Pace = {
  quietMs: 0,
  typingMs: 0,
  typedChars: 1000,
  cardMs: 0,
  resultMs: 0,
  readMsPerChar: 0,
  readMinMs: 0,
  uploadMsPerSecond: 0,
  clickMs: 0,
}

/** The real time a whole run at zero pace stays well within. */
export const RUN_MS = 25_000

export const appRoot = (): HTMLElement => {
  const root = document.querySelector<HTMLElement>('.demo-app')
  if (root === null) throw new Error('The demo page is not rendered')
  return root
}

const shows = (text: string) => () => appRoot().textContent.includes(text)

/** The headline is in the "Upcoming appointments" list on that role's dashboard. */
const upcomingOn = (dashboard: string, headline: string) => () =>
  shows(dashboard)() &&
  [...appRoot().querySelectorAll('section.upcoming .upcoming__problem')].some(
    (problem) => problem.textContent === headline,
  )

export function runMilestones(fixture: Fixture): Array<[string, () => boolean]> {
  const { headline } = fixture.upcoming
  return [
    ['documents listed', shows(`Documents (${fixture.documents.length})`)],
    ['technician waiting', shows('Awaiting approval')],
    [
      'request queued',
      () =>
        appRoot().querySelector('.queue__email')?.textContent ===
        fixture.people.technician.email,
    ],
    ['request approved', shows('No pending requests.')],
    ['calendar connected', shows('Google Calendar connected')],
    ['customer sees the visit', upcomingOn('Customer Dashboard', headline)],
    [
      'both calendars show the visit',
      () => document.querySelectorAll('.demo-calendar__event').length === 2,
    ],
  ]
}

/** Records, in order, each milestone the page reaches after the one before it. */
export function watchMilestones(milestones: Array<[string, () => boolean]>) {
  const reached: string[] = []
  const check = () => {
    while (reached.length < milestones.length && milestones[reached.length][1]()) {
      reached.push(milestones[reached.length][0])
    }
  }
  const observer = new MutationObserver(check)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  return { reached, stop: () => observer.disconnect() }
}

/**
 * Wraps whatever fetch the page installs on window, recording each request that rejects rather
 * than answers; restore puts window.fetch back as it was.
 */
export function recordRejectedFetches() {
  const original = Object.getOwnPropertyDescriptor(window, 'fetch')
  if (original === undefined) throw new Error('window has no fetch of its own to wrap')
  const rejected: unknown[] = []
  let current = window.fetch
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    get: () => current,
    set(next: typeof window.fetch) {
      current = (input, init) =>
        next(input, init).catch((error: unknown) => {
          rejected.push(error)
          throw error
        })
    },
  })
  return { rejected, restore: () => Object.defineProperty(window, 'fetch', original) }
}

/** Plays the whole run and checks it reached every milestone, in order, without a failure. */
export async function playsToTheEnd(fixture: Fixture): Promise<void> {
  const fetches = recordRejectedFetches()
  try {
    const milestones = runMilestones(fixture)
    const watch = watchMilestones(milestones)
    render(createElement(DemoApp, { fixture, pace: ZERO_PACE, autoplay: true }))
    expect(appRoot()).toHaveClass('demo-held')

    await waitFor(() => expect(appRoot()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
    watch.stop()

    expect(screen.queryByRole('alert')).toBeNull()
    expect(watch.reached).toEqual(milestones.map(([name]) => name))
    expect(fetches.rejected).toEqual([])
  } finally {
    // The page puts back the fetch it replaced when it unmounts, so it unmounts first.
    cleanup()
    fetches.restore()
  }
}
