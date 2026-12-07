# 0003. The demo replays a stand-in server on the real app

- Status: Accepted
- Date: 2026-12-07

## Context

The stack runs on a shared EC2 instance that other repos need, so a visitor must be able to see the
product work with no stack running and no sign-in. The earlier answer was a page of annotated
screenshots, which showed one run but was not the app. Three ways to show the app itself were open:

- Record the browser during a real run and play the recording back. Sign-in and the calendar
  consent reload the page across three addresses, which a recorder inside the page loses track of,
  and recorded answers alone move nothing without a script of clicks. Every refresh of the demo
  would need a full manual run with three Google accounts.
- Rebuild the screens as markup written for the demo, which drifts from the app with every change.
- Run the real app over a stand-in server that holds one run's data, driven by a script of clicks.

## Decision

The demo is a second page of the frontend build that renders the app's own components over a
stand-in server inside the page. The server answers the app's routes from the data of one real run,
saved once as a fixture by a tool that drives the chat through the app's own API, and emits the live
events the backend emits. A player performs the clicks and typing of six acts on the real screens,
finding each control by its visible name or label. Google's screens are plain cards. A replay test
plays the whole run under Vitest. The app gets three small seams (one function for leaving for
Google, one source of time, the routes without the router); outside the demo they assign
`window.location`, return the real time and sit in a `BrowserRouter`.

## Consequences

- A change to the interface or the API that breaks the run fails the replay test, since a renamed
  control or an unanswered request stops it; a refresh of the fixture needs one local run with one
  real booking, not a manual session.
- The demo costs nothing to host and answers while no stack is deployed, on GitHub Pages and
  beside the app on every stack.
- A visitor cannot book or chat freely; a write the run does not contain answers "Not available
  in the demo."
- The fixture and the page's source hold no real email address, Google id or token; the tool
  refuses to write one.
