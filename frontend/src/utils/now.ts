// Single source of the current time, so a host page can substitute a simulated clock.
let source: (() => Date) | null = null

export function setNow(newSource: (() => Date) | null): void {
  source = newSource
}

export function now(): Date {
  return source !== null ? new Date(source().getTime()) : new Date()
}
