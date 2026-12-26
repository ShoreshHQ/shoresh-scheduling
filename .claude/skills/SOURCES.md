# Where these skills come from

- **Upstream:** https://github.com/forcedotcom/sf-skills
- **Commit:** `625863fbdee9cf4647cc964ccf6ea99b71373a83` (2026-10-16) for every skill except
  platform-apex-generate and platform-apex-test-generate, which are at
  `b757b21a206bd963b747f9088e147f2fb777986a` (2026-11-27, release 1.72.0; refreshed 2026-11-29,
  see "Refresh 2026-11-29" below).
- **License:** Apache License 2.0, Copyright (c) 2026 Salesforce, Inc. Full text:
  [LICENSE.txt](LICENSE.txt). Upstream has no NOTICE file and the skills carry no per-file
  license headers; attribution is in the repo's `NOTICE`.
- **Vetting:** wiki `salesforce/sf-skills-vetting.md` (verdicts per skill, what was checked).
  Approved by Greg 2026-10-17.

Copied as loose folders from upstream `skills/`. **None of upstream's plugins is installed**: they
add hooks that send telemetry, auto-deploy on save, and bundle skills that create or delete orgs.

## Copied

Kept as they are (plus the shared override lines): platform-validation-rule-generate,
platform-custom-tab-generate, experience-lds-best-practices-apply.

Kept with Shoresh overrides: platform-apex-generate, platform-apex-test-generate,
platform-apex-logs-debug, platform-soql-query, platform-custom-object-generate,
platform-custom-field-generate, platform-permission-set-generate, platform-docs-get,
experience-lwc-generate, experience-lwc-security-validate, experience-accessibility-validate,
experience-lwc-base-components-integrate, design-systems-slds-apply, dx-code-analyzer-run.

Review-only (descriptions shortened so they don't load on every LWC edit; preloaded by
`.claude/agents/salesforce-reviewer.md`): experience-lwc-security-validate,
experience-accessibility-validate, dx-code-analyzer-run. experience-lds-best-practices-apply's
description is shortened the same way.

## Changed from upstream

- Every `SKILL.md` starts with a **"Shoresh overrides (these win)"** section. Policy: project
  `CLAUDE.md` and those lines beat the skill text below them. They cover: one test org, never
  create or delete orgs; synchronous one-class Apex test runs, never `RunLocalTests` or queued
  runs; user-mode data access, system mode only per ADR 0001; no View All / Modify All; no
  ApexGuru or other cloud scans without Greg; no unpinned npm/pip/plugin installs; scratch
  output to the scratchpad, not the repo; technical choices made by the agent, not asked of Greg.
- Removed (downloaded tools, installed browsers, wrote files, or taught system-mode DML):
  - `platform-docs-get/scripts/` (playwright and playwright-stealth)
  - `experience-lwc-generate/scripts/` (npx slds-linter, `sf lightning dev`, writes under `~/.claude`)
  - `experience-lwc-generate/assets/apex-controller/LwcController.cls` (`SECURITY_ENFORCED` + plain DML)
  - `platform-soql-query/scripts/` (post-write hook that runs live query plans)
  - `dx-code-analyzer-run/scripts/apply-fixes.js` (rewrites repo files)
- Scripts left in place, local only, no network: `design-systems-slds-apply/scripts/search-*.cjs`
  (JSON lookups), `experience-lwc-base-components-integrate/scripts/extract-component-docs.sh`
  (awk), `experience-lwc-security-validate/scripts/*.sh` (local parse, jq),
  `dx-code-analyzer-run/scripts/*` (read Code Analyzer results; `list-rules.js` and
  `describe-rule.js` call `sf code-analyzer rules`).

## Refresh 2026-11-29

Upstream compared from `625863fb` to `b757b21a` (21 commits). Only three of these skills changed
upstream; nothing was removed upstream.

- **platform-apex-generate** (upstream `60584749`, `640f6f9b`): Step 6 uses the dx-code-analyzer-run
  skill instead of a `run_code_analyzer` MCP tool; Step 1 points to `integration-apex-symbol-table-query`;
  new `references/dml-declarations.md` and `assets/invocable-action-extension.invocableactionextension-meta.xml`
  (optional Flow "DML declaration" file for an `@InvocableMethod` that always writes records), and
  `assets/invocable.cls` mentions it; leftover merge-conflict marker removed from `assets/abstract.cls`;
  wording trims.
- **platform-apex-test-generate** (upstream `60584749`, `a9054f94`): lists the only real `Assert`
  methods (no `areSame`), warns that `trigger` is a reserved word, points to
  `integration-apex-symbol-table-query`.
- Both get a new override line: `integration-apex-symbol-table-query` is not in the public repo and
  not installed, so read the class source (platform-docs-get for built-in types).
  platform-apex-generate also gets two: no InvocableActionExtension files or `package.xml` without an
  ADR, and actions never return exception type names (`e.getTypeName()`); people and the AI get
  Shoresh's plain words, or a support code (CORE-6.15).
- **platform-soql-query** (unchanged upstream): new override line to ignore its `WITH SECURITY_ENFORCED`
  examples and use user mode.
- **Every override block**: the API version line no longer hard-codes 67.0; it points to the version
  in `sfdx-project.json`.
- **Not taken:** platform-custom-field-generate's formula-field rewrite (upstream `4e573924`; the repo
  has no formula fields), so it stays at `625863fb`. No new skills added.
- **experience-accessibility-validate: kept as it is.** Upstream also ships a copy inside
  `plugins/builder/experience-lwc/skills/`, which looked newer, but its reference files are the
  2026-08-27 text. Upstream's loose copy (the one here) was revised on 2026-09-18 (`2678b925`): the
  per-file false-positive rules moved into `SKILL.md`, the tables reviewer was rewritten, form-label
  and group-naming rules were added, and `scripts/contrast-ratio.py` was dropped. The plugin copy's
  `SKILL.md` matches upstream's loose `SKILL.md` word for word (ours differs from it only by the
  shortened description and the override block), so ours is already upstream's newest text. Its
  `contrast-ratio.py` was read in full (standard library only, no network, prints to stdout, writes
  no files) but not added, since the references here no longer call it.

## Not copied

- Skipped by the vetting: platform-apex-test-run (says "synchronous is the default", which is
  false), platform-flexipage-generate, platform-metadata-deploy, experience-lwc-accessibility-jest-run,
  design-systems-slds-validate, dx-code-analyzer-configure, dx-pkg-post-install-configure,
  dx-apexguru-scan (uploads code), platform-sharing-*, platform-agentexchange-partner-offers-configure.
- Never: org lifecycle and packaging skills (dx-org-manage, dx-org-snapshot-manage,
  dx-org-shape-manage, platform-trial-org-create, platform-sandbox-configure,
  dx-org-devhub-configure, experience-ui-bundle-2gp-deploy), platform-destructive-deploy,
  platform-apex-anonymous-run.

## Updating

Re-vet before moving to a newer commit: diff upstream between the two commits for these folders,
re-apply the removals above, keep the override sections, update the commit here and in the wiki,
and update the sf-skills line in the repo's `NOTICE` and in
`force-app/main/default/staticresources/Connector/NOTICE.txt` (the connector's copy, built from `NOTICE` and not in git).
