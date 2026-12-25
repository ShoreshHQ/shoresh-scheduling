# Today's screens on a plain web page (experiment)

Can the app's own Lightning web components run, unchanged, outside Salesforce? This draws `c/app` on
a plain page for one path: Roots, rename a group, generate Week 1, reload. Not a product, and nothing
here goes online.

- `node app/serve.ts` builds it and gives it out on this computer. `node app/build.ts` only builds.
- `node app/walk.ts <folder>` walks the path in Chrome, by pointer and by keyboard, and takes pictures.
- `door/` answers the Apex calls. One it doesn't answer is refused by name, in the console too.
- `lwc/lightning/` stands in for Salesforce's `lightning-*` components; one not made stops by name.
- `lwc/salesforce/` stands in for Salesforce's small modules.

Bundled into `app.js`: Salesforce's Lightning Web Components engine and synthetic shadow (MIT).
