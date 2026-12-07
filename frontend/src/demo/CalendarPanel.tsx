/**
 * Stands in for a person's Google Calendar on the day of the visit: the hours around the visit,
 * and the visit as an entry once it is booked, in the viewer's own time zone as the app shows
 * times, captioned "Google Calendar". The recording holds none of the person's other events, so
 * the day shows none.
 */

/** The hours shown before the visit starts and after it ends. */
const HOURS_AROUND = 2

export interface CalendarVisit {
  title: string
  start: string
  end: string
  address: string
}

const hourLabel = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric' })

const clock = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function CalendarPanel({
  owner,
  visit,
  booked,
}: {
  owner: string
  visit: CalendarVisit
  booked: boolean
}) {
  const start = new Date(visit.start)
  const end = new Date(visit.end)
  const first = Math.max(0, start.getHours() - HOURS_AROUND)
  const endHour = end.getHours() + (end.getMinutes() > 0 ? 1 : 0)
  const last = Math.min(24, endHour + HOURS_AROUND)
  const hours = Array.from({ length: last - first }, (_, i) => first + i)
  const offset = start.getHours() + start.getMinutes() / 60 - first
  const length = (end.getTime() - start.getTime()) / 3_600_000
  return (
    <section className="demo-calendar" aria-label={`${owner}'s calendar`}>
      <p className="demo-calendar__caption">Google Calendar</p>
      <h2 className="demo-calendar__owner">{owner}'s calendar</h2>
      <p className="demo-calendar__day">
        {start.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
      </p>
      <div className="demo-calendar__hours" style={{ '--hours': hours.length } as React.CSSProperties}>
        {hours.map((hour) => (
          <span key={hour} className="demo-calendar__hour">
            {hourLabel(hour)}
          </span>
        ))}
        {booked && (
          <div
            className="demo-calendar__event"
            style={{ '--from': offset, '--length': length } as React.CSSProperties}
          >
            <p className="demo-calendar__event-title">{visit.title}</p>
            <p>
              {clock(start)} – {clock(end)}
            </p>
            <p>{visit.address}</p>
          </div>
        )}
      </div>
    </section>
  )
}
