import { afterEach, describe, expect, it, vi } from 'vitest'
import { leaveFor, setLeaveHandler } from './navigation.ts'

describe('leaveFor', () => {
  afterEach(() => {
    setLeaveHandler(null)
    vi.restoreAllMocks()
  })

  it('calls the handler instead of window.location.assign', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    const handler = vi.fn()
    setLeaveHandler(handler)
    leaveFor('/somewhere')
    expect(handler).toHaveBeenCalledWith('/somewhere')
    expect(assign).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('calls window.location.assign when no handler is set', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    leaveFor('/somewhere')
    expect(assign).toHaveBeenCalledWith('/somewhere')
    vi.unstubAllGlobals()
  })
})
