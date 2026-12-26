#!/bin/bash
# SCRATCH: stands in for cargo under cargo-mutants. On the test phase it runs each group of tests in
# PROOF_GROUPS ("name=filter filter;name=filter") and logs which groups failed against the mutation
# in the tree, then fails if any did. Everything else goes straight to the real cargo.
REAL="${REAL_CARGO:?}"
if [ "${1:-}" != test ] || [[ " $* " == *" --no-run "* ]]; then
  exec "$REAL" "$@"
fi
pre=()
while [ $# -gt 0 ] && [ "$1" != -- ]; do pre+=("$1"); shift; done
change=$(git diff -U0 -- core/engine/src | grep -E '^(\+\+\+ |[-+][^-+])' | tr '\n' ' ' | cut -c1-600)
line=""
bad=0
IFS=';' read -ra groups <<< "$PROOF_GROUPS"
for g in "${groups[@]}"; do
  name="${g%%=*}"; filters="${g#*=}"
  # shellcheck disable=SC2086
  if "$REAL" "${pre[@]}" -- --test-threads=2 $filters > "${PROOF_OUT:-/tmp}/last-$name.log" 2>&1; then
    line="$line $name=pass"
  else
    line="$line $name=FAIL"; bad=1
  fi
done
printf 'MUTANT\t%s\t%s\n' "$line" "$change" >> "${PROOF_LOG:?}"
exit $bad
