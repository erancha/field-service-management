# The playable demo

This document details the demo that [Architecture](architecture.md#the-playable-demo) summarizes:
how the page is built over the stand-in server, the fixture it replays and how it is published.
What a visitor sees is in [Features](features.md#the-playable-demo), and the commands are in
[Development & deployment](development.md#the-playable-demo).

**Contents:** [How the page is built](#how-the-page-is-built) · [The parts](#the-parts) ·
[The fixture](#the-fixture) · [Hosting](#hosting)

## How the page is built

`demo.html` is a second input of the Vite build, with the entry `src/demo/main.tsx`. It renders the
app's own components, the routes of the three role apps in a `MemoryRouter` (a router that keeps its
location in memory instead of the address bar), over a stand-in server that runs inside the page.
The server answers what the app asks from one recorded run, and pushes the updates the real server
pushes on `/api/events`. A player then clicks and types on the real screens, act by act.

```mermaid
flowchart LR
  P[Player<br/>script of six acts] -->|clicks, typing| APP[The real app]
  APP -->|fetch, XHR, EventSource| SRV[Stand-in server<br/>in the page]
  F[(fixture.json<br/>one recorded run)] --> SRV
  SRV -->|answers and live events| APP
  APP -->|leaves for Google| P
  P -->|plain card, then the return| SRV
```

## The parts

All under `frontend/src/demo/` unless named otherwise.

- **Stand-in server** (`server.ts`): installed over `fetch`, `XMLHttpRequest` and `EventSource`.
  It keeps the run's state in memory, answers each route the app calls, and emits the live events
  the backend would. A read it has no route for throws, so the replay test fails; a write the run
  does not contain answers "Not available in the demo." The customer's photo is shown by `<img>`
  elements, which no request reaches, so the page points each one at the bundled image.
- **Player** (`player.ts`, `acts.ts`, `dom.ts`): each act is a list of steps that find controls
  by visible name or label, as a person does, so a renamed control fails the replay test. Each
  control is ringed for a moment before it is clicked, each reply stays on screen for the time a
  person takes to read it, and an act's result stays a few seconds. Each act opens by handing the
  screen to its person: on their first act the stand-in server signs everyone out and the person
  signs in through Google's card; later the server hands the session back to them, as their own
  device would hold it. Nobody signs out. Act 4 opens on the technician's waiting screen and the
  approval of act 3 arrives there as the live event `technician_access.decided`.
- **Clock** (`clock.ts`, `pace.ts`): the demo's own time, which pauses and runs at 1x or 2x. The
  app's `now()` is pinned to the time of the recording, so dates and offered slots agree on any
  day the page is viewed.
- **State** (`state.ts`): `stateAt(act)` builds the state at the start of any act, which serves
  restart and the jump.
- **Page** (`DemoApp.tsx`, `PlaybackBar.tsx`, `timeline.ts`, `DemoNotices.tsx`, `GoogleCard.tsx`):
  the playback bar, which keeps the top of the window and shows the time played of the run's
  expected length (each step's waits at the pace, summed per act), the notices under it, the hold
  on the app's clicks and keys while the run plays, and the plain cards that stand in for Google's
  screens.
- **Stage** (`DemoStage.tsx`, `CalendarPanel.tsx`): each person of the act's scene on a device, a
  tablet for the back office and a phone for the others, and in the booking scene two calendars
  that stand in for Google Calendar. A device joins the stage at its person's first act, so act 1
  shows the back office's tablet alone and the technician's phone joins it in act 2. One copy of
  the app runs, on the device of the person whose turn it is. When it moves on, the device it
  leaves keeps a still of its markup, without ids, so no label of the running app resolves into
  it. A device with no still, after a jump past its person's acts, shows the signed-out page. The
  calendars show the visit once the server has booked it. On a screen narrower than 56rem only the
  device in use shows, and the calendars show over it while act 6 sets them forward.
- **Seams in the app**: `navigation.ts` routes every departure for Google (sign-in and the
  calendar connection) through one function the demo replaces, `utils/now.ts` is the app's one
  source of time, and `AppRoutes.tsx` holds the routes without the router. Outside the demo,
  the departure function assigns `window.location`, `now()` returns the real time and the real
  page wraps the routes in its `BrowserRouter`.

## The fixture

`fixture.json` and `fixture-photo.jpg` hold the run: the knowledge-base documents, the three
people, each chat turn's streamed reply with its closing payload, the offered slots, the service
call and the booked appointment. [`scripts/tools/demo-fixture.sh`](../scripts/tools/README.md)
records them from one real chat and one real booking on a local stack, with every name, address,
phone number and email address replaced by a demo value. `fixture.ts` checks the file's shape
and refuses any email address outside `@demo.example`. The replay test uses `sampleFixture.ts`
instead, so refreshing the recording does not change the test.

## Hosting

`.github/workflows/pages.yml` runs on every push to `main`. It builds the frontend with
`VITE_BASE=/field-service-management/`, which prefixes every address with the repo's path, copies
`demo.html` to `index.html` as the site's front page, and publishes the output as it is
(`.nojekyll`) to GitHub Pages. The edge image, which keeps the root base path, serves the same
`demo.html` beside the app wherever a stack runs.
