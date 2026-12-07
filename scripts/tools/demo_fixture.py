"""Records the playable demo's fixture from a running local stack: one real triage chat with one
customer photo, one real booking, and the back office's knowledge base, scrubbed of every real
person's details.

The logic behind scripts/tools/demo-fixture.sh. The run, build_fixture, scrub and session_cookie
are pure; the network and the database sit behind the Stack protocol, whose one real
implementation (LocalStack) talks to the role apps over HTTP and to Postgres through psql in the
db container.

Core responsibilities:
- check_preconditions: names the person to record as and refuses a stack that cannot book
- load_photo / photo_image: read the customer's photo file; re-encode the rendition the app
  serves for it with no metadata, which the demo page shows
- record: runs the chat, the booking and the back office reads against a Stack
- build_fixture / scrub: shape the run as the demo's Fixture and remove every private value
- session_cookie: signs a session the way Starlette's session middleware reads it
"""

import argparse
import base64
import io
import json
import mimetypes
import os
import re
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from typing import Any, NamedTuple, Protocol

import httpx
from itsdangerous import TimestampSigner
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FIXTURE_PATH = ROOT / "frontend" / "src" / "demo" / "fixture.json"
PHOTO_IMAGE_PATH = ROOT / "frontend" / "src" / "demo" / "fixture-photo.jpg"
# The demo page bundles the photo, so the rendition the app serves must stay small.
MAX_PHOTO_IMAGE_BYTES = 400 * 1024
PHOTO_IMAGE_QUALITY = 85
PHOTO_MEDIA_TYPES = ("image/jpeg", "image/png", "image/webp")
PHOTO_KEYS = ("id", "filename", "size_bytes")

CUSTOMER_OPENING = (
    "Hi, the Bruno VPL-3100 platform lift beside our front steps stops about halfway up and "
    "beeps. It will not move until I turn the key off and on again."
)
# The customer's next lines, said in this order whatever the assistant asks: each volunteers
# the facts a triage asks for, and the second asks for the visit, which opens the service call.
CUSTOMER_FOLLOW_UPS = [
    "It always stops at the same spot. The rail is clean there, nothing is under the platform, "
    "the gate is closed and the emergency stop is pulled out. It started this morning; "
    "yesterday it worked fine.",
    "I pressed the emergency stop, waited five seconds and pulled it out again. It still "
    "stops halfway. Please send a technician.",
]
# Said on every turn after the follow-ups, until the service call opens or MAX_TURNS passes.
CUSTOMER_INSISTENCE = "I tried that and it still stops halfway. Please send a technician."
MAX_TURNS = 8
BOOKING_WINDOW_DAYS = 7
# The slot count BookFlow.tsx asks the pool for.
SLOT_COUNT = 5
# The time zone the stack computes slots in (platform/config.py DEFAULT_TIMEZONE).
STACK_TIMEZONE = ZoneInfo("Asia/Jerusalem")
CUSTOMER_APP = "localhost:8002"
TECHNICIAN_APP = "localhost:8001"
UPCOMING_LIMIT = 3
EVENT_WAIT_SECONDS = 30
KB_STEPS = 4
EXTRACT_SECONDS = 2
INDEX_SECONDS = 4

ROLE_KEYS = ("backoffice", "technician", "customer")
DB_ROLE = {"backoffice": "ADMIN", "technician": "TECHNICIAN", "customer": "CUSTOMER"}
DEMO_NAMES = {
    "customer": "Dana Levi",
    "technician": "Yossi Cohen",
    "backoffice": "Back office",
}
DEMO_PHONES = {
    "customer": "050-555-0102",
    "technician": "050-555-0101",
    "backoffice": "050-555-0100",
}
DEMO_ADDRESS = "12 HaYarkon St, Tel Aviv"
DEMO_CALENDAR_ID = "demo-calendar"
DEMO_DOMAIN = "demo.example"
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")

PERSONAL_FIELDS = ("email", "name", "display_name", "address", "phone")
APPOINTMENT_KEYS = (
    "id",
    "service_call_id",
    "technician_id",
    "customer_id",
    "start",
    "end",
    "status",
)
DOCUMENT_KEYS = ("id", "filename", "size_bytes", "uploaded_at", "chunk_count")


class RunError(Exception):
    """A precondition or a step of the run failed; the message names the fix."""


class Photo(NamedTuple):
    """The customer's photo file: its name, bytes and image media type."""

    filename: str
    content: bytes
    media_type: str


class Who(NamedTuple):
    """A person the run signs in as."""

    role: str
    user_id: str
    email: str


class Stack(Protocol):
    """What the run needs from the local stack."""

    def healthy(self, role: str) -> bool: ...

    def users(self) -> list[dict]:
        """Every user: id, email, name, role, role_status."""

    def upcoming_appointments(self, customer_id: str) -> int: ...

    def active_conversations(self, customer_id: str) -> int: ...

    def calendar_id(self, technician_id: str) -> str | None:
        """The technician's calendar when its connection is CONNECTED, else None."""

    def external_event_id(self, appointment_id: str) -> str | None: ...

    def call(
        self,
        who: Who,
        method: str,
        path: str,
        params: dict | None = None,
        body: dict | None = None,
    ) -> Any:
        """One JSON request to the role's app, signed in as who."""

    def upload_photo(self, who: Who, conversation_id: str, photo: Photo) -> dict:
        """The photo as the app answers its upload: id, filename, media_type, size_bytes."""

    def download_photo(self, who: Who, conversation_id: str, photo_id: str) -> bytes:
        """The preview rendition the app serves for the photo."""

    def chat(self, who: Who, conversation_id: str, text: str, photo_ids: list[str]) -> str:
        """The text/event-stream body the assistant answers one customer message with."""

    def utcnow(self) -> datetime: ...

    def sleep(self, seconds: float) -> None: ...


@dataclass
class RecordedRun:
    """Everything the run read from the stack, as the stack returned it."""

    recorded_at: str
    people: dict[str, dict]
    kb_status: dict
    documents: list[dict]
    conversation_id: str
    photo: dict
    photo_image: bytes
    turns: list[dict]
    slots: list[dict]
    appointment: dict
    upcoming: dict
    calendar_id: str


def session_cookie(secret: str, user_id: str, email: str) -> str:
    """The value of a session cookie that Starlette's SessionMiddleware accepts for the user."""
    payload = json.dumps({"user_id": user_id, "email": email}).encode("utf-8")
    return TimestampSigner(secret).sign(base64.b64encode(payload)).decode("utf-8")


def parse_event_stream(body: str) -> tuple[list[str], dict]:
    """The token texts and the done payload of one chat answer."""
    tokens: list[str] = []
    done: dict | None = None
    for frame in body.replace("\r\n", "\n").split("\n\n"):
        if not frame.strip():
            continue
        fields = dict(
            line.split(": ", 1)
            for line in frame.split("\n")
            if not line.startswith(":")
        )
        payload = json.loads(fields["data"])
        if fields["event"] == "token":
            tokens.append(payload["text"])
        elif fields["event"] == "done":
            if done is not None:
                raise RunError("the chat answer holds more than one done frame")
            done = payload
        else:
            raise RunError(f"the chat answer holds an unknown frame: {fields['event']}")
    if done is None:
        raise RunError(
            "the chat answer ended without a done frame; see the customer app's logs"
        )
    return tokens, done


def pick_people(stack: Stack, customer_email: str | None) -> dict[str, Who]:
    """The approved customer, technician and administrator to record as."""
    users = [u for u in stack.users() if u["role_status"] == "APPROVED"]
    chosen: dict[str, Who] = {}
    for role in ROLE_KEYS:
        found = [u for u in users if u["role"] == DB_ROLE[role]]
        if role == "customer" and customer_email is not None:
            found = [u for u in found if u["email"] == customer_email]
            if not found:
                raise RunError(
                    "no approved customer has the address given to --customer"
                )
        elif len(found) != 1:
            hint = "; name one with --customer <email>" if role == "customer" else ""
            raise RunError(
                f"the stack has {len(found)} approved {DB_ROLE[role]} users; the run needs "
                f"exactly one{hint}"
            )
        chosen[role] = Who(role, found[0]["id"], found[0]["email"])
    return chosen


def load_photo(path: Path) -> Photo:
    """The photo file the customer attaches; stops, naming the fix, when it is missing."""
    if not path.is_file():
        raise RunError(
            f"the photo {path} does not exist; add it there or name another with --photo <file>"
        )
    media_type = mimetypes.guess_type(path.name)[0]
    if media_type not in PHOTO_MEDIA_TYPES:
        raise RunError(
            f"the photo {path.name} is not a JPEG, PNG or WebP image file; "
            "name another with --photo <file>"
        )
    return Photo(path.name, path.read_bytes(), media_type)


def photo_image(rendition: bytes) -> bytes:
    """The app's rendition of the photo, re-encoded from its pixels alone so that no metadata of
    any kind (EXIF, comment, XMP, colour profile) is kept; fails above MAX_PHOTO_IMAGE_BYTES,
    since the demo page bundles it."""
    with Image.open(io.BytesIO(rendition)) as image:
        if image.format != "JPEG":
            raise RunError(f"the app served the photo as {image.format}, not as a JPEG")
        pixels = Image.frombytes(image.mode, image.size, image.tobytes())
    clean = io.BytesIO()
    pixels.save(clean, "JPEG", quality=PHOTO_IMAGE_QUALITY)
    rendition = clean.getvalue()
    if len(rendition) > MAX_PHOTO_IMAGE_BYTES:
        raise RunError(
            f"the photo the app serves is {len(rendition)} bytes; the demo page takes at most "
            f"{MAX_PHOTO_IMAGE_BYTES}; choose a smaller photo with --photo <file>"
        )
    return rendition


def booking_note(start: str) -> str:
    return (
        f"the booking at {start} stays in the technician's calendar; "
        "cancel it in the customer app before running again"
    )


def booked_error(error: Exception, start: str) -> RunError:
    """The failure after a booking, with the error's type when it is not the run's own."""
    reason = (
        str(error)
        if isinstance(error, RunError)
        else f"{type(error).__name__}: {error}"
    )
    return RunError(f"{reason}; {booking_note(start)}")


def pool_window(now: datetime) -> dict[str, str | int]:
    """The app's slot query: today and the next six days in the stack's time zone, five slots."""
    start = now.astimezone(STACK_TIMEZONE).date()
    return {
        "date_from": start.isoformat(),
        "date_to": (start + timedelta(days=BOOKING_WINDOW_DAYS - 1)).isoformat(),
        "limit": SLOT_COUNT,
    }


def check_preconditions(stack: Stack, customer_email: str | None) -> dict[str, Who]:
    """Stops with the fix named unless the stack can record; returns the people to sign in as."""
    for role in ROLE_KEYS:
        if not stack.healthy(role):
            raise RunError(
                f"the {role} app does not answer /health; start the stack: ./scripts/deploy.sh"
            )
    people = pick_people(stack, customer_email)
    customer, technician = people["customer"], people["technician"]
    if stack.upcoming_appointments(customer.user_id):
        raise RunError(
            "the customer has an upcoming appointment; cancel it in the customer app"
        )
    if stack.active_conversations(customer.user_id):
        raise RunError(
            "the customer has an active conversation; end it in the customer app"
        )
    if stack.calendar_id(technician.user_id) is None:
        raise RunError(
            "the technician's calendar is not connected; reconnect the calendar at localhost:8001"
        )
    for who, app, fields in (
        (customer, CUSTOMER_APP, ("address", "phone")),
        (technician, TECHNICIAN_APP, ("phone",)),
    ):
        profile = stack.call(who, "GET", "/auth/me")
        for field in fields:
            if not profile[field]:
                raise RunError(
                    f"the {who.role} has no {field}; fill the profile at {app}"
                )
    if not stack.call(people["backoffice"], "GET", "/api/kb/documents"):
        raise RunError(
            "the knowledge base holds no document; upload one in the back office"
        )
    pool = stack.call(
        customer, "GET", "/api/availability/pool", pool_window(stack.utcnow())
    )
    if not pool["slots"]:
        raise RunError(
            "no slot is free in the next 7 days; reconnect the calendar at localhost:8001"
        )
    return people


def record(stack: Stack, customer_email: str | None, photo: Photo) -> RecordedRun:
    """Runs the chat with the photo on its first line, the booking and the back office reads;
    makes one real booking."""
    people = check_preconditions(stack, customer_email)
    customer, technician, admin = (
        people["customer"],
        people["technician"],
        people["backoffice"],
    )
    calendar_id = stack.calendar_id(technician.user_id)
    assert calendar_id is not None

    stack.call(customer, "POST", "/auth/me/assist-disclaimer")
    conversation = stack.call(customer, "POST", "/api/assist/conversations")
    uploaded = stack.upload_photo(customer, conversation["id"], photo)
    image = photo_image(stack.download_photo(customer, conversation["id"], uploaded["id"]))
    turns: list[dict] = []
    follow_ups = iter(CUSTOMER_FOLLOW_UPS)
    text = CUSTOMER_OPENING
    service_call = None
    for turn_index in range(MAX_TURNS):
        photo_ids = [uploaded["id"]] if turn_index == 0 else []
        tokens, done = parse_event_stream(
            stack.chat(customer, conversation["id"], text, photo_ids)
        )
        turns.append({"customer_text": text, "reply": "".join(tokens), "done": done})
        service_call = done["service_call"]
        if service_call is not None:
            break
        if done["status"] != "ACTIVE":
            raise RunError(
                f"the conversation ended {done['status']} without a service call"
            )
        text = next(follow_ups, CUSTOMER_INSISTENCE)
    if service_call is None:
        raise RunError(
            f"no service call after {MAX_TURNS} turns; see the customer app's logs"
        )

    slots = stack.call(
        customer, "GET", "/api/availability/pool", pool_window(stack.utcnow())
    )["slots"]
    if not slots:
        raise RunError(
            "no slot is free in the next 7 days; reconnect the calendar at localhost:8001"
        )
    first = slots[0]
    recorded_at = stack.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    appointment = stack.call(
        customer,
        "POST",
        "/api/appointments",
        body={
            "service_call_id": service_call["id"],
            "technician_id": first["technician_id"],
            "start": first["start"],
            "end": first["end"],
        },
    )
    try:
        waited = 0
        while stack.external_event_id(appointment["id"]) is None:
            if waited >= EVENT_WAIT_SECONDS:
                raise RunError(
                    f"the calendar event was not written within {EVENT_WAIT_SECONDS} s; "
                    "check the worker: ./scripts/docker-helper.sh --logs worker"
                )
            stack.sleep(1)
            waited += 1
        upcoming = stack.call(
            customer, "GET", "/api/appointments/upcoming", {"limit": UPCOMING_LIMIT}
        )["items"]
        booked = [item for item in upcoming if item["id"] == appointment["id"]]
        if len(booked) != 1:
            raise RunError(
                "the booked appointment is missing from the customer's upcoming list"
            )

        return RecordedRun(
            recorded_at=recorded_at,
            people={
                role: stack.call(who, "GET", "/auth/me") for role, who in people.items()
            },
            kb_status=stack.call(admin, "GET", "/api/kb/status"),
            documents=stack.call(admin, "GET", "/api/kb/documents"),
            conversation_id=conversation["id"],
            photo={key: uploaded[key] for key in PHOTO_KEYS},
            photo_image=image,
            turns=turns,
            slots=slots,
            appointment=appointment,
            upcoming=booked[0],
            calendar_id=calendar_id,
        )
    except Exception as error:
        raise booked_error(error, first["start"]) from error


def upload_progress(chunk_count: int) -> list[dict]:
    """Four extracting steps, then four indexing steps ending at the document's chunk count."""
    extracting = [
        {"phase": "extracting", "done": step, "total": KB_STEPS}
        for step in range(1, KB_STEPS + 1)
    ]
    indexing = [
        {
            "phase": "indexing",
            "done": chunk_count * step // KB_STEPS,
            "total": chunk_count,
        }
        for step in range(1, KB_STEPS + 1)
    ]
    return extracting + indexing


def build_fixture(run: RecordedRun) -> dict:
    """The run as the demo's Fixture, still holding the real people's details."""
    documents = sorted(
        ({key: doc[key] for key in DOCUMENT_KEYS} for doc in run.documents),
        key=lambda doc: doc["uploaded_at"],
    )
    return {
        "recorded_at": run.recorded_at,
        "people": run.people,
        "kb_status": run.kb_status,
        "documents": documents,
        "upload": {
            "phase_seconds": {"extract": EXTRACT_SECONDS, "index": INDEX_SECONDS},
            "progress": upload_progress(documents[-1]["chunk_count"]),
        },
        "conversation_id": run.conversation_id,
        "photo": run.photo,
        "turns": run.turns,
        "slots": run.slots,
        "appointment": {key: run.appointment[key] for key in APPOINTMENT_KEYS},
        "upcoming": run.upcoming,
        "calendar_id": run.calendar_id,
    }


def replacements(fixture: dict) -> dict[str, str]:
    """Each real value of the people and the calendar mapped to its demo value."""
    mapping: dict[str, str] = {fixture["calendar_id"]: DEMO_CALENDAR_ID}
    for role, person in fixture["people"].items():
        demo = {
            "email": f"{role}@{DEMO_DOMAIN}",
            "name": DEMO_NAMES[role],
            "display_name": DEMO_NAMES[role],
            "address": DEMO_ADDRESS,
            "phone": DEMO_PHONES[role],
        }
        for field in PERSONAL_FIELDS:
            replacement = demo[field]
            original = person[field]
            if original is None:
                continue
            if mapping.setdefault(original, replacement) != replacement:
                raise RunError(
                    f"two people share the {field} value in {role}; give each their own"
                )
    return mapping


def walk(value: Any, change, path: str = "fixture") -> Any:
    if isinstance(value, str):
        return change(value, path)
    if isinstance(value, list):
        return [walk(item, change, f"{path}[{i}]") for i, item in enumerate(value)]
    if isinstance(value, dict):
        return {key: walk(item, change, f"{path}.{key}") for key, item in value.items()}
    return value


def whole_word_pattern(values: list[str]) -> re.Pattern[str]:
    """Matches any of the values, the longest first, only where no word character touches it."""
    ordered = sorted({v for v in values if v}, key=len, reverse=True)
    alternation = "|".join(re.escape(value) for value in ordered)
    return re.compile(rf"(?<!\w)(?:{alternation})(?!\w)", re.IGNORECASE)


def move_question_spans(original: dict, scrubbed: dict, replace) -> None:
    """Re-points each turn's done.question at the same words in the turn's changed reply."""
    for before, after in zip(original["turns"], scrubbed["turns"], strict=True):
        question = before["done"]["question"]
        if question is None or before["reply"] == after["reply"]:
            continue
        words = replace(before["reply"][question["start"] : question["end"]])
        hint = len(replace(before["reply"][: question["start"]]))
        start = (
            hint
            if after["reply"].startswith(words, hint)
            else after["reply"].find(words)
        )
        if start < 0:
            raise RunError(
                "the question of a turn cannot be found in its scrubbed reply"
            )
        after["done"]["question"] = {"start": start, "end": start + len(words)}


def scrub(fixture: dict, private_values: list[str]) -> dict:
    """The fixture with every real value replaced; raises when a private value survives.

    The real values are read from the fixture's own people and calendar_id, and replaced in one
    pass, as whole words. private_values are only checked for, case-insensitively, never named
    in an error.
    """
    mapping = {
        original.lower(): demo for original, demo in replacements(fixture).items()
    }
    originals = [
        person[field]
        for person in fixture["people"].values()
        for field in PERSONAL_FIELDS
    ]
    originals.append(fixture["calendar_id"])
    pattern = whole_word_pattern(list(mapping))
    demo_values = whole_word_pattern(list(mapping.values()))

    def replace(text: str, path: str = "") -> str:
        return pattern.sub(lambda match: mapping[match.group(0).lower()], text)

    result = walk(fixture, replace)
    move_question_spans(fixture, result, replace)
    survivors = whole_word_pattern([value for value in originals if value])
    secrets = [value.lower() for value in private_values if value]

    def check(text: str, path: str) -> str:
        for address in EMAIL.findall(text):
            if not address.endswith(f"@{DEMO_DOMAIN}"):
                raise RunError(
                    f"{path} holds an email address that is not a @{DEMO_DOMAIN} one"
                )
        unmasked = demo_values.sub("\0", text)
        if survivors.search(unmasked) or any(
            value in text.lower() for value in secrets
        ):
            raise RunError(
                f"{path} still holds a value from the settings or a real person"
            )
        return text

    walk(result, check)
    return result


def record_fixture(
    stack: Stack, customer_email: str | None, private_values: list[str], photo: Photo
) -> tuple[dict, bytes]:
    """The scrubbed fixture of one run and the photo image the demo page shows; a failure after
    the booking says the booking stays."""
    run = record(stack, customer_email, photo)
    try:
        return scrub(build_fixture(run), private_values), run.photo_image
    except Exception as error:
        raise booked_error(error, run.appointment["start"]) from error


def error_text(response: httpx.Response) -> str:
    """The status and the server's detail of a failed answer."""
    try:
        detail = response.json()["detail"]
    except (ValueError, KeyError, TypeError):
        detail = response.text[:200]
    return f"{response.status_code} {detail}"


class LocalStack:
    """The running Docker Compose stack: HTTP to the role apps, psql in the db container."""

    def __init__(
        self,
        secret: str,
        ports: dict[str, int],
        compose_files: list[str],
        postgres_user: str,
        postgres_db: str,
    ):
        self.secret = secret
        self.ports = ports
        files = [arg for file in compose_files for arg in ("-f", file)]
        self.psql_command = [
            "docker", "compose", *files, "exec", "-T", "db",
            "psql", "-U", postgres_user, "-d", postgres_db, "-At", "-v", "ON_ERROR_STOP=1",
            "-f", "-",
        ]  # fmt: skip

    def _client(self, who: Who) -> httpx.Client:
        cookie = session_cookie(self.secret, who.user_id, who.email)
        return httpx.Client(
            base_url=f"http://localhost:{self.ports[who.role]}",
            cookies={f"session_{who.role}": cookie},
            timeout=120,
        )

    def _query(self, sql: str, **variables: str) -> Any:
        flags = [
            arg
            for name, value in variables.items()
            for arg in ("-v", f"{name}={value}")
        ]
        command = self.psql_command[:-2] + flags + self.psql_command[-2:]
        done = subprocess.run(
            command, input=sql, capture_output=True, text=True, cwd=ROOT
        )
        if done.returncode != 0:
            raise RunError(f"a database query failed: {done.stderr.strip()}")
        return json.loads(done.stdout)

    def healthy(self, role: str) -> bool:
        try:
            return httpx.get(
                f"http://localhost:{self.ports[role]}/health", timeout=5
            ).is_success
        except httpx.TransportError:
            return False

    def users(self) -> list[dict]:
        return self._query(
            "select coalesce(json_agg(t), '[]') from "
            "(select id, email, name, role, role_status from app_user) t;"
        )

    def upcoming_appointments(self, customer_id: str) -> int:
        return self._query(
            "select count(*) from appointment where customer_id = :'id' "
            "and end_at > now() and status <> 'CANCELLED';",
            id=customer_id,
        )

    def active_conversations(self, customer_id: str) -> int:
        return self._query(
            "select count(*) from assist_conversation where customer_id = :'id' "
            "and status = 'ACTIVE';",
            id=customer_id,
        )

    def calendar_id(self, technician_id: str) -> str | None:
        return self._query(
            "select coalesce(to_json((select fsm_calendar_id from calendar_connection "
            "where technician_id = :'id' and status = 'CONNECTED')), 'null');",
            id=technician_id,
        )

    def external_event_id(self, appointment_id: str) -> str | None:
        return self._query(
            "select coalesce(to_json((select external_event_id from appointment "
            "where id = :'id')), 'null');",
            id=appointment_id,
        )

    def call(self, who, method, path, params=None, body=None):
        with self._client(who) as client:
            response = client.request(method, path, params=params, json=body)
        if response.is_error:
            raise RunError(
                f"{method} {path} as the {who.role} answered {error_text(response)}"
            )
        return response.json()

    def upload_photo(self, who, conversation_id, photo):
        path = f"/api/assist/conversations/{conversation_id}/photos"
        with self._client(who) as client:
            response = client.post(
                path, files={"file": (photo.filename, photo.content, photo.media_type)}
            )
        if response.is_error:
            raise RunError(f"POST {path} answered {error_text(response)}")
        return response.json()

    def download_photo(self, who, conversation_id, photo_id):
        path = f"/api/assist/conversations/{conversation_id}/photos/{photo_id}"
        with self._client(who) as client:
            response = client.get(path, params={"variant": "preview"})
        if response.is_error:
            raise RunError(f"GET {path} answered {error_text(response)}")
        return response.content

    def chat(self, who, conversation_id, text, photo_ids):
        path = f"/api/assist/conversations/{conversation_id}/messages"
        with self._client(who) as client:
            response = client.post(path, json={"text": text, "photo_ids": photo_ids})
        if response.is_error:
            raise RunError(f"POST {path} answered {error_text(response)}")
        return response.text

    def utcnow(self):
        return datetime.now(timezone.utc)

    def sleep(self, seconds):
        time.sleep(seconds)


def set_values(names: list[str]) -> list[str]:
    """The values of the named environment variables that are neither blank nor a placeholder."""
    values = [os.environ[name] for name in names]
    return [v for v in values if v and not (v.startswith("<") and v.endswith(">"))]


def private_setting_values(
    secret_names: list[str], private_names: list[str], published_names: list[str]
) -> list[str]:
    """What must not reach the fixture: every value of the secrets, and the email addresses of
    the private settings other than the published ones, as scripts/lib/settings-guard.sh does.
    """
    published = {v.lower() for v in set_values(published_names)}
    addresses = [a for v in set_values(private_names) for a in EMAIL.findall(v)]
    return set_values(secret_names) + [
        a for a in addresses if a.lower() not in published
    ]


def replace_file(content: bytes, target: Path) -> None:
    with tempfile.NamedTemporaryFile(
        dir=target.parent, prefix=target.name, suffix=".tmp", delete=False
    ) as handle:
        handle.write(content)
    os.replace(handle.name, target)


def write_fixture(fixture: dict, target: Path) -> None:
    text = json.dumps(fixture, indent=2, ensure_ascii=False) + "\n"
    replace_file(text.encode("utf-8"), target)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        description="Record the demo's fixture from the local stack"
    )
    parser.add_argument("--customer")
    parser.add_argument("--photo", type=Path, required=True)
    parser.add_argument("--port", action="append", required=True, metavar="ROLE=PORT")
    parser.add_argument("--compose-file", action="append", required=True)
    parser.add_argument("--db-user", required=True)
    parser.add_argument("--db-name", required=True)
    parser.add_argument("--secret-names", nargs="*", default=[])
    parser.add_argument("--private-names", nargs="*", default=[])
    parser.add_argument("--published-names", nargs="*", default=[])
    args = parser.parse_args(argv)
    try:
        photo = load_photo(args.photo)
    except RunError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    ports = {role: int(port) for role, port in (item.split("=") for item in args.port)}
    stack = LocalStack(
        os.environ["SESSION_SECRET"],
        ports,
        args.compose_file,
        args.db_user,
        args.db_name,
    )
    try:
        private = private_setting_values(
            args.secret_names, args.private_names, args.published_names
        )
        fixture, image = record_fixture(stack, args.customer, private, photo)
    except RunError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    replace_file(image, PHOTO_IMAGE_PATH)
    write_fixture(fixture, FIXTURE_PATH)
    print("Wrote frontend/src/demo/fixture.json and fixture-photo.jpg")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
