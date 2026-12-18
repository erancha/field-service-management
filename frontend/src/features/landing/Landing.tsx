import { useState } from 'react'
import { ErrorBanner } from '../../components/ErrorBanner.tsx'
import { SignInButton } from '../../components/SignInButton.tsx'
import { BRAND, FAVICON_URL, SOURCE_URL } from '../../constants.ts'
import { useReturnFlag } from '../../hooks/useReturnFlag.ts'
import { withBold } from '../../utils/withBold.tsx'
import {
  DEMO_HINT,
  DEMO_LINK,
  APP_TAGLINE,
  INVITE_LINK,
  INVITE_MARK,
  LANDING_DETAILS,
  LANDING_PITCH,
  LANDING_STEPS,
  LESS,
  MORE,
  SIGN_IN_FAILED,
  SOURCE_LINK,
} from './copy.ts'
import { whatsAppInviteUrl } from './invite.ts'
import { isFirstLandingVisit } from './landingVisit.ts'

// The playable demo, published to GitHub Pages by .github/workflows/pages.yml.
export const DEMO_URL = 'https://erancha.github.io/field-service-management/demo.html'

/**
 * The signed-out page of every role app: one card in the middle of the page, under the tab's icon,
 * the product name and the tagline, that pitches the product over the sign-in button, with a
 * toggle that adds the details. The demo link ends the line under the button, so a phone's first
 * screen shows it; on a browser's first visit it flashes before the button. Links under the card
 * invite a friend or open the source. Its markup is loan-analyzer's, which the shared landing.css styles.
 */
export function Landing() {
  const [expanded, setExpanded] = useState(false)
  // Set by the backend when Google's token was rejected at /auth/google/callback.
  const signInFailed = useReturnFlag('sign_in', 'failed')
  // Opening the sign-in explanation folds the details back, so one subject is open at a time.
  const foldOnExplain = (event: { target: EventTarget }) => {
    const toggle = (event.target as Element).closest('.sign-in-why')
    if (toggle?.getAttribute('aria-expanded') === 'false') setExpanded(false)
  }
  return (
    <main className={isFirstLandingVisit() ? 'landing landing-first-visit' : 'landing'}>
      <div className="landing-card" onClick={foldOnExplain}>
        <h1 className="app-heading app-heading-long">
          {/* The same file as the tab's icon, so the two cannot drift apart; decorative. */}
          <img className="app-icon" src={FAVICON_URL} alt="" /> {BRAND}
        </h1>
        {/* A sibling of the heading, so the heading's accessible name stays the bare title. */}
        <p className="app-tagline">{APP_TAGLINE}</p>
        <p className="landing-pitch">{withBold(LANDING_PITCH)}</p>
        <ol className="landing-steps">
          {LANDING_STEPS.map((step) => (
            <li key={step.title}>
              <span>
                <strong>{step.title}</strong>: {step.text}
              </span>
            </li>
          ))}
        </ol>
        {expanded && (
          <ul className="landing-details">
            {LANDING_DETAILS.map((detail) => (
              <li key={detail}>{withBold(detail)}</li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="landing-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? LESS : MORE}
        </button>
        {signInFailed.raised && (
          <ErrorBanner message={SIGN_IN_FAILED} onDismiss={signInFailed.dismiss} />
        )}
        <SignInButton
          beside={
            <a
              href={DEMO_URL}
              className="demo-link landing-flash"
              target="_blank"
              rel="noreferrer"
              title={DEMO_HINT}
            >
              {DEMO_LINK}
            </a>
          }
        />
      </div>
      <footer className="landing-links">
        <a href={whatsAppInviteUrl(DEMO_URL)} target="_blank" rel="noreferrer">
          <span className="link-mark" aria-hidden="true">
            {INVITE_MARK}
          </span>
          {INVITE_LINK}
        </a>
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          {SOURCE_LINK}
        </a>
      </footer>
    </main>
  )
}
