# 0024: Data in and out (the Shoresh API)

Status: accepted (2026-10-29). Product decision: Greg, 2026-10-29 (wiki `projects/shoresh-api.md`,
"Greg's answers"; wiki decision 0009, "Data moves in and out freely"). The rules are numbered in
[docs/protocol/api.md](../protocol/api.md) (API-n.m). Built so far: camper outside IDs and the access
pieces (#197); all six coming in, by Flow action and web address (API piece 2); all four going out, by web address, Flow action and CSV (API piece 3).

## Why

Camps run other software and should be free to (decision 0009). Most camp software lets data out
but blocks data in, to push camps onto the rest of the vendor's products. Shoresh does neither: data
comes in and goes out equally, to Salesforce or any other system.

Greg's reason for the plain-English rule: SaaS made simple things sound complex; Shoresh
deliberately doesn't. Every name, field, message, key and permission says what it does (API-1.5).

## Choices

1. **What comes in:** `division`, `group`, `activity`, `camper`, `camper_group` (which bunk, which
   weeks), `camper_elective_choice`.
2. **What goes out:** `send_group_schedule_to_<system>`, `send_activity_schedule_to_<system>`,
   `send_electives_offered_to_<system>` (so a form can collect choices) and
   `send_elective_seats_to_<system>` (on Finalize only). No per-camper schedule: campers are in
   bunks, and another system can translate. `<system>` is the name the camp gives its destination.
3. **Three doors, one logic.** Each of these is one piece of code reached by a Flow action (inside
   Salesforce), a web address with a key (outside systems), and a CSV file (half the market only
   has files). Web addresses are `/v1/<plain_name>`; Salesforce puts the package's namespace in front
   (`/services/apexrest/<namespace>/v1/camper_elective_choice`).
4. **Who owns what.** Camper name and bunk belong to the outside system and are not edited in
   Shoresh (until Shoresh does bunking). Schedules, offerings and seats belong to Shoresh. Each side
   sends only what it owns.
5. **Same camper, always.** Shoresh stores each camper's outside ID beside the name of the system it
   came from, and matches on that, never on name or bunk. A fixed misspelling or a bunk move updates
   the same camper; Shoresh's own IDs never change and outside systems never need them. With no
   outside ID, Shoresh matches the way the import does and asks when in doubt.
6. **An incoming batch is an import.** It updates only what an earlier import made and nobody
   changed, and can be undone. A person's change, hand placement or lock always wins; the incoming
   value is kept beside it and shown. Nothing is deleted from outside: withdrawn means hidden but
   kept. Sending the same batch twice does nothing the second time; an older update than the last
   one accepted is ignored and logged.
7. **Disagreements are flags.** When Shoresh and an outside system, or two outside systems,
   disagree, a person sees a flag to fix it. Shoresh never settles it.
8. **Keys.** Separate read and write keys, both now. Access is split finely: one permission set per
   capability and direction ("Read activity schedules", "Send elective choices"), which a camp
   combines however it likes. MCP and the command line get the same model later.
9. **Stays inside:** drafts, versions, conflicts, parent comments, family and medical details.
10. **Fixed at the first released package (cannot be undone):** the address shape `/v1/<plain_name>`
    and the camper outside-ID and source-system fields. Salesforce does not let a released package
    remove a public web address or a field.

## How an outside system gets a key (Salesforce facts checked 2026-10-29)

The camp creates a Salesforce Integration user (API only, no person signs in as it), gives it the
Shoresh permission sets it should have, and creates an External Client App that signs in as that user
with the "client credentials" flow (a client ID and secret, which is the key). Whatever the user's
permission sets allow is all the key can do.

| Fact                                                                                                                                                      | Checked                                                                                                                                                                                                                                  | Source                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A managed package's REST address carries its namespace: `/services/apexrest/<ns>/<url>`                                                                   | yes (official doc, via search excerpt)                                                                                                                                                                                                   | https://developer.salesforce.com/docs/atlas.en-us.apexcode.meta/apexcode/apex_classes_annotation_rest_resource.htm                                                                                |
| External Client Apps support the client credentials flow with a "Run As" user, whose permissions decide access                                            | yes                                                                                                                                                                                                                                      | https://developer.salesforce.com/docs/industries/loyalty/guide/authorization.html, https://developer.salesforce.com/blogs/2023/03/using-the-client-credentials-flow-for-easier-api-authentication |
| External Client Apps can be shipped only in second-generation managed packages; new Connected Apps are being restricted                                   | partly (Trailhead; restriction dates from third-party blogs only)                                                                                                                                                                        | https://trailhead.salesforce.com/content/learn/modules/external-client-app-basics/package-and-distribute-external-client-apps                                                                     |
| API access is included in Enterprise, Unlimited, Performance and Developer; Professional needs a paid add-on                                              | yes                                                                                                                                                                                                                                      | https://developer.salesforce.com/docs/platform/api-rest/guide/intro-rest-compatible-editions.html                                                                                                 |
| Integration user licence comes with the "Salesforce API Integration" permission set licence; a permission set with no licence can be assigned to any user | partly (vendor guides, not a Salesforce page)                                                                                                                                                                                            | https://help.salesforce.com/s/articleView?id=sf.integration_user.htm (not fetched)                                                                                                                |
| A Shoresh package permission set can be assigned to an Integration user                                                                                   | partly: tried 2026-10-29 in the test org with the source-deployed sets (Send elective choices, Read activity schedules) on an Integration user holding the "Salesforce API Integration" licence; not yet tried from an installed package | test org                                                                                                                                                                                          |
| Up to 25 External ID (or unique) fields per object by default; upsert by External ID inserts on no match, updates on one, errors on several               | yes (limit); upsert behaviour from Apex docs not re-fetched                                                                                                                                                                              | https://help.salesforce.com/apex/HTViewSolution?id=000005081                                                                                                                                      |
| Callouts should use Named Credentials / External Credentials (Salesforce handles sign-in; legacy Named Credentials are deprecated)                        | yes                                                                                                                                                                                                                                      | https://developer.salesforce.com/docs/platform/named-credentials/guide/get-started.html                                                                                                           |
| Security review requires no stored secrets and Named Credentials for callouts                                                                             | **not confirmed** from the official checklist (only third-party summaries)                                                                                                                                                               | https://developer.salesforce.com/page/Security                                                                                                                                                    |

Docs pages on developer.salesforce.com refused direct fetching; "yes" above means the official page's
text was confirmed through search excerpts.

## Going out, as built (API piece 3, 2026-10-30)

- **A saved destination is a Named Credential** the camp makes in Salesforce Setup; its name is the
  `<system>` in `send_<thing>_to_<system>`. Salesforce keeps the address and the sign-in; Shoresh
  stores no secret. The Flow action is `send_<thing>` with `to_system` set to that name.
- **The camp's own Flow decides when.** Shoresh sends nothing by itself: a camp's Flow calls the
  action on publish, on Finalize, on a schedule, or from a button. This sends anywhere a Named
  Credential reaches, with no Shoresh change per system. Callouts from a record-triggered Flow run
  on its "Run Asynchronously" path.
- **A send carries the whole thing** (every record, JSON or CSV), not a notice and a link.
- **Posted just after the Flow action** (a queued job), so a Flow can send several things in a
  row: Salesforce allows no post after a save in the same go. The Flow is told at once what it can
  be (no permission, week not published, no such destination name); the destination's own answer
  shows on Settings.
- **No retries.** A failed send is shown on Settings until a later send of
  the same thing to the same destination goes through; the camp's Flow (or a person) sends again.
- **Sending is reading:** the user a Flow runs as needs the same "Read ..." permission set as a
  key, so a camp decides who can send each thing (a director included) the same way.
- **Reading the season is enough to keep a send** (2026-11-30). A send's record (`Send__c`) sits
  under its season, and its season link's sharing setting is Read Only (`writeRequiresMasterRead`),
  so a Flow running as a connection shown the season Read Only, as the setup guide's Flow steps say (`docs/try-camp-setup.md`), has
  its sends kept for Settings (API-6.3). Before, the link needed edit access to the season, and
  such a Flow's sends were lost. Chosen over a `without sharing` class (it would be the package's
  first, with its own read-access check doing what the platform's sharing already does) and over
  writing through a platform event as the Error Log does (more moving parts, and Settings would
  lag the send). (2026-12-01: the package's first `without sharing` class is now
  `SetupGuessForget.Write`, ADR 0001 point 6. It differs from the one declined here: it does no
  read-access check of its own in place of sharing, and acts only on guesses about records the
  same request's own saves changed, or that the person can edit, so it widens nothing a person
  can reach.) It widens nothing a connection can do: no permission set grants create, edit or
  delete on sends, so only Shoresh's own code writes them, and never in a season the sender
  can't see. Not yet checked, to confirm before the first release against Salesforce's
  "Editable Properties After Package Promotion or Installation": whether a later package
  version can change this setting, and whether an installing camp's admin can (it may be
  editable in the camp's org). The risk if an admin switches it back to Read/Write: a Flow that
  sends as a user shown the season Read Only silently stops having its sends kept, so failed
  sends stop showing on Settings. Accepted side effect: a copied season (INGEST-5.10) that such
  a Flow has sent from is now kept by Undo of the copy (`ImportUndoHolders` keeps a season that
  holds any send), as it already was for a sender with edit access, since send history is
  kept.
- **Outside systems can also read** the same records at `GET /v1/<thing>?season=&week=`
  (`format=csv` for a file), with a key holding the matching "Read ..." permission set.

## Not decided here

A CSV download button on a Shoresh screen (CSV goes out today through the web address and the
Flow action); a per-program or per-group narrowing.
