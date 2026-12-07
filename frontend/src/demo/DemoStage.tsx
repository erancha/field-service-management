/**
 * The scene the run plays in: each person on stage (rolesOf) on their own device, and in the
 * booking scene the customer's calendar above the technician's, beside them.
 *
 * One device runs the real app, passed in as children; every other device shows a still of the
 * screen its person left, dimmed and closed to the mouse, keyboard and screen readers. A device
 * with no still (the run jumped past its person's acts) shows the signed-out page, as the device
 * would before its person signs in. On a narrow screen only the device in use shows, and the
 * calendars show over it while they are spotlit (demo.css). Google's screens, passed in as
 * overlay, show over the device in use, which is the one that left for Google.
 */
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Landing } from '../features/landing/Landing.tsx'
import { DEVICES, type ActScript, type Scene } from './acts.ts'
import { CalendarPanel, type CalendarVisit } from './CalendarPanel.tsx'
import type { RoleKey } from './fixture.ts'

const ROLE_ORDER: RoleKey[] = ['backoffice', 'technician', 'customer']

const ROLE_LABELS: Record<RoleKey, string> = {
  backoffice: 'back office',
  technician: 'technician',
  customer: 'customer',
}

/**
 * The people on stage during an act, in the order their devices stand: those of the act's scene
 * whose first act, the first to hand the screen to them, has begun. A device joins the scene when
 * its person enters, so the scene opens on the person who starts it.
 */
export function rolesOf(acts: ActScript[], act: number): RoleKey[] {
  const firstAct = (role: RoleKey): number =>
    acts.findIndex(({ steps }) => steps.some((s) => s.do === 'switch' && s.role === role)) + 1
  const { scene } = acts[act - 1]
  return ROLE_ORDER.filter((role) => DEVICES[role].scene === scene && firstAct(role) <= act)
}

/** A copy of the screen's markup with no ids, so no label of the live app resolves into it. */
export function stillOf(screen: HTMLElement): string {
  const copy = screen.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'))
  copy.querySelectorAll('[for]').forEach((element) => element.removeAttribute('for'))
  return copy.innerHTML
}

export function DemoStage({
  scene,
  people,
  live,
  names,
  stills,
  visit,
  booked,
  spotlight,
  overlay,
  children,
}: {
  scene: Scene
  people: RoleKey[]
  /** The person whose device runs the app; it is one of people. */
  live: RoleKey
  names: Record<RoleKey, string>
  stills: Partial<Record<RoleKey, string>>
  visit: CalendarVisit
  booked: boolean
  spotlight: boolean
  overlay: ReactNode
  children: ReactNode
}) {
  return (
    <div className={`demo-stage demo-stage--${scene}`}>
      {people.map((role) => {
        const { device } = DEVICES[role]
        const label = ROLE_LABELS[role]
        const who = names[role].toLowerCase() === label ? names[role] : `${names[role]}, ${label}`
        return (
          <figure
            key={role}
            className={
              `demo-device demo-device--${device}` + (role === live ? ' demo-device--live' : '')
            }
          >
            <figcaption className="demo-device__owner">
              {who} · {device}
            </figcaption>
            {role === live ? (
              <div className="demo-device__glass">
                {children}
                {overlay}
              </div>
            ) : stills[role] === undefined ? (
              <div className="demo-screen demo-still" inert aria-hidden>
                <MemoryRouter>
                  <Landing />
                </MemoryRouter>
              </div>
            ) : (
              <div
                className="demo-screen demo-still"
                inert
                aria-hidden
                dangerouslySetInnerHTML={{ __html: stills[role] }}
              />
            )}
          </figure>
        )
      })}
      {scene === 'booking' && (
        <div className={`demo-calendars${spotlight ? ' demo-calendars--spotlight' : ''}`}>
          <CalendarPanel owner={names.customer} visit={visit} booked={booked} />
          <CalendarPanel owner={names.technician} visit={visit} booked={booked} />
        </div>
      )}
    </div>
  )
}
