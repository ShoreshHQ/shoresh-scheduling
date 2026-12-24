# Conversion map (step 1)

What goes into Shoresh's shared core, what stays with each place, what can be made simpler, and
what Shoresh does that isn't written as a rule yet. Plan:
the wiki page "one core, a part for each place" (`projects/`, core-and-parts plan). The menu is `MENU.md` at the repo root.

- `core.md`: the core (rules, engine, screens, the door, permissions, connector)
- `salesforce.md`, `cloudflare.md`: one sheet per place
- `register.md`: what can be made simpler, each with an owner step
- `unwritten-rules.md`: behaviour not yet written as a protocol rule
- `GLOSSARY.md`: Shoresh's words, and where code and screen words differ
- `convention.md`: Greg's convention for the Rust conversion (2026-12-21); every brief and review follows it
- `core-shape.md`: the core's one shape (records, refusals, camp words), followed from step 3 on
- The Cloudflare part itself: `cloudflare/` (`cloudflare/README.md`), its first piece
- What screens know and do, in plain TypeScript: `screens/` (`screens/README.md`), camp records so far
- The Rust core itself: `core/` (`core/README.md`), from step 3 on

**Citations.** Every claim points to one of the four step-1 reports, kept outside this repo in
the `handoffs/conversion-map/` folder beside this repo: `E` = `engine.md`, `A` = `apex.md`,
`S` = `screens-connector.md`, `W` = `wasm.md`, then a line number (`E:117`). `P` = the plan
page. The reports read main `91d71b81`.

**What the reports did not read** (so these pages can't speak to it):

- Engine tests, read by search only (E:9).
- All screen and connector tests, most CSS, about 4 small templates (S:14-19).
- The Apex report did not read the JavaScript; its "duplicated in JS" claims come from Apex
  comments (A:14, A:387). It read GEN, week, special, close, div, prog and most api protocol files
  only in part, and did not read ADRs 0001, 0003, 0006, 0008, 0010, 0011, 0013, 0018, 0029 (A:12-13).
- `staticresources/*Examples.json` and `scripts/build-connect.js` (A:384, S:18).
- `wasm.md`'s "not yet proven" is superseded: Greg confirmed 2026-12-16 that a Salesforce screen
  can run the Rust engine as WebAssembly (P, "Decided at the stopping point"). Left to check: that it works under this package's namespace, in the first engine PR's dry
  run.
