#!/usr/bin/env bash
# Record the playable demo's fixture, frontend/src/demo/fixture.json, from the local stack.
#
#   ./scripts/tools/demo-fixture.sh [--customer <email>] [--photo <file>] [--yes]
#
#   --customer <email>  the approved customer to record as; by default the stack's only one
#   --photo <file>      the photo the customer attaches to the first line of the chat; by default
#                       samples/photos/bruno-vpl-residential-platform-lift.jpg
#   --yes               skip the question before recording
#   -h, --help          show this help
#
# The run is one real triage chat as the customer, with the photo uploaded the way the chat
# screen does and sent with the first line, and one real booking in the technician's Google
# Calendar, then the back office's knowledge base reads. It also writes the image the app serves
# for the photo (with no metadata, at most 400 KB) as
# frontend/src/demo/fixture-photo.jpg. It asks to type 'record' first, since the booking is
# real; cancel the visit afterwards in the customer app.
#
# The stack must be running on this machine with exactly one approved customer (or --customer),
# one approved technician with a connected calendar and a free slot, and one administrator; the
# customer has no upcoming appointment and no active conversation. Each session is signed with
# the stack's SESSION_SECRET, which never leaves the process. Every real name, address, phone,
# email and the calendar's id is replaced before the file is written, and the run stops without
# writing when a value of secrets.sh, an email address of params.sh, or a real person's detail
# would survive.
#
# Examples:
#   ./scripts/tools/demo-fixture.sh
#   ./scripts/tools/demo-fixture.sh --customer someone@example.com --yes
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../common.sh
source "$SCRIPT_DIR/common.sh"

usage_error() {  # message
  echo "$1" >&2
  print_help >&2
  exit 2
}

CUSTOMER=()
PHOTO="$ROOT/samples/photos/bruno-vpl-residential-platform-lift.jpg"
YES=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) print_help; exit 0 ;;
    --ec2) usage_error "--ec2 is not supported: the fixture is recorded from the local stack" ;;
    --yes) YES=true; shift ;;
    --customer)
      [[ $# -ge 2 && "$2" != -* ]] || usage_error "--customer needs an email address"
      CUSTOMER=(--customer "$2")
      shift 2 ;;
    --photo)
      [[ $# -ge 2 && "$2" != -* ]] || usage_error "--photo needs a file"
      PHOTO="$2"
      shift 2 ;;
    *) usage_error "Unknown option: $1" ;;
  esac
done

[[ -f "$PHOTO" ]] || {
  echo "The photo $PHOTO does not exist; add it there or name another with --photo <file>" >&2
  exit 1
}

if [[ "$YES" != true ]]; then
  echo "This makes one real booking in the technician's Google Calendar."
  read -r -p "Type 'record' to continue: " answer || answer=""
  [[ "$answer" == record ]] || { echo "Not recorded." >&2; exit 1; }
fi

load_settings
require_docker
ensure_backend_venv

# The Python gets names, never values: the values stay in the environment load_settings exported.
# The AWS settings of secrets.sh that are public anyway are left out, as settings-guard.sh does.
secret_names=()
for name in $(setting_names "$SECRETS_FILE"); do
  [[ " ${PUBLIC_SETTINGS[*]} " == *" $name "* ]] || secret_names+=("$name")
done
mapfile -t private_names < <(setting_names "$PARAMS_FILE")
ports=()
for role in "${ROLES[@]}"; do ports+=(--port "$role=$(role_port "$role")"); done
compose_files=()
for file in "${COMPOSE_FILES[@]}"; do compose_files+=(--compose-file "$file"); done
exec "$BACKEND_VENV/bin/python" "$SCRIPT_DIR/tools/demo_fixture.py" "${CUSTOMER[@]}" \
  --photo "$PHOTO" "${ports[@]}" "${compose_files[@]}" --db-user "$POSTGRES_USER" \
  --db-name "$POSTGRES_DB" \
  --secret-names "${secret_names[@]}" --private-names "${private_names[@]}" \
  --published-names "${PUBLISHED_SETTINGS[@]}"
