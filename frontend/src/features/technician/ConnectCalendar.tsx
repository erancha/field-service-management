import { ErrorBanner } from '../../components/ErrorBanner.tsx'
import { CALENDAR_CONNECT_PATH, leaveFor } from '../../navigation.ts'
import { useCalendarConnectError } from '../../hooks/useCalendarConnectError.ts'

type ConnectionStatus = 'loading' | 'disconnected' | 'error'

interface ConnectCalendarProps {
  status: ConnectionStatus
}

const CONNECT_DENIED_MESSAGE =
  "Google Calendar wasn't connected — the calendar permissions weren't granted. " +
  'Please try again and allow calendar access when Google asks.'

export function ConnectCalendar({ status }: ConnectCalendarProps) {
  const { rejected, dismiss } = useCalendarConnectError()
  return (
    <div className="connect-calendar">
      <h3>Google Calendar Integration</h3>
      {rejected && <ErrorBanner message={CONNECT_DENIED_MESSAGE} onDismiss={dismiss} />}
      {status === 'loading' && (
        <p className="connect-calendar__checking">Checking calendar connection…</p>
      )}
      {status === 'error' && (
        <p className="connect-calendar__error" role="alert">
          Couldn't check your calendar connection. Please try again shortly.
        </p>
      )}
      {status === 'disconnected' && (
        <>
          <p>
            Connect your Google Calendar to allow appointment scheduling against your real
            availability.
          </p>
          <a
            href={CALENDAR_CONNECT_PATH}
            className="btn btn-primary"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
              e.preventDefault()
              leaveFor(CALENDAR_CONNECT_PATH)
            }}
          >
            Connect Google Calendar
          </a>
        </>
      )}
    </div>
  )
}
