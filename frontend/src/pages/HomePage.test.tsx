import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/authContext.ts'
import { DEMO_HINT } from '../features/landing/copy.ts'
import { DEMO_URL } from '../features/landing/Landing.tsx'
import { HomePage } from './HomePage.tsx'

vi.mock('../api/auth.ts', () => ({ startGoogleSignIn: vi.fn() }))

function renderSignedOut(address = '/') {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <AuthContext.Provider value={{ auth: { status: 'unauthenticated' }, refresh: vi.fn() }}>
        <HomePage />
      </AuthContext.Provider>
    </MemoryRouter>,
  )
}

describe('HomePage signed out', () => {
  it('says a sign-in the backend flagged as failed did not complete, until dismissed', async () => {
    renderSignedOut('/?sign_in=failed')

    expect(screen.getByRole('alert')).toHaveTextContent("Sign-in didn't complete. Please try again.")
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows no sign-in notice on an ordinary visit', () => {
    renderSignedOut()

    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('heads the card with the icon, the product name and the tagline', () => {
    const { container } = renderSignedOut()

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Field Service Management',
    })
    expect(heading.closest('main.landing > .landing-card')).not.toBeNull()
    expect(heading.querySelector('img.app-icon')).toHaveAttribute('src', '/favicon.svg')
    // The name is long, so the heading takes the size that keeps it on one line on a phone.
    expect(heading).toHaveClass('app-heading-long')
    expect(screen.getByText('AI-assisted service calls')).toHaveClass('app-tagline')
    // Of the card, only the demo link and the sign-in button flash.
    expect(screen.getByText('AI-assisted service calls')).not.toHaveClass('landing-flash')
    expect(screen.getByRole('button', { name: 'More' })).not.toHaveClass('landing-flash')
    // The build makes no stamp, so no line names the build.
    expect(container.querySelector('.app-version')).toBeNull()
  })

  it('pitches the product in plain lines and three numbered steps', () => {
    const { container } = renderSignedOut()

    expect(container.querySelectorAll('.landing-pitch')).toHaveLength(1)
    expect(screen.getByText('Report a fault in a chat.').tagName).toBe('STRONG')
    const steps = container.querySelectorAll('.landing-steps > li')
    expect(steps).toHaveLength(3)
    expect(steps[0]).toHaveTextContent(/^Describe the fault: /)
    expect(steps[1]).toHaveTextContent(/^Try a safe fix first: /)
    expect(steps[2]).toHaveTextContent(/^Book a visit if needed: /)
  })

  it('adds the details under the pitch from the More toggle', async () => {
    const user = userEvent.setup()
    const { container } = renderSignedOut()
    const more = screen.getByRole('button', { name: 'More' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(container.querySelector('.landing-card > .landing-details')).toBeNull()

    await user.click(more)

    const less = screen.getByRole('button', { name: 'Less' })
    expect(less).toHaveAttribute('aria-expanded', 'true')
    const details = container.querySelector('.landing-card > .landing-details')
    expect(details?.nextElementSibling).toBe(less)
    expect(within(details as HTMLElement).getByText(/the manual page/)).toBeInTheDocument()
  })

  it('opening the sign-in explanation folds the details back', async () => {
    renderSignedOut()
    const more = screen.getByRole('button', { name: 'More' })
    fireEvent.click(more)
    fireEvent.click(document.querySelector('.sign-in-why') as HTMLElement)
    expect(document.querySelector('.landing-card > .landing-details')).toBeNull()
    expect(more).toHaveAttribute('aria-expanded', 'false')
  })

  it("marks a browser's first visit on the landing page, so the demo link flashes first", () => {
    const { container } = renderSignedOut()

    expect(container.querySelector('main.landing')).toHaveClass('landing-first-visit')
  })

  it('links the demo inside the card, at the end of the why-sign-in line', () => {
    const { container } = renderSignedOut()

    const demo = container.querySelector('.landing-card .sign-in-why-row > a') as HTMLElement
    expect(demo).toHaveAccessibleName('Demo')
    expect(demo).toHaveClass('demo-link', 'landing-flash')
    expect(demo).toHaveAttribute('href', DEMO_URL)
    expect(demo).toHaveAttribute('title', DEMO_HINT)
    expect(demo).toHaveAttribute('target', '_blank')
    expect(demo).toHaveAttribute('rel', 'noreferrer')
  })

  it('links under the card to the WhatsApp invite and the source', () => {
    const { container } = renderSignedOut()

    const footer = container.querySelector('main.landing > footer.landing-links') as HTMLElement
    const [invite, source, ...rest] = within(footer).getAllByRole('link')
    expect(rest).toHaveLength(0)
    expect(invite).toHaveAccessibleName('Invite friends on WhatsApp')
    expect(invite.querySelector('.link-mark')).toHaveTextContent('💬')
    expect(invite).toHaveAttribute('target', '_blank')
    expect(invite).toHaveAttribute('rel', 'noreferrer')
    const url = new URL(invite.getAttribute('href') as string)
    expect(`${url.origin}${url.pathname}`).toBe('https://wa.me/')
    const message = url.searchParams.get('text') as string
    const paragraphs = message.split('\n\n')
    expect(paragraphs[0]).toMatch(/^Hi! 👋 I got a recommendation for Field Service Management/)
    // Each address sits right under the line that leads into it, in a paragraph of its own.
    expect(paragraphs.slice(-2)).toEqual([
      `🎁 Free to use:\n${window.location.origin}`,
      `▶️ There's also a short demo, no sign-up needed:\n${DEMO_URL}`,
    ])
    expect(message).not.toContain('Google account')
    expect(source).toHaveAccessibleName('Source code on GitHub')
    expect(source).toHaveAttribute('href', 'https://github.com/erancha/field-service-management')
    expect(source).toHaveAttribute('target', '_blank')
    expect(source).toHaveAttribute('rel', 'noreferrer')
  })

  it('places the shared sign-in button inside the card', () => {
    renderSignedOut()

    const button = screen.getByRole('button', { name: 'Sign in with Google' })
    expect(button).toHaveClass('sign-in-button')
    expect(button.closest('.landing-card > .sign-in')).not.toBeNull()
  })
})
