#!/usr/bin/env bash
# Stop hook for AI agents (.claude/settings.json): before an agent ends its turn,
# the page must build, type-check, pass the tests (the pairing script's included), start, and
# get through its connection flows with a simulated device (e2e). Runs only when src/, static/,
# scripts/ or tests/ differ from the last state that passed, so a turn that only answers a
# question costs nothing. About a minute when it runs. On failure it exits 2 and the agent is shown the output.
set -u
cd "$(dirname "$0")/.." || exit 0

paths=(src static scripts tests)
stamp="$(git rev-parse --git-path agent-gate-pass 2>/dev/null)" || exit 0

state="$({
  git rev-parse HEAD
  git diff HEAD -- "${paths[@]}"
  git ls-files -o --exclude-standard -z -- "${paths[@]}" | xargs -0 -r sha1sum
} 2>/dev/null | sha1sum | cut -d' ' -f1)"

[ -f "$stamp" ] && [ "$(cat "$stamp")" = "$state" ] && exit 0

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
for step in build check test smoke e2e; do
  if ! npm run --silent "$step" >"$log" 2>&1; then
    {
      echo "npm run $step failed. Fix it before ending the turn (see the verify-ui skill)."
      tail -n 60 "$log"
    } >&2
    exit 2
  fi
done
echo "$state" >"$stamp"
exit 0
