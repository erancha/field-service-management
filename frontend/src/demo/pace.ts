import type { Rate } from './clock.ts'

/** The waits and typing speeds of the replay, in demo milliseconds. */
export interface Pace {
  quietMs: number
  typingMs: number
  typedChars: number
  cardMs: number
  resultMs: number
  readMsPerChar: number
  readMinMs: number
  uploadMsPerSecond: number
  clickMs: number
}

/**
 * The pace of the replay at 1×, slow enough for a first-time viewer to follow. A reply streams
 * at about 40 characters a second, as a chat does, then stays readMsPerChar per character (at
 * least readMinMs), so it is on screen for about 20 characters a second in all, a person's
 * reading speed; the customer types at the same 40 characters a second. cardMs is a Google
 * card's stay, long enough to read the consent's two lines; resultMs the stay of a screen the
 * viewer should take in (an act's result, and a hold step); and clickMs the time a control is
 * marked before it is clicked. An upload's phase lasts uploadMsPerSecond for each second the
 * recorded upload reports for it.
 */
export const PACE: Pace = {
  quietMs: 300,
  typingMs: 50,
  typedChars: 2,
  cardMs: 5000,
  resultMs: 4000,
  readMsPerChar: 25,
  readMinMs: 2500,
  uploadMsPerSecond: 1000,
  clickMs: 1000,
}

/** The speed the demo starts at. */
export const START_RATE: Rate = 1
