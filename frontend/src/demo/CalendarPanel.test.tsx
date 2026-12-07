import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { CalendarPanel } from './CalendarPanel.tsx'

const VISIT = {
  title: 'Stops mid-travel with beep',
  start: '2026-12-08T07:00:00Z',
  end: '2026-12-08T08:00:00Z',
  address: '12 HaYarkon St, Tel Aviv',
}

test('the day shows no visit until it is booked', () => {
  render(<CalendarPanel owner="Yossi Cohen" visit={VISIT} booked={false} />)

  expect(screen.getByRole('heading', { name: "Yossi Cohen's calendar" })).toBeInTheDocument()
  expect(screen.getByText('Google Calendar')).toBeInTheDocument()
  expect(screen.queryByText(VISIT.title)).toBeNull()
})

test('a booked visit shows its title, its times in the viewer’s locale and its address', () => {
  render(<CalendarPanel owner="Dana Levi" visit={VISIT} booked />)
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  expect(screen.getByText(VISIT.title)).toBeInTheDocument()
  expect(screen.getByText(`${time(VISIT.start)} – ${time(VISIT.end)}`)).toBeInTheDocument()
  expect(screen.getByText(VISIT.address)).toBeInTheDocument()
})

test('the day runs from two hours before the visit to two hours after it', () => {
  const { container } = render(<CalendarPanel owner="Dana Levi" visit={VISIT} booked />)

  expect(container.querySelectorAll('.demo-calendar__hour')).toHaveLength(5)
})
