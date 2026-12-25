# Today's screens on a plain web page

The app's own Lightning web components, unchanged, outside Salesforce: this draws `c/app` on a plain
page over the made-up camp in the tab. Nothing here goes online.

- `npm run app` (from `cloudflare/`) builds it and gives it out on this computer. It needs `npm ci` in
  the repo's own folder too, and the browser's core: `core/build-wasm.sh --features live --target-dir target/live`.
- `npm run app:test` builds it and walks it in Chrome by mouse, keyboard and touch; any console error
  fails. `PICTURES=<folder>` keeps pictures. GitHub runs it for every change to a screen.

What Salesforce would supply, and who does here:

- **Apex calls:** `door/`, one file per family of calls. `door/table.ts` says which file is whose. To
  answer a call, add it to its file. One not answered yet says "That isn't here yet.", and its name is in
  the console.
- **`lightning-*`:** `lwc/lightning/`, each held to Salesforce's reference by `test/stand-ins.test.ts`,
  which also fails when a screen uses one, or an attribute of one, that isn't made.
- **Salesforce's small modules:** `lwc/salesforce/`. Pop-up messages are shown by `page/toast.ts`.
- **The week's builder:** `core/pieces.ts`, the Rust core in a background worker, in the place of
  `generatedSchedule/pieces.js`. `../test/app-core.test.ts` holds its weeks to today's engine's.
- **Dragging by finger:** `page/touch-drag.ts` makes a mouse's drag events, so no screen knows.
- **A narrow page:** the menu is closed to one row (`page/menu-row.ts`), so the screen comes first.
- **Before the app is up:** `page/index.html` draws the blank state in attributes alone, so it looks right
  whichever file never came.
- **The terms:** left out of Settings while any of them still has a `[BLANK]` (`page/terms.ts`).

`build.ts` also swaps three lines of Salesforce's engine, so that it writes styles the way the page's
policy allows, and stops when a new engine no longer has them. `licences.txt`, made by the build, holds
the licence of everything of others' that the page hands out.
