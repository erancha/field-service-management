import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * Surfaces a one-shot `?<param>=<value>` flag the backend sets when it sends the browser back
 * from a failed Google round trip, then strips it from the URL so a reload or bookmark does not
 * resurface the notice. Visibility is held in state, so dismissing hides it until the next
 * failure.
 */
export function useReturnFlag(param: string, value: string): { raised: boolean; dismiss: () => void } {
  const [searchParams, setSearchParams] = useSearchParams()
  const [raised, setRaised] = useState(() => searchParams.get(param) === value)

  useEffect(() => {
    if (searchParams.get(param) !== value) return
    setSearchParams(
      (prev) => {
        prev.delete(param)
        return prev
      },
      { replace: true },
    )
  }, [param, value, searchParams, setSearchParams])

  const dismiss = useCallback(() => setRaised(false), [])
  return { raised, dismiss }
}
