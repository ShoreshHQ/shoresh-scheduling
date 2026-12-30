# How our way of working compares with an outside workflow

A short companion to `docs/adr/0035-the-shape-of-the-codebase.md`. Greg was shown a portable
engineering workflow written for another project. This page takes its ideas, in our own words, and
says for each whether Shoresh **enforces** it (a check refuses the mistake), has it only **written
down** (it depends on an agent remembering), is **missing and worth having**, or is **not a fit**.
Where it and our rules differ, ours win. Nothing here is installed; the pilot at the end is a
proposal for Greg.

## Idea by idea

| Idea                                                                                      | Shoresh today                             | Where                                                                                                              |
| ----------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| One instructions file holds the rules, and every tool points to it                        | Enforced in practice                      | `CLAUDE.md`, `VENTURE-RULES.md`, loaded for every session in this project                                          |
| Decisions, terms and reasons live beside the code                                         | Written down, and kept up                 | `docs/adr/`, the wiki's build log                                                                                  |
| Permission checks on the server, for every consequential action                           | Enforced                                  | `cloudflare/src/requests.ts` (see the trace below) and Apex user mode                                              |
| Executable rules block mistakes even when no AI is involved                               | Enforced, widely                          | CI, lint, coverage floors, old-name and wording checks                                                             |
| Each writer works in its own checkout                                                     | Enforced                                  | A hook refuses commits in the main checkout; worktrees under `worktrees/`                                          |
| A behaviour change starts with a failing test                                             | Not written down                          | The deliberate-mistake runs check tests afterwards; a new walk test is proved with a planted mistake               |
| A repeated bug's fix goes into a type, shared code, a lint rule or a test                 | Written down                              | "A failure that costs a round leaves something behind" (`VENTURE-RULES.md`); now also point 5 of ADR 0035          |
| A pause to review the architecture at set points                                          | Written down                              | `skills/architecture-check`                                                                                        |
| A real-interface check of happy path, failure and recovery                                | Written down                              | Hands-on checks after each batch, by the coordinator                                                               |
| The reviewer reads the exact commit that merges, and any change voids the review          | **Written down only; missing as a check** | Helper rules ask for a detached worktree at a commit; nothing ties the review to the merged commit                 |
| A merge proves the branch contains current `main`                                         | **Written down only; missing as a check** | `CLAUDE.md` says so; the guard checks passed checks and a pinned head, not whether the branch is behind            |
| Quick checks run before a push, not after                                                 | **Partly enforced**                       | The pre-push hook runs `npm run lint` only                                                                         |
| Measure against a baseline: time to deliver, repeated CI work, escaped bugs, code removed | Missing, worth having                     | ADR 0035 adds the first baseline                                                                                   |
| A finish hook that sends the agent back once when its proof is stale                      | Not a fit now                             | Our guard blocks rather than prompts; a second, editor-tied loop adds machinery before the cheaper gaps are closed |
| An owner guide that works without the developer's own tools                               | Partly                                    | `docs/ci-setup.md`, `docs/try-camp-setup.md`; no recovery guide for the online app yet                             |

## One feature, traced (read only)

Saving a camp's records online, `/records/save` in `cloudflare/src/requests.ts`:

1. **Who may ask.** The app answers only where it is set to run (else 503). The sign-in settings
   must exist (503), the sign-in must check out (403, or 503 if the team's keys can't be reached),
   and the person must be on the camp's list (403 "notOnTheList").
2. **What they may do.** An unknown address is 404, a wrong method 405. A change must come from
   our own page, same origin and JSON (403 "fromAnotherSite"). The person's role must allow
   `changeCamp` (403 "notAllowed").
3. **Data.** Only then does the save reach the camp's storage, as that person.
4. **Display.** A page that is refused shows a refusal page in words, never a blank.
5. **Recovery.** An unexpected error is logged and answers 500; a save caps a request at 2 MB (413)
   and answers 502 if the records don't reply (`requests/records-door.ts`).

Each step is a single check, in one place, before the camp's data is changed (reading the
person's role reads storage). This part is in good shape;
the gaps are in how changes reach `main`, not in the app.

## Our costliest repeated failure

From the review of 2026-12-17 to 12-24, the costliest failure that was ours, not the machine's, is
**tests that passed while a planted mistake survived**: more than ten pull requests each needed an
extra round. It now has its fix, the deliberate-mistake runs on GitHub's machines. Two smaller
repeats still have none:

- **Merged on checks run against an older `main`.** Once, a branch 14 commits behind was merged
  and broke `main` (a records test expected 13 and got 14). The rule is written; nothing checks it.
- **One-second checks that failed only after a push.** 14 CI runs in a week: old names (8), the
  allowlist (5), formatting (1). Each would have failed in a second on the Mac.

## The smallest pilot worth trying

**Run the three one-second checks before every push.** Add `npm run check:old-name`, the allowlist
check, `cargo fmt --check` and `prettier --check` (formatting failures in a week were Prettier's, which `cargo fmt` won't catch) beside `npm run lint` in the pre-push hook.

- **Why this one:** cheapest, and it would have saved 14 runs (each about 13 minutes) in one week.
- **Proof it works:** in a throwaway copy (`mktemp -d`), plant an old name and push to a local bare
  repository: the push must be refused with the check's message. Remove the plant: the push goes.
- **Undo:** delete the added lines from the hook.
- **Who decides:** the hook lives in `~/Dev/dotfiles`, which this project doesn't edit. Greg sees
  the exact lines first.

A second step, once the first has proved itself: the guard refuses a merge when the branch is behind
`main`, or when no review names the pull request's full head commit. Proof and undo work the same
way.
