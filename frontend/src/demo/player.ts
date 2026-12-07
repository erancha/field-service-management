/**
 * Performs the acts' steps on the real page, one at a time, paced by the demo clock.
 *
 * Building blocks: createPlayer, which owns the leave handler while attached (a sign-in or
 * calendar connection shows a Google card, then asks the stand-in server to do what Google's
 * return would), the play, jump, attach and stop controls, and the current-act and playing
 * state. The Stage it is given hands the screen from person to person and holds the running
 * app, the one place the player looks for controls. A step's failure ends its run and goes to
 * onError once; no run's promise ever rejects.
 */
import { CALENDAR_CONNECT_PATH, setLeaveHandler, SIGN_IN_PATH } from '../navigation.ts'
import { chooseFile, clickByRole, seeText, typeInto } from './dom.ts'
import { DemoCancelled, type DemoClock } from './clock.ts'
import type { ActScript, GoogleCardProps, Step } from './acts.ts'
import type { Pace } from './pace.ts'
import type { RoleKey } from './fixture.ts'
import { announceUnavailable, type DemoServer } from './server.ts'
import type { Act } from './state.ts'

export interface Player {
  /**
   * Resolves when the last act ends, the run is cancelled or a step fails; never rejects. Plays
   * from act 1 again on a player whose run has reached the end.
   */
  play(from?: Act): Promise<void>
  /** Cancels the run, resets the server to the act, remounts the app and plays from the act. */
  jump(act: Act): void
  /** Takes the app's leave handler, so a click that would leave the page shows Google's card. */
  attach(): void
  /** Cancels the run and gives the leave handler back to the app. */
  stop(): void
  current(): Act
  /** The demo time the current act has played for. */
  actElapsed(): number
  playing(): boolean
  /** Whether the run played to the end of the last act. */
  finished(): boolean
  /** Tells the listener of every change to the current act or to playing. */
  subscribe(listener: () => void): () => void
}

/** The page's devices, as the player hands the screen from one person to the next. */
export interface Stage {
  /** Leaves a still of the screen in use on its device, and runs the app on the person's. */
  show(role: RoleKey): void
  /** Sets the calendars forward, as the person whose screen it is would look at them. */
  spotlightCalendars(on: boolean): void
  /** Forgets every still, before a run restarts at an act. */
  reset(): void
  /** The element the running app renders in; the player looks for controls only there. */
  appRoot(): HTMLElement
}

interface PlayerDeps {
  server: DemoServer
  clock: DemoClock
  pace: Pace
  acts: ActScript[]
  stage: Stage
  showCard(card: GoogleCardProps | null): void
  remount(): void
  /** Receives each step failure that ends a run; a cancelled run is no failure. */
  onError(error: Error): void
}

export function createPlayer(deps: PlayerDeps): Player {
  const { server, clock, pace, acts, stage, showCard, remount, onError } = deps
  let current: Act = acts[0].act
  // The clock's elapsed time when the current act began.
  let actStart = 0
  let generation = 0
  let playing = false
  let finished = false
  let pendingSignIn: RoleKey | null = null
  // The card-then-return task a click started through the leave handler, or null.
  let leaving: Promise<void> | null = null
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  async function showCardThen(card: GoogleCardProps, returnFromGoogle: () => void) {
    showCard(card)
    await clock.wait(pace.cardMs)
    returnFromGoogle()
    showCard(null)
    remount()
  }

  function leave(path: string): void {
    if (path !== SIGN_IN_PATH && path !== CALENDAR_CONNECT_PATH) {
      throw new Error(`The demo has no screen for leaving to ${path}`)
    }
    // With no run playing, the visitor clicked it; only the recorded run can go to Google.
    if (!playing) {
      announceUnavailable()
      return
    }
    let task: Promise<void>
    if (path === SIGN_IN_PATH) {
      const role = pendingSignIn
      if (role === null) throw new Error('The page asked to sign in outside a signIn step')
      pendingSignIn = null
      const email = server.state().people[role].email
      task = showCardThen({ kind: 'chooser', role, email }, () => server.signIn(role))
    } else {
      task = showCardThen({ kind: 'consent' }, () => server.connectCalendar())
    }
    // The click step that caused the leave awaits the task, and its run reports a failure.
    leaving = task
  }
  async function click(role: 'button' | 'link' | 'checkbox', name: string) {
    leaving = null
    await clickByRole(clock, stage.appRoot, role, name, pace.clickMs)
    if (leaving !== null) await leaving
  }

  async function perform(step: Step): Promise<void> {
    switch (step.do) {
      case 'switch':
        if (step.signedIn) server.switchTo(step.role)
        else server.signOut()
        stage.show(step.role)
        return
      case 'signIn':
        pendingSignIn = step.role
        await click('button', 'Sign in with Google')
        if (pendingSignIn !== null) throw new Error('Clicking "Sign in with Google" left no page')
        return
      case 'click':
        return click(step.role, step.name)
      case 'type':
        return typeInto(clock, stage.appRoot, pace, step.label, step.text)
      case 'file':
        return chooseFile(
          clock,
          stage.appRoot,
          step.label,
          new File(['demo'], step.filename, { type: step.mediaType }),
        )
      case 'see':
        return seeText(clock, stage.appRoot, step.text)
      case 'read':
        return clock.wait(Math.max(pace.readMinMs, step.chars * pace.readMsPerChar))
      case 'hold':
        return clock.wait(pace.resultMs)
      case 'scrollToEnd': {
        // demo.css scrolls a device's screen smoothly, so the viewer sees the page move.
        const screen = stage.appRoot()
        screen.scrollTop = screen.scrollHeight
        return
      }
      case 'calendars':
        stage.spotlightCalendars(true)
        try {
          await clock.wait(pace.cardMs)
        } finally {
          stage.spotlightCalendars(false)
        }
        return
      case 'server':
        server[step.call]()
    }
  }

  async function run(from: Act, mine: number): Promise<void> {
    let reachedEnd = false
    try {
      for (const script of acts.filter((candidate) => candidate.act >= from)) {
        current = script.act
        actStart = clock.elapsed()
        notify()
        for (const step of script.steps) {
          if (mine !== generation) throw new DemoCancelled()
          await perform(step)
        }
      }
      reachedEnd = true
    } catch (error) {
      if (!(error instanceof DemoCancelled)) {
        onError(error instanceof Error ? error : new Error(String(error)))
      }
    } finally {
      if (mine === generation) {
        playing = false
        finished = reachedEnd
        notify()
      }
    }
  }

  function start(from: Act): Promise<void> {
    setLeaveHandler(leave)
    generation += 1
    playing = true
    finished = false
    pendingSignIn = null
    leaving = null
    return run(from, generation)
  }

  function restartAt(act: Act): Promise<void> {
    clock.cancelAll()
    showCard(null)
    server.reset(act)
    stage.reset()
    remount()
    return start(act)
  }

  return {
    play(from = finished ? 1 : current) {
      return playing || finished ? restartAt(from) : start(from)
    },
    jump(act) {
      void restartAt(act)
    },
    attach() {
      setLeaveHandler(leave)
    },
    stop() {
      generation += 1
      playing = false
      clock.cancelAll()
      showCard(null)
      setLeaveHandler(null)
      notify()
    },
    current: () => current,
    actElapsed: () => clock.elapsed() - actStart,
    playing: () => playing,
    finished: () => finished,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
