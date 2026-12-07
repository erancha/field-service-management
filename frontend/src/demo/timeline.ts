/**
 * The run's expected length, act by act, in demo time, for the playback bar's time and progress.
 *
 * The length of a step is what the player waits for at the given pace: a click's ring, typed
 * characters, a read, a hold, a Google card, and the stand-in server's own waits the step sets
 * off (a streamed reply after Send, the phases of the knowledge-base upload). The app's renders
 * take no demo time worth counting, so the sum is close to the time the act plays in; the bar
 * restarts its count at each act's expected start, so the difference never accumulates.
 */
import type { ActScript, Step } from './acts.ts'
import type { Fixture } from './fixture.ts'
import type { Pace } from './pace.ts'

const typingTime = (chars: number, pace: Pace) => Math.ceil(chars / pace.typedChars) * pace.typingMs

function stepMs(step: Step, fixture: Fixture, pace: Pace, replies: string[]): number {
  switch (step.do) {
    case 'switch':
    case 'scrollToEnd':
    case 'see':
    case 'server':
      return 0
    case 'signIn':
      return pace.clickMs + pace.cardMs
    case 'click': {
      // A link the run clicks leaves for Google's consent card; Send streams the next reply.
      const card = step.role === 'link' ? pace.cardMs : 0
      if (step.name !== 'Send' && step.name !== 'Yes' && step.name !== 'No') {
        return pace.clickMs + card
      }
      const reply = replies.shift()
      if (reply === undefined) throw new Error(`The run sends more turns than the fixture holds`)
      return pace.clickMs + pace.quietMs + typingTime(reply.length, pace)
    }
    case 'type':
      return typingTime(step.text.length, pace)
    case 'file': {
      if (step.label !== 'Upload document') return pace.quietMs
      const { extract, index } = fixture.upload.phase_seconds
      return (extract + index) * pace.uploadMsPerSecond + pace.quietMs
    }
    case 'read':
      return Math.max(pace.readMinMs, step.chars * pace.readMsPerChar)
    case 'hold':
      return pace.resultMs
    case 'calendars':
      return pace.cardMs
  }
}

/** Each act's expected length in ms of demo time, in the order of the acts. */
export function actLengths(acts: ActScript[], fixture: Fixture, pace: Pace): number[] {
  const replies = fixture.turns.map((turn) => turn.reply)
  return acts.map((script) =>
    script.steps.reduce((sum, step) => sum + stepMs(step, fixture, pace, replies), 0),
  )
}
