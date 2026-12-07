/**
 * The demo page's two notices under the playback bar, each shown only when it applies: "Not
 * available in the demo." after the visitor tries something only a server could do, and the
 * error that stopped the run.
 */
import { useEffect, useState } from 'react'
import { DEMO_UNAVAILABLE_EVENT } from './server.ts'

export function DemoNotices({
  failure,
}: {
  /** The message of the error that stopped the run, or null while nothing has failed. */
  failure: string | null
}) {
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const show = () => setUnavailable(true)
    window.addEventListener(DEMO_UNAVAILABLE_EVENT, show)
    return () => window.removeEventListener(DEMO_UNAVAILABLE_EVENT, show)
  }, [])
  return (
    <div className="demo-notices">
      {unavailable && (
        <p className="demo-notices__notice" role="status">
          Not available in the demo.
          <button
            type="button"
            className="demo-notices__close"
            aria-label="Close"
            onClick={() => setUnavailable(false)}
          >
            ✕
          </button>
        </p>
      )}
      {failure !== null && (
        <p className="demo-notices__failure" role="alert">
          The demo stopped: {failure}
        </p>
      )}
    </div>
  )
}
