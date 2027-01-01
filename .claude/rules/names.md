---
paths:
  - "force-app/**"
  - "scripts/**"
  - "connect/**"
---

# Field, object and component names

- **Stored names (import logs, answer keys) are bare local names.** `npm run check:namespace` and
  `check:tag-lookups` refuse the rest, and say what to use (`docs/adr/0009-namespace-safe-names.md`).
