import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { createDemoClock } from './clock.ts'
import { PlaybackBar } from './PlaybackBar.tsx'
import type { Player } from './player.ts'
import type { Act } from './state.ts'

// Six acts of 10, 20, 30, 40, 50 and 60 seconds: 3:30 in all.
const LENGTHS = [10_000, 20_000, 30_000, 40_000, 50_000, 60_000]

function fakePlayer(start: {
  current: Act
  playing: boolean
  finished?: boolean
  actElapsed?: number
}) {
  const listeners = new Set<() => void>()
  const state = { finished: false, actElapsed: 0, ...start }
  const player: Player = {
    play: vi.fn(async () => {}),
    jump: vi.fn(),
    attach: vi.fn(),
    stop: vi.fn(),
    current: () => state.current,
    actElapsed: () => state.actElapsed,
    playing: () => state.playing,
    finished: () => state.finished,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  const change = (next: Partial<typeof state>) => {
    Object.assign(state, next)
    act(() => {
      for (const listener of listeners) listener()
    })
  }
  return { player, change }
}

const time = () => screen.getByText(/ \/ /)

test('one button pauses and resumes the clock', () => {
  const clock = createDemoClock()
  const { player } = fakePlayer({ current: 1, playing: true })
  render(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)

  fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
  expect(clock.paused()).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
  expect(clock.paused()).toBe(false)
  expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
})

test('the speed group presses the rate the clock plays at', () => {
  const clock = createDemoClock()
  const { player } = fakePlayer({ current: 1, playing: true })
  render(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)
  const speed = within(screen.getByRole('group', { name: 'Speed' }))

  expect(speed.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(speed.getByRole('button', { name: '2×' }))

  expect(clock.rate()).toBe(2)
  expect(speed.getByRole('button', { name: '2×' })).toHaveAttribute('aria-pressed', 'true')
  expect(speed.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'false')
})

test('the arrows jump to the previous and next act, each disabled at its end of the run', () => {
  const clock = createDemoClock()
  const { player, change } = fakePlayer({ current: 2, playing: true })
  render(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)
  const previous = () => screen.getByRole('button', { name: 'Previous act' })
  const next = () => screen.getByRole('button', { name: 'Next act' })

  fireEvent.click(next())
  expect(player.jump).toHaveBeenCalledWith(3)
  fireEvent.click(previous())
  expect(player.jump).toHaveBeenCalledWith(1)
  expect(next()).toHaveAttribute('title', 'Next act')

  change({ current: 1 })
  expect(previous()).toBeDisabled()
  change({ current: 6 })
  expect(next()).toBeDisabled()
})

test('the time counts from the act’s start in the run, and holds at the act’s end', () => {
  const clock = createDemoClock()
  const { change, player } = fakePlayer({ current: 3, playing: true, actElapsed: 5_000 })
  const { rerender } = render(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)

  expect(time()).toHaveTextContent('0:35 / 3:30')
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '17')

  // The bar reads the act's time on its own tick; a render stands in for one.
  change({ actElapsed: 45_000 })
  rerender(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)
  expect(time()).toHaveTextContent('1:00 / 3:30')
})

test('once the run ends, the time is full and the button replays from act 1', () => {
  const clock = createDemoClock()
  const { player, change } = fakePlayer({ current: 6, playing: true })
  render(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)

  change({ playing: false, finished: true })
  expect(time()).toHaveTextContent('3:30 / 3:30')
  fireEvent.click(screen.getByRole('button', { name: 'Replay' }))

  expect(player.jump).toHaveBeenCalledWith(1)
})

test('a run that has not played, or stopped, plays from its act', () => {
  const clock = createDemoClock()
  const { player } = fakePlayer({ current: 4, playing: false })
  render(<PlaybackBar clock={clock} player={player} lengths={LENGTHS} />)

  fireEvent.click(screen.getByRole('button', { name: 'Play' }))

  expect(player.jump).toHaveBeenCalledWith(4)
})
