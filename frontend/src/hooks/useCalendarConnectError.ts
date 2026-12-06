import { useReturnFlag } from './useReturnFlag.ts'

/** The flag the backend sets after a failed or declined Google Calendar connect. */
export function useCalendarConnectError(): { rejected: boolean; dismiss: () => void } {
  const { raised, dismiss } = useReturnFlag('calendar_connect', 'denied')
  return { rejected: raised, dismiss }
}
