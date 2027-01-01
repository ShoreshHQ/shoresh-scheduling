#!/bin/bash
# Puts this branch's Shoresh into the one test org and opens the Shoresh Scheduling tab.
# Uses the existing test org (alias shoresh-test); never creates another one.
# Usage: scripts/try-in-test-org.sh (needs sf and jq)
set -euo pipefail
cd "$(dirname "$0")/.."
ALIAS=shoresh-test
if ! sf org display --target-org "$ALIAS" >/dev/null 2>&1; then
  echo "The test org is missing or expired. Run scripts/renew-test-org.sh first."
  exit 1
fi
# CI runs take turns with each other in the org, but not with this script.
if ! node -e 'process.exit(require("./scripts/ci-busy").ciUsingTheOrg().busy ? 1 : 0)'; then
  echo "A CI run is using the test org, or GitHub couldn't be asked, so nothing was put there. Try again when it has finished."
  exit 1
fi
# The AI connector's copy (the Connector static resource) is not kept in git: it is built here, from
# connect/ and the screens, and without it the deploy below would fail or ship an old one.
if ! node scripts/build-connect.js > /dev/null; then
  echo "The AI connector's copy couldn't be built (run npm ci, then node scripts/build-connect.js to see why), so nothing was put in the test org."
  exit 1
fi
echo "Putting Shoresh into the test org..."
sf project deploy start --source-dir force-app --target-org "$ALIAS" --ignore-conflicts --wait 30 > /dev/null
# Giving yourself the Shoresh permission set fails harmlessly if you already have it.
if ! out=$(sf org assign permset --name Scheduler --target-org "$ALIAS" --json 2>&1); then
  if ! grep -q "Duplicate PermissionSetAssignment" <<< "$out"; then
    echo "Could not give you the Shoresh permission set:"
    echo "$out"
    exit 1
  fi
fi
# Made with the package's namespace, the org names the tab with it (HereComesThe__Camp_Setup).
namespace=$(sf data query --query "SELECT NamespacePrefix FROM Organization" --target-org "$ALIAS" --json |
  jq -er '.result.records[0] | .NamespacePrefix // ""') || {
  echo "Shoresh is in the test org, but its namespace couldn't be read to open the tab."
  exit 1
}
echo "Opening the Shoresh Scheduling tab in your browser."
sf org open --target-org "$ALIAS" --path "/lightning/n/${namespace:+${namespace}__}Camp_Setup"
