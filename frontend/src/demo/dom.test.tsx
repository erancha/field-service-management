import { useState } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createDemoClock } from './clock.ts'
import { chooseFile, clickByRole, POINTED_ATTRIBUTE, seeText, typeInto } from './dom.ts'
import { PACE } from './pace.ts'

const body = () => document.body

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function Form({ onFile }: { onFile: (file: File | undefined) => void }) {
  const [phone, setPhone] = useState('')
  return (
    <>
      <label>
        Phone:
        <input value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <p>You typed {phone}</p>
      <label>
        Upload document
        <input type="file" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
    </>
  )
}

test('typeInto fills a controlled input by its label and React sees the value', async () => {
  const clock = createDemoClock()
  render(<Form onFile={() => {}} />)

  const pace = { ...PACE, typedChars: 6 }
  const typing = typeInto(clock, body, pace, 'Phone:', '050-555-0101')
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByLabelText('Phone:')).toHaveValue('050-55')
  await act(() => vi.advanceTimersByTimeAsync(pace.typingMs))
  await typing

  expect(screen.getByLabelText('Phone:')).toHaveValue('050-555-0101')
  expect(screen.getByText('You typed 050-555-0101')).toBeInTheDocument()
})

test('chooseFile sets a file on the input under a label', async () => {
  const clock = createDemoClock()
  const seen = vi.fn()
  render(<Form onFile={seen} />)
  const file = new File(['demo'], 'manual.pdf')

  await chooseFile(clock, body, 'Upload document', file)

  expect(seen).toHaveBeenCalledWith(file)
})

test('clickByRole waits for a disabled control to be enabled', async () => {
  const clock = createDemoClock()
  const clicked = vi.fn()
  const button = document.createElement('button')
  button.textContent = 'Save'
  button.disabled = true
  button.addEventListener('click', clicked)
  document.body.append(button)

  const clicking = clickByRole(clock, body, 'button', 'Save', 0)
  await vi.advanceTimersByTimeAsync(200)
  expect(clicked).not.toHaveBeenCalled()
  button.disabled = false
  await vi.advanceTimersByTimeAsync(51)
  await clicking

  expect(clicked).toHaveBeenCalledTimes(1)
  button.remove()
})

test('clickByRole rings the control for markMs, then clicks it and drops the ring', async () => {
  const clock = createDemoClock()
  const clicked = vi.fn()
  const button = document.createElement('button')
  button.textContent = 'Save'
  button.addEventListener('click', clicked)
  document.body.append(button)

  const clicking = clickByRole(clock, body, 'button', 'Save', 1000)
  await vi.advanceTimersByTimeAsync(999)
  expect(button.hasAttribute(POINTED_ATTRIBUTE)).toBe(true)
  expect(clicked).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await clicking

  expect(clicked).toHaveBeenCalledTimes(1)
  expect(button.hasAttribute(POINTED_ATTRIBUTE)).toBe(false)
  button.remove()
})

test('clickByRole rejects with the control name when it never appears within 10 s', async () => {
  const clock = createDemoClock()
  const clicking = expect(clickByRole(clock, body, 'button', 'Approve', 0)).rejects.toThrow(
    'button named "Approve"',
  )

  await vi.advanceTimersByTimeAsync(10_100)

  await clicking
})

test('seeText finds a text that contains the words', async () => {
  const clock = createDemoClock()
  render(<p>✓ Google Calendar connected</p>)

  await seeText(clock, body, 'Google Calendar connected')
})
