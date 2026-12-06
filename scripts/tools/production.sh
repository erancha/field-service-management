#!/usr/bin/env bash
# Take the stack out of production on EC2 and put it back, data included, and keep the GitHub
# repo's About in step. Every step is another script's; this one orders them.
#
#   ./scripts/tools/production.sh --down [--yes]
#   ./scripts/tools/production.sh --up [<dir>]
#   ./scripts/tools/production.sh --about
#
#   --down        after asking once to type the stack's name, back up the data into
#                 backup/production-<timestamp>/, with the model spend the running containers
#                 logged, then remove the containers and volumes from the instance and delete
#                 the three stacks; --yes skips the question, for a run with no terminal
#   --up [<dir>]  deploy the three stacks, then restore <dir>, by default the newest
#                 backup/production-* folder; a stack that is already deployed is only deployed
#                 again, and a database that kept its people is not restored over
#   --about       set the About from whether the stack is deployed now; changes nothing else
#   -h, --help    show this help
#
# Production is the main branch's stack, so every command stops on another branch. The About's
# description opens with "🌐 In production 🌐" and its website is the customer app's address
# only while the customer app's stack is deployed; otherwise the mark is gone and the website
# is blank. The CV generator repo reads that mark when it deploys, so each command ends by
# naming its deploy as the next step.
#
# A deploy after --down creates new CloudFront distributions, so the three addresses change:
# register them on the Google client before anyone signs in (docs/sign-in.md).
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../common.sh
source "$SCRIPT_DIR/common.sh"
# shellcheck source=../lib/github-about.sh
source "$SCRIPT_DIR/lib/github-about.sh"

SELF="./scripts/tools/production.sh"
BACKUP_ROOT="$ROOT/backup"
# Older than any container: --costs reads the logs from this age on.
ALL_LOGS="3650d"

usage_error() {  # message
  echo "$1" >&2
  print_help >&2
  exit 2
}

[[ $# -gt 0 ]] || usage_error "Name a command."
COMMAND="$1"
shift
RESTORE_DIR=""
YES=false
case "$COMMAND" in
  -h|--help) print_help; exit 0 ;;
  --down)
    if [[ "${1:-}" == --yes ]]; then YES=true; shift; fi
    [[ $# -eq 0 ]] || usage_error "--down takes only --yes (got: $*)" ;;
  --about)
    [[ $# -eq 0 ]] || usage_error "--about takes no arguments (got: $*)" ;;
  --up)
    [[ $# -le 1 ]] || usage_error "--up takes at most one backup folder (got: $*)"
    RESTORE_DIR="${1:-}"
    [[ -z "$RESTORE_DIR" || -d "$RESTORE_DIR" ]] ||
      { echo "Backup folder not found: $RESTORE_DIR" >&2; exit 1; } ;;
  *) usage_error "Unknown command: $COMMAND" ;;
esac

branch="$(git -C "$ROOT" branch --show-current)"
[[ "$branch" == main ]] || {
  echo "Production is the main branch's stack and this checkout is on '$branch';" \
       "switch first: git checkout main" >&2
  exit 1
}
gh auth status >/dev/null 2>&1 || {
  echo "gh is not signed in to GitHub, so the About cannot be set; sign in first: gh auth login" >&2
  exit 1
}
load_settings
load_aws_config

# Prints the customer app's public address, which is the repo's website, or nothing when the
# customer app's stack is not deployed.
production_address() {
  select_ec2_role customer
  if ec2_stack_exists; then ec2_stack_output "$STACK_NAME" CloudFrontUrl; fi
}

sync_about() {
  local address
  address="$(production_address)"
  set_github_about "$address"
  if [[ -n "$address" ]]; then
    echo "About: in production, website $address"
  else
    echo "About: not in production, no website"
  fi
  echo "The CV generator reads the About when it deploys; redeploy it so its CVs follow:" \
       "./scripts/deploy.sh in CV-generator-jobs-analyzer"
}

# Prints the newest backup/production-* folder, or nothing when there is none; the timestamp in
# the name orders them.
newest_production_backup() {
  local -a dirs=("$BACKUP_ROOT"/production-*/)
  [[ -d "${dirs[0]}" ]] || return 0
  printf '%s' "${dirs[-1]%/}"
}

# Prints the three stacks' names in the order docker-helper.sh --ec2 --delete-stack deletes them
# and asks for each: the roles last to first.
stack_names_in_deletion_order() {
  local i
  for ((i = ${#ROLES[@]} - 1; i >= 0; i--)); do
    select_ec2_role "${ROLES[i]}"
    echo "$STACK_NAME"
  done
}

case "$COMMAND" in
  --about)
    sync_about ;;

  --down)
    [[ -n "$(production_address)" ]] || {
      echo "The stack is not deployed, so there is nothing to take down;" \
           "to correct the About alone: $SELF --about" >&2
      exit 1
    }
    if [[ "$YES" == false ]]; then
      echo "This takes $EC2_STACK out of production: after a backup to this machine, its"
      echo "containers, volumes and three EC2 stacks are deleted."
      read -r -p "Type '$EC2_STACK' to continue: " answer || answer=""
      [[ "$answer" == "$EC2_STACK" ]] || { echo "Not taken down." >&2; exit 1; }
    fi
    dir="$BACKUP_ROOT/production-$(date +%Y-%m-%d-%H%M%S)"
    # The one question is asked above, so no step below reads this script's input: the deletion
    # is handed the three names it asks for.
    exec </dev/null
    "$SCRIPT_DIR/tools/data-helper.sh" --ec2 --backup "$dir"
    trap 'echo "Stopped before the end; the data is in $dir. Finish with" \
      "./scripts/docker-helper.sh --ec2 --stop --volumes and --ec2 --delete-stack, then" \
      "$SELF --about" >&2' ERR
    "$SCRIPT_DIR/docker-helper.sh" --ec2 --costs --since "$ALL_LOGS" > "$dir/costs.txt"
    "$SCRIPT_DIR/docker-helper.sh" --ec2 --stop --volumes
    "$SCRIPT_DIR/docker-helper.sh" --ec2 --delete-stack < <(stack_names_in_deletion_order)
    sync_about
    echo "Out of production; the data is in $dir. To return: $SELF --up" ;;

  --up)
    was_deployed=false
    [[ -z "$(production_address)" ]] || was_deployed=true
    if [[ "$was_deployed" == true && -n "$RESTORE_DIR" ]]; then
      echo "The stack is already deployed, so --up restores nothing; to replace its data:" \
           "./scripts/tools/data-helper.sh --ec2 --restore $RESTORE_DIR" >&2
      exit 1
    fi
    "$SCRIPT_DIR/deploy.sh" --ec2
    if [[ "$was_deployed" == false ]]; then
      dir="${RESTORE_DIR:-$(newest_production_backup)}"
      people="$("$SCRIPT_DIR/tools/sql-helper.sh" --ec2 -tA -c 'SELECT count(*) FROM app_user')"
      if [[ -z "$dir" ]]; then
        echo "No backup/production-* folder, so the stack starts with no data."
      elif [[ "$people" != 0 ]]; then
        echo "The instance kept its data ($people people), so $dir is not restored."
      else
        "$SCRIPT_DIR/tools/data-helper.sh" --ec2 --restore "$dir" --yes
      fi
      echo "The addresses are new: register them on the Google client (docs/sign-in.md)."
    fi
    sync_about ;;
esac
