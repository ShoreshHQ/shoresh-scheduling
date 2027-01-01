#!/usr/bin/env bash
# Every test file of a suite (jest, cloudflare or walk) as git and the shell see them, one per line: the
# separate listing scripts/ci-split.js's own must equal, on GitHub and in `npm run ready`.
set -euo pipefail
case ${1:-} in
  jest) git ls-files | grep -E '\.(test|spec)\.js$' | grep -vE '/__tests__/data/|^rulebook/differential/|^cloudflare/' ;;
  cloudflare) ls cloudflare/test/*.test.ts ;;
  walk) ls cloudflare/app/test/*.test.ts ;;
  *) echo "Usage: ci-test-files.sh jest|cloudflare|walk" >&2; exit 2 ;;
esac
