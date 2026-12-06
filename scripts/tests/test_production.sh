#!/usr/bin/env bash
# Verifies production.sh refuses what it does not support before touching a settings file, AWS,
# Docker or GitHub: no command, an unknown command, extra arguments, a missing backup folder and
# a branch other than main. Verifies the About of lib/github-about.sh: the mark is added once
# with an address and removed without one, and the website is set to the address or to blank.
set -euo pipefail

SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

refused() {  # expected-text args...
  local expected="$1" out
  shift
  out="$(bash "$SCRIPTS_DIR/tools/production.sh" "$@" 2>&1 </dev/null)" && fail "accepted: $*"
  grep -qF -- "$expected" <<<"$out" || fail "'$*' refused without naming the cause: $out"
}

refused "Name a command."
refused "Unknown command: --bogus" --bogus
refused "--down takes only --yes (got: extra)" --down extra
refused "--down takes only --yes (got: extra)" --down --yes extra
refused "--about takes no arguments (got: extra)" --about extra
refused "--up takes at most one backup folder" --up a b
refused "Backup folder not found: $scratch/none" --up "$scratch/none"

# A git that reports a feature branch stands in for a checkout off main.
mkdir "$scratch/bin"
printf '#!/usr/bin/env bash\necho some-branch\n' > "$scratch/bin/git"
chmod +x "$scratch/bin/git"
PATH="$scratch/bin:$PATH" refused "this checkout is on 'some-branch'" --down

ROOT="$scratch"
# shellcheck source=../lib/github-about.sh
source "$SCRIPTS_DIR/lib/github-about.sh"
mark="$ABOUT_MARK"
[[ "$(about_description "An app" https://x.example)" == "$mark An app" ]] || fail "mark not added"
[[ "$(about_description "$mark An app" https://x.example)" == "$mark An app" ]] ||
  fail "mark added twice"
[[ "$(about_description "$mark An app" "")" == "An app" ]] || fail "mark not removed"
[[ "$(about_description "An app" "")" == "An app" ]] || fail "plain description changed"

# A gh that answers the current description and records the edit it is asked for.
cat > "$scratch/bin/gh" <<'GH'
#!/usr/bin/env bash
if [[ "$1 $2" == "repo view" ]]; then echo "$FAKE_DESCRIPTION"; exit 0; fi
printf '%s\n' "$@" > "$FAKE_GH_LOG"
GH
chmod +x "$scratch/bin/gh"
export FAKE_GH_LOG="$scratch/gh.log"

edit_made() {  # description-before address
  FAKE_DESCRIPTION="$1" PATH="$scratch/bin:$PATH" set_github_about "$2"
  paste -sd'|' "$FAKE_GH_LOG"
}
[[ "$(edit_made "An app" https://x.example)" == \
  "repo|edit|--description|$mark An app|--homepage|https://x.example" ]] ||
  fail "in production: $(cat "$FAKE_GH_LOG")"
[[ "$(edit_made "$mark An app" "")" == "repo|edit|--description|An app|--homepage|" ]] ||
  fail "out of production: $(cat "$FAKE_GH_LOG")"

echo "test_production: all checks passed"
