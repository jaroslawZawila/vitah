#!/usr/bin/env bash
# PreToolUse hook: block `git commit` unless tests, type checks and lint are green
# and the portal's production build (`next build`) succeeds.
# Exit 2 blocks the tool call and feeds stderr back to Claude.
set -uo pipefail

input=$(cat)
field() { node -e 'const j=JSON.parse(process.argv[1]);const v=process.argv[2]==="cwd"?j.cwd:j.tool_input?.command;process.stdout.write(v??"")' "$input" "$1"; }
command=$(field command)

[[ "$command" =~ (^|[^[:alnum:]_-])git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+commit([[:space:]]|$) ]] || exit 0

# Gate the checkout the commit runs in: a git worktree (.claude/worktrees/…) is checked on its own code and its own
# test databases, never the main checkout's (which another commit may be gating at the same time).
cwd=$(field cwd)
cd "${cwd:-${CLAUDE_PROJECT_DIR:-.}}" && cd "$(git rev-parse --show-toplevel)" || exit 2

if command -v pnpm >/dev/null; then pnpm=(pnpm); else pnpm=(npx --yes pnpm@9.0.0); fi

log=$(mktemp)
if ! "${pnpm[@]}" exec turbo run test check-types lint --output-logs=errors-only >"$log" 2>&1; then
  {
    echo "Commit blocked: tests, type checks or lint are failing. Fix them, then commit again."
    echo "(DB tests need Postgres: pnpm db:up)"
    tail -n 80 "$log"
  } >&2
  rm -f "$log"
  exit 2
fi
# `next build` catches what tsc and lint don't (e.g. a type re-export from a "use server" file).
# Turbo caches it, so an unchanged portal doesn't rebuild. Env comes from apps/web/.env.local.
if ! "${pnpm[@]}" exec turbo run build --filter=web --output-logs=errors-only >"$log" 2>&1; then
  {
    echo "Commit blocked: the portal's production build (next build) fails. Fix it, then commit again."
    tail -n 80 "$log"
  } >&2
  rm -f "$log"
  exit 2
fi
rm -f "$log"
exit 0
