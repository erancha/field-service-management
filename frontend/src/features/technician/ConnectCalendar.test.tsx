import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ConnectCalendar } from './ConnectCalendar.tsx'
import { CALENDAR_CONNECT_PATH, setLeaveHandler } from '../../navigation.ts'

function renderConnect(
  status: 'loading' | 'disconnected' | 'error',
  initialUrl = '/',
) {
  render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <ConnectCalendar status={status} />
    </MemoryRouter>,
  )
}

describe('ConnectCalendar', () => {
  afterEach(() => setLeaveHandler(null))

  it('leaves for the calendar connect path through the leave handler on click', async () => {
    const handler = vi.fn()
    setLeaveHandler(handler)
    renderConnect('disconnected')
    const link = screen.getByRole('link', { name: /connect google calendar/i })
    expect(link).toHaveAttribute('href', '/calendar/connect/login')
    await userEvent.click(link)
    expect(handler).toHaveBeenCalledWith(CALENDAR_CONNECT_PATH)
  })

  it('leaves the default link behavior for a Ctrl-click', async () => {
    const handler = vi.fn()
    setLeaveHandler(handler)
    renderConnect('disconnected')
    const link = screen.getByRole('link', { name: /connect google calendar/i })
    // jsdom cannot navigate; cancelling here keeps the output clean without touching the handler.
    link.addEventListener('click', (e) => e.preventDefault())
    fireEvent.click(link, { ctrlKey: true })
    expect(handler).not.toHaveBeenCalled()
  })

  it('shows a rejection banner plus the retry link when redirected back with calendar_connect=denied', () => {
    renderConnect('disconnected', '/?calendar_connect=denied')
    expect(screen.getByRole('alert')).toHaveTextContent(/calendar permissions weren.t granted/i)
    // The existing Connect link is the retry affordance.
    expect(screen.getByRole('link', { name: /connect google calendar/i })).toHaveAttribute(
      'href',
      '/calendar/connect/login',
    )
  })

  it('shows no banner on a normal disconnected view', () => {
    renderConnect('disconnected', '/')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('hides the banner after dismissal', async () => {
    renderConnect('disconnected', '/?calendar_connect=denied')
    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows an error message instead of the connect link when the status check failed', () => {
    renderConnect('error')
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t check your calendar connection/i)
    expect(screen.queryByRole('link', { name: /connect google calendar/i })).toBeNull()
  })
})
