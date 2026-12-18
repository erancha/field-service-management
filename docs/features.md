# Features

This document details what each role sees, surface by surface, behind the parts that
[Architecture](architecture.md) summarizes: sign-in, booking, the calendar sync, notifications,
the customer's triage assistant, the knowledge base, the playable demo and the deployment.

**Contents:** [Sign-in and roles](#sign-in-and-roles) ·
[Booking and scheduling](#booking-and-scheduling) ·
[Google Calendar, both directions](#google-calendar-both-directions) ·
[Notifications](#notifications) ·
[The customer's triage assistant](#the-customers-triage-assistant) ·
[Photos in the chat](#photos-in-the-chat) · [Knowledge base](#knowledge-base) ·
[The playable demo](#the-playable-demo) · [Deployment](#deployment)

## Sign-in and roles

Google OIDC is the only sign-in path, so its client is required configuration and every booking
or scheduling action needs a signed-in session. There are three roles — customer,
technician, and admin — and a role comes from the per-role edge that completed the sign-in, never
from client input. An admin approves a technician before they can be booked.

Signed out, every role's app opens on the same landing page: one card with the product's icon,
name and tagline, a one-line pitch and three numbered steps from the customer's side, a "More"
toggle that adds the details, and the "Sign in with Google" button. Under the button, a "Why sign
in with Google?" toggle explains why signing in with Google is safe and links to Google's own help
page; the same line ends with "Demo", the link to the [playable demo](#the-playable-demo), so a
phone's first screen shows it. On a browser's first visit the demo link flashes twice before the
sign-in button; on later visits the button flashes first. Links under the card invite a friend
through WhatsApp, with the app's own address under a free-use line and the demo's address in a
paragraph of its own, and open the source on GitHub. The app's top bar appears only after
sign-in.

## Booking and scheduling

- Customers book themselves, against a technician's real availability.
- **No double-booking is enforced by the database**, not by application checks: a GiST exclusion
  constraint rejects any overlapping appointment for the same technician.
- Availability subtracts per-technician working hours and time off, central holiday exclusions, and
  the technician's Google free/busy.
- Either side can reschedule or cancel; every booking action lands in an append-only audit.

## Google Calendar, both directions

- **Outbound:** every appointment is projected to the technician's calendar through a transactional
  outbox, so a calendar failure can never lose a booking that the database accepted.
- **Inbound:** a poll reconciles edits the technician made on Google's side.
- The customer is added as a **real guest**, so Google itself delivers the invite, updates, and
  cancellation.
- A guest declining or deleting the event cancels the appointment. A guest moving the event is
  validated against the technician's availability, and reverted with a notification when the new
  time is not bookable.
- The technician's event carries the triage summary laid out as HTML — the fault and symptoms and
  what to do first, then the equipment, suspected cause, and what has been ruled out.

## Notifications

An in-app feed for both parties, plus an email to the technician. Email is configured by the SMTP
settings and degrades gracefully when unset — the feed row is still written.

## The customer's triage assistant

**An assistant today, an agent on the way.** The model holds the conversation and marks when triage
is over; the code around it takes the one action that follows — opening the service call. The model
calls no tools; letting it act across the call lifecycle is what would make it an agent.

**Grounded in the knowledge base.** Every turn is embedded, the nearest chunks come back from
pgvector into the system prompt as reference material the model follows and cites by document name,
falling back to its own knowledge when nothing uploaded covers the topic. Retrieval repeats per
turn, because the topic can move mid-chat.

The query is the customer's message led by the equipment the assistant has identified, since a
message carries its own subject only sometimes: "what are the dimensions?" names no machine and
lands nowhere near the manual that answers it. The assistant names the equipment as soon as it can
tell — from a photo, a rating plate, or what the customer says — wrapping that name in a control
marker whose delimiters alone are stripped, so the customer reads the identification and can correct
it while the conversation keeps it for later queries. The latest name stands, so a guess off a
blurred photo gives way to the model number off the plate. The technician's summary is handed that
same identity rather than reaching its own verdict on the transcript, so the machine named on the
job and the machine the manuals were searched for cannot drift apart.

**Offering the document.** A turn whose retrieval landed well carries a link opening the original in
a new tab at the page its best-matching passage starts on, served by the one knowledge-base route
open past the back office. Two bars keep the offer honest, both stricter than what grounding needs,
because naming a document on screen claims the answer rests on it: a chunk counts only above a
cosine similarity of 0.45, and a document is offered only when at least two of its chunks clear
that. Measured against an elevator controller manual, questions it answers score 0.47-0.55 and
unrelated ones 0.21-0.25. The model still sees every retrieved chunk regardless of score, so the
link governs what the customer is shown, not what the assistant reads. Links are reported per
streamed turn and not stored with the transcript, so history reads back without them. The page comes
from offsets rather than from splitting the text page by page — extraction records where each page
begins, indexing where each chunk begins, and a lookup between the two gives a chunk its page — so
chunking, and with it retrieval, is exactly what it would be with no pages at all.

**One answerable question at a time.** The assistant names what it suspects and lets the customer
confirm or deny it ("do you see anything built up on the rail?") rather than sending them off to
observe and report, since a denial rules the suspicion out just as well. Questions stay open only
where no yes or no could carry the answer — a model number, an error code, a reading — and a message
prescribing a step ends by asking after that step's result ("did cleaning the rail stop the
juddering?"), so a suggestion never leaves the customer with an instruction and nothing to answer.

A plain yes/no question gets tappable Yes and No buttons, with a Send tick-box beside them that is
on by default: a tap answers in one turn, or, cleared, drops the word into the composer to be
qualified — "Yes, on the control box". Either way a tap folds in anything already typed rather than
stranding it, and answering retires the buttons so a second tap cannot stack a second answer.

The question is marked in place, like the equipment name: the delimiters are stripped before storing
and reported as offsets into the visible text on the turn's final SSE frame, so the browser learns
from data both that buttons belong on this turn and where to bold the question. Written as part of
the question, they cannot be missing from one the model has finished writing; sitting mid-reply,
each is removed where it stands so the question streams as it is written rather than in one lump at
the end. History carries no offsets, so it shows neither buttons nor emphasis.

**Configuration and safety.** The chat appears when `ASSIST_MODEL` and its provider's API key are
set; unset, the customer sees the plain description form instead, and switching between an Anthropic
and an OpenAI model is a config change, not a code change. The assistant suggests only steps that
are safe for a customer to try — never gas, mains wiring, refrigerant, or working at height. A
disclaimer saying so, and stating that the assistant answers from the uploaded documents, falls back
on training data where none covers the question, and is to be checked rather than followed, is shown
before a customer first reaches their dashboard. Continuing needs a ticked confirmation recorded on
the account (`app_user.assist_disclaimer_accepted_at`) rather than in browser storage, so a customer
is asked once rather than once per device — even where `ASSIST_MODEL` is unset.

A conversation ends one of three ways:

- **Solved** — the customer confirms the problem is fixed.
- **Escalated** — the assistant asks first, as a yes/no question, whether to book a visit; only a
  Yes opens the service call carrying the summary, and the customer books through the usual flow
  from there. A No stays in the conversation for one more try or a late correction, though a
  declined safety escalation reopens nothing unsafe.
- **Closed** — never an equipment fault, or the customer asked to stop; asking to leave books
  nothing. Both the assistant and an End chat button can close one.

The summary is **stored as structure, not prose**: the service call keeps the fields as JSON, and
one layout definition drives the calendar event's HTML, the appointment card, and the notification
email.

Around the edges: a conversation that runs long escalates on its own, without the booking question,
because each turn re-sends the whole exchange and a customer still stuck that far in needs a visit;
one left quiet for 24 hours is retired; a customer has at most one active conversation, enforced by
a partial unique index; replies stream and survive a page reload; ended conversations stay readable,
newest first; and a conversation nobody typed into never appears. Opening a service call never
depends on the assistant — a turn the model cannot answer offers the plain description form instead.

## Photos in the chat

A customer can attach up to five photos per conversation (JPEG, PNG, or WebP, 5 MB each) — a rating
plate, a display error code, the state of a part.

- The assistant never sees the original: it gets a downscaled, EXIF-stripped copy (long edge
  1280px), reads what it shows, and quotes back a model number or error code it can make out.
- It stops suggesting steps and escalates the moment a photo shows a risk signal — scorch marks,
  exposed wiring, water near electrics, gas fittings.
- Originals live in the bundled object-store service (RustFS); Postgres keeps only metadata rows,
  never photo bytes.
- Every non-escalated ending reclaims the conversation's photos. For a 24-hour retirement that
  reclamation is lazy, done when the customer next opens the chat, not by a background job.
- An escalated ending carries the sent photos onto the service call as attachments, shown as preview
  thumbnails on the technician's appointment card. The original is downloadable by the call's
  customer, a technician with an appointment on the call, or an admin — no one else.
- Calendar events carry the call's text summary, never a photo.
- Both the images and the problem text are sent to the configured chat-model provider, the same
  third-party posture as the rest of the chat.

## Knowledge base

The back office uploads the documents the assistant answers from. An upload is chunked, embedded,
and indexed into pgvector; a byte-identical re-upload is rejected rather than indexed twice; and the
panel stays usable as the library grows.

## The playable demo

`demo.html` plays one recorded run on the real screens of the three apps, with no stack running
and no sign-in, at https://erancha.github.io/field-service-management/demo.html and beside the
app on every stack's edge. It starts by itself and runs six acts in two scenes. On a wide
screen each person works on their own device: the back office on a tablet, joined by the
technician's phone once the technician's first act begins, then the customer's phone beside the
technician's and the customer's calendars while the customer books. The device in use runs the
app, and each other device keeps the last screen its person left. On a phone, the device in use
fills the screen. Each person signs in on their first act only:

1. **Back office loads the knowledge base**: signs in, uploads one more manual and watches it
   move through its ingest states, then opens the document list the assistant answers from.
2. **Technician asks for access**: signs in and waits on the screen that holds an unapproved
   technician.
3. **Back office approves the technician**: the request waits in the back office's list, beside
   the technician's waiting screen, until the back office approves it.
4. **Technician connects the calendar**: the waiting screen admits the technician by itself when
   the approval arrives, then the technician saves a phone number and connects Google Calendar.
5. **Customer books a visit**: signs in, accepts the assistant's limits, enters an address and a
   phone number, attaches a photo to the first line of a triage chat, answers until the assistant
   escalates to a visit and books a slot. The visit appears in both calendars as it is booked.
6. **The visit lands in both calendars**: the customer's schedule lists the visit, and the
   calendars beside the phone are set forward, with the visit on the technician's and on the
   customer's.

A bar, the same as on the other demo pages, offers play, pause and resume in one button, speed
(1× or 2×) and arrows to the previous and the next act, with the time played of the run's length
and a progress line under it; once the run ends, the button replays it. While the run plays the app ignores the visitor's clicks and keys, so it cannot be derailed; only the Tab
key still moves focus, so a keyboard visitor can reach the bar. The end of the run frees the app.
After that the visitor can click around, and anything only a server could do (a new chat,
another photo, a cancellation, opening a source document) answers "Not available in the demo."

Google's own screens are plain cards over the device that left for Google, saying what Google
shows at that step: the account chooser names the role signing in and the consent lists the two
permissions the app asks for. The two
calendars show the visit's day, its title, time and address, and no other event, since the run
records none. Before each click the control is ringed for a moment, each reply stays on screen
long enough to read, and each act's result stays a few seconds. The names, addresses and email
addresses in the run are made up. [The playable demo](demo.md) describes how the page is
built.

## Deployment

`./scripts/deploy.sh` runs the whole stack locally in Docker
([Getting started](../README.md#getting-started)). `./scripts/deploy.sh --ec2` serves the three
role apps publicly from an EC2 instance, each over HTTPS at a CloudFront
distribution of its own ([Development & deployment](development.md#deployment-scripts-scripts)).
