/**
 * Finds the real page's controls and acts on them the way a person would, waiting on the demo
 * clock for a control to appear.
 *
 * Building blocks: clickByRole, typeInto, chooseFile and seeText, each of which polls the page
 * every 50 ms of demo time and rejects, naming what it looked for, after 10 s of it, which is
 * longer than any step of the run takes. Each scrolls what it finds into the device's view.
 */
import { queryAllByLabelText, queryAllByRole, queryAllByText } from '@testing-library/dom'
import type { ByRoleMatcher } from '@testing-library/dom'
import type { DemoClock } from './clock.ts'
import type { Pace } from './pace.ts'

const POLL_MS = 50
const GIVE_UP_MS = 10_000

/** The element a lookup searches, read again on every poll, since the app may move. */
type Root = () => HTMLElement

async function found<T>(clock: DemoClock, what: string, look: () => T | undefined): Promise<T> {
  for (let waited = 0; ; waited += POLL_MS) {
    const hit = look()
    if (hit !== undefined) return hit
    if (waited >= GIVE_UP_MS) {
      throw new Error(`The page has shown no ${what} within ${GIVE_UP_MS} ms of demo time`)
    }
    await clock.wait(POLL_MS)
  }
}

function setValue(box: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = box instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement
  const setter = Object.getOwnPropertyDescriptor(prototype.prototype, 'value')?.set
  if (setter === undefined) throw new Error('The browser exposes no value setter')
  setter.call(box, value)
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * Scrolls the element into the device's view, as a person scrolls to what they act on, so the
 * viewer sees every step: a device's screen is shorter than the page it shows.
 */
function bringIntoView(element: Element): void {
  element.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

/** The attribute that rings a control in demo.css while it waits to be clicked. */
export const POINTED_ATTRIBUTE = 'data-demo-pointed'

/**
 * Rings the enabled control of that role and name for markMs, so the viewer sees what is about
 * to be clicked, then clicks it. The control is looked up again only when the app has replaced
 * or disabled it while it was ringed, since a lookup by role reads the whole page.
 */
export async function clickByRole(
  clock: DemoClock,
  root: Root,
  role: ByRoleMatcher,
  name: string,
  markMs: number,
): Promise<void> {
  const what = `${String(role)} named "${name}"`
  const look = () =>
    queryAllByRole(root(), role, { name }).find((candidate) => !candidate.matches(':disabled'))
  const control = await found(clock, what, look)
  bringIntoView(control)
  control.setAttribute(POINTED_ATTRIBUTE, '')
  try {
    await clock.wait(markMs)
  } finally {
    control.removeAttribute(POINTED_ATTRIBUTE)
  }
  const usable = control.isConnected && !control.matches(':disabled')
  ;(usable ? control : await found(clock, what, look)).click()
}

/** Types the text into the box of that label, pace.typedChars more characters every typingMs. */
export async function typeInto(
  clock: DemoClock,
  root: Root,
  pace: Pace,
  label: string,
  text: string,
): Promise<void> {
  const box = await found(clock, `box labelled "${label}"`, () =>
    queryAllByLabelText<HTMLInputElement | HTMLTextAreaElement>(root(), label).find(
      (candidate) => !candidate.matches(':disabled'),
    ),
  )
  bringIntoView(box)
  for (let shown = pace.typedChars; shown < text.length; shown += pace.typedChars) {
    setValue(box, text.slice(0, shown))
    await clock.wait(pace.typingMs)
  }
  setValue(box, text)
}

/** Picks the file in the file input of that label. */
export async function chooseFile(
  clock: DemoClock,
  root: Root,
  label: string,
  file: File,
): Promise<void> {
  const input = await found(clock, `file input labelled "${label}"`, () =>
    queryAllByLabelText<HTMLInputElement>(root(), label).find(
      (candidate) => !candidate.matches(':disabled'),
    ),
  )
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Waits until some element's text contains the text. */
export async function seeText(clock: DemoClock, root: Root, text: string): Promise<void> {
  const element = await found(clock, `text "${text}"`, () =>
    queryAllByText(root(), text, { exact: false })[0],
  )
  bringIntoView(element)
}
