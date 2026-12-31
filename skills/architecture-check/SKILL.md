---
name: architecture-check
description: Review how one module of Shoresh's code is put together, as a loop run by one command, and turn the best finds into small proven changes. Use when the last piece of a module merges, before a large area is moved or rebuilt, when a change needs edits in many places, or when Greg asks for an architecture review.
---

# Architecture check

Runs the `improve-codebase-architecture` skill (mattpocock/skills, MIT) with nobody there: the
command starts it, it may only read, and the coordinator makes the engineering choices. Greg decides
only what a camp would notice.

It runs beside other work. It stops other work only for a real mistake: a wrong schedule, lost or
exposed data, or a hole in sign-in.

## Steps

1. **List the pieces.** When you brief a module's build pieces, add each branch name to the module's
   `pieces` in `modules.json` (add the module, with its folders, if it isn't there).
2. **Ask what is due**, after `git fetch`: `npm run architecture:loop -- --due`. A module is due when
   every listed branch was merged into `origin/main` and its code changed since its last review.
3. **Run a round** from a worktree whose module folders match `origin/main`:
   `npm run architecture:loop -- <module>`. It takes several minutes (30 at most), changes no product
   code, and prints the report's path, up to three Strong finds as pieces, and whether the loop is
   finished. A failed round records nothing and says why.
   It needs a signed-in `claude`: a program started from inside a Claude app session has no sign-in,
   so run it from a terminal where `claude` is signed in.
4. **Decide.** Check each Strong find against the code first. In `reviews.json`, change its `status`
   from `open` to `taken` (with `branch`) or `refused` (with `reason`; later rounds won't raise it).
   A find that changes what a camp sees goes to Greg, as options with a recommendation. Brief each
   taken find as its own small change, with the proof any change needs. The other finds go in
   `docs/conversion/register.md`. Commit `modules.json` and `reviews.json`.
5. **Run the next round** when the taken pieces have merged (keep their branches until then: a
   deleted one counts as merged only by its own pull request). The loop ends when a round gives no
   Strong find, or after three rounds; it starts again only when a new branch is added to the
   module's `pieces`.
6. **Tell Greg in a few plain sentences:** what was looked at, what is changing and what a camp or
   the work gains, and what was left alone. Offer the report when a picture would say it better.
7. **Measure after.** For each change made: lines, files a typical change touches, speed, and tests'
   running time, before and after. If a change made nothing easier, say so.
