# 0033. Internal names without "Shoresh", and the namespace HereComesThe

Date: 2026-12-05. Status: accepted (Greg, 2026-12-05; build choices by the coordinator and the
build helper, below).

## Context

The scheduler carried the venture's name inside almost every internal name: its namespace, six
Apex classes, all 81 Lightning web components, eleven static resources, the permission set, app
and tab, the design tokens and shared CSS classes, and the connector's files, tools and settings.
A later sale or rebrand of the scheduler would have meant renaming all of it then, with camps
installed. Greg decided on 2026-12-05:

1. The package namespace becomes `HereComesThe` (registered and linked to the Dev Hub).
2. "shoresh" comes out of every internal name.
3. The object `Send__c` becomes `Delivery__c`; its visible wording ("Send", "Sends", "failed
   sends", the AI tool `read_failed_sends`) stays.
4. The visible name stays "Shoresh Scheduling" / "Shoresh" wherever a person, admin, reviewer or
   AI sees it, and in prose.

The full inventory (every occurrence, by bucket) was taken on `main` at `dd8fb16b` and re-run on
`9996d2f9` before the build.

## Decision

Old -> new, by kind:

- **Namespace:** `Shoresh` -> `HereComesThe` (`sfdx-project.json`; prefix `HereComesThe__`, in
  that exact case, in tests, the Jest namespaced resolver and the connector's own-copy rule).
- **Apex:** `ShoreshException` -> `SchedulingException`, `ShoreshSchema` -> `PackageSchema`,
  `ShoreshSchemaTest` -> `PackageSchemaTest`, `ShoreshTestData` -> `TestData`, `ShoreshVersion` ->
  `AppVersion`, `ShoreshVersionTest` -> `AppVersionTest`. `Exception`, `Schema` and `Version` are
  Salesforce's own names, so those three take a word instead of dropping one.
- **LWC:** every `shoreshX` bundle -> `x` (`shoreshWeekEditor` -> `weekEditor`, tag
  `c-week-editor`, class `WeekEditor`), except `shoreshImport` -> `importScreen` (`import` is a
  JavaScript reserved word).
- **Static resources:** `ShoreshConnect` -> `Connector`, `ShoreshFonts` -> `Fonts`,
  `ShoreshLicense` -> `License`, `ShoreshPrint` -> `Print`, `ShoreshTable` -> `Table`,
  `ShoreshSampleCamp` -> `SampleCamp`, `Shoresh{Cell,Rule,Seat,NewRow,FixedOver}Examples` ->
  `{Cell,Rule,Seat,NewRow,FixedOver}Examples`.
- **Setup:** permission set `Shoresh_Scheduler` -> `Scheduler`, app `Shoresh` ->
  `Camp_Scheduling`, tab `Shoresh_Camp_Setup` -> `Camp_Setup`, relationship
  `ShoreshErrorLogs` -> `ErrorLogs`; labels unchanged. In a camp's org the permission set is
  `HereComesThe__Scheduler`, and the one product lookup by name (IncomingBatch) filters on the
  namespace, so a camp's own set of that name can't be mistaken for it.
- **Data model:** `Send__c` -> `Delivery__c`, season child relationship `Sends` -> `Deliveries`;
  `SendLog`'s inner class `Delivery` -> `Post`.
- **CSS:** tokens `--shoresh-*` -> `--scheduler-*`, shared classes `.shoresh-*` -> `.scheduler-*`
  (Greg prefers whole words to a short prefix; dropping the prefix outright collides with names
  components already use locally, such as `--text`, `.item`, `.row`). The five names the
  page-wide stylesheets reach (the Print and Table static resources, loaded with `loadStyle` for
  the whole Lightning page) take the namespace word instead: `.herecomesthe-print`,
  `.herecomesthe-cell`, `.herecomesthe-row`, `.herecomesthe-name` and the printout's named page
  `herecomesthe-schedule`. `scheduler-print` or `scheduler-row` could be another package's own
  class on the same page; the registered namespace can't.
- **Connector:** `connect/shoresh.js` -> `connect/connector.js`; extension manifest name
  `shoresh` -> `camp-scheduling` (display name and author stay "Shoresh"); tool
  `run_shoresh_script` -> `run_script`, the script's object `shoresh.` -> `camp.`; skill
  `shoresh-camp-scheduling` -> `camp-scheduling`; `ui://shoresh/` -> `ui://connector/`;
  `SHORESH_ORG`, `SHORESH_SIGN_IN`, `SHORESH_SALESFORCE`, `SHORESH_QUESTION` -> `CONNECTOR_*`;
  page globals -> `WeekView`, `Printout`, `PRINTOUT`, `VIEW`, `PACKAGE_NAMESPACE`.
- **Tooling:** Jest alias `shoresh-jest/*` -> `test-support/*`, `SHORESH_JEST_*` -> `JEST_*`,
  `scripts/generate-shoresh-schema.js` -> `scripts/generate-schema.js`, session-storage key
  `shoresh.place` -> `camp-scheduling.place`, test usernames `@example.com.shoresh` ->
  `@example.com.scheduling`, and test method names that carried the word.

Kept: the visible word, the sf CLI alias `shoresh` and MCP server name `shoresh` on a camp's
computer, `~/.shoresh/connect`, `Shoresh.mcpb`, the support address, the org aliases
`shoresh-test` and `shoresh-devhub`, the GitHub organisation and repository, wiki page names,
NOTICE's attribution, and these decision records, which keep the names of their time.

`npm run check:old-name` (`scripts/old-name.js`) keeps it so: "shoresh" may appear only as the
visible word or on `scripts/old-name-allowlist.json`, a list that only shrinks.

## Consequences

- No camp data changes: `Send__c` held no records, and no stored value carries a name.
- The test org holds the old components beside the new ones until they are deleted; the old
  connector, the Claude desktop extension (reinstalled once: its id changes) and the Hermes test
  agent's settings need hands-on steps after the merge.
- A later change of the visible name is a short, known list: the allowlist's C1 entries and the
  visible word itself.
- Not covered here: a few screens find a child component by its `c-` tag, which may not match in
  an installed namespaced package; that is its own follow-up.
