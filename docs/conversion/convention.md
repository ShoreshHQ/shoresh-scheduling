# Greg's convention for the Rust conversion

Given by Greg on 2026-12-21. It overrides the earlier handoff wherever they disagree. Every helper
brief and every core review follows it.

**The rule.** Behaving the same and being well written are separate goals, but the first phase must
not build the second phase's debt. Done means code a senior Rust engineer would choose to maintain,
with every answer proven identical to the old engine.

In plain words: the Rust engine must give exactly the answers the JavaScript engine gives, and it
must be written the way Rust is meant to be written, not as JavaScript in Rust clothes.

Today's engine still reads values the JavaScript way (`js.rs`, string-keyed `get("field")`).
That is the thing the migration removes, one step at a time (point 5). Until a step is migrated,
its old reading stays; new typed code takes values only through the adapter, never past it.

## 1. Typed core, compatibility only at the edges

*Plain:* the engine works with real, named things (a Time, a kind of cell), not loose bags
of text and numbers.

*Detail:* no JS-style dynamic value (string-keyed `get("field")`, truthiness, null/undefined
emulation, text-to-number coercion) passes through the planner. The layers are:
platform input → adapter that reads values the old JS way → parse once into typed structs and enums
→ typed engine → typed results and domain errors → output adapter. Finite states are enums. Times
are integer minutes in a `Time` type; dates are parsed once.

## 2. Parse without changing answers

*Plain:* turning raw input into real types must never change what a camp sees.

*Detail:* compute each typed field by calling the existing JS-compatible reader once (never a second
reader). Keep the raw value beside the typed field wherever an answer, message, error text or sort
key reads it. Tri-states are `Blank / Ok(T) / Bad`, not `Option`. Do not over-type: shared id spaces
stay one id type, and counts stay `f64` if the old code accepted any finite number.

## 3. Order of errors

*Plain:* when the input has several problems, the same one is reported first as before.

*Detail:* parse-once must not raise errors as it meets them. Each list or field holds its own
`Result`; the planner raises them in the old order. One test per pair of neighbouring error sources.

## 4. Date-independent work split from per-date work

*Detail:* split date-independent work from per-date work early: read the setup once, then prepare per date. The engine is stateless between calls. A
memoised batch entry point only if measured to help.

## 5. Proof before porting

*Plain:* the new engine is shown to match the old one by machine, not by trust.

*Detail:* before porting, there is a proof harness: a differential run, old against new, on
thousands of seeded random inputs plus recorded real-shaped cases, with zero differences on every
PR; worked case files that every implementation plays; invariant tests that do not depend on the
old code; one shared case table for every back end plus a byte-for-byte twin run. During each typed
migration step, keep the old function under `#[cfg(test)]` and assert `old == new`.

## 6. Foundations

- No serde in the shipped WebAssembly unless measured to be worth it (`serde_json` is fine as a
  dev-dependency).
- No std sort with a comparator that is not a total order (it may panic since Rust 1.81). Keep a
  stable, custom, index-based sort.
- No `unwrap`, `expect` or `panic` in production code; indexing invariants are structural.

## 7. Performance

*Detail:* baseline first: small, medium and large synthetic camps, cold and warm, plus the wasm
size. The CI guard is machine-independent: each measure is compared with a yardstick timed in the
same run, never absolute milliseconds.

## 8. TypeScript on Salesforce screens

Changed by Greg on 2026-12-23: "yes, change point 8 to real TypeScript". It replaces the
2026-12-21 wording (`.js` files with JSDoc, checked by `tsc` with `noEmit`).

In plain words: the screens' code is written in real TypeScript, and a build step produces the
plain JavaScript that Salesforce accepts.

*How it is applied (the coordinator's technical reading, 2026-12-23):*

- The `.ts` files are the source. `tsc` (strict) produces the `.js` that deploys, and both are in
  the repo.
- CI builds the `.js` again on every PR and fails if it differs from what is committed. Nobody
  edits a built `.js` by hand.
- The built `.js` stays readable (types removed, not minified or bundled): it is what Salesforce's
  security review and Code Analyzer read. The existing Jest tests run against it.
- `.ts` files are kept out of what deploys to Salesforce.
- One small screen goes first, through a real deploy and its existing tests, before any others
  move; then file by file. Until a screen moves, its `.js` is still the source.

Unchanged: pure translation, with no `@ts-ignore`, no `@ts-nocheck`, no unexplained `any`. A real
bug found on the way is its own change with its own test. A test compares the declared answer types
with the real engine's answers.

## 9. Process

One ticket is one branch is one PR, each with a measured before and after and a statement of how
parity was proven. The engine is free of platform code; screens reach it through one doorway
module. A handoff doc in the repo says the architecture, the contracts and how to run each check:
`core/README.md`, "Handoff".

## 10. Split by what the code does, and simplify as we go

Added by Greg on 2026-12-22: "add the tenth rule about splitting by what code does", and "we were
also using this as an opportunity to simplify and improve the codebase."

In plain words: the Rust is not a file-for-file copy of the old code. It is organised by what each
part does, and each part is left simpler and better than the code it replaced, while giving exactly
the same answers.

*How it is applied (the coordinator's technical reading, 2026-12-22):* modules follow
responsibility, not the old JS or Apex file layout, with typed seams between them and parsing,
planning and output apart (point 1). Several Rust files were large when this was written. Split by
job since: `checks.rs` (PR #792), `learned_screen.rs` (PR #795), `week_search.rs` (PR #806),
`week_repair.rs` (PR #808), `week_across.rs` (PR #810), `week_options.rs` (PR #812),
`week_place.rs` (PR #813), `seats.rs` (PR #821) and `week_floor.rs` (PR #823). `letters.rs` stays
large: it is a generated table. Any other large file is split and simplified when its step moves
onto types under point 5's old == new proof, one ticket at a time (point 9), not in one large
reshuffle. Simplifying removes duplication, workarounds the old platform needed, and paths proven
dead by the differential run or a test, and lets the type system carry what checks used to. It
never changes an answer or the order of errors (point 3): a change in answers is a separate,
flagged decision. A PR that grows an already large file says why.

## What a PR must show

The core-reviewer agent (`.claude/agents/core-reviewer.md`, item 10) checks these: typed core, parse once,
error order, no shipped serde unless measured, total-order sorts, modules split by what the code
does and simpler than before, before/after measures, and the parity proof.
