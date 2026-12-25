#!/bin/bash
# many.sh <label> <runs> <pattern>: 8 at a time, each its own test run
mkdir -p out; seq "$2" | xargs -P 8 -I{} bash -c 'node --test --test-reporter=tap --test-name-pattern="$1" test/time-limit.test.ts > "out/$0-{}.log" 2>&1 && echo pass || echo FAIL' "$1" "$3" | sort | uniq -c | sed "s/^/$1: /"
grep -hE "error: |EACCES|^ *\+ |actual:" out/$1-*.log | grep -v "ps ENOENT" | sed -E 's/[0-9]{3,}/N/g; s/-[A-Za-z0-9]{6}/-X/g' | sort | uniq -c | sort -rn | head -6
