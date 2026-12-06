#!/usr/bin/env bash
# Back up, restore and clone all of the stack's data: the Postgres database and the photo store.
# Every Docker Compose repo has this script, with the same options, each copying its own stores.
#
#   ./scripts/tools/data-helper.sh [--ec2] --backup [<dir>]
#   ./scripts/tools/data-helper.sh [--ec2] --restore <dir> [--yes]
#   ./scripts/tools/data-helper.sh --clone-to-local
#   ./scripts/tools/data-helper.sh --clone-to-ec2
#
#   --ec2              act on the stack's EC2 instance instead of this machine; first argument
#   --backup [<dir>]   write the data into a new folder on this machine, by default
#                      backup/<local|ec2>-<timestamp>/; refuses a folder that exists
#   --restore <dir>    replace the stack's data with the backup's, after asking to type the
#                      database's name; --yes skips the question
#   --clone-to-local   replace this machine's data with the instance's
#   --clone-to-ec2     replace the instance's data with this machine's
#   -h, --help         show this help
#
# A backup folder holds db.dump, the database in pg_dump's custom format, and objectstore.tar,
# the photo store's volume. The database is dumped live; the photo store is stopped while its
# volume is archived or replaced, a few seconds. A restore stops the edge, the role processes and
# the worker, so no request reads half-restored tables, and starts them again when done; the edge
# starts last, since it looks up the roles' addresses once, when it starts. Between the two it
# runs the schema migrations, so a backup older than the code is restored to the current schema.
#
# A clone asks once, naming the side it overwrites. It backs up the source, then the destination
# as a safety copy, then restores the source's backup on the destination; both folders stay in
# backup/, and restoring the safety copy undoes the clone.
#
# Examples:
#   ./scripts/tools/data-helper.sh --ec2 --backup
#   ./scripts/tools/data-helper.sh --restore backup/ec2-2026-12-05-1530
#   ./scripts/tools/data-helper.sh --clone-to-local
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../common.sh
source "$SCRIPT_DIR/common.sh"

SELF="$SCRIPT_DIR/tools/data-helper.sh"
BACKUP_ROOT="$ROOT/backup"
DB_FILE="db.dump"
OBJECTSTORE_FILE="objectstore.tar"
# The services that read or write the data; a restore holds them stopped.
APP_SERVICES=(technician customer backoffice worker)

usage_error() {  # message
  echo "$1" >&2
  print_help >&2
  exit 2
}

TARGET=local
if [[ "${1:-}" == --ec2 ]]; then TARGET=ec2; shift; fi
[[ $# -gt 0 ]] || usage_error "Name a command."
COMMAND="$1"
shift

DIR=""
YES=false
case "$COMMAND" in
  -h|--help) print_help; exit 0 ;;
  --backup)
    [[ $# -le 1 ]] || usage_error "--backup takes at most one folder (got: $*)"
    DIR="${1:-$BACKUP_ROOT/$TARGET-$(date +%Y-%m-%d-%H%M%S)}"
    [[ ! -e "$DIR" ]] || { echo "$DIR exists; name a new folder" >&2; exit 1; } ;;
  --restore)
    [[ $# -ge 1 ]] || usage_error "--restore needs a backup folder"
    DIR="$1"
    shift
    if [[ "${1:-}" == --yes ]]; then YES=true; shift; fi
    [[ $# -eq 0 ]] || usage_error "Unknown --restore option: $*"
    for file in "$DB_FILE" "$OBJECTSTORE_FILE"; do
      [[ -f "$DIR/$file" ]] || {
        echo "$DIR holds no $file; name a folder --backup wrote" >&2
        exit 1
      }
    done ;;
  --clone-to-local|--clone-to-ec2)
    [[ "$TARGET" == local ]] || usage_error "$COMMAND names both sides; drop --ec2"
    [[ $# -eq 0 ]] || usage_error "$COMMAND takes no arguments (got: $*)" ;;
  *) usage_error "Unknown command: $COMMAND" ;;
esac

# Each side runs in a process of its own, since the EC2 target re-points Docker at the instance
# for the rest of the process.
if [[ "$COMMAND" == --clone-to-* ]]; then
  stamp="$(date +%Y-%m-%d-%H%M%S)"
  if [[ "$COMMAND" == --clone-to-local ]]; then
    from=(--ec2) from_name=ec2 to=() to_name=local
  else
    from=() from_name=local to=(--ec2) to_name=ec2
  fi
  echo "This replaces the data of the $to_name stack with the $from_name stack's."
  read -r -p "Type '$to_name' to continue: " answer || answer=""
  [[ "$answer" == "$to_name" ]] || { echo "Not cloned." >&2; exit 1; }
  source_dir="$BACKUP_ROOT/$from_name-$stamp"
  safety_dir="$BACKUP_ROOT/$to_name-$stamp-before-clone"
  bash "$SELF" "${from[@]}" --backup "$source_dir"
  bash "$SELF" "${to[@]}" --backup "$safety_dir"
  bash "$SELF" "${to[@]}" --restore "$source_dir" --yes
  echo "Cloned $from_name to $to_name. To undo: $SELF${to[*]:+ ${to[*]}} --restore $safety_dir"
  exit 0
fi

load_settings
if [[ "$TARGET" == ec2 ]]; then use_ec2_roles; fi
require_docker
deploy="./scripts/deploy.sh"
[[ "$TARGET" == local ]] || deploy+=" --ec2"
[[ -n "$(compose ps --status running --quiet db)" ]] || {
  echo "The $TARGET stack's database is not running; start it: $deploy" >&2
  exit 1
}

# Runs a shell command in a one-off container of the photo store's image, on its volume.
objectstore_shell() {  # command
  compose run --rm --no-deps -T --entrypoint sh objectstore -c "$1"
}

if [[ "$COMMAND" == --backup ]]; then
  # Written beside the target and renamed when complete, so a failed run leaves no folder that
  # looks like a backup. It holds every person's data, so only its owner may read it.
  mkdir -p "$(dirname "$DIR")"
  draft="$(mktemp -d "$DIR.XXXXXX")"
  chmod 700 "$draft"
  trap 'rm -rf "$draft"; compose start objectstore >/dev/null 2>&1' ERR
  compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom \
    > "$draft/$DB_FILE"
  compose stop objectstore
  objectstore_shell 'tar -cf - -C /data .' > "$draft/$OBJECTSTORE_FILE"
  compose start objectstore
  trap - ERR
  mv "$draft" "$DIR"
  echo "Wrote $DIR ($(du -sh "$DIR" | cut -f1))."
  exit 0
fi

# --restore
if [[ "$YES" == false ]]; then
  echo "This replaces the database '$POSTGRES_DB' and the photo store of the $TARGET stack"
  echo "with $DIR's."
  read -r -p "Type the database's name to continue: " answer || answer=""
  [[ "$answer" == "$POSTGRES_DB" ]] || { echo "Not restored." >&2; exit 1; }
fi
trap 'echo "Restore failed with the stack stopped; restore again, or start it: $deploy" >&2' ERR
compose stop nginx "${APP_SERVICES[@]}"
compose exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  --clean --if-exists --no-owner --single-transaction < "$DIR/$DB_FILE"
# A backup can be older than the code; the migrations bring its tables to the current schema.
compose run --rm -T migrate
compose stop objectstore
objectstore_shell 'find /data -mindepth 1 -delete && tar -xf - -C /data' < "$DIR/$OBJECTSTORE_FILE"
compose start objectstore "${APP_SERVICES[@]}"
compose start nginx
echo "Restored $DIR on the $TARGET stack."
