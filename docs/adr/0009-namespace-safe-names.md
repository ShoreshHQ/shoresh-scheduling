# 0009: Namespace-safe names

Status: accepted (2026-10-17). Built in PRs #28–#32, #34, #36 and the close-out. Plan: wiki
`projects/shoresh-namespace-plan`. Greg chose the prefix `shoresh` (2026-10-17); it was registered as `Shoresh` (capital S) and
linked to the Dev Hub on 2026-11-26, from the one-time namespace org.

## Why

Shoresh ships as a managed package. Once it has its namespace, Salesforce names every custom
object, field and relationship with the prefix: `Week__c` becomes `Shoresh__Week__c`,
`StartDate__c` becomes `Shoresh__StartDate__c`. Typed Apex (`new Week__c(StartDate__c = …)`,
static SOQL) and metadata are renamed for us. Names written as text are not. A screen reading
`record.StartDate__c` would see blanks, a save naming `"Season__c"` would fail, and an Apex
check comparing names as text would refuse good data (Undo, for one, would have said every
import "can't be read").

## The rules

1. **No field or object name written as text** anywhere in `force-app`: not as a string, a
   property (`record.StartDate__c`), a template binding, or a name built from text
   (`day + '__c'`, `` `${d}__c` ``). The one home for names is:
   - **LWC: `c/shoreshSchema`.** It is generated from the object metadata
     (`node scripts/generate-shoresh-schema.js`; a Jest test fails when it is out of date) and
     imports every object and field from `@salesforce/schema`, so the compiler adds the prefix.
     Use `OBJECT.Week`, `FIELD.Week.StartDate`, `PARENT.Season.CopiedFrom` (a lookup's parent),
     `CHILDREN.Activity.Eligibilities` (child lists), `FIELD.Program[day]` for days. Templates
     bind names through getters (`object-api-name={objects.Week}`). Inputs are named for what
     they are (`data-field="start"`) and mapped to fields in JS.
   - **Apex: typed references and `ShoreshSchema`.** `ShoreshSchema.field(type, name)` turns a
     name, bare or prefixed and in any case, into the field; `populatedFields(record)` gives the
     fields a record was sent with; `queryName()` and `childRelationship()` build dynamic SOQL;
     `localName()` gives the bare name. Allow-lists are sets of field references, and every name
     from the screen or a log is turned into its field before it is checked or used.
2. **Each object's own fields.** A fixed and a recurring activity, or who-can-do-it and
   who-it-covers rows, share local names but are different fields. Code picks the object's own
   field set and never borrows another's.
3. **Stored names are bare local names.** An import's log (`Import__c.Created__c`/`Changed__c`)
   keeps `Week__c` and `StartDate__c`, never the prefixed name, and Undo's fingerprints name
   fields the same way, so a log means the same before and after registration. A remembered
   answer whose key names a field uses `localName()` too (`change|weeks|<id>|EndDate__c|…`).
   Logs written before this work already used local names and stay readable.
4. **Never mistake a subscriber's field for ours.** In a customer's org, an admin (or another
   package) can add a field with the same local name to one of our objects. `ShoreshSchema`
   only maps this package's own custom fields (full name = our prefix + local name) and
   standard fields.
5. **Refuse, don't guess.** A name that resolves to no field, or one field sent twice in two
   spellings, is refused plainly. The editable table refuses an object it doesn't know with an
   error card rather than editing or saving half-right.
6. **Never find or style one of our components by its `c-` tag** (added 2026-12-06). A template
   writes `<c-week-editor>`, but installed with the namespace Salesforce draws
   `<herecomesthe-week-editor>` (Salesforce's "Use Components From a Managed Package" shows a
   managed component as `<namespace-name>`). So `querySelector("c-week-editor")`, `closest`,
   `matches`, a `tagName === "C-NAME-PICK"` comparison or a `c-` name in any built selector finds
   nothing there, and a stylesheet rule naming `c-lock` may not apply. A child is found by a
   `data-id` on it (the repo's convention; `[data-id="week-editor"]`) or another data attribute,
   and styled by a class. LWC's own error stack (`wcStack`) names components by their drawn tag,
   so the tab's error line compares names without the namespace.
7. **The namespace makes every record bigger, and Salesforce's refusals keep bare names** (added
   2026-12-07, the first full run in the namespaced test org). A record's heap counts the name of
   every field set on it, so each set field costs 14 more bytes (`HereComesThe__`): 12,000 seats
   held as records grew by more than 1 MB and took two large-camp requests over half the heap
   (CORE-6.22). A large request never holds thousands of records at once: rows to write are held
   as their values (`HeldRows`), and a large read turns records into its own shape as it reads them,
   200 at a time. A user-mode query's refusal names a field or object as the query wrote it, without
   the namespace ("No such column 'ShrinkShortWeek__c' on entity 'HereComesThe__Season__c'"), so a
   test matches it with `PackageSchema.localName()`, never the full name (`getName()`, `String.valueOf`).
8. **A screen never sends Apex an inner class** (added 2026-12-08, the first real-browser run in
   the namespaced test org). An `@AuraEnabled` method whose parameter is typed as an inner class
   (`SetupMatch.Ask ask`, or `Ask ask` inside `SetupMatch`) can't be found when a screen calls it
   once the code has the namespace: the call fails as "An internal server error has occurred"
   before a line of the method runs, even with the parameter empty, and the org's debug log names
   the method `null` (`HereComesThe.SpecialPlacingController.null`). The same call from Apex works,
   so Apex tests can't see it, and Jest mocks the call. Every row save from Camp setup, every
   Generate and seven other actions failed this way. A parameter's type is a top-level class
   (`SetupMatchAsk`); a list of an inner class (`List<SlotEdits.Edit>`), a record (`SObject`,
   `Location__c`) and an inner class held as a property of a top-level class all arrive, measured
   the same day in the same org. A map holding an inner class (`Map<String, X.Y>`) or a list of
   lists of one could not be called either ("No apex action available"), so no parameter type
   names an inner class except a plain list of one.

## The guards

- **`scripts/namespace-safety.js`** (`npm run check:namespace`, CI's "LWC Jest and Code Analyzer"
  job): fails on any field or object
  name written as text in LWC JavaScript, LWC templates, or Apex string literals, plus Apex
  `getName()`. It catches every suffix the namespace goes in front of (`__c`, `__r`, `__mdt`,
  `__e`, `__Share`, `__History`, `__x`, `__b`). Tests and the two schema homes aren't scanned.
  It allows none.
- **The namespaced Jest run** (`npm run test:unit:namespaced`, the same CI job): every component's tests run with
  every schema import named `Shoresh__…`. Tests hand records in through `nsRecord()` and check
  what a component sends through `bareRecord()` (`jest/namespace.js`), which fails on a bare or
  undefined name. New components are covered automatically; an exclusion needs a reason in
  `jest.namespaced.config.js`. The same run draws our components under the namespace's tag
  (`jest/namespaced-transformer.js`; rule 6), so a `c-` tag lookup in a component fails here.
- **`scripts/tag-lookups.js`** (`npm run check:tag-lookups`, the same CI job): fails on a `c-` tag
  in LWC JavaScript strings, template text or regular expressions (or one built from text), or in
  any stylesheet (rule 6). It allows none.
- **`scripts/apex-aura-inputs.js`** (`npm run check:aura-inputs`, run through its test in CI's "LWC
  Jest" job; rule CI-7 in `docs/ci-setup.md`): fails on any `@AuraEnabled` method that takes a
  parameter typed as an inner class, or any other type naming one except a plain list (rule 8). It
  allows none.
- **Apex tests with the prefix simulated** (CI's "Scratch org deploy and Apex tests" job, on pull
  requests): `ShoreshSchema.simulatedPrefix = 'Shoresh__'` makes
  Shoresh read names as the namespaced package will. Import and Undo are tested with plans and
  logs spelled with the prefix.
- **Mutation checks when converting code (review practice):** swap each converted name back to
  its bare spelling, one at a time, and confirm the namespaced run fails. A swap that still
  passes is a read or write no test checks.

## What only registration can prove

The prefix is simulated inside Shoresh and Jest; the platform still reports bare names here.
After the namespace is registered and set in `sfdx-project.json`:

1. `node scripts/build-connect.js && sf package version create --code-coverage` (the connector's copy is built, not in git, so a package is built after it) runs every Apex test in a namespaced build org:
   the first real proof that `getPopulatedFieldsAsMap()` keys, describe names and
   `getSObject(field)` behave as designed.
2. Renew the test org (it becomes namespaced), deploy, run CI, and walk through
   `docs/try-camp-setup.md`: every setup screen, list and workbook import, Undo, Manual Build
   and the schedule page. This proves records reach the screens with `Shoresh__` keys and that
   the compiled schema imports carry the prefix.
