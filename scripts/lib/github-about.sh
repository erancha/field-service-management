#!/usr/bin/env bash
# The GitHub repo's About, kept in step with production: the description opens with the
# in-production mark and the website field holds the app's public address only while the stack
# is deployed. Sourced by scripts/tools/production.sh, never executed; needs ROOT and the gh CLI.

ABOUT_MARK='🌐 In production 🌐'

# Prints <description> opening with the mark when <address> is given, and without the mark when
# it is blank; a description that already has the right form is printed unchanged.
about_description() {  # description address
  local plain="${1#"$ABOUT_MARK"}"
  plain="${plain# }"
  if [[ -n "$2" ]]; then
    printf '%s %s' "$ABOUT_MARK" "$plain"
  else
    printf '%s' "$plain"
  fi
}

# Sets the About of the repo ROOT is a clone of: <address> as its website with the mark on the
# description, or, with <address> blank, no website and no mark.
set_github_about() {  # address
  local description
  description="$(cd "$ROOT" && gh repo view --json description --jq .description)"
  (cd "$ROOT" && gh repo edit \
    --description "$(about_description "$description" "$1")" --homepage "$1" >/dev/null)
}
