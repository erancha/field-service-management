// Single exit point for leaving the app for a backend page, so a host page can intercept it.
export const SIGN_IN_PATH = '/auth/google/login'
export const CALENDAR_CONNECT_PATH = '/calendar/connect/login'

let leaveHandler: ((path: string) => void) | null = null

export function setLeaveHandler(handler: ((path: string) => void) | null): void {
  leaveHandler = handler
}

export function leaveFor(path: string): void {
  if (leaveHandler !== null) {
    leaveHandler(path)
  } else {
    window.location.assign(path)
  }
}
