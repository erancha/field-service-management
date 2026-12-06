#!/usr/bin/env bash
#
# Run psql against the stack's Postgres: the POSTGRES_DB database of the db service in the Compose
# stack. With --ec2 as the first argument it acts on the stack's EC2 instance instead of this
# machine.
#
#   ./scripts/tools/sql-helper.sh                    open an interactive psql shell
#   ./scripts/tools/sql-helper.sh --counts           row count of every table, largest first
#   ./scripts/tools/sql-helper.sh --rows [--limit N] the first 20 rows of every table (or N),
#                                                    values cut to 80 characters
#   ./scripts/tools/sql-helper.sh -f <file> [args]   run a host SQL file (streamed in via stdin)
#   ./scripts/tools/sql-helper.sh [psql-args...]     forward args to psql, e.g. -c "SELECT 1"
#   -h, --help                                       show this help
#
# Examples:
#   ./scripts/tools/sql-helper.sh -tA -c "SELECT count(*) FROM appointment;"
#   # what --rows runs:
#   ./scripts/tools/sql-helper.sh -f scripts/tools/sql/all-tables.sql -v rows=1 -v limit=20
#
# data-helper.sh backs up, restores and clones the stack's data.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../common.sh
source "$SCRIPT_DIR/common.sh"

ALL_TABLES_SQL="$SCRIPT_DIR/tools/sql/all-tables.sql"
ROWS_LIMIT=20

TARGET=local
if [[ "${1:-}" == --ec2 ]]; then TARGET=ec2; shift; fi

case "${1:-}" in
  -h|--help) print_help; exit 0 ;;
  --counts)  shift; set -- -f "$ALL_TABLES_SQL" "$@" ;;
  --rows)
    shift
    if [[ "${1:-}" == "--limit" ]]; then
      [[ "${2:-}" =~ ^[0-9]+$ ]] \
        || { echo "--limit needs a row count, got: ${2:-<none>}" >&2; exit 2; }
      ROWS_LIMIT="$2"
      shift 2
    fi
    set -- -f "$ALL_TABLES_SQL" -v rows=1 -v "limit=$ROWS_LIMIT" "$@" ;;
esac

# -f names a path on the host, not inside the container, so the file is streamed in via stdin
# rather than psql's own -f (which would resolve the path container-side).
SQL_FILE=""
if [[ "${1:-}" == "-f" || "${1:-}" == "--file" ]]; then
  SQL_FILE="${2:-}"
  if [[ -z "$SQL_FILE" || ! -f "$SQL_FILE" ]]; then
    echo "SQL file not found: ${SQL_FILE:-<none given>}" >&2
    exit 1
  fi
  shift 2
fi

load_settings
if [[ "$TARGET" == ec2 ]]; then use_ec2_roles; fi
require_docker

PSQL=(psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1)
if [[ -n "$SQL_FILE" ]]; then
  compose exec -T db "${PSQL[@]}" "$@" < "$SQL_FILE"
elif [[ $# -eq 0 ]]; then
  # An interactive shell needs a TTY, so -T is left off.
  compose exec db "${PSQL[@]}"
else
  compose exec -T db "${PSQL[@]}" "$@"
fi
