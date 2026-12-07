import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { GoogleCard } from './GoogleCard.tsx'

const CAPTION = "Google's screen"

test('the chooser names the role signing in and its address', () => {
  render(<GoogleCard kind="chooser" role="backoffice" email="backoffice@demo.example" />)

  expect(screen.getByText(CAPTION)).toBeInTheDocument()
  expect(screen.getByText('Signing in as the back office')).toBeInTheDocument()
  expect(screen.getByText('backoffice@demo.example')).toBeInTheDocument()
})

test('the consent lists the two permissions the app asks for', () => {
  render(<GoogleCard kind="consent" />)

  expect(screen.getByText(CAPTION)).toBeInTheDocument()
  expect(screen.getByText('The technician lets the app')).toBeInTheDocument()
  expect(screen.getByText('create and manage its own calendar')).toBeInTheDocument()
  expect(screen.getByText('see when they are busy')).toBeInTheDocument()
})
