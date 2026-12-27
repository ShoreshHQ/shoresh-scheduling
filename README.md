# Shoresh Scheduling

Day-camp scheduling for Salesforce: step 1 of Shoresh, a free AppExchange app.

Design, glossary, and decisions live in the Shoresh wiki (`projects/shoresh-scheduling-sf`,
`projects/shoresh-scheduling-data-model`, `decisions/`).

## Try it

`scripts/try-in-test-org.sh` puts this branch into the test org and opens
the **Shoresh Scheduling** tab (needs the Dev Hub login, alias `shoresh-devhub`). A click-by-click walkthrough
is in [docs/try-camp-setup.md](docs/try-camp-setup.md). Build choices are in
[docs/adr](docs/adr).

## Checks on every pull request

- Quick checks: LWC Jest unit tests (also as if the package had its namespace), lint,
  Salesforce Code Analyzer and the file checks, and the connector's tests on macOS, Windows and
  Linux.
- Salesforce changes go in as batches: only a `batch/` pull request deploys to the test org and
  runs the Apex tests it needs; a change Salesforce never sees merges by itself; every night the full Apex suite runs on main. There are exactly two
  Salesforce orgs, the Dev Hub and one test org; see [docs/ci-setup.md](docs/ci-setup.md).

## Not done yet (needs Greg)

The namespace `HereComesThe` is registered and linked to the Dev Hub, but no package has been
created. `sfdx-project.json` names the package, but `sf package create` and any package version (build the connector's copy first, `node scripts/build-connect.js`) wait for Greg's go-ahead.

## Licence

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
