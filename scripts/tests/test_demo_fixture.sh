#!/usr/bin/env bash
# Verifies demo-fixture.sh refuses what it does not support, and stops at its question, before
# touching a settings file, AWS or Docker: --ec2, an unknown option, --customer without an
# address or followed by an option, --photo without a file or naming a missing one, and no
# answer at the question.
set -euo pipefail

SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

refused() {  # expected-text args...
  local expected="$1" out
  shift
  out="$(bash "$SCRIPTS_DIR/tools/demo-fixture.sh" "$@" 2>&1 </dev/null)" && fail "accepted: $*"
  grep -qF -- "$expected" <<<"$out" || fail "'$*' refused without naming the cause: $out"
}

refused "--ec2 is not supported" --ec2
refused "Unknown option: --bogus" --bogus
refused "--customer needs an email address" --customer
refused "--customer needs an email address" --customer --yes
refused "--photo needs a file" --photo
refused "--photo needs a file" --photo --yes
refused "does not exist; add it there or name another" --photo /no/such/photo.jpg
refused "Not recorded." --photo "${BASH_SOURCE[0]}"

echo "test_demo_fixture: all checks passed"
