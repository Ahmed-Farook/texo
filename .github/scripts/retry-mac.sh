#!/usr/bin/env bash
# Re-runs the DMG job of a release run while GitHub has no Mac machine for it.
# Stops on success, on a real build error, when a newer release run exists, or after MAX_TRIES.
set -euo pipefail

REPO="${GITHUB_REPOSITORY:?}"
JOB_NAME="Build macOS DMG"
MAX_TRIES="${MAX_TRIES:-8}"
WAIT_SECONDS="${WAIT_SECONDS:-600}"
POLL_SECONDS="${POLL_SECONDS:-30}"

latest_run() {
  gh api "repos/$REPO/actions/workflows/release.yml/runs?branch=main&per_page=1" --jq '.workflow_runs[0].id'
}

RUN_ID="${RUN_ID:-$(latest_run)}"
[[ "$RUN_ID" =~ ^[0-9]+$ ]] || { echo "::error::Not a run id"; exit 1; }

# Waits until the run has finished an attempt newer than $1, then prints that attempt's number.
# A failed request is tried again at the next poll.
wait_for_attempt() {
  local attempt status
  while true; do
    if read -r attempt status < <(gh api "repos/$REPO/actions/runs/$RUN_ID" --jq '"\(.run_attempt) \(.status)"') &&
      [[ "$status" == completed ]] && ((attempt > $1)); then
      echo "$attempt"
      return
    fi
    sleep "$POLL_SECONDS"
  done
}

attempt=$(wait_for_attempt 0)
# Without a machine the run counts as failed; "cancelled" means someone stopped it on purpose
if [[ "$(gh api "repos/$REPO/actions/runs/$RUN_ID" --jq .conclusion)" == cancelled ]]; then
  echo "The release run was cancelled by hand, so it isn't retried."
  exit 0
fi
for ((try = 0; ; try++)); do
  read -r job_id conclusion runner_id < <(
    gh api "repos/$REPO/actions/runs/$RUN_ID/jobs?per_page=100" \
      --jq ".jobs[] | select(.name == \"$JOB_NAME\") | \"\(.id) \(.conclusion) \(.runner_id // 0)\""
  ) || { echo "::error::No '$JOB_NAME' job in run $RUN_ID"; exit 1; }

  if [[ "$conclusion" == success ]]; then
    echo "The Mac build is done."
    exit 0
  fi
  # A job that got a machine and still failed has a real problem: trying again won't help
  if [[ "$runner_id" != 0 ]]; then
    echo "::error::The Mac build ran and ended with '$conclusion'. Check its log."
    exit 1
  fi
  if ((try >= MAX_TRIES)); then
    echo "::error::Still no Mac machine after $MAX_TRIES tries."
    exit 1
  fi

  echo "No Mac machine was free. Try $((try + 1)) of $MAX_TRIES in $((WAIT_SECONDS / 60)) minutes."
  sleep "$WAIT_SECONDS"
  if [[ "$(latest_run)" != "$RUN_ID" ]]; then
    echo "A newer release run exists, so this one isn't needed."
    exit 0
  fi
  gh api -X POST "repos/$REPO/actions/jobs/$job_id/rerun" --silent
  attempt=$(wait_for_attempt "$attempt")
done
