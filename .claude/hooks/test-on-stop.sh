#!/bin/sh
# Stop hook: runs npm test before Claude finishes; blocks (exit 2) if tests fail.
cd "$CLAUDE_PROJECT_DIR" || exit 0
again=$(jq -r '.stop_hook_active // false')

stamp="$(git rev-parse --git-dir)/safemix-tests-passed"
state=$( { git rev-parse HEAD; git diff HEAD; git ls-files -z --others --exclude-standard | xargs -0 shasum; } | shasum )
[ -f "$stamp" ] && [ "$(cat "$stamp")" = "$state" ] && exit 0

if out=$(NO_COLOR=1 npm test 2>&1); then
  printf '%s\n' "$state" > "$stamp"
  exit 0
fi

if [ "$again" = "true" ]; then
  echo "Tests still fail after one fix attempt. Stopping so Nitzan can decide. Run: npm test" >&2
  exit 1
fi

echo "SafeMix test hook: npm test failed"
printf '%s\n' "$out" | tail -n 60 >&2
echo "npm test failed. Fix the failing tests before finishing. Never mark a test it.fails to make it pass." >&2
exit 2
