/**
 * The demo page: the real app, served by the in-page stand-in server and driven by the player
 * through the six recorded acts, under the demo's playback bar.
 *
 * - The app runs on the device of the person the player has handed the screen to (DemoStage);
 *   when it moves on, the device it leaves keeps a still of its last screen. Handing over
 *   remounts the app, so the person's screen starts from their own session.
 * - On mount it pins the app's clock to the recording's time and installs the server's fetch,
 *   XMLHttpRequest and EventSource on window; on unmount it stops the player and restores them.
 * - The app sits in a MemoryRouter keyed by mountKey, so the player's remount starts it afresh,
 *   as the page load after a return from Google would; that also closes the live-event
 *   connection, which stays open until every subscriber unmounts.
 * - While the run plays, the app is held so only the player acts on it: class demo-held turns
 *   the mouse away, and the held wrapper swallows every key but Tab before the app sees it,
 *   so focus may move (a keyboard visitor can Tab back to the playback bar) and nothing else
 *   acts. The bar sits outside the wrapper and stays usable by mouse and keyboard.
 * - A click on a link to a server address (a chat source's document) opens nothing and shows
 *   "Not available in the demo."
 * - An image that shows the run's photo from a server address is pointed at the bundled image,
 *   as it appears and whenever its address changes.
 * - The calendars of the booking scene show the visit once the stand-in server has booked it.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import type { KeyboardEvent, MouseEvent } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { AppRoutes } from '../AppRoutes.tsx'
import { setNow } from '../utils/now.ts'
import { actsOf } from './acts.ts'
import type { GoogleCardProps } from './acts.ts'
import { createDemoClock } from './clock.ts'
import { DemoNotices } from './DemoNotices.tsx'
import { DemoStage, rolesOf, stillOf } from './DemoStage.tsx'
import type { Fixture, RoleKey } from './fixture.ts'
import { GoogleCard } from './GoogleCard.tsx'
import { START_RATE } from './pace.ts'
import type { Pace } from './pace.ts'
import { PlaybackBar } from './PlaybackBar.tsx'
import { actLengths } from './timeline.ts'
import { createPlayer } from './player.ts'
import type { Stage } from './player.ts'
import { announceUnavailable, createDemoServer } from './server.ts'
import type { DemoServer } from './server.ts'
import '../styles/global.css'
import './demo.css'

const SERVER_PATH = '/api/'

function catchServerLinks(event: MouseEvent<HTMLDivElement>): void {
  const link = (event.target as Element).closest('a')
  if (link?.getAttribute('href')?.startsWith(SERVER_PATH)) {
    event.preventDefault()
    announceUnavailable()
  }
}

/** Swallows every key of a held app except Tab, so focus can still leave it for the bar. */
function refuseKey(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key === 'Tab') return
  event.preventDefault()
  event.stopPropagation()
}

/** Points every image that shows the run's photo from a server address at the bundled image. */
function bundlePhotos(root: HTMLElement, server: DemoServer): () => void {
  const retarget = (image: HTMLImageElement) => {
    const bundled = server.photoSource(image.getAttribute('src') ?? '')
    if (bundled !== null) image.setAttribute('src', bundled)
  }
  const retargetWithin = (node: Node) => {
    if (node instanceof HTMLImageElement) retarget(node)
    else if (node instanceof Element) node.querySelectorAll('img').forEach(retarget)
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') retargetWithin(record.target)
      else record.addedNodes.forEach(retargetWithin)
    }
  })
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src'],
  })
  return () => observer.disconnect()
}

export function DemoApp({
  fixture,
  pace,
  autoplay,
}: {
  fixture: Fixture
  pace: Pace
  autoplay: boolean
}) {
  const [card, setCard] = useState<GoogleCardProps | null>(null)
  const [mountKey, setMountKey] = useState(0)
  const [failure, setFailure] = useState<string | null>(null)
  // The person whose device runs the app, or null before the run's first hand-over.
  const [active, setActive] = useState<RoleKey | null>(null)
  const [stills, setStills] = useState<Partial<Record<RoleKey, string>>>({})
  const [spotlight, setSpotlight] = useState(false)
  const activeRef = useRef<RoleKey | null>(null)
  const appRef = useRef<HTMLDivElement>(null)
  const [{ clock, server, acts, lengths, player }] = useState(() => {
    const clock = createDemoClock()
    clock.setRate(START_RATE)
    const server = createDemoServer(fixture, clock, pace)
    const acts = actsOf(fixture)
    const lengths = actLengths(acts, fixture, pace)
    const stage: Stage = {
      show(role) {
        const leaving = activeRef.current
        if (leaving === role) return
        const screen = appRef.current
        // Rendered at once, so the player's next lookup already finds the person's own screen.
        flushSync(() => {
          if (leaving !== null && screen !== null) {
            setStills((before) => ({ ...before, [leaving]: stillOf(screen) }))
          }
          activeRef.current = role
          setActive(role)
          setMountKey((key) => key + 1)
        })
      },
      spotlightCalendars: setSpotlight,
      reset() {
        activeRef.current = null
        setActive(null)
        setStills({})
        setSpotlight(false)
      },
      appRoot() {
        if (appRef.current === null) throw new Error('The demo app is not rendered')
        return appRef.current
      },
    }
    const player = createPlayer({
      server,
      clock,
      pace,
      acts,
      stage,
      showCard: setCard,
      remount: () => setMountKey((key) => key + 1),
      onError: (error) => setFailure(error.message),
    })
    return { clock, server, acts, lengths, player }
  })
  const current = useSyncExternalStore(player.subscribe, player.current)
  const playing = useSyncExternalStore(player.subscribe, player.playing)

  // A layout effect, so the server is in place before the app's first requests, which its
  // components send from their own (later) passive effects.
  useLayoutEffect(() => {
    const replaced = {
      fetch: window.fetch,
      XMLHttpRequest: window.XMLHttpRequest,
      EventSource: window.EventSource,
    }
    window.fetch = server.fetch
    window.XMLHttpRequest = server.XMLHttpRequest
    window.EventSource = server.EventSource
    setNow(() => new Date(fixture.recorded_at))
    return () => {
      Object.assign(window, replaced)
      setNow(null)
    }
  }, [server, fixture])

  // Watches the whole stage, since the app moves from device to device.
  const stageRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (stageRef.current === null) throw new Error('The demo stage is not rendered')
    return bundlePhotos(stageRef.current, server)
  }, [server])

  const booked = useSyncExternalStore(server.subscribe, () => server.state().appointment !== null)
  const [{ names, visit }] = useState(() => {
    const { people, upcoming, appointment } = fixture
    const names = {
      backoffice: people.backoffice.name,
      technician: people.technician.name,
      customer: people.customer.name,
    }
    if (upcoming.address === null) throw new Error('The fixture has no address on the visit')
    const visit = {
      title: upcoming.headline,
      start: appointment.start,
      end: appointment.end,
      address: upcoming.address,
    }
    return { names, visit }
  })
  const scene = acts[current - 1].scene
  const people = rolesOf(acts, current)
  const live = active !== null && people.includes(active) ? active : people[0]

  useEffect(() => {
    if (playing) setFailure(null)
  }, [playing])

  useEffect(() => {
    player.attach()
    if (autoplay) void player.play()
    return () => player.stop()
  }, [player, autoplay])

  return (
    <div className="demo-page">
      <div className="demo-chrome">
        <PlaybackBar clock={clock} player={player} lengths={lengths} />
        <DemoNotices failure={failure} />
      </div>
      <div ref={stageRef} className="demo-stage-frame">
        <DemoStage
          scene={scene}
          people={people}
          live={live}
          names={names}
          stills={stills}
          visit={visit}
          booked={booked}
          spotlight={spotlight}
          overlay={card !== null && <GoogleCard {...card} />}
        >
          <div
            ref={appRef}
            className={playing ? 'demo-screen demo-app demo-held' : 'demo-screen demo-app'}
            onClickCapture={catchServerLinks}
            onKeyDownCapture={playing ? refuseKey : undefined}
            onKeyUpCapture={playing ? refuseKey : undefined}
          >
            <MemoryRouter key={mountKey}>
              <AppRoutes />
            </MemoryRouter>
          </div>
        </DemoStage>
      </div>
    </div>
  )
}
