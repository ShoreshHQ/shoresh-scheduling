---
paths:
  - "force-app/**"
  - "scripts/**"
  - "connect/**"
---

# Field, object and component names

- **No field or object names written as text** (`"StartDate__c"`, `record.StartDate__c`, `'Week__c'`,
  `day + '__c'`): once the package has its `HereComesThe` namespace they find nothing. LWC takes names
  from `c/schema` (generated: `node scripts/generate-schema.js`); Apex uses typed
  references and `PackageSchema`; stored names (import logs, answer keys) are bare local names.
  `npm run check:namespace` fails on any one, and every component's tests also run namespaced (except the engine's seed sweeps listed in `jest.namespaced.config.js`)
  (`npm run test:unit:namespaced -- --maxWorkers=2 <files>`). Rules and guards: `docs/adr/0009-namespace-safe-names.md`.
  Installed, our components are drawn as `<herecomesthe-name>`, so never find or style one by its
  `c-` tag: use a `data-id` on it and a class (`npm run check:tag-lookups`; ADR 0009 rule 6).
