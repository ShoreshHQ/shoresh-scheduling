---
name: helper-brief
description: Write the brief for a helper (agent or session) that builds, fixes or reviews something in Shoresh, so it starts at once and nothing costs an extra round. Use before starting any helper, and when a builder reports back and its review is next.
---

# Brief a helper

The helper knows nothing of this conversation. The brief holds only what is particular to the piece;
everything every helper must know is in [helper-rules.md](helper-rules.md), which it reads itself.
Don't copy those rules into the brief.

## Steps

1. **Cut the piece.** One outcome a camp or the next piece can use, small enough to review in one
   sitting. Pieces that touch different files start now, side by side. One helper builds one piece:
   it stays for that piece's review fixes and join, then ends. The next piece goes to a fresh
   helper, whose brief carries what the last one learned (2026-12-25: eight helpers kept for piece
   after piece re-read over 100 million tokens each).
2. **A new or redesigned screen starts from the app's real styles, with the smallest change shown
   first** (Greg, 2026-12-30). Before building it, the helper pictures that change with real-looking
   made-up data, in its fullest state, at 1440 and 1024 (desktop only, 768 the narrowest). The coordinator checks it beside Generated Schedule, then shows Greg both. Building starts on
   Greg's yes; any later change a person would see in its
   layout, colors or words goes back the same way (2026-12-24 and 12-25: four screens
   were built whole, then sent back).
3. **Write the brief**, in this order:
   - First line: "Read `skills/helper-brief/helper-rules.md` in full and follow it", with the path
     in a checkout that has it (a worktree made from an older commit may not).
   - The goal, and what done looks like to the person using it.
   - The exact commit to start from or review, copied from git's output, and the worktree and branch name.
   - What to read, as paths, and what is already decided or ruled out.
   - Which skills, at most three, from the table below.
   - Which tools it may use, when that isn't all of them: the test org, a browser, the web, GitHub's
     long runs.
   - What not to touch, and which other pieces are being built beside it.
   - Where this piece is most likely to go wrong.
4. **Pick the model: Sonnet for building and second looks, Haiku for searches and docs.** The top
   model needs its reason on the brief's second line: any change to how the engine schedules, a proof, the design of a new part, or the first
   review of tricky logic (2026-12-25: 8 of every 10 steps ran on the top model out of habit).
5. **For a review**, add:
   - A fresh helper that built none of it, told what the change is for. The builder's results are
     claims to check, never the conclusion.
   - Core: follow `.claude/agents/core-reviewer.md`. Anything Salesforce can see:
     `.claude/agents/salesforce-reviewer.md` too. Anything online: a second reviewer for security and
     accessibility, beside the first.
   - What the builder already proved, so the reviewer hunts elsewhere, and about ten mistakes of its own.
     It reruns no suite: only those mistakes, with the tests that should catch them.
   - The full pass criteria: what must be true of this piece for a PASS, one line each, so the reviewer
     checks every one and says which it couldn't.
   - The answer wanted: PASS or NOT YET, then findings by harm to a camp, each with its fix, split
     into before merging and later.
6. **Keep it moving.** The review starts when the branch is pushed. The pull request is opened after
   the findings are fixed, so GitHub runs once, on what will merge. Several pieces are stacked (`helper-rules.md`,
   "Finishing"), and one pull request at the top runs once. Findings go to the builder as each reviewer finishes; it pushes once, with all of
   them fixed.

Done when a stranger could start from the brief alone, and every line in it is about this piece.

## Skills by kind of work

| Work                                  | Skills                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Moving old code to Rust or TypeScript | `refactoring-patterns`, `software-design-philosophy`; `working-with-legacy-code` where tests are thin |
| A new module, or its doorway          | `codebase-design`, `clean-architecture`                                                               |
| New behaviour                         | `tdd`                                                                                                 |
| Records, saving, syncing              | `ddia-systems`, `release-it`                                                                          |
| Sign-in, permissions, anything online | `security-review`, `release-it`                                                                       |
| A bug, or something slow              | `diagnosing-bugs`                                                                                     |
| Reviewing the core                    | the three `.claude/agents/core-reviewer.md` lists                                                     |
| Salesforce                            | the matching skill in `.claude/skills/`                                                               |

When two disagree, the simpler result wins; none of them widens a change beyond its task.
