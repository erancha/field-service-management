"""demo-fixture.sh records the demo's fixture; its run is tested here against a fake stack."""

import base64
import importlib.util
import io
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import pytest
from itsdangerous import TimestampSigner
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
_spec = importlib.util.spec_from_file_location(
    "demo_fixture", ROOT / "scripts" / "tools" / "demo_fixture.py"
)
assert _spec is not None and _spec.loader is not None
demo_fixture = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(demo_fixture)
RunError = demo_fixture.RunError

REAL = {
    "customer": {
        "user_id": "c-1",
        "email": "real.customer@gmail.com",
        "name": "Avi Mizrahi",
        "display_name": None,
        "address": "7 Herzl St, Haifa",
        "phone": "052-123-4567",
    },
    "technician": {
        "user_id": "t-1",
        "email": "real.tech@gmail.com",
        "name": "Ben Katz",
        "display_name": "Benny",
        "address": None,
        "phone": "054-765-4321",
    },
    "backoffice": {
        "user_id": "a-1",
        "email": "boss@example.org",
        "name": "Rina Boss",
        "display_name": None,
        "address": None,
        "phone": None,
    },
}
CALENDAR = "realcalendarid@group.calendar.google.com"
SECRET = "s3cr3t-session-key-of-the-fake-stack"
QUESTION_REPLY = "Does the lift beep? Is it on?"
SERVICE_CALL = {"id": "sc-1", "description": "Avi Mizrahi reports a lift fault"}


def jpeg(size=(8, 8), exif=False, comment=b""):
    buffer = io.BytesIO()
    image = Image.new("RGB", size, "gray")
    if exif:
        data = Image.Exif()
        data[0x010F] = "Camera Maker"
        image.save(buffer, "JPEG", exif=data, comment=comment)
    else:
        image.save(buffer, "JPEG", comment=comment)
    return buffer.getvalue()


def noisy_jpeg():
    image = Image.frombytes("RGB", (1000, 1000), os.urandom(1000 * 1000 * 3))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=95)
    return buffer.getvalue()


PHOTO = demo_fixture.Photo("lift.jpg", b"original photo bytes", "image/jpeg")


def person(role):
    return {
        **REAL[role],
        "role": demo_fixture.DB_ROLE[role],
        "role_status": "APPROVED",
        "assist_disclaimer_accepted_at": None,
    }


def frame(event, payload):
    return f"event: {event}\ndata: {json.dumps(payload)}\n\n"


def answer(reply, status="ACTIVE", question=False, service_call=None):
    start = reply.index("Is it on?") if question else 0
    done = {
        "status": status,
        "question": {"start": start, "end": start + 9} if question else None,
        "service_call": service_call,
        "sources": [],
    }
    return (
        frame("token", {"text": reply[:5]})
        + frame("token", {"text": reply[5:]})
        + frame("done", done)
    )


class FakeStack:
    """Answers the run's calls from canned data; chats follows the script of answers."""

    def __init__(self, answers, **overrides):
        self.answers = list(answers)
        self.messages = []
        self.photo_ids = []
        self.uploads = []
        self.requests = []
        self.params = []
        self.profiles = {}
        self.polls = 0
        self.event_after = 2
        self.overrides = overrides
        self.clock = datetime(2026, 12, 7, 8, 30, 5, tzinfo=timezone.utc)

    def healthy(self, role):
        return self.overrides.get("healthy", True)

    def users(self):
        users = [
            {"id": REAL[r]["user_id"], "email": REAL[r]["email"], "name": REAL[r]["name"],
             "role": demo_fixture.DB_ROLE[r], "role_status": "APPROVED"}
            for r in REAL
        ]  # fmt: skip
        return users + self.overrides.get("extra_users", [])

    def upcoming_appointments(self, customer_id):
        return self.overrides.get("upcoming", 0)

    def active_conversations(self, customer_id):
        return self.overrides.get("active", 0)

    def calendar_id(self, technician_id):
        return self.overrides.get("calendar", CALENDAR)

    def external_event_id(self, appointment_id):
        self.polls += 1
        return "google-event" if self.polls > self.event_after else None

    def call(self, who, method, path, params=None, body=None):
        self.requests.append((who.role, method, path))
        self.params.append((path, params))
        slot = {
            "start": "2026-12-08T09:00:00Z",
            "end": "2026-12-08T10:00:00Z",
            "technician_id": "t-1",
            "technician_name": "Ben Katz",
        }
        appointment = {
            "id": "ap-1", "service_call_id": "sc-1", "technician_id": "t-1", "customer_id": "c-1",
            "start": slot["start"], "end": slot["end"], "status": "SCHEDULED", "details": None,
            "external_event_id": None, "created_at": "x", "updated_at": "x",
        }  # fmt: skip
        match (method, path):
            case ("GET", "/api/availability/pool"):
                return {"slots": [] if self.overrides.get("no_slots") else [slot]}
            case ("POST", "/api/assist/conversations"):
                return {"id": "conv-1", "status": "ACTIVE", "messages": []}
            case ("POST", "/api/appointments"):
                assert body["start"] == slot["start"]
                return appointment
            case ("GET", "/api/appointments/upcoming"):
                return {"items": [{**appointment, "problem": SERVICE_CALL["description"],
                                   "headline": "Lift fault", "summary": None,
                                   "technician_name": "Ben Katz", "customer_name": "Avi Mizrahi",
                                   "address": "7 Herzl St, Haifa", "photos": []}]}  # fmt: skip
            case ("GET", "/auth/me"):
                return {
                    **person(who.role),
                    **self.overrides.get("profile", {}).get(who.role, {}),
                }
            case ("GET", "/api/kb/status"):
                return {"enabled": True, "embedding_model": "m", "needs_reindex": False}
            case ("GET", "/api/kb/documents"):
                if self.overrides.get("no_documents"):
                    return []
                return [
                    {"id": f"d{i}", "filename": f"{i}.pdf", "size_bytes": 10, "chunk_count": n,
                     "uploaded_at": f"2026-12-0{i}T08:00:00Z", "media_type": "x"}
                    for i, n in ((2, 40), (1, 8))
                ]  # fmt: skip
            case ("POST", "/auth/me/assist-disclaimer"):
                return person(who.role)
        raise AssertionError(f"unexpected call {method} {path}")

    def upload_photo(self, who, conversation_id, photo):
        self.uploads.append(photo)
        return {"id": "ph-1", "filename": photo.filename, "media_type": "image/jpeg",
                "size_bytes": len(photo.content)}  # fmt: skip

    def download_photo(self, who, conversation_id, photo_id):
        assert photo_id == "ph-1"
        return self.overrides.get("rendition", jpeg())

    def chat(self, who, conversation_id, text, photo_ids):
        self.messages.append(text)
        self.photo_ids.append(photo_ids)
        return self.answers.pop(0)

    def utcnow(self):
        return self.clock

    def sleep(self, seconds):
        self.clock = self.clock.replace(second=self.clock.second + 1)


def test_session_cookie_round_trips_through_the_signer():
    value = demo_fixture.session_cookie(SECRET, "u-1", "a@b.example")
    data = TimestampSigner(SECRET).unsign(value, max_age=60)
    assert json.loads(base64.b64decode(data)) == {
        "user_id": "u-1",
        "email": "a@b.example",
    }


def test_event_stream_is_split_into_token_texts_and_the_done_payload():
    tokens, done = demo_fixture.parse_event_stream(
        answer("Hello there", status="ESCALATED", service_call=SERVICE_CALL)
    )
    assert tokens == ["Hello", " there"]
    assert done["service_call"] == SERVICE_CALL


@pytest.mark.parametrize("body", [frame("token", {"text": "a"}), frame("bogus", {})])
def test_event_stream_without_a_done_frame_or_with_an_unknown_one_fails(body):
    with pytest.raises(RunError):
        demo_fixture.parse_event_stream(body)


def test_run_says_its_lines_in_order_whatever_is_asked_then_insists():
    stack = FakeStack(
        [
            answer("Tell me more about it"),
            answer(QUESTION_REPLY, question=True),
            answer("Reset the emergency stop"),
            answer("Booking now", status="ESCALATED", service_call=SERVICE_CALL),
        ]
    )
    run = demo_fixture.record(stack, None, PHOTO)
    assert stack.messages == [
        demo_fixture.CUSTOMER_OPENING,
        *demo_fixture.CUSTOMER_FOLLOW_UPS,
        demo_fixture.CUSTOMER_INSISTENCE,
    ]
    assert [t["reply"] for t in run.turns][1] == QUESTION_REPLY
    assert run.recorded_at == "2026-12-07T08:30:05Z"
    assert run.conversation_id == "conv-1"
    assert run.upcoming["id"] == "ap-1"
    assert stack.polls == 3


def test_run_stops_when_the_escalation_comes_on_the_last_allowed_turn():
    answers = [answer(QUESTION_REPLY, question=True)] * (demo_fixture.MAX_TURNS - 1)
    stack = FakeStack(
        answers + [answer("Done", status="ESCALATED", service_call=SERVICE_CALL)]
    )
    assert len(demo_fixture.record(stack, None, PHOTO).turns) == demo_fixture.MAX_TURNS
    assert stack.messages[-2:] == [demo_fixture.CUSTOMER_INSISTENCE] * 2


def test_run_fails_after_eight_turns_without_a_service_call():
    stack = FakeStack([answer(QUESTION_REPLY, question=True)] * demo_fixture.MAX_TURNS)
    with pytest.raises(RunError, match="no service call after 8 turns"):
        demo_fixture.record(stack, None, PHOTO)
    assert ("customer", "POST", "/api/appointments") not in stack.requests


def test_run_fails_when_the_calendar_event_never_appears():
    stack = FakeStack([answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)])
    stack.event_after = 10**6
    with pytest.raises(RunError, match="calendar event was not written"):
        demo_fixture.record(stack, None, PHOTO)


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"healthy": False}, "does not answer /health"),
        ({"upcoming": 1}, "upcoming appointment"),
        ({"active": 1}, "active conversation"),
        ({"calendar": None}, "reconnect the calendar at localhost:8001"),
        ({"no_slots": True}, "reconnect the calendar at localhost:8001"),
        ({"no_documents": True}, "knowledge base holds no document"),
        ({"profile": {"customer": {"phone": None}}}, "no phone; fill the profile at localhost:8002"),
        (
            {"profile": {"customer": {"address": ""}}},
            "no address; fill the profile at localhost:8002",
        ),
        (
            {"profile": {"technician": {"phone": None}}},
            "no phone; fill the profile at localhost:8001",
        ),
        (
            {"extra_users": [{"id": "c-2", "email": "x@y.z", "name": "X", "role": "CUSTOMER",
                              "role_status": "APPROVED"}]},
            "--customer",
        ),
    ],
)  # fmt: skip
def test_preconditions_name_the_fix_before_any_chat(overrides, message):
    stack = FakeStack([], **overrides)
    with pytest.raises(RunError, match=re.escape(message)):
        demo_fixture.record(stack, None, PHOTO)
    assert stack.messages == []


def recorded_fixture():
    stack = FakeStack(
        [answer(f"Avi Mizrahi, {CALENDAR} real.tech@gmail.com", status="ESCALATED",
                service_call=SERVICE_CALL)]
    )  # fmt: skip
    return demo_fixture.build_fixture(demo_fixture.record(stack, None, PHOTO))


def test_build_fixture_has_every_key_of_the_fixture_interface():
    interface = (ROOT / "frontend" / "src" / "demo" / "fixture.ts").read_text()
    body = interface.split("export interface Fixture {")[1].split("\n}")[0]
    keys = re.findall(r"^  (\w+): ", body, re.MULTILINE)
    fixture = recorded_fixture()
    assert sorted(fixture) == sorted(keys)
    assert "external_event_id" not in fixture["appointment"]
    assert [d["id"] for d in fixture["documents"]] == ["d1", "d2"]
    progress = fixture["upload"]["progress"]
    assert [s["phase"] for s in progress] == ["extracting"] * 4 + ["indexing"] * 4
    assert progress[-1] == {"phase": "indexing", "done": 40, "total": 40}


def test_scrub_replaces_every_real_detail_of_the_people_and_the_calendar():
    scrubbed = demo_fixture.scrub(recorded_fixture(), ["boss@example.org"])
    text = json.dumps(scrubbed)
    for real in [
        *(v for p in REAL.values() for k, v in p.items() if k != "user_id" and v),
        CALENDAR,
    ]:
        assert real not in text
    people = scrubbed["people"]
    assert people["customer"]["email"] == "customer@demo.example"
    assert people["customer"]["name"] == "Dana Levi"
    assert people["technician"]["display_name"] == "Yossi Cohen"
    assert people["technician"]["phone"] == "050-555-0101"
    assert people["customer"]["phone"] == "050-555-0102"
    assert people["customer"]["address"] == "12 HaYarkon St, Tel Aviv"
    assert people["backoffice"]["name"] == "Back office"
    assert scrubbed["calendar_id"] == "demo-calendar"
    assert scrubbed["upcoming"]["customer_name"] == "Dana Levi"
    assert scrubbed["turns"][0]["reply"].startswith(
        "Dana Levi, demo-calendar technician@demo"
    )
    assert scrubbed["conversation_id"] == "conv-1"


def test_scrub_raises_when_a_private_value_survives_in_a_chat_line():
    fixture = recorded_fixture()
    fixture["turns"][0]["customer_text"] = "my key is sk-live-12345 ok"
    with pytest.raises(RunError, match=r"turns\[0\]\.customer_text"):
        demo_fixture.scrub(fixture, ["sk-live-12345"])


def test_scrub_raises_on_an_email_that_is_not_a_demo_address():
    fixture = recorded_fixture()
    fixture["turns"][0]["reply"] = "write to someone@else.com"
    with pytest.raises(RunError, match="email address"):
        demo_fixture.scrub(fixture, [])


def test_scrub_error_never_holds_the_private_value():
    fixture = recorded_fixture()
    fixture["turns"][0]["reply"] = "token sk-live-12345"
    with pytest.raises(RunError) as error:
        demo_fixture.scrub(fixture, ["sk-live-12345"])
    assert "sk-live-12345" not in str(error.value)


def test_private_setting_values_skip_blank_and_placeholder_values(monkeypatch):
    monkeypatch.setenv("A", "keep")
    monkeypatch.setenv("B", "")
    monkeypatch.setenv("C", "<fill me>")
    assert demo_fixture.private_setting_values(["A", "B", "C"], [], []) == ["keep"]


def test_write_fixture_replaces_the_target_with_pretty_json_and_leaves_no_temp_file(
    tmp_path,
):
    target = tmp_path / "fixture.json"
    target.write_text("old")
    demo_fixture.write_fixture({"a": [1]}, target)
    assert target.read_text() == '{\n  "a": [\n    1\n  ]\n}\n'
    assert list(tmp_path.iterdir()) == [target]


def test_slot_query_is_the_apps_in_the_stack_time_zone_with_five_slots():
    stack = FakeStack([answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)])
    stack.clock = datetime(2026, 12, 7, 22, 30, tzinfo=timezone.utc)
    demo_fixture.record(stack, None, PHOTO)
    pools = [
        params for path, params in stack.params if path == "/api/availability/pool"
    ]
    assert (
        pools == [{"date_from": "2026-12-08", "date_to": "2026-12-14", "limit": 5}] * 2
    )


def test_failure_after_the_booking_says_the_booking_stays():
    stack = FakeStack([answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)])
    stack.event_after = 10**6
    with pytest.raises(RunError) as error:
        demo_fixture.record(stack, None, PHOTO)
    assert (
        "the booking at 2026-12-08T09:00:00Z stays in the technician's calendar"
        in str(error.value)
    )
    assert "cancel it in the customer app before running again" in str(error.value)


def test_scrub_failure_after_the_booking_says_the_booking_stays():
    stack = FakeStack(
        [answer("key sk-live-12345", status="ESCALATED", service_call=SERVICE_CALL)]
    )
    with pytest.raises(RunError, match="booking at 2026-12-08T09:00:00Z stays"):
        demo_fixture.record_fixture(stack, None, ["sk-live-12345"], PHOTO)


def test_failure_before_the_booking_does_not_mention_one():
    stack = FakeStack([answer(QUESTION_REPLY, question=True)] * demo_fixture.MAX_TURNS)
    with pytest.raises(RunError) as error:
        demo_fixture.record(stack, None, PHOTO)
    assert "stays in the technician's calendar" not in str(error.value)


def test_a_short_name_does_not_rewrite_a_longer_word():
    fixture = recorded_fixture()
    fixture["people"]["technician"]["display_name"] = "Ben"
    fixture["turns"][0]["reply"] = "Benjamin asked, and Ben came."
    scrubbed = demo_fixture.scrub(fixture, [])
    assert scrubbed["turns"][0]["reply"] == "Benjamin asked, and Yossi Cohen came."


def test_question_offsets_still_mark_the_question_after_a_replacement():
    fixture = recorded_fixture()
    reply = "Avi Mizrahi, is the lift on? Is it beeping?"
    start = reply.index("Is it beeping?")
    fixture["turns"][0]["reply"] = reply
    fixture["turns"][0]["done"]["question"] = {"start": start, "end": len(reply)}
    scrubbed = demo_fixture.scrub(fixture, [])["turns"][0]
    span = scrubbed["done"]["question"]
    assert scrubbed["reply"][span["start"] : span["end"]] == "Is it beeping?"
    assert span["start"] != start


def test_a_question_that_holds_a_name_is_found_in_the_changed_reply():
    fixture = recorded_fixture()
    reply = "Hello. Is it on, Avi Mizrahi?"
    fixture["turns"][0]["reply"] = reply
    fixture["turns"][0]["done"]["question"] = {"start": 7, "end": len(reply)}
    scrubbed = demo_fixture.scrub(fixture, [])["turns"][0]
    span = scrubbed["done"]["question"]
    assert scrubbed["reply"][span["start"] : span["end"]] == "Is it on, Dana Levi?"


def test_a_params_value_the_app_returns_is_not_private_but_a_params_address_is(
    monkeypatch,
):
    monkeypatch.setenv("ASSIST_EMBEDDINGS", "text-embedding-3-small")
    monkeypatch.setenv("ADMIN_EMAILS", "Owner@demo.example, other@demo.example")
    monkeypatch.setenv("LICENSE_CONTACT", "sales@demo.example")
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:pw@db/x")
    private = demo_fixture.private_setting_values(
        ["DATABASE_URL"],
        ["ASSIST_EMBEDDINGS", "ADMIN_EMAILS", "LICENSE_CONTACT"],
        ["LICENSE_CONTACT"],
    )
    assert private == [
        "postgresql://u:pw@db/x",
        "Owner@demo.example",
        "other@demo.example",
    ]
    fixture = recorded_fixture()
    fixture["kb_status"]["embedding_model"] = "text-embedding-3-small"
    assert demo_fixture.scrub(fixture, private)["kb_status"]["embedding_model"] == (
        "text-embedding-3-small"
    )
    fixture["turns"][0]["customer_text"] = "ask owner@demo.example"
    with pytest.raises(RunError, match=r"turns\[0\]\.customer_text"):
        demo_fixture.scrub(fixture, private)


def test_error_text_holds_the_status_and_the_servers_detail():
    import httpx

    assert demo_fixture.error_text(
        httpx.Response(409, json={"detail": "Conversation closed"})
    ) == ("409 Conversation closed")
    assert (
        demo_fixture.error_text(httpx.Response(502, text="bad gateway"))
        == "502 bad gateway"
    )


def test_a_real_surname_equal_to_a_word_of_a_demo_name_scrubs_cleanly():
    fixture = recorded_fixture()
    fixture["people"]["customer"]["display_name"] = "Levi"
    fixture["turns"][0]["reply"] = "Thanks Levi, and Ben Katz"
    scrubbed = demo_fixture.scrub(fixture, [])
    assert scrubbed["turns"][0]["reply"] == "Thanks Dana Levi, and Yossi Cohen"
    assert scrubbed["people"]["customer"]["display_name"] == "Dana Levi"


def test_a_secret_next_to_a_demo_value_still_raises():
    fixture = recorded_fixture()
    fixture["turns"][0]["reply"] = "Ben Katz sk-live-12345"
    with pytest.raises(RunError, match=r"turns\[0\]\.reply"):
        demo_fixture.scrub(fixture, ["sk-live-12345"])


class ConnectionLost(Exception):
    pass


def test_a_non_run_error_after_the_booking_still_says_the_booking_stays():
    stack = FakeStack([answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)])

    def broken(appointment_id):
        raise ConnectionLost("psql went away")

    stack.external_event_id = broken
    with pytest.raises(RunError) as error:
        demo_fixture.record(stack, None, PHOTO)
    message = str(error.value)
    assert "ConnectionLost: psql went away" in message
    assert (
        "the booking at 2026-12-08T09:00:00Z stays in the technician's calendar"
        in message
    )
    assert isinstance(error.value.__cause__, ConnectionLost)


def test_the_photo_is_uploaded_before_the_chat_and_sent_with_the_first_line_only():
    stack = FakeStack(
        [
            answer("Tell me more"),
            answer("Booking now", status="ESCALATED", service_call=SERVICE_CALL),
        ]
    )
    demo_fixture.record(stack, None, PHOTO)
    assert stack.uploads == [PHOTO]
    assert stack.photo_ids == [["ph-1"], []]


def test_the_photo_is_recorded_as_the_app_returned_it_with_its_image():
    stack = FakeStack(
        [answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)],
        rendition=jpeg((16, 16)),
    )
    run = demo_fixture.record(stack, None, PHOTO)
    fixture = demo_fixture.build_fixture(run)
    assert fixture["photo"] == {
        "id": "ph-1",
        "filename": "lift.jpg",
        "size_bytes": len(PHOTO.content),
    }
    assert Image.open(io.BytesIO(run.photo_image)).size == (16, 16)


def test_record_fixture_returns_the_image_beside_the_scrubbed_fixture():
    stack = FakeStack([answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)])
    fixture, image = demo_fixture.record_fixture(stack, None, [], PHOTO)
    assert fixture["photo"]["id"] == "ph-1"
    assert Image.open(io.BytesIO(image)).size == (8, 8)


def test_a_missing_photo_file_stops_naming_the_fix(tmp_path):
    with pytest.raises(RunError, match=r"does not exist; .*--photo <file>"):
        demo_fixture.load_photo(tmp_path / "absent.jpg")


def test_a_photo_file_is_read_with_its_name(tmp_path):
    path = tmp_path / "lift.jpg"
    path.write_bytes(b"bytes")
    assert demo_fixture.load_photo(path) == demo_fixture.Photo("lift.jpg", b"bytes", "image/jpeg")


def test_a_photo_file_that_is_not_an_image_stops_before_any_request(tmp_path):
    path = tmp_path / "notes.txt"
    path.write_text("x")
    with pytest.raises(RunError, match="not a JPEG, PNG or WebP image file.*--photo <file>"):
        demo_fixture.load_photo(path)


def test_an_image_above_the_size_limit_stops_before_the_booking_naming_its_size():
    stack = FakeStack(
        [answer("Ok", status="ESCALATED", service_call=SERVICE_CALL)], rendition=noisy_jpeg()
    )
    with pytest.raises(RunError, match=r"is \d+ bytes; the demo page takes at most 409600"):
        demo_fixture.record(stack, None, PHOTO)
    assert stack.messages == []
    assert ("customer", "POST", "/api/appointments") not in stack.requests


def test_no_metadata_of_any_kind_survives_in_the_served_image():
    buffer = io.BytesIO()
    exif = Image.Exif()
    exif[0x010F] = "Camera Maker"
    Image.new("RGB", (16, 16), "gray").save(
        buffer, "JPEG", exif=exif, comment=b"note-in-comment", xmp=b"<x:xmpmeta>xmp-note</x:xmpmeta>"
    )
    with_metadata = buffer.getvalue()
    source = Image.open(io.BytesIO(with_metadata))
    assert source.getexif() and source.info["comment"] and source.info["xmp"]
    for marker in (b"Camera Maker", b"note-in-comment", b"xmp-note"):
        assert marker in with_metadata

    stripped = demo_fixture.photo_image(with_metadata)

    result = Image.open(io.BytesIO(stripped))
    assert result.size == (16, 16)
    assert not result.getexif()
    assert not {"exif", "comment", "xmp", "icc_profile"} & set(result.info)
    for marker in (b"Camera Maker", b"note-in-comment", b"xmp-note"):
        assert marker not in stripped


def test_an_image_that_is_not_a_jpeg_stops():
    buffer = io.BytesIO()
    Image.new("RGB", (4, 4)).save(buffer, "PNG")
    with pytest.raises(RunError, match="not as a JPEG"):
        demo_fixture.photo_image(buffer.getvalue())
