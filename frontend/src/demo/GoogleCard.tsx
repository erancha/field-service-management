/**
 * Stands in for one of Google's screens while the run leaves the app for Google: the account
 * chooser at a sign-in and the calendar consent. Each is a plain card in the app's style,
 * captioned "Google's screen".
 */
import type { GoogleCardProps } from './acts.ts'
import type { RoleKey } from './fixture.ts'

const ROLE_NAMES: Record<RoleKey, string> = {
  backoffice: 'back office',
  technician: 'technician',
  customer: 'customer',
}

function Body(props: GoogleCardProps) {
  switch (props.kind) {
    case 'chooser':
      return (
        <>
          <h2 className="google-card__title">Signing in as the {ROLE_NAMES[props.role]}</h2>
          <p className="google-card__account">{props.email}</p>
        </>
      )
    case 'consent':
      return (
        <>
          <h2 className="google-card__title">The technician lets the app</h2>
          <ul className="google-card__list">
            <li>create and manage its own calendar</li>
            <li>see when they are busy</li>
          </ul>
        </>
      )
  }
}

export function GoogleCard(props: GoogleCardProps) {
  return (
    <div className="google-card__backdrop">
      <section className="google-card" aria-label="Google's screen">
        <p className="google-card__caption">Google's screen</p>
        <Body {...props} />
      </section>
    </div>
  )
}
