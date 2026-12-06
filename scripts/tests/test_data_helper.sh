#!/usr/bin/env bash
# Verifies data-helper.sh refuses what it does not support before touching a settings file, AWS
# or Docker: no command, an unknown command, extra arguments, --ec2 with a clone, a --restore
# without a folder or of a folder --backup did not write, and a --backup into an existing folder.
set -euo pipefail

SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

refused() {  # expected-text args...
  local expected="$1" out
  shift
  out="$(bash "$SCRIPTS_DIR/tools/data-helper.sh" "$@" 2>&1 </dev/null)" && fail "accepted: $*"
  grep -qF -- "$expected" <<<"$out" || fail "'$*' refused without naming the cause: $out"
}

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
touch "$scratch/db.dump"

refused "Name a command."
refused "Name a command." --ec2
refused "Unknown command: --bogus" --bogus
refused "--backup takes at most one folder" --backup a b
refused "exists; name a new folder" --backup "$scratch"
refused "--restore needs a backup folder" --restore
refused "holds no objectstore.tar" --restore "$scratch"
refused "Unknown --restore option: --force" --restore "$scratch" --force
refused "names both sides; drop --ec2" --ec2 --clone-to-local
refused "takes no arguments (got: extra)" --clone-to-ec2 extra
refused "Not cloned." --clone-to-local

echo "test_data_helper: all checks passed"
