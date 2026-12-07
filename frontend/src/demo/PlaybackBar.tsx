/**
 * The demo's playback bar, as on the other demo pages: play, pause and resume in one button, the
 * speed (1× or 2×), arrows that jump to the previous and the next act, and the time played of
 * the run's length, over a progress line. Once the run has ended, the button replays it from the
 * start.
 *
 * The time counts from each act's expected start (timeline.ts), so a jump shows where in the run
 * the act stands, and an act that runs past its expected length holds at its end.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { DemoClock, Rate } from './clock.ts'
import type { Player } from './player.ts'
import type { Act } from './state.ts'

const RATES: Rate[] = [1, 2]

/** How often the time and the progress line move while the run plays. */
const TICK_MS = 250

const minutes = (ms: number) => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function PlaybackBar({
  clock,
  player,
  lengths,
}: {
  clock: DemoClock
  player: Player
  /** Each act's expected length in ms of demo time, act 1 first. */
  lengths: number[]
}) {
  const paused = useSyncExternalStore(clock.subscribe, clock.paused)
  const rate = useSyncExternalStore(clock.subscribe, clock.rate)
  const current = useSyncExternalStore(player.subscribe, player.current)
  const playing = useSyncExternalStore(player.subscribe, player.playing)
  const finished = useSyncExternalStore(player.subscribe, player.finished)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!playing || paused) return
    const timer = setInterval(() => tick((n) => n + 1), TICK_MS)
    return () => clearInterval(timer)
  }, [playing, paused])

  const total = lengths.reduce((sum, length) => sum + length, 0)
  const before = lengths.slice(0, current - 1).reduce((sum, length) => sum + length, 0)
  const played = finished ? total : before + Math.min(player.actElapsed(), lengths[current - 1])
  const last = current === lengths.length

  const [label, act] = playing
    ? paused
      ? ['Resume', () => clock.resume()]
      : ['Pause', () => clock.pause()]
    : finished
      ? ['Replay', () => player.jump(1)]
      : ['Play', () => player.jump(current)]
  return (
    <div className="demo-controls">
      <nav className="demo-bar" aria-label="Playback">
        <button type="button" className="btn btn-primary demo-bar__play" onClick={act}>
          {label}
        </button>
        <span role="group" aria-label="Speed" className="demo-bar__speed">
          {RATES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={rate === option}
              onClick={() => clock.setRate(option)}
            >
              {option}×
            </button>
          ))}
        </span>
        <button
          type="button"
          className="btn btn-secondary demo-bar__step"
          aria-label="Previous act"
          title="Previous act"
          disabled={current === 1}
          onClick={() => player.jump((current - 1) as Act)}
        >
          ‹
        </button>
        <button
          type="button"
          className="btn btn-secondary demo-bar__step"
          aria-label="Next act"
          title="Next act"
          disabled={last}
          onClick={() => player.jump((current + 1) as Act)}
        >
          ›
        </button>
        <span className="demo-bar__time">
          {minutes(played)} / {minutes(total)}
        </span>
      </nav>
      <div
        className="demo-progress"
        role="progressbar"
        aria-label="Run played"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((played / total) * 100)}
      >
        <div style={{ width: `${(played / total) * 100}%` }} />
      </div>
    </div>
  )
}
