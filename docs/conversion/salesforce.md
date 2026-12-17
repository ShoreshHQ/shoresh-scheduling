# Salesforce part: what is only true there

Citations: see `README.md`. Salesforce keeps working as it does today throughout; its code is
trimmed last, only where the core now does the same job (P, "Simpler as we go").

## Back end and records
- Apex: 572 production classes, 76,043 lines, 34 triggers (A:10). Every class `with sharing`;
  queries `WITH USER_MODE`; saves in user mode; about 30 deliberate system-mode exceptions, each
  commented, and `SetupGuessForget.Write` is `without sharing` (A:297-299).
- Apex keeps its own copy of the rules: it cannot run WebAssembly (W:16; P).
- Salesforce limits it works around, which stay here (A:244-257): background saves for big seat
  runs; memory savers; long text split across fields (100k/131k characters); query and row
  budgets; one record kind per save; database row locks as mutexes in about 25 classes;
  savepoints and retries; trigger bypass flags; dynamic-query whitelists; callouts only from a
  Queueable; classes split for the code analyzer's size limit; namespace handling
  (`PackageSchema`); hand-written restrict-delete cascades.
- Field-size limits that leak into the engine today: notes cut at 120,000 characters
  (`EngineNotes__c`), options up to 9999 (`EngineOption__c`) (E:192-193).
- GEN-1.12 (maximum at least minimum) is a Salesforce validation rule only (E:34).
- The publish trigger guard `PublishedGuard` with its static `allow()` flag (A:47).

## Sign-in and permissions
- Salesforce's own sign-in. Admin is known by "Download AppExchange Packages" (A:286).
- Scheduler is the "Shoresh Scheduler" permission set (API name `Scheduler`, ADR 0033); checked
  as "can update Schedule__c" (A:287).
- Camp-words editor: create, update, delete on CampLabel__c plus edit on the Camp (A:288).
- Outside systems: one `Send_*` or `Read_*` permission set per capability (A:289).
- Sharing, field-level security, user mode, permission-set lookups and the namespace stay here
  (A:317).

## Doors
- Screens: `@AuraEnabled` methods, each calling `TermsGate.require()` first apart from the
  three exemptions, checked in CI by `scripts/terms-gate.js` (A:112-127, A:294).
- AI connector: Apex REST `/v1/...` `Agent*` classes through `AgentRequest.answer` (A:92-110).
- Outside systems: Apex REST plus `@InvocableMethod` for Flow, `Incoming*` and `Outgoing*`
  (A:129-131).

## Screens' Salesforce-only pieces (S:44-62, S:176)

The drawing layer stays LWC here; what each screen knows and decides moves to core TypeScript
(Greg, 2026-12-16; P, "Decided at the stopping point").

- `lightning-*` base components (42 buttons, 36 inputs, 16 comboboxes and more) and SLDS
  styling hooks.
- `ShowToastEvent`, `@salesforce/resourceUrl` and the resource loader, `@salesforce/i18n/timeZone`,
  about 330 `@salesforce/schema` imports behind `c/schema`.
- The Aura/Apex error shape that "was it done?" reads.
- The app entry (`app` exposed as AppPage and Tab, `Camp_Setup` tab, `Camp_Scheduling` app).
- The "Connect your AI" screen (My Domain host, sf CLI prompt), entirely Salesforce.
- LWS/Locker and browser-tab size workarounds (which can go).
- The shared engine is shipped as a static resource of type `application/wasm` and fetched by
  one doorway component (P).

## Connector, Salesforce side (S:86-92)
- Every call goes through `sf api request rest`, with the reply read from its text output;
  `sfProcess.js` (446 lines) finds sf and stops its processes.
- Sign-in by `sf org login web`; tokens stay in sf's own store.
- The namespace is found by a StaticResource query; API version fixed at v67.0.
- Salesforce error shapes; `Id`/`Name`/`__c` data; Salesforce wording in the Yes dialog and skill.
