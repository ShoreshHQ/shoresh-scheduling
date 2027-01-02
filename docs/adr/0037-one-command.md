# 0037. One command and one skill

Date: 2027-01-02. Status: accepted (Greg).

## Context

Greg: "let's talk through putting the skills to install, maintain, access, shoresh are, at least
here, running through a cli potentially and not as an installed package. it is so many to see and
they are not well named either". He chose: "One command: I build the shoresh command and one skill
here; camps keep the connector."

An AI working here was listed 22 skills for each worktree it had touched (5 of ours, 17 Salesforce
ones): 242 with eleven worktrees.

## Choices

1. **`./shoresh`** (`skills/shoresh/cli.js`) is the front door: `install`, `health`, `update`, `mend`,
   `undo-update`, `remove`, `schedule`, `preview`, `dev`, and `help <command>`. `schedule` runs the connector's built copy, so it does what the connector does, but for `run_script`, and but for both Undos
   (`undo_last_change`, `undo_learned_answer`): each command is its own run, and its help says so.
   Where the copy can't be built, or its version is behind, nothing runs. It only dispatches.
   The scripts keep their own guards and words, and run as before. To run it from any folder,
   link the file: `ln -s <the code>/shoresh /usr/local/bin/shoresh`. `package.json` has no `bin`: the
   connector must not be installable from GitHub or a registry (API-1.15, `connect.test.js`).
2. **One listed skill, `shoresh`.** Our building pages are `./shoresh dev <name>`.
3. **The Salesforce pages are not skills.** They are in `.claude/salesforce/`, named by a rule that
   loads with files under `force-app/` and by the `salesforce-reviewer` agent. Not under
   `force-app/.claude/skills`: every edit to a page would count as a Salesforce change, and they
   would still be listed once per worktree.
4. **The connector camps use keeps its code and its skill `camp-scheduling`.** Its NOTICE names the
   pages' new place, so its version went from 1.0.432 to 1.0.433.

## What remains

A worktree still lists `shoresh` once, and one on a branch without this change still lists the old 22.
Claude Code's documents name no setting that merges the same skill across worktrees.
