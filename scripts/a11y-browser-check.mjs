#!/usr/bin/env node
/**
 * Real-browser accessibility check of the Shoresh Scheduling tab in the test org (shoresh-test).
 * Local only, never in CI: it signs in to the shared test org and changes the made-up camp.
 *
 * Drives Camp setup, Manual Build, Generated Schedule, Versions, Publish and Update to match
 * setup with the keyboard only (Tab, Enter, Space, Escape, arrows, typing) and checks:
 * - where focus is after each menu, dialog and tool closes (through shadow roots);
 * - that the live regions say something after saves, builds and publishing;
 * - that every enabled rail action is reachable with Tab, and that the rail's menus (Edit,
 *   Build, the counter, Published) open, move with the arrows and close with Escape;
 * - that the week's '›' arrow, dim once it reaches the last week, leaves focus on the week;
 * - that a field's error (a blank season name, put back after) reads at 4.5:1 on the surface
 *   behind it;
 * - that "Same location?" merges a place typed twice, and Ctrl+Z / Ctrl+Shift+Z undo and redo
 *   on Manual Build (also with nothing focused), never inside a box;
 * - that a placement's bottom handle stretches it with a real mouse drag on Manual Build (the
 *   one place the check uses the mouse: Greg's drag, 2026-10-21), the span growing live, a ghost
 *   on the slot that stops it, and the longer placement kept on letting go;
 * - that a drawer tile held from the keyboard outlines its activity's cells and draws "fits
 *   here" only on Open cells, and Escape lets go; that pointing at a cell outlines the other
 *   cells of its activity (the mouse again); and that Accept in the counter's dropdown is reached
 *   with the arrows, hides its line, is said, and moves focus on (ADR 0008 part 8);
 * - that cells chosen with Shift+Right on Manual Build are copied with Ctrl/Cmd+C and pasted with
 *   Ctrl/Cmd+V on the next time block, said, focus kept on the grid, and undone in one step
 *   (ADR 0008 part 9);
 * - that a setup table row in the shared pattern (ADR 0015 choice 11) shows its week ticks
 *   while it is edited, Tab reaching them; that unticking a week with placements asks first
 *   and, cancelled, leaves focus back on the tick, still ticked; and that its details open from
 *   its chevron with focus kept there; that a place whose type is changed in its details moves
 *   to its new section with the cursor kept in its notes, the move said; that a bunk given
 *   another unit in its details says what changes before it is saved, and once saved moves to
 *   that unit's section with the cursor in its name, the move said; that Import a list on Groups
 *   lays a file into the table in the screen's place (a new bunk dashed under its unit, a change
 *   crossed out), Leave out keeps the cursor, and Cancel brings the table back with nothing
 *   saved (ADR 0007 choice 33), and on Programs a new program the same way; with --shots it also saves each restyled setup screen at rest and a
 *   group row under the pointer, for docs/design/screens/;
 * - step 3b (ADR 0015 choice 12): on Activities, that a row's "how often" numbers show while it
 *   is edited, Tab reaching them, and that its chevron opens its details beside the table with
 *   focus on their heading, Close putting focus back on the chevron; that an activity whose
 *   priority is changed in its details moves to that priority's section, still marked open, the
 *   cursor kept on Priority, and Close finds its chevron there; on Recurring activities,
 *   that a row's day ticks show while it is edited, Tab reaching them; and that New season and
 *   Copy this season open from the camp row's small menu (Season actions) and Cancel puts focus
 *   back on it;
 * - Special events (ADR 0014 choices 11 and 12): a special day added by keyboard says what it
 *   started from; its details open from its chevron with focus on their heading; its schedule
 *   opens from View schedule with focus on its name, a name typed into a cell is saved and said,
 *   and the way back puts focus on View schedule (choices 14 and 15); "Put on a day" puts it on
 *   a week's day by keyboard, what was done said and focus back on Put on a day (slice 4); its
 *   Take off under Placed on takes it off that day by keyboard, what comes back said and focus on
 *   Put back (slice 6); Close puts focus back on the chevron; then it is deleted again;
 * - rules Shoresh guessed (ADR 0006 §21): an activity's how often, marked as an import would
 *   mark it, carries the needs-a-look corner; Tab reaches it, Enter opens its words with the
 *   cursor on Looks right, Escape puts the cursor back on the mark, and Looks right clears it,
 *   said, with the cursor on that row's "at least" box;
 * - the living dot field on Roots (ADR 0015 choice 13): it is drawn, hidden from screen readers,
 *   glows when the mouse moves near it and settles back to rest, logs no errors, and with reduced
 *   motion asked for (emulated) it stays still while the mouse moves;
 * - Roots' table (ADR 0020): Tab into a meld fans it (axe with it open), an arrow moves to the
 *   next card, Escape closes it with the cursor on its front card and Tab opens it again on the
 *   next card; Enter grows Weeks out of its card with focus on Weeks' heading, and the rail's Back
 *   to Roots shrinks it home with the cursor on the Weeks card (the menu's Roots too); the pointer resting on a meld opens it and leaving closes it; with reduced motion
 *   emulated a card opens its screen at once; a card starts to grow within 250 ms of Enter and
 *   going home too, with no frame held over 120 ms; the Weeks card's bars (at most twelve) read
 *   on the check camp's long season; Manual Build's and Recurring activities' faces cut no name
 *   short and drop none, and every fixed activity on its card keeps its padlock; in a 560 px tall
 *   window every meld's name stays on the table, the lower side stack's wholly below the upper
 *   one's cards (ADR 0020, R1.1 and R2); the hand (R2): a made-up event on a day with nothing
 *   planned is dealt as a card named by what is off (axe); every hand card is whole, at the
 *   mock-up's size (smaller, never under 196 wide, only while the window has no room for it) and
 *   overlapped by nothing (the worksheet bar below it), at rest and with a meld open, at 1440, 1280
 *   and 1024 wide and in a 560 px tall window, and at 1440 by 900, 1280 by 800 and 1024 by 768
 *   Roots ends inside the window (the worksheet bar whole); Tab and Enter grow Special events out
 *   of it with the event's schedule open, and once dealt with (deleted) the menu's Roots goes
 *   home to that card and it is played onto its meld (with --hand-shots, pictures of the hand);
 * - that a locked cell on Generated Schedule shows the padlock in its bottom-right corner, with
 *   no edge drawn for the lock, clear of its name and of the needs-a-look corner, both visible
 *   (Greg, 2026-10-22; ADR 0015 choice 6);
 * - LOCK-1.1 (docs/protocol; Greg, 2026-12-27) on Generated Schedule, after the lock's look: a free
 *   cell changed by keyboard to another activity shows its new name and no padlock; the same cell
 *   changed again (by a real mouse drag of a tile from the bar below the grid, the second of the
 *   places the check uses the mouse) is allowed and still shows none; Rebuild from the Build menu
 *   keeps the hand's choice, still with no padlock; the cell a person locked still shows its
 *   padlock and refuses a change in words ("Locked: ..."), and stays. The cell is put back to
 *   its first activity after. With --shots the hand-edited cell is saved as hand-edited-cell.png;
 *   `--only locks` runs just this step and the lock's look beside it;
 * - the Saved versions page with special days and events (ADR 0014 slice 5): on a version made for the
 *   check (by Apex) with a special day on Tuesday and an event on Monday, the Tuesday pill names
 *   the special day and its line shows under the grid; an event's "View <name>" reached by Tab
 *   shows its own schedule with focus on the way back ("← Monday"), and back puts focus on that
 *   View again; axe on both. In Group View, Tuesday is one block named for the special day, and
 *   Enter on it opens that special day's own schedule (Greg 2026-10-29). The special day, the
 *   event and the version are deleted after;
 * - the Saved versions page's rail (ADR 0005 §14): Versions naming the version on screen, Excel and
 *   Print reached by Tab in that order, Print the filled button; Group View's bunk chosen on the
 *   rail with its grid shown; an activity's card in Activity View opening its grid with focus on
 *   the rail's choice that now names it; axe on each view (with --shots, each view and Versions
 *   open, for docs/design/screens/);
 * - the Saved versions page's raindrop (issue #129; ADR 0005 §14, ADR 0019 choice 9): on a version made
 *   for the check (by Apex, through the server's own day save) with the first bunk's Monday first
 *   time block switched to Gym games, the rain plan, the Monday pill ("Mon") is named "…, rainy day" and
 *   carries the drop; Daily View draws one raindrop, before Gym games, said "Gym games, rain plan";
 *   so does Group View for that bunk and Activity View for Gym games (before the bunk's name);
 *   axe on each. The version is deleted after;
 * - the menu's Schedules title as a doorway (wiki decision 61): reached with Tab as a button in
 *   the menu, Enter opens the season's weeks with focus on their heading (axe); a week's
 *   "Manual Build, <week>" (another week than the check's, when the camp has one) opens Manual
 *   Build with focus on its heading and its Week picker on that week;
 * - Import last year (ADR 0006, redesigned in ADR 0015 choice 15): opened from Roots with focus on
 *   its heading; two made-up files chosen, the cursor on the one page's first question; a choice
 *   pressed keeps the cursor; a Comes in count opens into its names; Chugim read as an elective
 *   set (electives slice E9) and Not electives pressed by keyboard keeps the cursor; Start again puts the cursor
 *   on the heading and Back to Roots on Roots'; axe on the drop well and the page. Add is never
 *   pressed, so nothing is imported;
 * - Electives setup (repo ADR 0018, slice E4), opened from the menu with no page address, both
 *   electives entries listed as built, not Coming (slice E11): focus on its heading, axe; an offering's
 *   chevron opens its linked choices beside the list with focus on their heading (axe); the
 *   linked choices editor (slice E8) by keyboard: the name typed and left is saved, Space on a
 *   linked period unticks it with focus kept and ticks it back, each in the org (axe); Close
 *   putting focus back on the chevron; a guessed elective's Looks right is not shown at rest and
 *   is shown once Tab reaches it, then saved and said, the
 *   cursor then on the row's first field (Looks right is gone); the
 *   needs-a-look corner on seats not filled in opens its words with the cursor kept on it, and
 *   Escape closes it. Then the rail's Download this list (the offerings in the list's
 *   layout) and Import a list (focus on its heading, axe; the download with one offering's
 *   seats changed read back as that one change, saved and said, and in the org; a choices
 *   file said, nothing saved in the org, Import choices taking focus and opening that screen, axe).
 *   The check's own elective set is made by Apex first and deleted after.
 *   `--only electives` runs just this step and the next (with the camp's seed), for a change to
 *   those screens; `--only lists` runs just the Import a list steps (Groups, Programs, Special
 *   events and Electives);
 * - an elective set on Manual Build's grid (repo ADR 0018 slice E5), keyboard only: the drawer's
 *   first tile is the check's set; Enter picks it up, focus to the grid; Space on an Open cell
 *   puts it down, focus kept on that cell, which reads "<set> (2)" with the set's mark; axe;
 *   Ctrl/Cmd+Z takes it
 *   back. The set is made by Apex first and deleted after;
 * - Import choices (electives slice E6; ADR 0017 choices 10 to 21), opened from Elective seats'
 *   Build menu (it is not a menu entry), starting on the set and week chosen there: a made-up
 *   choices sheet chosen, focus on each card's heading as That's right and Next move on, an
 *   unknown name left out by keyboard, the count said, then Cancel: nothing imported, said, focus
 *   on Choose a file; axe on each card.
 *   It makes the check's elective set once ("Check chugim") and brings in no campers;
 * - Elective seats (electives slice E7; repo ADR 0018 choices 28 to 37), opened from the menu
 *   (slice E11): focus on its heading; Assign Seats said; a cell's
 *   roster (a full screen) opened by keyboard with focus on its heading; the padlock pressed and
 *   said; Escape back on the cell; By Camper; Finalize, a row of the state menu, said (or its
 *   refusal); axe on each. Then (slice E10) the state menu (Download once final) and Clear…, a row
 *   of the Build menu, opened by keyboard, focus on its heading, a week picked, axe on each, and
 *   Escape back on Build; Clear is never pressed. It makes its own
 *   set, two activities with no place, three made-up campers and a run in the check week's Manual
 *   Build draft, and deletes them after;
 * - Copy season, Camp words and Programs (wiki decision 56, ADR 0015 choice 14): a program added
 *   from the Programs table's blank row by keyboard is said, its no-time-blocks corner shows, and
 *   its trash can deletes it after the question, said; on Camp words the Group row's word typed
 *   shows its plural guessed, is saved and said when left, then put back, and the Elective row's
 *   word the same, with the menu then reading it for Electives and Elective seats (decision 66,
 *   ADR 0018 choice 62); Copy this season
 *   draws the weeks twice, as many above as below;
 * - Settings (ADR 0023): opened from the menu's foot, What Shoresh has learned shows as one
 *   running list, no groups, each line saying how, what Shoresh already knew last; About's
 *   footnotes go to their notes and back by keyboard, and Legal shows its copyright, licence
 *   and code;
 * - axe-core (WCAG 2.0/2.1/2.2 A and AA) on each screen.
 * It writes a plain report (default report-<today>.md, beside the screenshots). It fixes nothing.
 *
 * The sign-in link comes from `sf org open --url-only --json` and stays in memory: it is never
 * printed, logged or written, and every message is scrubbed of links and session ids
 * (scripts/a11y-browser-check-lib.js). Uses Google Chrome as installed on this Mac (no browser
 * download).
 *
 * Usage: node scripts/a11y-browser-check.mjs [--report <path>] [--headed] [--shots <dir>]
 *   [--only electives|lists|seats|settings|roots|publish|locks]
 * How to run, and the org rules it follows: docs/ci-setup.md.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { ciUsingTheOrg } = require("./ci-busy.js");
const { apex: runApex } = require("./org-session.js");
const { chromium } = require("playwright-core");
const { AxeBuilder } = require("@axe-core/playwright");
const {
  describeFocus,
  formatFocus,
  focusMatches,
  failingElements,
  AFTER_LINE_UNDO,
  isSalesforceDateButton,
  matchDateButtons,
  missingAxeScreens,
  handEditProblems,
  lockRefusalProblems,
  describeDateButtons,
  describeRootsCards,
  isRootsPictureMismatch,
  scrub,
  Results,
  renderReport
} = require("./a11y-browser-check-lib.js");
const {
  orgNamespace,
  withNamespace,
  bareName,
  tabPath,
  tagPrefix,
  ownTags,
  ownTagsFor,
  isOwnTag
} = require("./org-namespace.js");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Our own components, by tag (c-week-editor) or module (c/weekEditor), for telling our errors
// from Salesforce's; in an org made with the package's namespace, by its name instead
// (herecomesthe-week-editor, herecomesthe/weekEditor). Both are accepted, so this needn't know
// which the org is: the package's namespace is enough here.
const OUR_COMPONENTS = (() => {
  const names = readdirSync(join(ROOT, "force-app/main/default/lwc"));
  const tags = names.map((n) =>
    n.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
  );
  const { namespace } = JSON.parse(
    readFileSync(join(ROOT, "sfdx-project.json"), "utf8")
  );
  const owners = ["c", ...(namespace ? [namespace] : [])].join("|");
  return new RegExp(
    `\\b(?:${owners})[-/](${[...tags, ...names].join("|")})\\b`,
    "i"
  );
})();
const ORG = "shoresh-test";
// The check's own made-up camp, set up by the walkthrough's seed (scripts/apex/sample-version.apex)
// under another name, so "Sample Camp (made up)" stays as the walkthrough expects it. Each run
// makes its one week fresh (seedCamp), so Start, Generate and Save version happen every time.
const CAMP = "Keyboard check camp (made up)";
const SEED = join("scripts", "apex", "sample-version.apex");
const SEED_NAME = "final String CAMP_NAME = 'Sample Camp (made up)';";
// The test org's namespace ("HereComesThe", or "" for an org made without one), read before the
// browser starts (readNamespace). An org made with it may draw our components under it, so every selector naming one
// goes through drawn(), which matches it drawn either way (c-camp-setup or herecomesthe-camp-setup).
let NAMESPACE = "";
const drawn = (selector) => ownTags(selector, NAMESPACE);
// The Shoresh screen's tag as describeFocus names it (always c-...), and as a selector matching it
// drawn either way (APP, set once the org is read).
const APP_NAME = "c-camp-setup";
let APP = APP_NAME;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// The fixed activity the check deletes and adds again in its camp, so the run's week no longer
// matches setup (for Update to match setup). Period 6 is free every day on the made-up camp.
const SETUP_CHANGE = "Assembly";
const SETUP_CHANGE_BLOCK = /^Period 6$/;

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const today = new Date().toISOString().slice(0, 10);
const shotsDir = resolve(
  argValue("--shots", join(tmpdir(), "a11y-browser-check"))
);
// Beside the screenshots, out of the repo: a run's report is a record of that day, not a document.
const reportPath = resolve(
  ROOT,
  argValue("--report", join(shotsDir, `report-${today}.md`))
);
const headed = args.includes("--headed");
// Where the hand's pictures go (Roots R2: cards in hand, one being played away, a calm hand), if
// asked for: --hand-shots <folder>.
const handShotsDir = argValue("--hand-shots", null);
// Some steps on their own (the camp is still seeded first): "electives", "lists" (Import a
// list on Groups and on Electives, ADR 0007 choice 33), "seats" (Elective Seats), "settings"
// (Settings with About and Legal), "roots" (Roots' axe check and the season form with its date
// pickers), "publish"
// (Manual Build opened, its week started, then Publish and Unpublish: for a change to the menu or
// the question), or "locks" (Generated Schedule opened and generated, the lock's look, and the
// hand-edit rule beside it).
const only = argValue("--only", null);
if (
  only &&
  ![
    "electives",
    "lists",
    "seats",
    "settings",
    "roots",
    "publish",
    "locks"
  ].includes(only)
) {
  console.log(
    `--only knows "electives", "lists", "seats", "settings", "roots", "publish" and "locks"; not "${only}".`
  );
  process.exit(1);
}

const say = (text) => console.log(scrub(text));
const run = (cmd, cmdArgs) =>
  execFileSync(cmd, cmdArgs, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });

// ---------- before the browser: CI, the org, the made-up camp ----------

function refuseInCi() {
  if (process.env.CI) {
    say(
      "This check is local only (it signs in to the shared test org). Not run in CI."
    );
    process.exit(1);
  }
}

/** CLAUDE.md: don't use the test org while a CI run is using it. */
function refuseWhileCiRuns() {
  try {
    const ci = ciUsingTheOrg();
    ci.ignored.forEach((line) => say(line));
    if (ci.busy) {
      say("A CI run is using the test org. Try again when it has finished.");
      process.exit(1);
    }
  } catch (e) {
    say(`Could not ask GitHub whether CI is using the test org: ${e.message}`);
    process.exit(1);
  }
}

/** Runs anonymous Apex in the test org; returns its debug log. */
const apex = (code) => runApex(code, { org: ORG });

/**
 * The check's camp (first run only), then the check's own week in it, made fresh: the week an
 * earlier run added (the latest), with its drafts and saved versions deleted, so Start, Generate
 * and Save version happen again and the camp gains no more weeks. Published schedules are kept
 * history (`PublishedHistory`, `PublishedGuard`): they stay, and this run publishes the same week
 * again. Only the first run adds a week. Returns the week's name.
 */
function seedCamp() {
  const count = JSON.parse(
    run("sf", [
      "data",
      "query",
      "--target-org",
      ORG,
      "--json",
      "--query",
      withNamespace(
        `SELECT COUNT() FROM Camp__c WHERE Name = '${CAMP}'`,
        NAMESPACE
      )
    ])
  ).result.totalSize;
  if (count === 0) {
    say(`Setting up "${CAMP}" with the walkthrough's seed (${SEED})...`);
    const seed = readFileSync(join(ROOT, SEED), "utf8");
    if (!seed.includes(SEED_NAME))
      throw new Error(`${SEED} no longer names its camp as expected.`);
    apex(seed.replace(SEED_NAME, `final String CAMP_NAME = '${CAMP}';`));
  }
  const logs = apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Season__c season = [SELECT Id, EndDate__c FROM Season__c WHERE Camp__c = :camp.Id ORDER BY CreatedDate LIMIT 1];
List<Week__c> weeks = [SELECT Id, Name, StartDate__c FROM Week__c WHERE Season__c = :season.Id ORDER BY StartDate__c DESC];
Week__c week;
if (weeks.size() > 1) {
  week = weeks[0];
  List<Schedule__c> drafts = [SELECT Id FROM Schedule__c WHERE Week__c = :week.Id AND Status__c != 'Published' AND PublishedAt__c = NULL AND PublishedBy__c = NULL AND PublishKey__c = NULL];
  delete drafts;
  System.debug('A11Y_RESET[' + drafts.size() + ']');
} else {
  Date monday = weeks.isEmpty() ? Date.newInstance(2027, 6, 28) : weeks[0].StartDate__c.addDays(7);
  Integer n = weeks.size() + 1;
  if (season.EndDate__c < monday.addDays(4)) {
    season.EndDate__c = monday.addDays(4);
    update season;
  }
  week = new Week__c(Season__c = season.Id, Name = 'Week ' + n, StartDate__c = monday, EndDate__c = monday.addDays(4), SortOrder__c = n);
  insert week;
}
// Rainy day (ADR 0019): Soccer is outdoors with Gym games as its rain plan.
Map<String, Activity__c> byName = new Map<String, Activity__c>();
for (Activity__c a : [SELECT Id, Name FROM Activity__c WHERE Season__c = :season.Id AND Name IN ('Soccer', 'Gym games')]) {
  byName.put(a.Name, a);
}
if (byName.size() == 2) {
  update new Activity__c(Id = byName.get('Soccer').Id, Outdoor__c = true, RainPlan__c = byName.get('Gym games').Id);
}
System.debug('A11Y_WEEK[' + week.Name + ']');
`);
  // The log also echoes the code above, quote marks and all: only the debug line matches.
  const week = /A11Y_WEEK\[([^\]']+)\]/.exec(logs);
  if (!week) throw new Error("The check's week was not reported back.");
  const reset = /A11Y_RESET\[(\d+)\]/.exec(logs);
  say(
    reset
      ? `Made ${week[1]} of "${CAMP}" fresh (${reset[1]} draft or saved schedules deleted); the check works on it.`
      : `Added ${week[1]} to "${CAMP}"; the check works on it.`
  );
  return week[1];
}

/**
 * What the check's own steps add, left in its camp by a run that stopped part way or by a save
 * that answered "can't tell" but went through (runs of 2026-12-08 and 12-09): each step expects to
 * add these afresh, so a leftover one throws it (and the steps after it) off. Only the check's own
 * names, matched letter for letter (a person's "check program" stays), only in the check's camp; "pool" only as the check types it (the seed has "Pool").
 * Returns how many were deleted.
 */
function clearLeftovers() {
  // SOQL's IN ignores case, so a person's "check program" would match 'Check program': every
  // name is kept only when it equals the check's own, letter for letter (Set.contains does).
  const logs = apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
List<SObject> gone = new List<SObject>();
Set<String> bunks = new Set<String>{'Check new bunk', 'Check pasted bunk'};
for (Group__c g : [SELECT Id, Name FROM Group__c WHERE Division__r.Program__r.Season__r.Camp__c = :camp.Id AND Name IN :bunks]) {
  if (bunks.contains(g.Name)) gone.add(g);
}
Set<String> programs = new Set<String>{'Check program', 'Check import program'};
for (Program__c p : [SELECT Id, Name FROM Program__c WHERE Season__r.Camp__c = :camp.Id AND Name IN :programs]) {
  if (programs.contains(p.Name)) gone.add(p);
}
for (Location__c l : [SELECT Id, Name FROM Location__c WHERE Season__r.Camp__c = :camp.Id AND Name = 'pool']) {
  if (l.Name.equals('pool')) gone.add(l);
}
// Deleting the type puts a place in it back to none (its lookup clears), as the step leaves Pool.
for (LocationType__c t : [SELECT Id, Name FROM LocationType__c WHERE Season__r.Camp__c = :camp.Id AND Name = 'Check type']) {
  if (t.Name.equals('Check type')) gone.add(t);
}
// A special day still on a day can't be deleted: a run stopped between Put on and Take off
// leaves it on one, so its days go first.
Set<Id> dayIds = new Set<Id>();
for (SpecialDay__c d : [SELECT Id, Name FROM SpecialDay__c WHERE Season__r.Camp__c = :camp.Id AND Name = 'Check day']) {
  if (d.Name.equals('Check day')) { dayIds.add(d.Id); gone.add(d); }
}
delete [SELECT Id FROM SpecialDate__c WHERE SpecialDay__c IN :dayIds];
Integer deleted = 0;
List<String> why = new List<String>();
for (Database.DeleteResult r : Database.delete(gone, false)) {
  if (r.isSuccess()) deleted++;
  else why.add(r.getErrors()[0].getMessage().replace(']', ')'));
}
System.debug('A11Y_LEFTOVERS[' + deleted + ' of ' + gone.size() + ' ~ ' + String.join(why, ' / ') + ']');
`);
  // Not "|": the debug log writes it as &#124;.
  const m = /A11Y_LEFTOVERS\[(\d+) of (\d+) ~ ([^\]]*)\]/.exec(logs);
  if (!m) throw new Error("The check's leftovers were not reported back.");
  if (m[1] !== m[2])
    throw new Error(
      `Only ${m[1]} of ${m[2]} of the check's leftovers could be deleted (${m[3]}): clear them by hand.`
    );
  return Number(m[1]);
}

/**
 * Week 1 of the check's camp with placements in a Manual Build draft, so unticking a group's
 * Week 1 on Groups asks first (askedAboutAWeek). Versions don't count as placements
 * (PlacedInWeeks), and a fresh camp has only the seed's version there: the draft is started from
 * that version, as "Start from another week" does (or blank, with its fixed and recurring
 * activities, when there is none). Kept between runs; nothing is added once it is there.
 */
function seedPlacedWeek() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Season__c season = [SELECT Id FROM Season__c WHERE Camp__c = :camp.Id ORDER BY CreatedDate LIMIT 1];
Week__c first = [SELECT Id FROM Week__c WHERE Season__c = :season.Id ORDER BY StartDate__c LIMIT 1];
Program__c program = [SELECT Id FROM Program__c WHERE Season__c = :season.Id ORDER BY SortOrder__c LIMIT 1];
if (ManualDrafts.find(program.Id, first.Id) == null) {
  List<Schedule__c> versions = [SELECT Id FROM Schedule__c WHERE Program__c = :program.Id AND Week__c = :first.Id AND Status__c = 'Version' ORDER BY CreatedDate LIMIT 1];
  if (versions.isEmpty()) ManualDrafts.start(program.Id, first.Id);
  else ManualWeekStart.start(program.Id, first.Id, versions[0].Id);
}
`);
}

/**
 * An activity of the check's camp marked as an import marks what it guessed (SetupGuessRecords): its
 * how often, with the value it holds now, so the Activities screen shows the needs-a-look corner
 * on it. Looks right clears it in the check, so every run marks it again. Returns its name.
 */
function seedGuess() {
  const logs = apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Activity__c activity = [SELECT Id, Name FROM Activity__c WHERE Season__r.Camp__c = :camp.Id ORDER BY Season__r.CreatedDate, SortOrder__c NULLS LAST, Name LIMIT 1];
SetupGuessRecords.remember(camp.Id, new Map<Id, Set<String>>{ activity.Id => new Set<String>{ SetupGuessValues.OFTEN } });
System.debug('A11Y_GUESS[' + activity.Name + ']');
`);
  const name = /A11Y_GUESS\[([^\]']+)\]/.exec(logs);
  if (!name) throw new Error("The guessed activity was not reported back.");
  return name[1];
}

// A made-up special event put on a day of the check's week, its schedule a time block and a station
// with nothing in it: Roots' hand deals it (ADR 0020 choice 10), and the hand step deals with it
// (an activity typed into its schedule) and watches it played away. Deleted after the run.
const HAND_EVENT = "Hand check event (made up)";

function clearHandEvent() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
delete [SELECT Id FROM SpecialDate__c WHERE SpecialEvent__r.Name = '${HAND_EVENT}' AND Season__r.Camp__c = :camp.Id];
delete [SELECT Id FROM PlanPart__c WHERE SpecialEvent__r.Name = '${HAND_EVENT}' AND Season__r.Camp__c = :camp.Id];
delete [SELECT Id FROM SpecialEvent__c WHERE Name = '${HAND_EVENT}' AND Season__r.Camp__c = :camp.Id];
`);
}

function seedHandEvent() {
  clearHandEvent();
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Week__c week = [SELECT Id, Season__c FROM Week__c WHERE Season__r.Camp__c = :camp.Id AND Name = '${week}' ORDER BY StartDate__c DESC LIMIT 1];
SpecialEvent__c event = new SpecialEvent__c(Season__c = week.Season__c, Name = '${HAND_EVENT}');
insert event;
SpecialFrameChange block = new SpecialFrameChange();
block.action = 'addBlock';
block.name = 'Relays';
block.startTime = '09:00';
block.endTime = '10:00';
SpecialScheduleController.changeFrame(event.Id, null, block);
SpecialFrameChange station = new SpecialFrameChange();
station.action = 'addStation';
station.name = 'Blue';
SpecialScheduleController.changeFrame(event.Id, 1, station);
SpecialDates.place(event.Id, week.Id, 'Wednesday');
`);
}

/** The check camp's record id (read once). */
let campIdRead;
function checkCampId() {
  campIdRead =
    campIdRead ||
    JSON.parse(
      run("sf", [
        "data",
        "query",
        "--target-org",
        ORG,
        "--json",
        "--query",
        withNamespace(
          `SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1`,
          NAMESPACE
        )
      ])
    ).result.records[0].Id;
  return campIdRead;
}

/**
 * The Shoresh Scheduling tab on the check's own camp: Camp setup opens on the first camp by name otherwise
 * ("Camp Cedar Ridge (made up)" sorts first since 2026-11-02).
 */
const campTab = (fields = {}) =>
  tabPath(NAMESPACE, { camp: checkCampId(), ...fields });

/** The sign-in link, kept in memory only. Any failure is reported without it. */
function signInUrl() {
  try {
    const out = JSON.parse(
      run("sf", [
        "org",
        "open",
        "--target-org",
        ORG,
        "--url-only",
        "--json",
        "--path",
        campTab()
      ])
    );
    return out.result.url;
  } catch {
    throw new Error(
      "Could not get a sign-in link for the test org (is it expired? scripts/renew-test-org.sh)."
    );
  }
}

// ---------- in the browser ----------

const results = new Results();
let page;
let week; // the check's week, made fresh for this run, e.g. "Week 2"
let guessed; // the activity marked as guessed for this run (seedGuess)
let shotCount = 0;
const pause = (ms) => page.waitForTimeout(ms);

async function focus() {
  return page.evaluate(
    `(${describeFocus.toString()})(document, ${JSON.stringify(tagPrefix(NAMESPACE))})`
  );
}

async function press(key, settle = 120) {
  await page.keyboard.press(key);
  await pause(settle);
}

async function type(text) {
  await page.keyboard.type(text, { delay: 20 });
}

/**
 * Presses Tab (or Shift+Tab) until focus, inside Shoresh, satisfies `test`; null if it never
 * does. Salesforce's own header is passed over, never pressed.
 */
async function tabTo(test, { max = 140, back = false, anywhere = false } = {}) {
  for (let i = 0; i < max; i++) {
    await press(back ? "Shift+Tab" : "Tab", 30);
    const f = await focus();
    if (f && (anywhere || f.components.includes(APP_NAME)) && test(f)) return f;
  }
  return null;
}

const named =
  (re, more = {}) =>
  (f) =>
    re.test(f.name) && Object.entries(more).every(([k, v]) => f[k] === v);

/** Waits up to `ms` for focus to match; returns the last place seen. */
async function waitFocus(expected, ms = 3000) {
  const end = Date.now() + ms;
  let f = await focus();
  while (!focusMatches(f, expected) && Date.now() < end) {
    await pause(150);
    f = await focus();
  }
  return f;
}

const describeExpected = (expected) =>
  Object.entries(expected)
    .map(([k, v]) => `${k} ${v instanceof RegExp ? v.source : v}`)
    .join(", ");

async function expectFocus(screen, step, expected) {
  const f = await waitFocus(expected);
  if (focusMatches(f, expected)) {
    results.pass(screen, step, `Focus on ${formatFocus(f)}.`);
  } else {
    await shot(screen, step);
    results.fail(
      screen,
      step,
      `Focus on ${formatFocus(f)}; expected ${describeExpected(expected)}.`
    );
  }
  return f;
}

/** Focus must not fall to the page when the control it was on goes away. */
async function expectFocusKept(screen, step) {
  // Any element at all, within 3 seconds (a screen may move focus once it has redrawn).
  const f = await waitFocus({});
  if (f) {
    results.pass(screen, step, `Focus on ${formatFocus(f)}.`);
  } else {
    await shot(screen, step);
    results.fail(
      screen,
      step,
      "Focus fell to the page (nothing focused after 3 seconds)."
    );
  }
  return f;
}

// Live regions, one selector at a time: Playwright's piercing of a selector list (or `.or`)
// missed a region in a component slotted into another's shadow (the counter's Accept line),
// while each selector alone finds it.
const LIVE = ["[aria-live]", '[role="status"]', '[role="alert"]'];

/** Runs `fn` (an evaluateAll function) on every live region in Shoresh, each kind in turn. */
async function eachLive(fn) {
  const out = [];
  for (const selector of LIVE) {
    out.push(
      ...((await page.locator(APP).locator(selector).evaluateAll(fn)) || [])
    );
  }
  return out;
}

async function liveTexts() {
  // An element that is both (aria-live and a role) is counted under each, before and after alike.
  return eachLive((els) =>
    els
      // Only regions on screen: screens visited earlier stay in the page, hidden.
      .filter((e) => e.getClientRects().length > 0)
      .map((e) => (e.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
  );
}

/**
 * Runs `action`, then waits for a live region to say something matching `re` that it was not
 * already saying (or that went away and came back).
 */
/**
 * Watches every live region now in Shoresh: each time one's content changes, its text is
 * logged (window.__a11yLive). Screen readers speak a region when it changes, so the same words
 * set again count as said again.
 */
async function watchLive() {
  await page.evaluate(() => {
    (window.__a11yObservers || []).forEach((o) => o.disconnect());
    window.__a11yObservers = [];
    window.__a11yLive = [];
  });
  await eachLive((els) => {
    // Only regions on screen: screens visited earlier stay in the page, hidden. One observer per
    // element, even when two selectors find it.
    for (const el of els.filter((e) => e.getClientRects().length > 0)) {
      if (el.__a11yWatched === window.__a11yObservers) continue;
      el.__a11yWatched = window.__a11yObservers;
      const o = new MutationObserver(() => {
        const t = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (t) window.__a11yLive.push(t);
      });
      o.observe(el, { childList: true, subtree: true, characterData: true });
      window.__a11yObservers.push(o);
    }
    return [];
  });
}

/**
 * Runs `action`, then waits for a live region to say something matching `re`: an existing
 * region whose content changed to it, or a new region (one drawn by the action) saying it.
 */
async function expectLive(screen, step, re, action, ms = 20000) {
  // How many regions say each matching text now; a screen kept in the page (an earlier
  // visit's Manual Build, say) may still be saying the same words.
  const tally = (texts) => {
    const counts = new Map();
    for (const t of texts.filter((x) => re.test(x)))
      counts.set(t, (counts.get(t) || 0) + 1);
    return counts;
  };
  const before = tally(await liveTexts());
  await watchLive();
  await action();
  const end = Date.now() + ms;
  let texts = [];
  while (Date.now() < end) {
    const changed = await page.evaluate(() => window.__a11yLive || []);
    texts = await liveTexts();
    const now = tally(texts);
    const hit =
      changed.find((t) => re.test(t)) ||
      [...now].find(([t, n]) => n > (before.get(t) ?? 0))?.[0];
    if (hit) {
      results.pass(screen, step, `Said: "${hit}".`);
      return hit;
    }
    await pause(100);
  }
  await shot(screen, step);
  results.fail(
    screen,
    step,
    `No live region said ${re.source}. They said: ${texts.map((t) => `"${t}"`).join(", ") || "nothing"}.`
  );
  return null;
}

/** The element itself from axe's selector path (the shadow hosts above it are left out). */
const lastPart = (target) =>
  String([].concat(target).flat(Infinity).pop() || "");

/**
 * What axe is asked to check: the Shoresh screen, as axe needs it named. Its selectors don't reach
 * into a shadow root, and in the namespaced org the screen sits in the tab component's (the
 * tab's own `herecomesthe-app` outside, `c-camp-setup` inside), so axe is given the path of
 * hosts down to it (`[["herecomesthe-app", "c-camp-setup"]]`) when there is one.
 */
async function axeInclude() {
  const path = await page.evaluate(
    ({ appSelector }) => {
      const el = document.querySelector(appSelector);
      if (el) return [];
      const find = (root) => {
        const hit = root.querySelector(appSelector);
        if (hit) return [hit];
        for (const host of root.querySelectorAll("*")) {
          if (host.shadowRoot) {
            const below = find(host.shadowRoot);
            if (below) return [host, ...below];
          }
        }
        return null;
      };
      const chain = find(document);
      return chain ? chain.map((n) => n.tagName.toLowerCase()) : [];
    },
    { appSelector: APP }
  );
  return path.length ? [path] : APP;
}

/**
 * For a label-in-name failure: each failing control's spoken name beside the words axe reads on it
 * (what is seen, pieces joined as axe joins them), so the difference shows in the report. The
 * controls are found again by the selectors axe gave for them; axe is not run a second time.
 */
async function namesAndSeen(failing) {
  try {
    // The nodes axe already gave are looked up by their own selectors (a selector per shadow
    // root, outermost first): axe is not run again on the whole page to print a few names.
    const rows = await page.evaluate(
      async (targets) => {
        const out = [];
        window.axe.setup(document);
        for (const target of targets) {
          if (out.length >= 8) break;
          let el = document;
          for (const sel of [].concat(target).flat(Infinity)) {
            el = (el.shadowRoot || el).querySelector(sel);
            if (!el) break;
          }
          if (!el || el === document) continue;
          const vn = window.axe.utils.getNodeFromTree(el);
          const name = window.axe.commons.text.accessibleTextVirtual(vn);
          const seen = window.axe.commons.text.subtreeText(vn, {
            subtreeDescendant: true,
            ignoreIconLigature: true,
            pixelThreshold: 0.1,
            occurrenceThreshold: 3
          });
          const parts = [...el.querySelectorAll("*")]
            .filter(
              (e) =>
                e.childNodes.length &&
                [...e.childNodes].some(
                  (c) => c.nodeType === 3 && c.textContent.trim()
                )
            )
            .map(
              (e) =>
                `${e.tagName.toLowerCase()}${e.closest("[aria-hidden='true']") ? "(hidden)" : ""}:${e.textContent.trim().slice(0, 30)}`
            );
          out.push(
            `name "${name}" / seen "${seen}" / text in: ${parts.join(", ")}`
          );
        }
        window.axe.teardown();
        return out;
      },
      failing.map((n) => n.target)
    );
    return ` Name and what is seen: ${rows.length ? rows.join("; ") : "none matched"}.`;
  } catch (e) {
    return ` (Name and what is seen not read: ${e.message.split("\n")[0]})`;
  }
}

/**
 * Proof for the one named exception to the 24 px target size: Salesforce's calendar button in its
 * date field. When axe lists such buttons as too small, this measures them in the page and checks
 * what makes the exception hold: each is drawn by lightning-datepicker inside lightning-input
 * (Salesforce's components, not ours: lightning-input passes no ::part through, so the app's own
 * styles can't reach it), and the date can be typed into the field's own box, the equivalent
 * control WCAG 2.5.8 allows. Returns true, and records the exception as a pass with the proof,
 * only when all of that is seen; otherwise false and the buttons stay failures.
 */
async function dateButtonProof(screen, violations) {
  const size = violations.find((v) => v.id === "target-size");
  const nodes = size ? size.nodes.filter(isSalesforceDateButton) : [];
  if (!nodes.length) return false;
  const found = await page.evaluate(
    `(${describeDateButtons.toString()})(document)`
  );
  const small = found.filter((b) => b.width < 24 || b.height < 24);
  // Each button axe listed is matched, by its own title, to its own proof (not a count).
  const titles = matchDateButtons(nodes, found);
  if (!titles) {
    say(
      `${screen}: the date picker exception was not applied; seen: ${JSON.stringify(found)}`
    );
    return false;
  }
  const sizes = [...new Set(small.map((b) => `${b.width} by ${b.height} px`))];
  results.pass(
    screen,
    "axe: target-size, Salesforce's date picker button (named exception)",
    `${screen}: ${titles.length} calendar button(s) (${titles.join("; ")}), ${sizes.join(" and ")}, each drawn by lightning-datepicker inside lightning-input (Salesforce's own: no ::part is passed through, so the app's styles cannot size it); the date is also typed into its own box, 24 px or more tall and neither disabled nor read-only (WCAG 2.5.8, the equivalent control). Any other small target still fails.`
  );
  return true;
}

/**
 * Proof for the other named exception: axe's label-in-name rule (WCAG 2.5.3) reads every visible
 * word as the label, the words drawn inside a Roots card's picture too ("Juniors", "Swim": the
 * camp's own data, drawn small in an svg hidden from screen readers). For a card that fails only
 * so, the card's own label (its name and the small tag beside it) must be in its spoken name, and
 * its picture must be that hidden svg, drawn by c-roots. Returns the failing nodes it lets go.
 */
async function rootsPictureProof(screen, violations) {
  const mismatch = violations.find(
    (v) => v.id === "label-content-name-mismatch"
  );
  if (!mismatch) return [];
  const facts = await page.evaluate(
    `(${describeRootsCards.toString()})(document)`
  );
  const letGo = mismatch.nodes.filter((n) => isRootsPictureMismatch(n, facts));
  if (letGo.length) {
    const cards = letGo.map(
      (n) => /data-(?:card|hand)="([^"]+)"/.exec(n.html)[1]
    );
    results.pass(
      screen,
      "axe: label-content-name-mismatch, words drawn in a Roots card's picture (named exception)",
      `${letGo.length} card(s) (${cards.join(", ")}): the card's own label is in its spoken name; the other words axe read are drawn in its picture, an svg hidden from screen readers (examples from the camp's data, not the label). A card whose name lacks a word of its label still fails.`
    );
  }
  return letGo;
}

async function axe(screen) {
  try {
    const r = await new AxeBuilder({ page })
      .include(await axeInclude())
      .withTags(AXE_TAGS)
      .analyze();
    results.axeVersion = r.testEngine.version;
    // Each proof is a named exception: an error inside one leaves the violation standing, as a
    // failure with the error beside it, and never drops the screen from the report.
    const proofFailed = async (name, proof, none) => {
      try {
        return await proof();
      } catch (e) {
        results.fail(
          screen,
          `axe: ${name} proof stopped`,
          `The proof for the named exception stopped (${e.message.split("\n")[0]}); the violation stands.`
        );
        return none;
      }
    };
    // Salesforce's own date picker button is the one named exception to the 24 px target size.
    const dateButtons = await proofFailed(
      "date picker",
      () => dateButtonProof(screen, r.violations),
      false
    );
    const withoutDatePickerButtons = (v) =>
      v.id === "target-size" && dateButtons
        ? {
            ...v,
            nodes: v.nodes.filter((n) => !isSalesforceDateButton(n))
          }
        : v;
    const pictureCards = await proofFailed(
      "Roots picture",
      () => rootsPictureProof(screen, r.violations),
      []
    );
    const withoutPictureWords = (v) =>
      v.id === "label-content-name-mismatch"
        ? { ...v, nodes: v.nodes.filter((n) => !pictureCards.includes(n)) }
        : v;
    const violations = r.violations
      .map(withoutDatePickerButtons)
      .map(withoutPictureWords)
      .filter((v) => v.nodes.length);
    for (const v of violations) {
      results.fail(
        screen,
        `axe: ${v.id}`,
        `${v.help} (${v.impact}). ${v.nodes.length} element(s), first: ${lastPart(v.nodes[0].target)}.` +
          failingElements(v.nodes) +
          (v.id === "label-content-name-mismatch"
            ? await namesAndSeen(v.nodes)
            : "")
      );
    }
    const unsure = r.incomplete
      .map((v) => `${v.id} (${v.nodes.length})`)
      .join(", ");
    if (!violations.length) {
      results.pass(
        screen,
        "axe",
        `No violations (${r.passes.length} rules passed).` +
          (unsure
            ? ` axe could not decide, for a person to look at: ${unsure}.`
            : "")
      );
    }
  } catch (e) {
    results.notRun(screen, "axe", e.message);
  }
}

async function shot(screen, step) {
  try {
    mkdirSync(shotsDir, { recursive: true });
    shotCount += 1;
    const name = `${String(shotCount).padStart(2, "0")}-${`${screen}-${step}`
      .replace(/[^a-z0-9]+/gi, "-")
      .slice(0, 60)}.png`;
    await page.screenshot({ path: join(shotsDir, name) });
  } catch {
    // A screenshot is a help, never a reason to stop.
  }
}

/**
 * Reads what a page shows until it is what a step expects, up to limit ms (a file read on a page
 * just opened can take a few seconds; a fixed pause guessed at it). Returns the last thing read,
 * so a step that never gets there fails with what it saw. A read that throws (the list not drawn
 * yet) counts as "not yet", and its message is what is returned if that is all there was.
 */
async function readUntil(read, ok, limit = 10000, every = 250) {
  const end = Date.now() + limit;
  let last = null;
  for (;;) {
    try {
      last = await read();
      if (ok(last)) return last;
    } catch (e) {
      last = { notDrawn: e.message.split("\n")[0] };
    }
    if (Date.now() >= end) return last;
    await pause(every);
  }
}

/** Runs one step; anything that throws is "not run" with why, and the check goes on. */
async function step(screen, name, body) {
  say(`${screen}: ${name}`);
  try {
    await body();
  } catch (e) {
    await shot(screen, name);
    results.notRun(screen, name, e.message.split("\n")[0]);
    // A question the step left open would keep every later step from the menu: Escape is
    // every question's Cancel (c/ask), so nothing is changed by closing it.
    try {
      for (let i = 0; i < 3 && (await focus())?.inDialog; i++) {
        await press("Escape", 600);
      }
    } catch {
      // The page itself is gone: the next step says so.
    }
  }
}

// An entry of the full menu (a link), or an icon of the folded one (a button named for its screen).
const isMenuLink = (re) => (f) =>
  (f.tag === "a" || f.tag === "button") &&
  f.components.includes("c-menu") &&
  // Not a folded section's icon ("Activities & Events"), which opens the menu, not a screen.
  !/ & Events$/.test(f.name) &&
  re.test(f.name);

// The report names a screen as it always has ("Special events"); the screen's heading capitalizes each word.
const eachWord = (name) => name.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Opens a screen from the Shoresh menu by keyboard; focus should be on its heading. */
async function openFromMenu(
  screen,
  re,
  heading = new RegExp(`^${eachWord(screen)}$`)
) {
  // The menu comes before every screen, so Shift+Tab reaches it first from a heading or a
  // table row (focus stays on the next row after a delete, and a long Weeks table outgrows
  // going forward). From near the page's end, forward wraps round.
  let link =
    (await tabTo(isMenuLink(re), { back: true })) ||
    (await tabTo(isMenuLink(re), { max: 280 }));
  // A schedule screen's menu is folded to its icons (Greg, 2026-12-30): a screen it has no icon
  // for is behind its arrow, which leaves the cursor on the full menu's foot.
  if (!link && (await tabTo(isMenuLink(/^Open the Menu$/), { max: 280 }))) {
    await press("Enter", 800);
    link = await tabTo(isMenuLink(re), { back: true });
  }
  if (!link)
    throw new Error(`The menu entry for ${screen} was not reached with Tab.`);
  await press("Enter", 1500);
  await expectFocus(screen, "Open from the menu: focus on the heading", {
    tag: /^h[1-3]$/,
    name: heading
  });
}

/** Chooses this run's week in the screen's Week picker, by keyboard. */
async function pickWeek() {
  if (!(await tabTo(named(/^Week\b/, { tag: "button" }), { max: 10 }))) {
    throw new Error("The Week picker was not reached with Tab.");
  }
  await chooseOption(new RegExp(`^${week}$`));
  await pause(2500);
}

/**
 * The week's drop-down (Greg 2026-12-25): it opens on Enter, the week before is chosen, and focus
 * is back on the week, now naming it ("Week 2", in the group named "Week"), never on the page. Ends
 * with the check's week shown again.
 */
async function weekPicker(screen) {
  const last = named(new RegExp(`^${week}$`), { tag: "button" });
  // Back from the grid: the bar's other stops (Publish, Edit, Build, the views, the days) come first.
  const at = await tabTo(last, { back: true, max: 30 });
  if (!at) throw new Error(`The week ("${week}") was not reached with Tab.`);
  await press("Enter", 400);
  await arrowTo(new RegExp(`^${week}$`));
  await press("ArrowUp", 150);
  const before = await focus();
  if (!before || before.name === week) {
    await press("Escape", 300);
    results.notRun(screen, "The week's drop-down", "The camp has one week.");
    return;
  }
  await press("Enter", 2500);
  await expectFocus(screen, "The week before chosen: focus on the week", {
    tag: "button",
    name: new RegExp(`^${before.name}$`),
    group: "Week"
  });
  await press("Enter", 400);
  await arrowTo(new RegExp(`^${week}$`));
  await press("Enter", 2500);
  await expectFocus(screen, "Back to the last week: focus on the week", {
    tag: "button",
    name: new RegExp(`^${week}$`),
    group: "Week"
  });
}

/** Opens a menu button or combobox and chooses the option whose text matches `re`. */
async function chooseOption(re, { max = 30 } = {}) {
  await press("Enter", 400);
  for (let i = 0; i < max; i++) {
    const text = await page.evaluate(() => {
      let el = document.activeElement;
      while (el && el.shadowRoot && el.shadowRoot.activeElement) {
        el = el.shadowRoot.activeElement;
      }
      if (!el) return "";
      const id = el.getAttribute("aria-activedescendant");
      if (id) {
        const option = el.getRootNode().querySelector(`[id="${id}"]`);
        // innerText: the option's words are in its own (synthetic) shadow root.
        return option
          ? (option.innerText || "").replace(/\s+/g, " ").trim()
          : "";
      }
      return (el.textContent || "").replace(/\s+/g, " ").trim();
    });
    if (re.test(text)) {
      await press("Enter", 600);
      return text;
    }
    await press("ArrowDown", 120);
  }
  await press("Escape");
  throw new Error(`No option ${re.source} in the list.`);
}

/** Every enabled rail control is reached by Tab, in one pass from the first. */
async function toolbarReach(screen) {
  const controls = page
    .locator(drawn('c-week-editor [data-id="rail"]'))
    .locator(
      'button, input, select, a[href], [role="combobox"], [tabindex="0"]'
    );
  const expected = new Map();
  const handles = await controls.elementHandles();
  for (const [i, h] of handles.entries()) {
    const name = await h.evaluate((el, n) => {
      const box = el.getBoundingClientRect();
      const shown =
        box.width > 0 &&
        box.height > 0 &&
        getComputedStyle(el).visibility !== "hidden";
      if (!shown || el.disabled || el.getAttribute("tabindex") === "-1")
        return null;
      el.setAttribute("data-a11y-check", String(n));
      return (el.getAttribute("aria-label") || el.textContent || "")
        .replace(/\s+/g, " ")
        .trim();
    }, i);
    if (name !== null) expected.set(String(i), name);
  }
  if (!expected.size) throw new Error("No rail controls found.");
  // Start just before the rail: back out of it if focus is already in it.
  for (let i = 0; i < 40; i++) {
    const f = await focus();
    if (!f || f.checkMark === null) break;
    await press("Shift+Tab", 30);
  }
  const first = await tabTo((f) => f.checkMark !== null);
  if (!first) {
    results.fail(
      screen,
      "Rail: reachable by Tab",
      "No rail control was reached with Tab."
    );
    return;
  }
  const reached = new Set([first.checkMark]);
  let misses = 0;
  for (let i = 0; i < 60 && misses < 3; i++) {
    await press("Tab", 30);
    const f = await focus();
    if (f && f.checkMark !== null) {
      reached.add(f.checkMark);
      misses = 0;
    } else {
      misses += 1;
    }
  }
  const missing = [...expected]
    .filter(([k]) => !reached.has(k))
    .map(([, n]) => n);
  const names = [...expected.values()].join(", ");
  if (missing.length) {
    results.fail(
      screen,
      "Rail: every action reachable by Tab",
      `Not reached: ${missing.join(", ")}. Rail: ${names}.`
    );
  } else {
    results.pass(
      screen,
      "Rail: every action reachable by Tab",
      `All ${expected.size} reached: ${names}.`
    );
  }
}

/**
 * A rail menu (ADR 0008 part 7): focus on its word (where it is already, else back with
 * Shift+Tab, else on with Tab), then Enter opens it, with focus on its first row when it is a
 * menu. Returns the word's focus, or null when it was not reached.
 */
async function openRailMenu(re, { max = 60 } = {}) {
  const isWord = named(re, { tag: "button" });
  const now = await focus();
  const word =
    (now && now.components.includes(APP_NAME) && isWord(now) ? now : null) ||
    (await tabTo(isWord, { back: true, max })) ||
    (await tabTo(isWord, { max: max * 3 }));
  if (!word) return null;
  // A menu the screen left open (its own step says so) is shut first, so Enter opens it.
  if ((await focusedExpanded()) === "true") await press("Escape", 300);
  await press("Enter", 500);
  return word;
}

/** aria-expanded of the element holding keyboard focus, through shadow roots (null: none). */
async function focusedExpanded() {
  return page.evaluate(() => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el ? el.getAttribute("aria-expanded") : null;
  });
}

/** Inside an open rail menu: Down until the row whose words match `re` has focus. */
async function arrowTo(re, { max = 20 } = {}) {
  for (let i = 0; i < max; i++) {
    const f = await focus();
    if (f && re.test(f.name)) return f;
    await press("ArrowDown", 80);
  }
  return null;
}

/**
 * A setup delete's question, answered yes by keyboard. It opens after the server's delete
 * preview (SetupDelete, #256, commit 3e6f7036), so it is waited for, never looked for once after a
 * fixed pause: a question still on its way when the step looked was left open, and every step
 * after it then failed to reach the menu (run of 2026-12-09).
 */
async function toDeleteQuestionsYes() {
  const asked = await waitFocus({ inDialog: true }, 8000);
  if (!asked || !asked.inDialog) throw new Error("No delete question opened.");
  const go = await tabTo(
    (g) => g.inDialog && (g.dataId === "yes" || /^(OK|Delete)\b/.test(g.name)),
    { max: 6, anywhere: true }
  );
  if (!go) throw new Error("The delete question's button not reached.");
}

// Screens visited earlier stay in the page, hidden: only what is on screen counts.
const shown = (selector) =>
  page.locator(APP).locator(drawn(`${selector} >> visible=true`));
const exists = async (selector) => (await shown(selector).count()) > 0;

const grid = (f) => f.inGrid;
// What Update to match setup says when it ends: done, matches, or refused.
const UPDATE_SAID =
  /Updated |matches setup|nothing was updated|was not updated/;
// What a build says when it ends: "Week 2 generated. 171 of 171 placed." ("Filled 3 of 4." until
// Greg's words of 2026-11-12, commit 55cce447; generatedSchedule.js).
const BUILD_SAID = /\d+ of \d+ placed\./;
// "✓ Saved" (c-saved-mark) or "Saved …", never "… not saved".
const SAVED = /^(✓ )?Saved\b/;

// ---------- the screens ----------

/**
 * Every field error shown in Shoresh: its words' colour, the surface behind it (the first
 * ancestor with a background, across shadow roots) and their WCAG contrast.
 */
function errorContrasts(app) {
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => {
    const f = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const behind = (el) => {
    for (let e = el; e; e = e.parentElement || e.getRootNode().host) {
      const c = rgb(getComputedStyle(e).backgroundColor);
      if (c.length >= 3 && (c.length < 4 || c[3] > 0)) return c.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const found = [];
  const walk = (root) => {
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) walk(el.shadowRoot);
      if (
        el.matches(".slds-form-element__help, .slds-text-color_error") &&
        el.getClientRects().length &&
        el.textContent.trim()
      ) {
        const fg = rgb(getComputedStyle(el).color);
        const bg = behind(el);
        const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
        found.push({
          text: el.textContent.replace(/\s+/g, " ").trim(),
          color: `rgb(${fg.slice(0, 3).join(", ")})`,
          surface: `rgb(${bg.join(", ")})`,
          ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
        });
      }
    });
  };
  walk(app.shadowRoot || app);
  return found;
}

/**
 * The season's details on the shelf: a blank name is refused and the field says why. Its
 * words must read at 4.5:1 on the surface behind them (Salesforce's error red, not Shoresh's
 * colour), and axe looks at the screen with the error shown. The name goes back as it was.
 */
async function seasonError() {
  const S = "Season details";
  const edit = await tabTo(named(/^Edit\b/, { tag: "button" }), {
    max: 40,
    back: true
  });
  if (!edit)
    throw new Error("The season's Edit button was not reached with Tab.");
  await press("Enter", 800);
  const box = await tabTo(named(/ name$/i, { tag: "input" }), { max: 10 });
  if (!box) throw new Error("The season's name box was not reached with Tab.");
  const original = await page.evaluate(() => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement)
      a = a.shadowRoot.activeElement;
    return a ? a.value : "";
  });
  if (!original) throw new Error("The season has no name to put back.");
  await press("ControlOrMeta+a");
  await press("Backspace");
  await press("Tab", 800);
  const list = await page.locator(APP).evaluate(errorContrasts);
  const said = list
    .map((e) => `"${e.text}" ${e.color} on ${e.surface}, ${e.ratio}:1`)
    .join("; ");
  if (!list.length) {
    await shot(S, "Blank name");
    results.fail(S, "Blank name: the field says why", "No error was shown.");
  } else if (list.some((e) => e.ratio < 4.5)) {
    await shot(S, "Blank name");
    results.fail(S, "Blank name: the error reads at 4.5:1", said);
  } else {
    results.pass(S, "Blank name: the error reads at 4.5:1", said);
  }
  await axe("Season details, blank name");
  // Put the name back exactly as it was, and close the details.
  if (
    !(await tabTo(named(/ name$/i, { tag: "input" }), { max: 10, back: true }))
  )
    throw new Error("The season's name box was not reached again.");
  await type(original);
  await press("Enter", 2500);
  if (await tabTo(named(/^Edit\b/, { tag: "button" }), { max: 10, back: true }))
    await press("Enter", 500);
}

/** Whether the focused element (through shadow roots) is ticked. */
const focusedChecked = () =>
  page.evaluate(() => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement)
      a = a.shadowRoot.activeElement;
    return a ? a.checked : null;
  });

/**
 * From a group's week ticks: Space unticks Week 1, which has the seed's placements, so the
 * "Turn off ... for Week 1?" question opens with focus in it; Escape cancels it, and focus must
 * come back to the tick (WCAG 2.4.3), still ticked. The question covers the row and takes focus,
 * so this proves the row keeps its ticks shown while it is open. Nothing is saved.
 */
async function askedAboutAWeek(G) {
  const STEP =
    "Unticking a week with placements: the question, then focus back on the tick";
  const isWeek1 = (f) =>
    !!f &&
    f.tag === "input" &&
    f.type === "checkbox" &&
    // Each tick is read "Bunk 1 · Week 1" (Greg's pick 2026-11-12, commit 2a9e7110).
    / · Week 1$/.test(f.name);
  const now = await focus();
  const tick = isWeek1(now) ? now : await tabTo(isWeek1, { max: 12 });
  if (!tick || !(await focusedChecked())) {
    await shot(G, "Week 1 tick");
    results.fail(G, STEP, "No ticked Week 1 tick was reached on the row.");
    return;
  }
  await press("Space", 300);
  const asked = await waitFocus({ inDialog: true }, 8000);
  if (!focusMatches(asked, { inDialog: true })) {
    await shot(G, "No question");
    // Put the week back if it was turned off without a question.
    if (isWeek1(await focus()) && !(await focusedChecked()))
      await press("Space", 2000);
    results.fail(
      G,
      STEP,
      `No question opened; focus on ${formatFocus(asked)}.`
    );
    return;
  }
  await press("Escape", 800);
  const back = await expectFocus(G, STEP, {
    tag: "input",
    type: "checkbox",
    name: / · Week 1$/
  });
  if (isWeek1(back)) {
    const kept = await focusedChecked();
    if (kept) results.pass(G, "Cancel keeps the week ticked", "Still ticked.");
    else results.fail(G, "Cancel keeps the week ticked", "The tick is off.");
  }
}

/**
 * A setup table row in the shared pattern (ADR 0015 choice 11), on Groups: Tab into a group's
 * name box, then on to its week ticks (shown only while the row is pointed at or edited, so
 * reaching them by Tab proves they show), then its details chevron: Enter opens the details
 * under the row with focus kept on the chevron (aria-expanded), axe looks at them open, and
 * Enter closes them.
 */
async function setupRow() {
  const G = "Groups";
  await openFromMenu(G, /^Groups\b/);
  await axe("Groups");
  const box = await tabTo(
    (f) =>
      f.tag === "input" &&
      f.components.includes("c-editable-table") &&
      !/^Add /.test(f.name),
    { max: 30 }
  );
  if (!box) throw new Error("No group's name box was reached with Tab.");
  const tick = await tabTo(
    (f) =>
      // "Bunk 1 · Week 6" (Greg's pick 2026-11-12, commit 2a9e7110; editableTable.js weeks).
      f.tag === "input" && f.type === "checkbox" && / · Week \d+$/.test(f.name),
    { max: 12 }
  );
  if (tick) {
    results.pass(
      G,
      "While a row is edited, its week ticks show and Tab reaches them",
      `Reached "${tick.name}".`
    );
  } else {
    await shot(G, "Week ticks");
    results.fail(
      G,
      "While a row is edited, its week ticks show and Tab reaches them",
      "No week tick was reached from the row's name box."
    );
  }
  await askedAboutAWeek(G);
  // Past the row's week ticks (one per week) and its delete.
  const chevron = await tabTo(named(/ Details$/, { tag: "button" }), {
    max: 60
  });
  if (!chevron) throw new Error("The row's details chevron was not reached.");
  await press("Enter", 600);
  await expectFocus(G, "Opening a row's details: focus stays on its chevron", {
    tag: "button",
    name: / Details$/
  });
  const expanded = await page.evaluate(() => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement)
      a = a.shadowRoot.activeElement;
    return a ? a.getAttribute("aria-expanded") : null;
  });
  if (expanded === "true") {
    results.pass(
      G,
      "The chevron says its details are open",
      "aria-expanded true."
    );
  } else {
    results.fail(
      G,
      "The chevron says its details are open",
      `aria-expanded ${expanded}.`
    );
  }
  await axe("Groups, a row's details open");
  if (args.includes("--shots")) {
    await page.screenshot({ path: join(shotsDir, "setup-groups-details.png") });
  }
  await press("Enter", 400);
}

/**
 * A bunk moved to another unit on Groups (ADR 0006 §16, ADR 0015 choice 11): Bunk 1's unit
 * changed to Seniors in its details shows "What changes" before it is saved (the seed's Library
 * time covers Juniors only), then Enter in its name box saves it, the move is said and the
 * cursor goes with it to its name box in Seniors. Moved back the same way, so the camp ends as
 * it began.
 */
async function bunkMoves() {
  const G = "Groups";
  const BUNK = "Bunk 1";
  await openFromMenu(G, /^Groups\b/);
  const groups = drawn('c-editable-table[data-id="groups"]');
  // Which unit's table, and which box, has the cursor (through shadow roots).
  const where = () =>
    page.evaluate(() => {
      let el = document.activeElement;
      let division = null;
      let field = null;
      while (el) {
        if (window.__isOwn(el, "editable-table")) division = el.heading || null;
        if (el.dataset && el.dataset.field) field = el.dataset.field;
        if (!el.shadowRoot || !el.shadowRoot.activeElement) break;
        el = el.shadowRoot.activeElement;
      }
      return { division, field };
    });
  /** Bunk 1's name box, wherever it is on screen. */
  const nameBox = async () => {
    const inputs = shown(`${groups} lightning-input[data-field="Name"] input`);
    const at = (
      await inputs.evaluateAll((els) => els.map((e) => e.value))
    ).indexOf(BUNK);
    if (at < 0) throw new Error(`${BUNK} is not on Groups.`);
    return inputs.nth(at);
  };
  /** Bunk 1's unit chosen in its details, its note read, then Enter in its name box. */
  const move = async (from, to, expectedNote) => {
    await (await nameBox()).focus();
    const chevron = new RegExp(`^${BUNK} Details$`);
    if (!(await tabTo(named(chevron, { tag: "button" }), { max: 60 })))
      throw new Error(`${BUNK}'s details chevron not reached with Tab.`);
    await press("Enter", 600);
    if (!(await tabTo((f) => f.role === "combobox", { max: 6 })))
      throw new Error(`${BUNK}'s unit not reached with Tab.`);
    await chooseOption(new RegExp(`^${to}$`));
    // The note, once the server has said what the bunk's schedules hold.
    await pause(2500);
    const notes = await shown(`${groups} [data-id="note"]`).evaluateAll(
      (cells) =>
        cells.map((c) => (c.innerText || "").replace(/\s+/g, " ").trim())
    );
    const note = notes.find((n) => n.startsWith(`Moves to ${to}:`));
    const noteStep = `${BUNK} to ${to}: "What changes" says so before it is saved`;
    if (note && (!expectedNote || expectedNote.test(note))) {
      results.pass(G, noteStep, `Said: "${note}".`);
    } else {
      await shot(G, noteStep);
      results.fail(
        G,
        noteStep,
        `Notes shown: ${notes.map((n) => `"${n}"`).join(", ") || "none"}.`
      );
    }
    // Back in its name box (the row is still where it was until it is saved).
    await (await nameBox()).focus();
    await expectLive(
      G,
      `${BUNK} to ${to}: the move is said`,
      new RegExp(`^${BUNK} moved to ${to}$`),
      () => press("Enter", 3000)
    );
    const now = await where();
    const step = `${BUNK} to ${to}: the cursor goes with it to its name in ${to}`;
    if (
      now.field === "Name" &&
      (now.division || "").endsWith(to) &&
      now.division !== from
    ) {
      results.pass(G, step, `Name, in ${now.division}.`);
    } else {
      await shot(G, step);
      results.fail(
        G,
        step,
        `Focus on ${formatFocus(await focus())} (unit ${now.division}, box ${now.field}).`
      );
    }
  };
  await move("Juniors", "Seniors", /no longer in Library time \(for Juniors\)/);
  await move("Seniors", "Juniors", /is now in Library time \(for Juniors\)/);
}

/**
 * Locations in a section per type (ADR 0015 choice 11): a place whose type is changed in its
 * details, then Enter in its notes, moves to its new section, and the cursor goes with it to
 * the same box (WCAG 2.4.3), the move said. The step adds a type, moves Pool there and back,
 * then deletes the type, so the camp ends as it began.
 */
async function placeChangesType() {
  const L = "Locations";
  const TYPE = "Check type";
  await openFromMenu(L, /^Locations\b/);
  const places = drawn('c-editable-table[data-id="locations"]');
  const types = drawn('c-editable-table[data-id="location-types"]');
  const typeNames = () =>
    shown(`${types} lightning-input[data-field="Name"] input`).evaluateAll(
      (inputs) => inputs.map((i) => i.value).filter(Boolean)
    );
  if ((await typeNames()).includes(TYPE)) {
    throw new Error(
      `"${TYPE}" is already a type: a run before this one stopped part way.`
    );
  }
  await shown(`${types} [data-row-key="add"][data-field="Name"] input`).focus();
  await type(TYPE);
  await press("Enter", 3000);
  if (!(await typeNames()).includes(TYPE))
    throw new Error(`"${TYPE}" was not added.`);
  // Pool's details: from its name box, Tab to its chevron.
  const inputs = shown(`${places} lightning-input[data-field="Name"] input`);
  const at = (
    await inputs.evaluateAll((els) => els.map((e) => e.value))
  ).indexOf("Pool");
  if (at < 0) throw new Error("Pool is not on Locations.");
  await inputs.nth(at).focus();
  if (!(await tabTo(named(/^Pool Details$/, { tag: "button" }), { max: 40 })))
    throw new Error("Pool's details chevron not reached with Tab.");
  await press("Enter", 600);
  // Which section, and which box, has the cursor (through shadow roots).
  const where = () =>
    page.evaluate(() => {
      let el = document.activeElement;
      let section = null;
      let field = null;
      while (el) {
        if (window.__isOwn(el, "editable-table")) section = el.dataset.type;
        if (el.dataset && el.dataset.field) field = el.dataset.field;
        if (!el.shadowRoot || !el.shadowRoot.activeElement) break;
        el = el.shadowRoot.activeElement;
      }
      return { section, field };
    });
  /** Type changed with the arrows, Tab to Notes, Enter: the move is said and the cursor follows. */
  const move = async (arrow, to, back) => {
    if (!(await tabTo((f) => f.role === "combobox", { max: 6, back })))
      throw new Error("Pool's type not reached with Tab.");
    const from = (await where()).section;
    await press("Enter", 400);
    await press(arrow, 200);
    await press("Enter", 400);
    if (!(await tabTo(named(/^Notes$/, { tag: "input" }), { max: 4 })))
      throw new Error("Pool's notes not reached with Tab.");
    await expectLive(
      L,
      `Pool to ${to} from its details: the move is said`,
      new RegExp(`^Pool moved to ${to}$`),
      () => press("Enter", 3000)
    );
    const now = await where();
    const step = `Pool to ${to}: the cursor goes with it to its notes in the new section`;
    // The box's field as the page names it (HereComesThe__Notes__c in a namespaced org).
    if (bareName(now.field, NAMESPACE) === "Notes__c" && now.section !== from) {
      results.pass(
        L,
        step,
        `Notes, in the section for type "${now.section || "none"}".`
      );
    } else {
      await shot(L, step);
      results.fail(
        L,
        step,
        `Focus on ${formatFocus(await focus())} (section ${now.section}, box ${now.field}).`
      );
    }
  };
  // The type's choices: None, then the camp's types, the new one among them.
  await move("ArrowDown", TYPE, false);
  await move("ArrowUp", "No location type", true);
  // The type goes again: its row's delete, then the question's button.
  const rows = shown(`${types} lightning-input[data-field="Name"] input`);
  const row = (
    await rows.evaluateAll((els) => els.map((e) => e.value))
  ).indexOf(TYPE);
  await rows.nth(row).focus();
  if (!(await tabTo(named(new RegExp(`^Delete ${TYPE}$`)), { max: 10 })))
    throw new Error(`"${TYPE}"'s delete not reached with Tab.`);
  await press("Enter", 300);
  await toDeleteQuestionsYes();
  await press("Enter", 3000);
  if ((await typeNames()).includes(TYPE))
    throw new Error(`"${TYPE}" was not deleted: delete it by hand.`);
}

/**
 * Import a list on Groups (Greg's decision 56; ADR 0007 choice 33), by keyboard: opened from the
 * rail, focus on its heading; a file with a bunk as it is, a new bunk and a changed one is laid
 * into the table in the screen's place (the screen's own table put away): the new bunk dashed
 * under its unit, the change with the old value crossed out; axe; Leave out on the new bunk keeps
 * the cursor, pressed; Cancel brings the screen's table back with focus on Import a list, and
 * nothing is saved. With --shots it saves the table for docs/design/screens/.
 */
async function listIntoTable() {
  const G = "Groups";
  const NEW = "Check new bunk";
  await openFromMenu(G, /^Groups\b/);
  if (
    !(await tabTo(named(/^Import a List$/, { tag: "button" }), {
      max: 40,
      anywhere: true
    }))
  )
    throw new Error("Import a list was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(G, "Import a list: focus on its heading", {
    tag: /^h3$/,
    name: /^Import a List$/
  });
  const screen = '[data-screen="groups"]';
  // The screen itself (the menu's entries carry data-screen too): its rail's parent.
  const screenEl = () =>
    page.locator(APP).locator(`${screen} > [data-id="setup-rail"]`);
  await page
    .locator(APP)
    .locator(drawn(`${screen} c-list-import input[data-id="file"]`))
    .setInputFiles({
      name: "check-bunks.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "Division,Bunk,Availability",
          "Juniors,Bunk 2,All day",
          `Juniors,${NEW},All day`,
          "Seniors,Bunk 5,Morning only"
        ].join("\n"),
        "utf8"
      )
    });
  const readGroups = () =>
    screenEl().evaluate((rail) => {
      const el = rail.parentElement;
      const list = el.querySelector(window.__own("c-list-import"));
      const root = list && list.shadowRoot;
      const row = (name) =>
        root &&
        [...root.querySelectorAll("tr[data-row]")].find(
          (tr) => tr.dataset.row === name
        );
      const visible = (node) => !!node && node.getClientRects().length > 0;
      const fresh = row("Check new bunk");
      const changed = row("Bunk 5");
      const part = (tr) => tr && tr.closest(".part").dataset.partLabel;
      return {
        tableAway: !visible(el.querySelector(".setup-list")),
        fresh: fresh ? [fresh.dataset.kind, part(fresh)] : null,
        dashed: fresh
          ? getComputedStyle(fresh.querySelector("th")).borderTopStyle
          : null,
        changed: changed
          ? [
              changed.dataset.kind,
              part(changed),
              (changed.querySelector(".old") || {}).textContent || ""
            ]
          : null,
        crossed: changed
          ? getComputedStyle(changed.querySelector(".old")).textDecorationLine
          : null
      };
    });
  const groupsOk = (seen) =>
    !!(
      seen.tableAway &&
      seen.fresh &&
      seen.fresh[0] === "new" &&
      seen.fresh[1] === "Juniors" &&
      seen.dashed === "dashed" &&
      seen.changed &&
      seen.changed[0] === "changed" &&
      seen.changed[1] === "Seniors" &&
      /All day/.test(seen.changed[2]) &&
      /line-through/.test(seen.crossed || "")
    );
  const seen = await readUntil(readGroups, groupsOk);
  const expected = groupsOk(seen);
  if (expected)
    results.pass(
      G,
      "Import a list: the file laid into the table in its place",
      `${NEW} new and dashed under Juniors; Bunk 5's All day crossed out under Seniors; the screen's table put away.`
    );
  else
    results.fail(
      G,
      "Import a list: the file laid into the table in its place",
      JSON.stringify(seen)
    );
  await axe("Groups, Import a list with a file laid into the table");
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    await page.mouse.move(2, 2);
    await pause(300);
    await page.screenshot({ path: join(shotsDir, "setup-list-import.png") });
  }
  if (
    !(await tabTo(named(new RegExp(`^Leave Out ${NEW}$`), { tag: "button" }), {
      max: 40
    }))
  )
    throw new Error(`Leave out ${NEW} was not reached with Tab.`);
  await press("Space", 600);
  await expectFocus(G, "Leave out: the cursor kept on it", {
    tag: "button",
    name: new RegExp(`^Leave Out ${NEW}$`)
  });
  const pressed = await screenEl().evaluate((rail) => {
    const el = rail.parentElement;
    const root = el.querySelector(window.__own("c-list-import")).shadowRoot;
    const button = root.querySelector("button[data-leave]");
    const tr = button && button.closest("tr");
    return button
      ? [button.getAttribute("aria-pressed"), tr.dataset.kind]
      : null;
  });
  if (pressed && pressed[0] === "true" && pressed[1] === "skipped")
    results.pass(
      G,
      "Leave out: pressed, the row left out",
      `${NEW}: left out.`
    );
  else
    results.fail(
      G,
      "Leave out: pressed, the row left out",
      JSON.stringify(pressed)
    );
  if (
    !(await tabTo(named(/^Cancel$/, { tag: "button" }), {
      // Round the page backwards: the page's chrome, the menu, ‹ Roots and the rail.
      max: 90,
      back: true
    }))
  )
    throw new Error("Cancel was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(G, "Cancel: focus back on Import a list", {
    tag: "button",
    name: /^Import a List$/
  });
  const back = await screenEl().evaluate(
    (rail) =>
      rail.parentElement.querySelector(".setup-list").getClientRects().length >
      0
  );
  const logs = apex(`
Group__c g = [SELECT Availability__c FROM Group__c WHERE Name = 'Bunk 5' AND Division__r.Program__r.Season__r.Camp__r.Name = '${CAMP}' LIMIT 1];
Integer added = [SELECT COUNT() FROM Group__c WHERE Name = '${NEW}'];
System.debug('A11Y_BUNKS[' + g.Availability__c + ':' + added + ']');
`);
  const org = /A11Y_BUNKS\[(\w+):(\d+)\]/.exec(logs);
  if (back && org && org[1] === "AllDay" && org[2] === "0")
    results.pass(
      G,
      "Cancel: the screen's table back, nothing saved",
      "Bunk 5 still All day; no new bunk."
    );
  else
    results.fail(
      G,
      "Cancel: the screen's table back, nothing saved",
      `Table shown: ${back}; org: ${org ? org.slice(1).join(", ") : "not read"}.`
    );
}

// ---------- Special events' list (ADR 0014 choice 37; SPECIAL-2.3) ----------

const CHECK_LIST_EVENT = "Check carnival";
const S_EVENTS = "Special events";

/** The check's made-up event, gone. */
function clearSpecialListEvent() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
delete [SELECT Id FROM SpecialEvent__c WHERE Name = '${CHECK_LIST_EVENT}' AND Season__r.Camp__c = :camp.Id];
`);
}

/** The check's made-up event, in the season the page opens (the latest), with notes. */
function seedSpecialListEvent() {
  clearSpecialListEvent();
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Season__c season = [SELECT Id FROM Season__c WHERE Camp__c = :camp.Id ORDER BY StartDate__c DESC LIMIT 1];
insert new SpecialEvent__c(Season__c = season.Id, Name = '${CHECK_LIST_EVENT}', Notes__c = 'Check notes');
`);
}

/**
 * Special events' Import a list and Download this list (ADR 0014 choice 37), by keyboard: the
 * download is both kinds in the list's layout (Name, Type, Where, Notes), the check's event among
 * them; Import a list opens with focus on its heading; the download, with that event's notes
 * changed, is laid into the screen's Events section in the lists' place, the change with its old
 * notes crossed out (axe); Cancel brings the lists back with focus on Import a list, and nothing
 * is saved. With --shots it saves the rail and the table.
 */
async function specialListIntoTable() {
  const S = "Special events";
  await reloadApp();
  await openFromMenu(S, /^Special Events\b/);
  const screen = '[data-screen="specialEvents"] [data-id="special-list"]';
  const listEl = () => page.locator(APP).locator(screen);
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    await page.mouse.move(2, 2);
    await pause(300);
    await page.screenshot({ path: join(shotsDir, "special-events-rail.png") });
  }
  if (
    !(await tabTo(named(/^Download This List$/, { tag: "button" }), {
      max: 40,
      anywhere: true
    }))
  )
    throw new Error("Download this list was not reached with Tab.");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    press("Enter", 500)
  ]);
  const rows = downloadedRows(await download.path());
  const event = rows.find((r) => r[0] === CHECK_LIST_EVENT);
  if (
    rows[0].join(", ") === "Name, Type, Where, Notes" &&
    event &&
    event[3] === "Check notes"
  )
    results.pass(
      S,
      "Download this list: special days and events in the list's layout",
      `${download.suggestedFilename()}: ${rows.length - 1} items; ${CHECK_LIST_EVENT} as ${event[1]}.`
    );
  else
    results.fail(
      S,
      "Download this list: special days and events in the list's layout",
      `Headings "${rows[0].join(", ")}"; ${CHECK_LIST_EVENT}'s row ${JSON.stringify(event || null)}.`
    );
  if (
    !(await tabTo(named(/^Import a List$/, { tag: "button" }), {
      max: 10,
      back: true
    }))
  )
    throw new Error("Import a list was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(S, "Import a list: focus on its heading", {
    tag: /^h3$/,
    name: /^Import a List$/
  });
  // The download, with the check's event's notes changed.
  const edited = rows
    .map((r) => (r === event ? [r[0], r[1], r[2], "Check notes changed"] : r))
    .map((r) =>
      r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")
    )
    .join("\n");
  await listEl()
    .locator(drawn('c-list-import input[data-id="file"]'))
    .setInputFiles({
      name: "check-special.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(edited, "utf8")
    });
  await pause(1500);
  const seen = await listEl().evaluate((el, name) => {
    const root = el.querySelector(window.__own("c-list-import")).shadowRoot;
    const visible = (node) => !!node && node.getClientRects().length > 0;
    const row = [...root.querySelectorAll("tr[data-row]")].find(
      (tr) => tr.dataset.row === name
    );
    const old = row && row.querySelector(".old");
    return {
      listsAway: !visible(el.querySelector(".setup-split")),
      sections: [...root.querySelectorAll(".part")].map(
        (part) => part.dataset.partLabel
      ),
      row: row
        ? [row.dataset.kind, row.closest(".part").dataset.partLabel]
        : null,
      old: old ? old.textContent : "",
      crossed: old ? getComputedStyle(old).textDecorationLine : null
    };
  }, CHECK_LIST_EVENT);
  if (
    seen.listsAway &&
    seen.row &&
    seen.row[0] === "changed" &&
    seen.row[1] === seen.sections[seen.sections.length - 1] &&
    /Check notes/.test(seen.old) &&
    /line-through/.test(seen.crossed || "")
  )
    results.pass(
      S,
      "Import a list: the file laid into the lists' sections in their place",
      `${CHECK_LIST_EVENT} changed under ${seen.row[1]}, its old notes crossed out; sections ${seen.sections.join(", ")}; the lists put away.`
    );
  else
    results.fail(
      S,
      "Import a list: the file laid into the lists' sections in their place",
      JSON.stringify(seen)
    );
  await axe("Special events, Import a list with a file laid into the table");
  if (args.includes("--shots")) {
    await page.mouse.move(2, 2);
    await pause(300);
    await page.screenshot({
      path: join(shotsDir, "special-events-list-import.png")
    });
  }
  if (
    !(await tabTo(named(/^Cancel$/, { tag: "button" }), {
      max: 90,
      back: true
    }))
  )
    throw new Error("Cancel was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(S, "Cancel: focus back on Import a list", {
    tag: "button",
    name: /^Import a List$/
  });
  const back = await listEl().evaluate(
    (el) => el.querySelector(".setup-split").getClientRects().length > 0
  );
  const logs = apex(`
SpecialEvent__c e = [SELECT Notes__c FROM SpecialEvent__c WHERE Name = '${CHECK_LIST_EVENT}' AND Season__r.Camp__r.Name = '${CAMP}' LIMIT 1];
System.debug('A11Y_EVENT[' + e.Notes__c + ']');
`);
  const org = /A11Y_EVENT\[([^\]']*)\]/.exec(logs);
  if (back && org && org[1] === "Check notes")
    results.pass(
      S,
      "Cancel: the lists back, nothing saved",
      `${CHECK_LIST_EVENT}'s notes still "Check notes".`
    );
  else
    results.fail(
      S,
      "Cancel: the lists back, nothing saved",
      `Lists shown: ${back}; org: ${org ? org[1] : "not read"}.`
    );
}

/**
 * Cells pasted into Import a list on Groups (INGEST-1.6), by keyboard: ⌘V or Ctrl+V with the
 * cursor on its heading, then Paste cells reached with Tab. Each lays the copied bunks into the
 * table as a file does; Cancel each time, so nothing is saved. With --shots it saves the pasted
 * table.
 */
async function pasteIntoTable() {
  const G = "Groups";
  const NEW = "Check pasted bunk";
  const cells = [
    "Division\tBunk\tAvailability",
    `Juniors\t${NEW}\tAll day`
  ].join("\n");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((text) => navigator.clipboard.writeText(text), cells);
  await openFromMenu(G, /^Groups\b/);
  const screen = '[data-screen="groups"]';
  const pasted = () =>
    page
      .locator(APP)
      .locator(`${screen} > [data-id="setup-rail"]`)
      .evaluate((rail) => {
        const root = rail.parentElement.querySelector(
          window.__own("c-list-import")
        ).shadowRoot;
        const tr = [...root.querySelectorAll("tr[data-row]")].find(
          (row) => row.dataset.row === "Check pasted bunk"
        );
        const name = root.querySelector('[data-id="file-name"]');
        return {
          kind: tr ? tr.dataset.kind : null,
          name: name ? name.textContent.trim() : null
        };
      });
  const open = async () => {
    if (
      !(await tabTo(named(/^Import a List$/, { tag: "button" }), {
        max: 40,
        anywhere: true
      }))
    )
      throw new Error("Import a list was not reached with Tab.");
    await press("Enter", 800);
  };
  const cancel = async () => {
    if (
      !(await tabTo(named(/^Cancel$/, { tag: "button" }), {
        max: 90,
        back: true
      }))
    )
      throw new Error("Cancel was not reached with Tab.");
    await press("Enter", 800);
  };
  const check = (how, seen) => {
    if (seen.kind === "new" && seen.name === "Pasted cells")
      results.pass(
        G,
        `Paste: ${how}, laid into the table`,
        `${NEW} new, from "Pasted cells".`
      );
    else
      results.fail(
        G,
        `Paste: ${how}, laid into the table`,
        JSON.stringify(seen)
      );
  };
  await open();
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    await page.screenshot({
      path: join(shotsDir, "setup-list-paste-open.png")
    });
  }
  await press("ControlOrMeta+V", 1500);
  check("⌘V or Ctrl+V on its heading", await pasted());
  await axe("Groups, Import a list with pasted cells laid into the table");
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    await page.mouse.move(2, 2);
    await pause(300);
    await page.screenshot({ path: join(shotsDir, "setup-list-paste.png") });
  }
  await cancel();
  // Cancel puts the cursor back on Import a list.
  await press("Enter", 800);
  if (!(await tabTo(named(/^Paste Cells$/, { tag: "button" }), { max: 10 })))
    throw new Error("Paste cells was not reached with Tab.");
  await press("Enter", 1500);
  check("Paste cells by keyboard", await pasted());
  await cancel();
  const logs = apex(`
System.debug('A11Y_PASTED[' + [SELECT COUNT() FROM Group__c WHERE Name = '${NEW}'] + ']');
`);
  const org = /A11Y_PASTED\[(\d+)\]/.exec(logs);
  if (org && org[1] === "0")
    results.pass(
      G,
      "Paste: Cancel saves nothing",
      "No pasted bunk in the org."
    );
  else
    results.fail(
      G,
      "Paste: Cancel saves nothing",
      org ? `${org[1]} saved.` : "Org not read."
    );
}

/**
 * Import a list on Programs, which has the shared setup rail (ADR 0015 choice 14), by keyboard:
 * opened from its rail, a file's new program lays into the table in the screen's place (the
 * screen's own table put away, not drawn underneath); Cancel brings the table back, nothing saved.
 */
async function programsListIntoTable() {
  const P = "Programs";
  const NEW = "Check import program";
  await openFromMenu(P, /^Programs\b/);
  if (
    !(await tabTo(named(/^Import a List$/, { tag: "button" }), {
      max: 40,
      anywhere: true
    }))
  )
    throw new Error("Import a list was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(P, "Import a list: focus on its heading", {
    tag: /^h3$/,
    name: /^Import a List$/
  });
  const screen = '[data-screen="programs"]';
  const screenEl = () =>
    page.locator(APP).locator(`${screen} > [data-id="setup-rail"]`);
  await page
    .locator(APP)
    .locator(drawn(`${screen} c-list-import input[data-id="file"]`))
    .setInputFiles({
      name: "check-programs.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        ["Program,Runs on", `${NEW},Mon-Fri`].join("\n"),
        "utf8"
      )
    });
  const readPrograms = () =>
    screenEl().evaluate((rail, name) => {
      const el = rail.parentElement;
      const root = el.querySelector(window.__own("c-list-import")).shadowRoot;
      const tr = [...root.querySelectorAll("tr[data-row]")].find(
        (row) => row.dataset.row === name
      );
      return {
        review: el.classList.contains("screen_import-review"),
        tableAway:
          el.querySelector(".setup-list").getClientRects().length === 0,
        fresh: tr ? tr.dataset.kind : null
      };
    }, NEW);
  const seen = await readUntil(
    readPrograms,
    (r) => r.review && r.tableAway && r.fresh === "new"
  );
  if (seen.review && seen.tableAway && seen.fresh === "new")
    results.pass(
      P,
      "Import a list: the file laid into the table in its place",
      `${NEW} new; the screen's own table put away.`
    );
  else
    results.fail(
      P,
      "Import a list: the file laid into the table in its place",
      JSON.stringify(seen)
    );
  await axe("Programs, Import a list with a file laid into the table");
  if (
    !(await tabTo(named(/^Cancel$/, { tag: "button" }), {
      // Round the page backwards: the page's chrome, the menu, ‹ Roots and the rail.
      max: 90,
      back: true
    }))
  )
    throw new Error("Cancel was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(P, "Cancel: focus back on Import a list", {
    tag: "button",
    name: /^Import a List$/
  });
  const back = await screenEl().evaluate(
    (rail) =>
      rail.parentElement.querySelector(".setup-list").getClientRects().length >
      0
  );
  const logs = apex(`
System.debug('A11Y_PROGRAMS[' + [SELECT COUNT() FROM Program__c WHERE Name = '${NEW}'] + ']');
`);
  const org = /A11Y_PROGRAMS\[(\d+)\]/.exec(logs);
  if (back && org && org[1] === "0")
    results.pass(
      P,
      "Cancel: the screen's table back, nothing saved",
      "No new program."
    );
  else
    results.fail(
      P,
      "Cancel: the screen's table back, nothing saved",
      `Table shown: ${back}; org: ${org ? org[1] : "not read"}.`
    );
}

/**
 * With --shots: each restyled setup screen at rest, and a group row under the pointer (the
 * mock-up's hover), saved by name for docs/design/screens/. Screenshots only; nothing is checked.
 */
async function setupShots() {
  if (!args.includes("--shots")) return;
  mkdirSync(shotsDir, { recursive: true });
  for (const [screen, re] of [
    ["Weeks", /^Weeks\b/],
    ["Divisions", /^Divisions\b/],
    ["Time blocks", /^Time Blocks\b/],
    ["Locations", /^Locations\b/],
    ["Activities", /^Activities\b/],
    ["Fixed activities", /^Fixed Activities/],
    ["Recurring activities", /^Recurring Activities/],
    ["Groups", /^Groups\b/]
  ]) {
    await openFromMenu(screen, re);
    await page.mouse.move(2, 2);
    await pause(400);
    await page.screenshot({
      path: join(
        shotsDir,
        `setup-${screen.toLowerCase().replace(/ /g, "-")}.png`
      )
    });
  }
  const row = shown(
    'c-editable-table[data-id="groups"] tr.row:not(.add-row)'
  ).nth(1);
  if ((await row.count()) > 0) {
    await row.hover();
    await pause(300);
    await page.screenshot({ path: join(shotsDir, "setup-groups-hover.png") });
    await page.mouse.move(2, 2);
  }
}

/**
 * The living dot field behind Roots (wiki decision 49, ADR 0015 choice 13): drawn, decoration
 * only, glowing under a moving mouse and settling back to the same picture, no errors in the
 * console, and still (the same picture under a moving mouse) when reduced motion is asked for.
 */
async function dotField() {
  const S = "Roots";
  const field = shown('[data-screen="roots"] c-dot-field').first();
  const canvas = field.locator('canvas[data-id="dots"]');
  const errors = [];
  const onConsole = (m) => {
    if (m.type() === "error") errors.push(m.text());
  };
  const onError = (e) => errors.push(e.message);
  page.on("console", onConsole);
  page.on("pageerror", onError);
  const picture = () => canvas.evaluate((c) => c.toDataURL());
  const motion = () =>
    field.locator('[data-id="field"]').getAttribute("data-motion");
  // Along the field's top edge, right of the title: dots, no words.
  const sweep = async () => {
    const box = await field.boundingBox();
    const y = box.y + 12;
    await page.mouse.move(box.x + box.width - 200, y);
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(box.x + box.width - 200 + i * 20, y);
      await pause(16);
    }
  };
  try {
    await field.scrollIntoViewIfNeeded();
    const hidden = await canvas.getAttribute("aria-hidden");
    const rest = await picture();
    const blank = await canvas.evaluate((c) => {
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      return !d.some((v, i) => i % 4 === 3 && v > 0);
    });
    if (hidden !== "true" || blank) {
      results.fail(
        S,
        "The dot field is drawn, for the eye only",
        `aria-hidden: ${hidden}; ${blank ? "nothing drawn" : "drawn"}.`
      );
    } else {
      results.pass(
        S,
        "The dot field is drawn, for the eye only",
        "Dots drawn; the canvas is hidden from screen readers."
      );
    }
    const live = await motion();
    await sweep();
    const glowing = await picture();
    await page.mouse.move(2, 2);
    await pause(4000);
    const settled = await picture();
    if (live === "live" && glowing !== rest && settled === rest) {
      results.pass(
        S,
        "The dot field glows under the mouse, then settles",
        "Changed while the mouse moved; the same as at rest four seconds later."
      );
    } else {
      await shot(S, "Dot field glow");
      results.fail(
        S,
        "The dot field glows under the mouse, then settles",
        `motion ${live}; ${glowing === rest ? "no glow" : "glowed"}; ${settled === rest ? "settled" : "not settled"}.`
      );
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pause(300);
    const still = await motion();
    const before = await picture();
    await sweep();
    const after = await picture();
    if (still === "still" && after === before) {
      results.pass(
        S,
        "The dot field is still with reduced motion",
        "Reduced motion asked for: the same picture while the mouse moved."
      );
    } else {
      await shot(S, "Dot field reduced motion");
      results.fail(
        S,
        "The dot field is still with reduced motion",
        `motion ${still}; ${after === before ? "unchanged" : "changed"} under the mouse.`
      );
    }
  } finally {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.mouse.move(2, 2);
    page.off("console", onConsole);
    page.off("pageerror", onError);
  }
  // Salesforce's own page logs its own errors; ours name one of our components or the field.
  const ours = errors.filter(
    (t) => OUR_COMPONENTS.test(t) || /dot.?field/i.test(t)
  );
  if (ours.length) {
    results.fail(
      S,
      "The dot field logs no errors",
      `${ours.length} error(s), first: ${scrub(ours[0]).slice(0, 200)}`
    );
  } else {
    results.pass(
      S,
      "The dot field logs no errors",
      `No Shoresh errors in the console (${errors.length} from Salesforce's own page).`
    );
  }
}

// ---------- Roots: the canasta table (ADR 0020, wiki decisions 60 to 68) ----------

// The Weeks card's spoken name (rootsFaces spokenName): the name, the year, then how many weeks have a
// schedule and how many are set up without one. The made-up camp has the year and both counts, so
// all are required: a card that lost one is not the card this check means.
const WEEKS_CARD =
  /^Weeks, \d{4}\. \d+ weeks? with a schedule, \d+ weeks? set up without one\.$/;
const isCard = (re) => (f) =>
  f.tag === "button" && f.components.includes("c-roots") && re.test(f.name);
const meldOpen = (key) =>
  shown(`c-roots [data-meld="${key}"]`)
    .first()
    .evaluate((m) => m.hasAttribute("data-open"));
const clipOf = (screen) =>
  page
    .locator(APP)
    // The screen's own wrapper in the frame (the menu's links carry data-screen too).
    .locator(`[data-id="frame-body"] [data-screen="${screen}"]`)
    .first()
    .evaluate((w) => w.style.clipPath || "");

/**
 * Roots' table (ADR 0020): Tab into the first meld fans it; an arrow moves to its next card;
 * Escape closes it with the cursor on its front card, and Tab then opens it again on the next
 * card; Enter grows Weeks out of its card (the screen clipped to the growing sheet), with focus
 * on Weeks' heading; the rail's Back to Roots shrinks it home with the cursor back on the Weeks
 * card (and, with reduced motion, so does the menu's Roots, at once). The pointer resting on a meld opens it and leaving
 * closes it. With reduced motion emulated a card opens its screen at once. axe on the open table.
 */
async function rootsTable() {
  const S = "Roots";
  const weeksCard = await tabTo(isCard(WEEKS_CARD), { max: 20 });
  if (!weeksCard) throw new Error("The Weeks card was not reached with Tab.");
  await pause(900);
  if (await meldOpen("camp")) {
    results.pass(S, "Tab into a meld fans it", "The Camp meld opened.");
  } else {
    await shot(S, "Tab into a meld");
    results.fail(S, "Tab into a meld fans it", "The Camp meld stayed closed.");
  }
  await axe("Roots (a meld open)");
  await press("ArrowRight", 300);
  await expectFocus(S, "An arrow moves to the next card", {
    tag: "button",
    name: /^Programs$/
  });
  await press("Escape", 900);
  const closed = !(await meldOpen("camp"));
  const back = await focus();
  if (closed && back && WEEKS_CARD.test(back.name)) {
    results.pass(
      S,
      "Escape closes the meld, the cursor on its front card",
      "Closed; focus on the Weeks card."
    );
  } else {
    await shot(S, "Escape closes the meld");
    results.fail(
      S,
      "Escape closes the meld, the cursor on its front card",
      `${closed ? "closed" : "still open"}; focus on ${formatFocus(back)}.`
    );
  }
  // Tab after Escape moves the cursor on, so the meld opens again and the card it lands on
  // shows (at rest the cards past the third are out of sight).
  await press("Tab", 900);
  const onNext = await focus();
  const reopened = await meldOpen("camp");
  if (reopened && onNext && /^Programs$/.test(onNext.name)) {
    results.pass(
      S,
      "Tab after Escape opens the meld again on the next card",
      "Open; focus on the Programs card."
    );
  } else {
    await shot(S, "Tab after Escape");
    results.fail(
      S,
      "Tab after Escape opens the meld again on the next card",
      `${reopened ? "open" : "still closed"}; focus on ${formatFocus(onNext)}.`
    );
  }
  await press("Shift+Tab", 300);
  await expectFocus(S, "Shift+Tab back to the Weeks card", {
    tag: "button",
    name: WEEKS_CARD
  });
  await press("Enter", 30);
  // The first frame waits for the screen to be drawn; watch for the clip for up to 1.5 s.
  let midway = "";
  for (let i = 0; i < 50 && !/inset\(/.test(midway); i++) {
    midway = await clipOf("weeks");
    if (!/inset\(/.test(midway)) await pause(30);
  }
  // The journey takes about 1.8 s once it starts; then the screen is itself, unclipped.
  for (let i = 0; i < 30 && (await clipOf("weeks")); i++) await pause(100);
  if (/inset\(/.test(midway) && !(await clipOf("weeks"))) {
    results.pass(
      S,
      "A card grows into its screen",
      "Weeks was clipped to the growing card, then shown whole."
    );
  } else {
    await shot(S, "A card grows into its screen");
    results.fail(
      S,
      "A card grows into its screen",
      `clip mid-way "${midway}", after "${await clipOf("weeks")}".`
    );
  }
  await expectFocus(S, "Opened from its card: focus on the heading", {
    tag: /^h[1-3]$/,
    name: /^Weeks$/
  });
  // The rail's ‹ Roots (decision 68), right after the heading: home into the card.
  await press("Tab", 200);
  await expectFocus(S, "Next on the rail: Back to Roots", {
    tag: "button",
    name: /^Back to Roots$/
  });
  await press("Enter", 1800);
  await expectFocus(S, "Back on Roots: the cursor on the card it came from", {
    tag: "button",
    name: WEEKS_CARD
  });
  // The pointer: resting on Activities & Events opens it; leaving closes it.
  await press("Escape", 600);
  const front = shown('c-roots [data-meld="activities"] [data-front]').first();
  await front.hover();
  await pause(900);
  const opened = await meldOpen("activities");
  await page.mouse.move(2, 2);
  await pause(1200);
  const shut = !(await meldOpen("activities"));
  if (opened && shut) {
    results.pass(
      S,
      "The pointer resting on a meld opens it; leaving closes it",
      "Opened under the pointer, closed after it left."
    );
  } else {
    await shot(S, "Pointer on a meld");
    results.fail(
      S,
      "The pointer resting on a meld opens it; leaving closes it",
      `${opened ? "opened" : "did not open"}; ${shut ? "closed" : "stayed open"}.`
    );
  }
  // Reduced motion: no travel, the screen at once.
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    // From the Weeks card itself: Tab goes round the page back to it.
    if (!(await tabTo(isCard(WEEKS_CARD)))) {
      throw new Error("The Weeks card was not reached with Tab.");
    }
    await press("Enter", 60);
    const still = await clipOf("weeks");
    if (!still && (await exists('[data-screen="weeks"] [data-heading]'))) {
      results.pass(
        S,
        "With reduced motion a card opens its screen at once",
        "No clip, no travel."
      );
    } else {
      results.fail(
        S,
        "With reduced motion a card opens its screen at once",
        `clip "${still}".`
      );
    }
    await openFromMenu("Weeks", /^Weeks/);
    const home =
      (await tabTo(isMenuLink(/^Roots/), { back: true })) ||
      (await tabTo(isMenuLink(/^Roots/), { max: 280 }));
    if (!home) throw new Error("The menu's Roots was not reached with Tab.");
    await press("Enter", 800);
    await expectFocus(
      S,
      "The menu's Roots: the cursor on the card it came from",
      {
        tag: "button",
        name: WEEKS_CARD
      }
    );
  } finally {
    await page.emulateMedia({ reducedMotion: "no-preference" });
  }
}

/**
 * One memory clean-up (garbage collection) in the page, asked for just before each of Roots' two
 * first trips (out of a card, and home) and outside the frames that are timed.
 *
 * Why: by the time the check opens its first card, the Salesforce page's memory (about 265 to
 * 420 MB, 165 MB of it in use) is owed a full clean-up, and Chrome does it in whichever of the
 * first two trips comes first, with the page frozen while it runs. Over 24 fresh page loads, going
 * home went over the 120 ms limit in 9 (the longest frame 433 ms) and going out in 6 (the longest
 * 250 ms); 15 of the 24 loads failed on one or the other. In 12 traced loads the clean-up took 76
 * to 204 ms when it fell inside the click; the 433 ms frame was one where it came later in the
 * trip's 2.5 s (not traced). With a clean-up asked for first, 0 of 12 loads went over on either
 * trip (the longest 50 ms out, 83 ms home). The pause is Chrome's on Salesforce's page, not
 * Roots' own work: the click handler ran 54 to 75 ms with no clean-up in it. One call before the
 * first trip only was not enough in the check itself: the clean-up it forces leaves the page owing
 * another soon (about 1.1 s after the click home), and 3 of 3 loads showed it as a 167 to 200 ms
 * frame on the way home. With a call before each trip, 12 of 12 loads passed (the longest 67 ms
 * out, 100 ms home).
 *
 * The limits stay (250 and 120) and both trips stay measured: only the clean-up the page owed is
 * paid before them. A person can still meet that pause inside Salesforce; the check does not
 * claim they cannot. And if our own screens start leaving much more memory to clean, these two
 * steps will not show it: the clean-up is paid before the timing starts.
 *
 * Chrome is started with --js-flags=--expose-gc; without `gc` the step fails with a sentence.
 */
async function collectGarbage(S) {
  const there = await page.evaluate(() => {
    if (typeof window.gc !== "function") return false;
    window.gc();
    return true;
  });
  if (!there) {
    results.fail(
      S,
      "Chrome's clean-up is asked for before the first trip",
      "Chrome has no gc() for the page (it must start with --js-flags=--expose-gc), so the first trip was timed with the page's clean-up still owed and may show a pause that is Chrome's."
    );
  }
  return there;
}

/**
 * Records the page's frames from the next key press: each frame's time and the clip of a screen's
 * wrapper (the journey draws the screen through it), for up to 3.5 s.
 */
async function recordFrames(screen) {
  await page.evaluate((key) => {
    const deep = (root) => {
      for (const el of root.querySelectorAll("*")) {
        if (el.matches(`[data-id="frame-body"] [data-screen="${key}"]`))
          return el;
        if (el.shadowRoot) {
          const found = deep(el.shadowRoot);
          if (found) return found;
        }
      }
      return null;
    };
    const wrap = deep(document);
    const rec = { start: null, frames: [] };
    window.__motionFrames = rec;
    const onKey = (e) => {
      if (rec.start == null) rec.start = e.timeStamp;
    };
    window.addEventListener("keydown", onKey, true);
    const end = performance.now() + 3500;
    const loop = (t) => {
      rec.frames.push([t, wrap ? wrap.style.clipPath : ""]);
      if (t < end) requestAnimationFrame(loop);
      else window.removeEventListener("keydown", onKey, true);
    };
    requestAnimationFrame(loop);
  }, screen);
}

/** From the key press: when the clip first changed shape, and the longest wait between frames. */
async function framesSince() {
  await pause(3600);
  const rec = await page.evaluate(() => window.__motionFrames);
  const after = rec.frames.filter(([t]) => t >= rec.start);
  const first = after.find(([, clip]) => clip);
  const moved =
    first &&
    after.find(([t, clip]) => t > first[0] && clip && clip !== first[1]);
  let gap = 0;
  let prev = rec.start;
  after
    .filter(([t]) => t <= rec.start + 2500)
    .forEach(([t]) => {
      gap = Math.max(gap, t - prev);
      prev = t;
    });
  return {
    moves: moved ? Math.round(moved[0] - rec.start) : null,
    gap: Math.round(gap)
  };
}

/** The pointer rests on a meld's front card, so the meld opens and its cards show full size. */
async function openStack(meldKey) {
  await page.mouse.move(2, 2);
  await pause(600);
  await shown(`c-roots [data-meld="${meldKey}"] [data-front]`).first().hover();
  await pause(1500);
}

/**
 * A Roots card's face as drawn: its words; its raised tiles and how many have no name (no word
 * inside, none heading their row just above, no padlock); its locked bars (tiles with a padlock
 * or a fixed activity's well) and how many lost their padlock.
 */
async function faceWords(key) {
  // Only Recurring activities heads a row with its name (a name too long for a day's tile); on
  // Manual Build the words above the first row are the groups', never a cell's name.
  const headed = key === "recurringActivities";
  return page
    .locator(APP)
    .locator(drawn(`c-roots [data-card="${key}"] c-roots-glimpse`))
    .first()
    .evaluate((glimpse, rowHeads) => {
      const root = glimpse.shadowRoot || glimpse;
      const box = (el) => el.getBoundingClientRect();
      const texts = [...root.querySelectorAll("text")]
        .map((t) => ({ text: t.textContent.trim(), box: box(t) }))
        .filter((t) => t.text);
      const locks = [...root.querySelectorAll("path.g-lock")].map(box);
      const inside = (b, tile) => {
        const x = (b.left + b.right) / 2;
        const y = (b.top + b.bottom) / 2;
        return (
          x >= tile.left && x <= tile.right && y >= tile.top && y <= tile.bottom
        );
      };
      const tiles = [...root.querySelectorAll("rect")]
        .filter((r) => /(^|\s)f50(\s|$)/.test(r.getAttribute("class") || ""))
        .map(box);
      let nameless = 0;
      let bars = 0;
      let unlocked = 0;
      tiles.forEach((tile) => {
        const named = texts.some(
          (t) =>
            inside(t.box, tile) ||
            // A name heading its row, just above the row's tiles.
            (rowHeads &&
              t.box.bottom <= tile.top + 1 &&
              t.box.bottom >= tile.top - 18)
        );
        const locked = locks.some((l) => inside(l, tile));
        if (!named && !locked) nameless++;
        // A bar across the face (a fixed activity): wider than half the card.
        if (tile.width > box(root.querySelector("svg")).width * 0.5) {
          bars++;
          if (!locked) unlocked++;
        }
      });
      return {
        words: texts.map((t) => t.text),
        tiles: tiles.length,
        nameless,
        bars,
        unlocked
      };
    }, headed);
}

/**
 * Roots R1.1 (ADR 0020 choices 2, 4 and 6): a card starts to grow on the frames right after it is
 * pressed and no frame is held up on the way out or home (a page-wide redraw once held the first
 * frame half a second); the Weeks card on the check camp's long season draws bars that read; the
 * Manual Build and Recurring activities faces cut no name short; and in a short window every
 * meld's name stays on the table, clear of the cards above it.
 */
async function rootsPolish() {
  const S = "Roots";
  // The Weeks card's bars: at most twelve, each wide enough to read as a week.
  const bars = await page
    .locator(APP)
    .locator(drawn('c-roots [data-card="weeks"] svg rect'))
    .evaluateAll((rects) =>
      rects
        .filter((r) => Number(r.getAttribute("height")) > 30)
        .map((r) => r.getBoundingClientRect().width)
    );
  const thinnest = bars.length ? Math.min(...bars) : 0;
  if (bars.length >= 1 && bars.length <= 12 && thinnest >= 10) {
    results.pass(
      S,
      "The Weeks card's bars read on a long season",
      `${bars.length} bars, the thinnest ${thinnest.toFixed(1)} px wide.`
    );
  } else {
    await shot(S, "Weeks card bars");
    results.fail(
      S,
      "The Weeks card's bars read on a long season",
      `${bars.length} bars, the thinnest ${thinnest.toFixed(1)} px wide.`
    );
  }
  for (const [meldKey, key] of [
    ["schedules", "manualBuild"],
    ["activities", "recurringActivities"]
  ]) {
    // Its stack open, so the card shows its full face (shrunk aside it is a picture, whose
    // names are left out by design: ADR 0020 choice 2).
    await openStack(meldKey);
    const face = await faceWords(key);
    const cut = face.words.filter((t) => t.endsWith("…"));
    // A name dropped entirely: a raised tile with no name in it or heading its row, and no
    // padlock (a fixed activity's bar). Empty cells are wells, never raised.
    if (cut.length || face.nameless) {
      await shot(S, `${key} face`);
      results.fail(
        S,
        `No name cut short or dropped on the ${key} card`,
        `${cut.length ? `Cut: ${cut.join(", ")}. ` : ""}${face.nameless} raised tile(s) with no name.`
      );
    } else {
      results.pass(
        S,
        `No name cut short or dropped on the ${key} card`,
        `Every name whole; ${face.tiles} raised tiles, each named.`
      );
    }
  }
  // A fixed activity always looks fixed (R2): each locked bar keeps its padlock.
  await openStack("activities");
  const fixed = await faceWords("fixedActivities");
  await page.mouse.move(2, 2);
  await pause(1200);
  if (fixed.bars > 0 && fixed.unlocked === 0) {
    results.pass(
      S,
      "Every fixed activity on its card keeps its padlock",
      `${fixed.bars} locked bar(s), each with its padlock.`
    );
  } else {
    await shot(S, "fixedActivities face");
    results.fail(
      S,
      "Every fixed activity on its card keeps its padlock",
      `${fixed.bars} bar(s), ${fixed.unlocked} without a padlock.`
    );
  }
  // Out and home: the card starts to grow at once, and no frame waits long.
  if (!(await tabTo(isCard(WEEKS_CARD), { max: 280 }))) {
    throw new Error("The Weeks card was not reached with Tab.");
  }
  await pause(900);
  await collectGarbage(S);
  await recordFrames("weeks");
  await page.keyboard.press("Enter");
  const out = await framesSince();
  if (out.moves != null && out.moves <= 250 && out.gap <= 120) {
    results.pass(
      S,
      "A card starts to grow at once, with no frame held up",
      `Growing ${out.moves} ms after Enter; the longest frame ${out.gap} ms.`
    );
  } else {
    await shot(S, "Card grows at once");
    results.fail(
      S,
      "A card starts to grow at once, with no frame held up",
      `Growing after ${out.moves == null ? "never" : `${out.moves} ms`}; the longest frame ${out.gap} ms (at most 250 and 120).`
    );
  }
  await press("Tab", 200);
  await expectFocus(S, "Back to Roots after the heading", {
    tag: "button",
    name: /^Back to Roots$/
  });
  await collectGarbage(S);
  await recordFrames("weeks");
  await page.keyboard.press("Enter");
  const home = await framesSince();
  if (home.moves != null && home.moves <= 250 && home.gap <= 120) {
    results.pass(
      S,
      "Going home starts at once, with no frame held up",
      `Shrinking ${home.moves} ms after Enter; the longest frame ${home.gap} ms.`
    );
  } else {
    await shot(S, "Home at once");
    results.fail(
      S,
      "Going home starts at once, with no frame held up",
      `Shrinking after ${home.moves == null ? "never" : `${home.moves} ms`}; the longest frame ${home.gap} ms (at most 250 and 120).`
    );
  }
  // A short window: each meld's name on the table; with Camp open the other two stack on the
  // right, the lower one's name below the upper one's cards.
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: 560 });
  try {
    await pause(1500);
    await press("Escape", 300);
    await page.mouse.move(2, 2);
    await pause(1200);
    const camp = shown('c-roots [data-meld="camp"] [data-front]').first();
    await camp.hover();
    await pause(1500);
    const geometry = await page
      .locator(APP)
      .locator(drawn("c-roots"))
      .first()
      .evaluate((roots) => {
        const root = roots.shadowRoot || roots;
        const table = root
          .querySelector('[data-id="table"]')
          .getBoundingClientRect();
        const melds = {};
        root.querySelectorAll("[data-meld]").forEach((m) => {
          const label = m.querySelector("[data-label]").getBoundingClientRect();
          const cards = [
            ...m.querySelectorAll("[data-card]:not([data-gone])")
          ].map((c) => c.getBoundingClientRect().bottom);
          melds[m.dataset.meld] = {
            open: m.hasAttribute("data-open"),
            labelTop: label.top - table.top,
            labelBottom: label.bottom - table.top,
            cardsBottom: Math.max(...cards) - table.top
          };
        });
        return melds;
      });
    const { camp: c, activities: a, schedules: z } = geometry;
    const onTable = [c, a, z].every((m) => m.labelTop >= -1);
    // No overlap at all: the lower name starts at or below the upper stack's lowest card box
    // (a tilted card's box included).
    const clear = z.labelTop >= a.cardsBottom;
    if (c.open && onTable && clear) {
      results.pass(
        S,
        "In a short window every meld's name stays on the table, clear of the cards above",
        `Names from ${Math.round(Math.min(c.labelTop, a.labelTop, z.labelTop))} px; the lower stack's name ${Math.round(z.labelTop - a.cardsBottom)} px below the upper stack's cards.`
      );
    } else {
      await shot(S, "Short window");
      results.fail(
        S,
        "In a short window every meld's name stays on the table, clear of the cards above",
        `${c.open ? "Camp open" : "Camp not open"}; names at ${Math.round(c.labelTop)}, ${Math.round(a.labelTop)}, ${Math.round(z.labelTop)} px; upper stack's cards to ${Math.round(a.cardsBottom)} px.`
      );
    }
  } finally {
    await page.mouse.move(2, 2);
    await page.setViewportSize(size);
    await pause(1500);
  }
}

// ---------- Roots' hand: what needs a look (ADR 0020 choice 10, slice R2) ----------

const isHandCard = (re) => (f) =>
  f.tag === "button" &&
  f.components.includes("c-roots-hand") &&
  re.test(f.name);
const handLabels = () =>
  page
    .locator(APP)
    .locator(drawn("c-roots-hand [data-hand]:not([data-gone])"))
    .evaluateAll((cards) => cards.map((c) => c.getAttribute("aria-label")));

async function handShot(name) {
  if (!handShotsDir) return;
  try {
    mkdirSync(handShotsDir, { recursive: true });
    await page.screenshot({ path: join(handShotsDir, `${name}.png`) });
  } catch {
    // A picture is a help, never a reason to stop.
  }
}

/**
 * Roots at rest: the pointer away and no card holding the cursor, as a director finds it (a meld
 * stays fanned while the cursor is in it, as in the mock-up, so a card left with the cursor by an
 * earlier step would hold its meld open). A click on the empty table lets the cursor go.
 */
async function restTable() {
  await page.mouse.move(2, 2);
  const field = shown('c-roots [data-id="field"]').first();
  await field.scrollIntoViewIfNeeded();
  const box = await field.boundingBox();
  if (box) await page.mouse.click(box.x + 6, box.y + 6);
  await page.mouse.move(2, 2);
  await pause(1500);
  // Still: every card where it lies (a card still gliding home can peek out by a pixel or two
  // from behind its stack for a moment, which axe would take for a target).
  const places = () =>
    page
      .locator(APP)
      .locator(drawn("c-roots"))
      .first()
      .evaluate((roots) =>
        [...(roots.shadowRoot || roots).querySelectorAll("[data-card]")]
          .map((c) => c.style.transform)
          .join("|")
      );
  for (let i = 0; i < 20; i++) {
    const before = await places();
    await pause(150);
    if ((await places()) === before) break;
  }
}

/**
 * Every card in the hand, measured as drawn (its tilt included): whole, at the mock-up's size,
 * and overlapped by nothing. Problems found, as plain words ([] when all is well).
 */
async function handProblems() {
  // Measured where they lie on the page (in a short window, partly below the fold).
  return page
    .locator(APP)
    .locator(drawn("c-roots"))
    .first()
    .evaluate((roots) => {
      const root = roots.shadowRoot || roots;
      const handHost = root.querySelector(window.__own("c-roots-hand"));
      const handRoot = handHost.shadowRoot || handHost;
      const hand = handRoot
        .querySelector('[data-id="hand"]')
        .getBoundingClientRect();
      const field = root
        .querySelector('[data-id="field"]')
        .getBoundingClientRect();
      const tools = root
        .querySelector('[data-id="tools"]')
        .getBoundingClientRect();
      let frameEl = roots;
      while (frameEl && !frameEl.matches?.('[data-id="frame-body"]')) {
        frameEl =
          frameEl.parentElement || frameEl.getRootNode?.()?.host || null;
      }
      const frame = (frameEl || roots).getBoundingClientRect();
      const problems = [];
      const cards = [
        ...handRoot.querySelectorAll("[data-hand]:not([data-gone])")
      ].map((b) => {
        const box = b.getBoundingClientRect();
        const deg = /rotate\((-?[\d.]+)deg\)/.exec(b.style.transform);
        const a = ((deg ? Number(deg[1]) : 0) * Math.PI) / 180;
        const w = b.offsetWidth;
        const h = b.offsetHeight;
        const cx = (box.left + box.right) / 2;
        const cy = (box.top + box.bottom) / 2;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ].map(([sx, sy]) => {
          const x = (sx * w) / 2;
          const y = (sy * h) / 2;
          return {
            x: cx + x * Math.cos(a) - y * Math.sin(a),
            y: cy + x * Math.sin(a) + y * Math.cos(a)
          };
        });
        return {
          name: b.getAttribute("aria-label"),
          w,
          h,
          cx,
          top: Math.min(...corners.map((c) => c.y)),
          bottom: Math.max(...corners.map((c) => c.y)),
          left: Math.min(...corners.map((c) => c.x)),
          right: Math.max(...corners.map((c) => c.x))
        };
      });
      if (!cards.length)
        return { cards: 0, problems: ["No card in the hand."] };
      // The mock-up's card: a fifth of the frame, 196 to 232 wide, 0.68 as tall; smaller (never
      // under 196) only while the window has no room for it below the table.
      const want = Math.round(
        Math.max(196, Math.min(232, handHost.clientWidth * 0.2))
      );
      // How far Roots (its worksheet bar, the last thing on it) runs past the window's bottom.
      const past = tools.bottom + window.scrollY - window.innerHeight;
      const short = (t) => t.slice(0, 40);
      cards.forEach((c) => {
        if (c.w > want + 1 || c.w < 195 || Math.abs(c.h / c.w - 0.68) > 0.01)
          problems.push(
            `"${short(c.name)}" is ${c.w} by ${c.h}; the mock-up's is ${want} by ${Math.round(want * 0.68)}`
          );
        else if (c.w < want - 1 && past < -16)
          problems.push(
            `"${short(c.name)}" is ${c.w} wide, under the mock-up's ${want}, though the window has room to spare below Roots`
          );
        if (past > 0.5 && c.w > 197)
          problems.push(
            `Roots runs ${Math.round(past)} px past the window's bottom while "${short(c.name)}" could still give way (${c.w} wide)`
          );
        if (c.bottom > hand.bottom + 0.5)
          problems.push(
            `"${short(c.name)}" is cut off at the bottom by ${Math.round(c.bottom - hand.bottom)} px`
          );
        if (c.top < field.bottom - 0.5)
          problems.push(
            `"${short(c.name)}" runs ${Math.round(field.bottom - c.top)} px into the table`
          );
        if (c.left < frame.left || c.right > frame.right)
          problems.push(`"${short(c.name)}" runs past the frame's side`);
        if (c.bottom > tools.top + 0.5)
          problems.push(
            `the worksheet bar covers ${Math.round(c.bottom - tools.top)} px of "${short(c.name)}"`
          );
      });
      if (hand.bottom > tools.top + 0.5)
        problems.push("the hand runs under the worksheet bar");
      // Side by side when they fit; closed up (overlapping by design) only when they do not.
      const sorted = [...cards].sort((x, y) => x.cx - y.cx);
      const w = sorted[0].w;
      const room = hand.width - 2 * Math.max(40, hand.width * 0.05) - w;
      const fits = sorted.length < 2 || room / (sorted.length - 1) >= w;
      for (let i = 1; i < sorted.length && fits; i++) {
        if (sorted[i].cx - sorted[i - 1].cx < w - 1)
          problems.push(
            `"${short(sorted[i].name)}" overlaps "${short(sorted[i - 1].name)}" though they fit side by side`
          );
      }
      return {
        cards: cards.length,
        size: `${cards[0].w} by ${cards[0].h}`,
        past: Math.round(past),
        table: Math.round(field.height),
        bar: Math.round(tools.height),
        lastImport: !!root.querySelector('[data-id="last-import"]'),
        problems
      };
    });
}

/**
 * The hand's cards are whole at the mock-up's size, at rest and with a meld open, at 1440, 1280 and
 * 1024 wide and in a short window: the table and the hand size to fit it, and the worksheet bar
 * lies below, overlapping nothing (ADR 0020 choice 10). The cards give way (never under 196) only
 * while Roots would otherwise run past the window, and at 1440 by 900, 1280 by 800 and 1024 by 768
 * (a laptop's) it never does; only the 560 px tall window may scroll. Fails on any card clipped or
 * overlapped, and on the bar cut off by the bottom of a laptop's window.
 */
async function handFits() {
  const S = "Roots";
  const size = page.viewportSize();
  const windows = [
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [1440, 560]
  ];
  try {
    for (const [width, height] of windows) {
      await page.setViewportSize({ width, height });
      await pause(1500);
      for (const open of [false, true]) {
        await restTable();
        if (open) {
          await shown('c-roots [data-meld="activities"] [data-front]')
            .first()
            .hover();
          await pause(1500);
        }
        const name = `The hand's cards are whole and uncovered at ${width} by ${height}${open ? ", a meld open" : ", at rest"}`;
        const opened = open ? await meldOpen("activities") : true;
        const found = await handProblems();
        // A laptop's window (decision 68): table, hand and worksheet bar on one screen, nothing
        // past its bottom, with or without a last import in the bar. Only a very short window
        // (560 px tall) may scroll.
        if (height >= 768 && found.past > 0)
          found.problems.push(
            `Roots runs ${found.past} px past the bottom of a ${width} by ${height} window (the worksheet bar cut off)`
          );
        if (opened && !found.problems.length) {
          results.pass(
            S,
            name,
            `${found.cards} card(s), each ${found.size}, whole, under a table ${found.table} px tall; the worksheet bar below them (${found.bar} px${found.lastImport ? ", a last import in it" : ""}), ${found.past > 0 ? `the page running ${found.past} px past the window` : "inside the window"}.`
          );
        } else {
          await shot(S, `Hand ${width}x${height}${open ? " open" : ""}`);
          results.fail(
            S,
            name,
            `${opened ? "" : "Activities & Events did not open. "}${found.problems.join("; ")}.`
          );
        }
      }
    }
  } finally {
    await page.setViewportSize(size);
    await restTable();
  }
}

/**
 * Roots' hand (ADR 0020 choice 10): the made-up event put on a day with nothing planned
 * (seedHandEvent) is dealt as a card named by what is off, in the group "Needs a look" (axe with
 * it). Tab reaches it and Enter grows Special events out of it with that event's own schedule
 * open. Dealt with (an activity typed into a cell, the schedule's way back reading the season), the
 * menu's Roots goes home to the hand card it came from, with the cursor on it, and the card is
 * then played away onto its meld while focus stays on the page. With --hand-shots, pictures of
 * the hand with cards, a card being played, and (when nothing else needs a look) the calm hand.
 */
async function rootsHand() {
  const S = "Roots";
  const label = new RegExp(
    `^${HAND_EVENT.replace(/[()]/g, "\\$&")}, [^,]+, no activities\\.$`
  );
  // At rest: no card left with the cursor by the steps before (it would hold its meld open).
  await restTable();
  const held = await handLabels();
  if (held.some((l) => label.test(l))) {
    results.pass(
      S,
      "The hand deals what needs a look, named by what is off",
      `${held.length} card(s): ${held.join(" | ")}`
    );
  } else {
    await shot(S, "The hand");
    results.fail(
      S,
      "The hand deals what needs a look, named by what is off",
      `No card for the made-up event; the hand holds: ${held.join(" | ") || "nothing"}.`
    );
  }
  await handFits();
  await handShot("hand-with-cards");
  await axe("Roots (the hand)");
  const card =
    (await tabTo(isHandCard(label), { max: 80 })) ||
    (await tabTo(isHandCard(label), { max: 80, back: true }));
  if (!card) throw new Error("The hand's card was not reached with Tab.");
  await recordFrames("specialEvents");
  await page.keyboard.press("Enter");
  const out = await framesSince();
  const schedule = await exists('[data-id="special-schedule"]');
  if (out.moves != null && schedule) {
    results.pass(
      S,
      "A hand card grows its exact thing out of the card",
      `Special events grew out of the card (${out.moves} ms after Enter), the event's own schedule open.`
    );
  } else {
    await shot(S, "Hand card opens");
    results.fail(
      S,
      "A hand card grows its exact thing out of the card",
      `${out.moves == null ? "Nothing grew out of the card" : `Grew after ${out.moves} ms`}; the event's schedule ${schedule ? "open" : "not open"}.`
    );
  }
  // Dealt with, as a director would: an activity typed into the event's schedule (saved), and
  // the schedule's way back reads the season again.
  if (!(await tabTo(grid, { max: 40 })))
    throw new Error("No cell of the event's schedule reached with Tab.");
  await press("Enter", 500);
  await type("Swim");
  await press("Enter", 2500);
  if (
    !(await tabTo(named(/^Special Events$/, { tag: "button" }), {
      max: 40,
      back: true
    }))
  )
    throw new Error("The schedule's way back was not reached with Tab.");
  await press("Enter", 2500);
  const roots =
    (await tabTo(isMenuLink(/^Roots/), { back: true })) ||
    (await tabTo(isMenuLink(/^Roots/), { max: 280 }));
  if (!roots) throw new Error("The menu's Roots was not reached with Tab.");
  await page.keyboard.press("Enter");
  await expectFocus(S, "Home to the hand card it came from", {
    tag: "button",
    name: label
  });
  // Then, the table read, it is played onto its meld: seen in flight, then gone.
  let flying = false;
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    const n = await page
      .locator(APP)
      .locator(drawn("c-roots-hand [data-hand][data-gone]"))
      .count();
    if (n && !flying) {
      flying = true;
      await pause(180);
      await handShot("hand-playing");
    }
    if (flying && !n) break;
    await pause(40);
  }
  await pause(800);
  const after = await handLabels();
  if (flying && !after.some((l) => label.test(l))) {
    results.pass(
      S,
      "Dealt with, the card is played onto its meld and leaves the hand",
      `Seen in flight; ${after.length} card(s) left.`
    );
  } else {
    await shot(S, "Played away");
    results.fail(
      S,
      "Dealt with, the card is played onto its meld and leaves the hand",
      `${flying ? "Seen in flight" : "Never seen in flight"}; the hand holds: ${after.join(" | ") || "nothing"}.`
    );
  }
  await expectFocusKept(S, "The card played away: focus stays on the page");
  if (!after.length) {
    const calm = await page
      .locator(APP)
      .locator(drawn('c-roots-hand [data-id="calm"]'))
      .textContent();
    if (calm.trim() === "Nothing needs a look") {
      results.pass(S, "A calm camp is an empty hand, said once", calm.trim());
    } else {
      results.fail(S, "A calm camp is an empty hand, said once", calm);
    }
    await handShot("hand-calm");
  }
}

// ---------- Import last year (ADR 0006; ADR 0015 choice 15; wiki decision 56) ----------

/**
 * Last year's schedule as a camp keeps it: made-up names (two days, all camp). "Musik" beside
 * "Music" is asked about as similar names, so the page always has a question to answer. Chugim
 * is read as an elective set (electives slice E9), said with its one escape, Not electives.
 */
function lastYearSheet() {
  // Two activities in one cell and a colour key (INGEST-2.18, 2.19): their questions are shown,
  // answered by keyboard and checked by axe with the rest.
  return [
    "Time,Check bunk A,Check bunk B",
    "9:00-9:45,Music,Check pottery",
    "10:00-10:45,Check pottery,Musik",
    "12:00-12:45,Lunch,Lunch",
    "1:00-1:45,Chugim,Chugim",
    "2:00-2:45,Music/Check pottery,",
    "",
    "Blue = Check canoe"
  ].join("\n");
}

/** The level-5 questions the check's file asks (INGEST-2.18, 2.19), by id. */
const WEIRD_QUESTIONS = ["list|Music/Check pottery", "colour|Check canoe"];

/** The ids of the import's questions still open (marked with the needs-a-look corner). */
async function openQuestionIds() {
  return page.evaluate(() => {
    const host = [...document.querySelectorAll("*")]
      .map((el) => el.shadowRoot)
      .filter(Boolean);
    const find = (roots) => {
      for (const root of roots) {
        const screen = root.querySelector(window.__own("c-import-screen"));
        if (screen) return screen;
        const deeper = [...root.querySelectorAll("*")]
          .map((el) => el.shadowRoot)
          .filter(Boolean);
        const found = deeper.length ? find(deeper) : null;
        if (found) return found;
      }
      return null;
    };
    const screen = find(host);
    if (!screen || !screen.shadowRoot) return [];
    return [
      ...screen.shadowRoot.querySelectorAll('[data-id="questions"] [data-card]')
    ]
      .filter((row) => row.querySelector(".corner"))
      .map((row) => row.dataset.card);
  });
}

/** Whether the element with focus sits in the question row with this id. */
async function focusInCard(id) {
  return page.evaluate((card) => {
    let el = document.activeElement;
    const chain = [];
    while (el) {
      chain.push(el);
      el = el.shadowRoot ? el.shadowRoot.activeElement : null;
    }
    return chain.some((node) => {
      for (let up = node; up; up = up.parentNode || up.host) {
        if (up.dataset && up.dataset.card === card) return true;
        if (up.nodeType === 11 && !up.host) break;
      }
      return false;
    });
  }, id);
}

/**
 * Answers every open question of Import last year by keyboard: Tab to the first open row's first
 * answer and press it, or open its dropdown and choose its first choice; again until none is
 * open. Throws if a question cannot be reached.
 */
async function answerEveryQuestion(S) {
  for (let round = 0; round < 40; round++) {
    const open = await openQuestionIds();
    if (open.length === 0) {
      results.pass(
        S,
        "Every question answered by keyboard",
        `${round} answered.`
      );
      return;
    }
    const id = open[0];
    // Forward first, then back: the row may sit above the cursor.
    let reached = false;
    for (let i = 0; i < 300 && !reached; i++) {
      await press(i < 120 ? "Tab" : "Shift+Tab", 20);
      reached = await focusInCard(id);
    }
    if (!reached) throw new Error(`Question ${id} was not reached with Tab.`);
    if ((await focusedAttr("data-key")) !== null) {
      await press("Enter", 600);
    } else {
      // A dropdown (a unit): open it, the first choice, choose it.
      await press("Enter", 400);
      await press("ArrowDown", 200);
      await press("Enter", 800);
    }
  }
  throw new Error("Questions were still open after 40 answers.");
}

/** An attribute of the element with focus, through shadow roots; null when there is none. */
async function focusedAttr(attr) {
  return page.evaluate((name) => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el ? el.getAttribute(name) : null;
  }, attr);
}

/**
 * Import last year from Roots, by keyboard: the drop well, files chosen, the one page (its first
 * question takes the cursor; a choice keeps it, pressed; a Comes in count opens into its names),
 * then Start again back to the drop well and Roots again. Nothing is added: Add is never pressed.
 * With --shots it saves the drop well and the one page, for docs/design/screens/.
 */
async function importLastYear() {
  const S = "Import last year";
  const link =
    (await tabTo(named(/^(Re-import|Import) Last Year$/, { tag: "button" }), {
      max: 80
    })) ||
    (await tabTo(named(/^(Re-import|Import) Last Year$/, { tag: "button" }), {
      max: 80,
      back: true
    }));
  if (!link)
    throw new Error("Import last year was not reached from Roots with Tab.");
  await press("Enter", 1500);
  await expectFocus(S, "Opened from Roots: focus on its heading", {
    tag: /^h2$/,
    name: /^Import Last Year$/
  });
  await axe(`${S}: the drop well`);
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    await page.mouse.move(2, 2);
    await page.screenshot({ path: join(shotsDir, "import-pick.png") });
  }
  await page
    .locator(APP)
    .locator(drawn('c-import-screen input[data-id="files"]'))
    .setInputFiles([
      {
        name: "check-last-year-monday.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(lastYearSheet(), "utf8")
      },
      {
        name: "check-last-year-tuesday.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(lastYearSheet(), "utf8")
      }
    ]);
  await pause(2000);
  const first = await expectFocus(
    S,
    "Files read: focus on the first question's first choice",
    { tag: "button" }
  );
  if (!first || !/^Same\b/.test(first.name || "")) {
    // The similar names come first: "Same: call it …" is their first choice.
    results.fail(
      S,
      "The first question is the similar names",
      `Focus on ${formatFocus(first)}.`
    );
  }
  await axe(`${S}: the one page`);
  const asked = await openQuestionIds();
  const missing = WEIRD_QUESTIONS.filter((id) => !asked.includes(id));
  if (missing.length === 0)
    results.pass(
      S,
      "Two activities in a cell and a colour key are asked",
      WEIRD_QUESTIONS.join("; ")
    );
  else
    results.fail(
      S,
      "Two activities in a cell and a colour key are asked",
      `Not asked: ${missing.join("; ")}; open: ${asked.join("; ")}.`
    );
  if (args.includes("--shots")) {
    await page.mouse.move(2, 2);
    await page.screenshot({ path: join(shotsDir, "import-review.png") });
  }
  await press("Enter", 800);
  if ((await focusedAttr("aria-pressed")) === "true")
    results.pass(
      S,
      "A choice pressed keeps the cursor, pressed",
      "aria-pressed true."
    );
  else {
    await shot(S, "choice pressed");
    results.fail(
      S,
      "A choice pressed keeps the cursor, pressed",
      `Focus on ${formatFocus(await focus())}.`
    );
  }
  // Every other open question is answered too, by keyboard, in whatever order the page shows
  // them: since INGEST-5.5 an open question is kept for later and what it decides comes in only
  // once answered, so with any open Comes in would count nothing (docs/import/review.md).
  await answerEveryQuestion(S);
  // The first counts are "Shoresh read these as" (docs/import/review.md INGEST-5.1), then
  // Comes in: each opens by keyboard, the read-as ones into their lines with one-click changes.
  let tile = await tabTo(named(/^\d+ /, { tag: "button" }), { max: 60 });
  if (tile && (await focusedAttr("data-read-as"))) {
    await press("Enter", 500);
    const lines = await shown(
      'c-import-screen [data-id="read-as-lines"] [data-line]'
    ).count();
    if ((await focusedAttr("aria-expanded")) === "true" && lines > 0)
      results.pass(
        S,
        "A Read as count opens into its lines, the cursor kept",
        `${lines} lines.`
      );
    else {
      await shot(S, "read as opened");
      results.fail(
        S,
        "A Read as count opens into its lines, the cursor kept",
        `Focus on ${formatFocus(await focus())}; ${lines} lines.`
      );
    }
    await press("Enter", 300);
    for (let i = 0; tile && i < 12 && !(await focusedAttr("data-tile")); i++) {
      tile = await tabTo(named(/^\d+ /, { tag: "button" }), { max: 60 });
    }
  }
  if (!tile || !(await focusedAttr("data-tile")))
    throw new Error("No Comes in count was reached with Tab.");
  await press("Enter", 500);
  if ((await focusedAttr("aria-expanded")) === "true")
    results.pass(
      S,
      "A count opens into its names, the cursor kept",
      "aria-expanded true."
    );
  else {
    await shot(S, "count opened");
    results.fail(
      S,
      "A count opens into its names, the cursor kept",
      `Focus on ${formatFocus(await focus())}.`
    );
  }
  const names = await shown('c-import-screen [data-id="names"] li').count();
  if (names > 0)
    results.pass(S, "The count's names are listed", `${names} names.`);
  else results.fail(S, "The count's names are listed", "No names shown.");
  await axe(`${S}: a count opened`);
  // Electives read from the file (slice E9): Not electives, by keyboard, keeps the cursor. It
  // comes after every question's answers. The focus helper names a button by its title before
  // its text, and this one's title is its description, so either is matched.
  const notElectives = /^(Not electives|Set up as what its cells show)\b/;
  if (!(await tabTo(named(notElectives, { tag: "button" }), { max: 160 })))
    throw new Error("Not electives was not reached with Tab.");
  await press("Enter", 800);
  if ((await focusedAttr("aria-pressed")) === "true")
    results.pass(
      S,
      "Not electives pressed keeps the cursor, pressed",
      "aria-pressed true."
    );
  else {
    await shot(S, "not electives pressed");
    results.fail(
      S,
      "Not electives pressed keeps the cursor, pressed",
      `Focus on ${formatFocus(await focus())}.`
    );
  }
  await axe(`${S}: electives read from the file`);
  if (
    !(await tabTo(named(/^Start Again$/, { tag: "button" }), {
      max: 80,
      back: true
    }))
  )
    throw new Error("Start again was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(
    S,
    "Start again: focus on its heading, the drop well back",
    {
      tag: /^h2$/,
      name: /^Import Last Year$/
    }
  );
  if (
    !(await tabTo(named(/^Back to Roots$/, { tag: "button" }), {
      max: 10,
      back: true
    }))
  )
    throw new Error("Back to Roots was not reached with Tab.");
  await press("Enter", 1500);
  await expectFocus(S, "Back to Roots: focus on Roots' heading", {
    tag: /^h[1-3]$/,
    name: /^Roots$/
  });
}

async function campSetup() {
  const S = "Camp setup";
  await step(S, "Menu reachable by Tab from the top of the page", async () => {
    const f = await tabTo(isMenuLink(/^Roots/));
    if (f)
      results.pass(
        S,
        "Menu reachable by Tab from the top of the page",
        "Reached Roots."
      );
    else throw new Error("The menu was not reached with Tab.");
  });
  await step(S, "Roots", async () => {
    await press("Enter", 1500);
    await expectFocus("Roots", "Open from the menu: focus on the heading", {
      tag: /^h[1-3]$/,
      name: /^Roots$/
    });
    await axe("Roots");
  });
  await step(S, "Roots: the living dot field", dotField);
  await step(S, "Roots: the table by keyboard and mouse", rootsTable);
  await step(
    S,
    "Roots: faces, the journey's first frames, a short window",
    rootsPolish
  );
  await step(S, "Roots: the hand, what needs a look", rootsHand);
  await step(S, "Import last year: the one page, by keyboard", importLastYear);
  await step(S, "Season details: a blank name says why, readably", seasonError);
  await step(S, "Weeks", async () => {
    await openFromMenu("Weeks", /^Weeks\b/);
    await axe("Weeks");
  });
  await step(S, "Groups: a row's week ticks and details by keyboard", setupRow);
  await step(S, "Groups: a bunk moved to another unit", bunkMoves);
  await step(S, "Groups: Import a list laid into the table", listIntoTable);
  await step(S, "Groups: cells pasted into Import a list", pasteIntoTable);
  await step(
    S,
    "Programs: Import a list laid into the table",
    programsListIntoTable
  );
  await step(S, "Setup screens: screenshots", setupShots);
  await step(S, "Programs: a row added and deleted by keyboard", programRow);
  await step(
    S,
    "Camp words: a word typed, its plural guessed, saved and said",
    campWord
  );
  await step(
    S,
    "Camp words: electives renamed, and the menu says so",
    electiveCampWord
  );
  await step(
    S,
    "Settings: what Shoresh has learned, one running list",
    settingsList
  );
  await step("Settings", "About and Legal", aboutLegal);
  await step(
    S,
    "Locations: Same location? merges a place typed twice",
    async () => {
      await openFromMenu("Locations", /^Locations\b/);
      const L = "Locations";
      const table = drawn('c-editable-table[data-id="locations"]');
      const names = () =>
        shown(`${table} lightning-input[data-field="Name"] input`).evaluateAll(
          (inputs) => inputs.map((i) => i.value).filter(Boolean)
        );
      const before = await names();
      // The seed's Pool, with Swim there; the step adds "pool" and merges it back, so the camp
      // ends as it began.
      if (!before.includes("Pool") || before.includes("pool")) {
        throw new Error(
          `The camp's places are not as expected: ${before.join(", ")}.`
        );
      }
      // Each type is its own section with its own blank row: the first one.
      await shown(`${table} [data-row-key="add"][data-field="Name"] input`)
        .first()
        .focus();
      await type("pool");
      await press("Enter", 3000);
      if (!(await names()).includes("pool"))
        throw new Error("pool was not added.");
      const button = named(/^Same location\? pool$/i, { tag: "button" });
      if (!(await tabTo(button, { back: true, max: 60 }))) {
        throw new Error("pool's Same location? not reached with Tab.");
      }
      await press("Enter", 800);
      await expectFocus(L, "Same location? opens: focus inside the question", {
        inDialog: true
      });
      await axe("Same location?");
      if (!(await tabTo(named(/^Merge$/, { tag: "button" }), { max: 8 }))) {
        throw new Error("Merge not reached with Tab.");
      }
      await press("Enter", 4000);
      const after = await names();
      if (
        after.includes("pool") ||
        after.filter((n) => n === "Pool").length !== 1 ||
        (await exists("c-same-location"))
      ) {
        await shot(L, "Merge");
        results.fail(
          L,
          "Merge: one Pool is left",
          `Places now: ${after.join(", ")}.`
        );
      } else {
        results.pass(
          L,
          "Merge: one Pool is left",
          `Places now: ${after.join(", ")}.`
        );
      }
      await expectFocus(L, "After merging: focus on the kept place's row", {
        tag: "input"
      });
    }
  );
  await step(
    S,
    "Locations: a place whose type changes takes the cursor to its new section",
    placeChangesType
  );
  /** The camp row's small menu (step 3b): Enter opens it on New season; the arrows move. */
  const seasonAction = async (re) => {
    const menu =
      (await tabTo(named(/^Season Actions$/, { tag: "button" }), {
        back: true,
        max: 60
      })) ||
      (await tabTo(named(/^Season Actions$/, { tag: "button" }), {
        max: 280
      }));
    if (!menu) throw new Error("Season actions not reached with Tab.");
    await press("Enter", 500);
    for (let i = 0; i < 3; i++) {
      const f = await focus();
      if (f && re.test(f.name)) {
        await press("Enter", 800);
        return;
      }
      await press("ArrowDown", 200);
    }
    throw new Error(`${re} not reached in Season actions with the arrows.`);
  };
  await step(
    S,
    "New season: from Season actions, heading, then Cancel back to the menu",
    async () => {
      await seasonAction(/^New Season$/);
      await expectFocus("New season", "Opening it: focus on its heading", {
        tag: /^h[1-3]$/,
        name: /new season/i
      });
      await axe("New season");
      if (!(await tabTo(named(/^Cancel$/), { max: 15 })))
        throw new Error("Cancel not reached.");
      await press("Enter", 800);
      await expectFocus("New season", "Cancel: focus back on Season actions", {
        tag: "button",
        name: /^Season Actions$/
      });
    }
  );
  await step(
    S,
    "Copy this season: from Season actions, heading, then Cancel back to the menu",
    async () => {
      await seasonAction(/^Copy This Season$/);
      await expectFocus(
        "Copy this season",
        "Opening it: focus on its heading",
        {
          tag: /^h[1-3]$/,
          name: /copy season/i
        }
      );
      await axe("Copy this season");
      // Last season's weeks over the new ones (copy-season-a): as many above as below.
      const cells = (row) =>
        shown(`c-copy-season [data-id="${row}-weeks"] td`).count();
      const [old, now] = [await cells("old"), await cells("new")];
      if (old > 0 && old === now) {
        results.pass(
          "Copy this season",
          "The weeks drawn twice",
          `${old} weeks, last season's above the new ones.`
        );
      } else {
        results.fail(
          "Copy this season",
          "The weeks drawn twice",
          `${old} weeks above, ${now} below.`
        );
      }
      if (!(await tabTo(named(/^Cancel$/), { max: 15 })))
        throw new Error("Cancel not reached.");
      await press("Enter", 800);
      await expectFocus(
        "Copy this season",
        "Cancel: focus back on Season actions",
        {
          tag: "button",
          name: /^Season Actions$/
        }
      );
    }
  );
  await step(S, "Season pencil: open and close keep focus on it", async () => {
    // The pencil sits just before Season actions in the menu's camp row (where the step before
    // left focus), so Shift+Tab reaches it at once.
    const b =
      (await tabTo(named(/^Edit /, { tag: "button" }), {
        back: true,
        max: 6
      })) || (await tabTo(named(/^Edit /, { tag: "button" }), { max: 280 }));
    if (!b) throw new Error("The season's pencil not reached with Tab.");
    await press("Enter", 800);
    await expectFocus(
      "Season details",
      "Opening it: focus stays on the pencil",
      {
        tag: "button",
        name: /^Edit /
      }
    );
    await axe("Season details");
    // Into the box (after the camp row's controls), back to the pencil.
    if (!(await tabTo((f) => f.tag === "input", { max: 6 }))) {
      throw new Error("The season's name box not reached with Tab.");
    }
    if (
      !(await tabTo(named(/^Edit /, { tag: "button" }), { back: true, max: 6 }))
    ) {
      throw new Error("Shift+Tab from the box did not reach the pencil.");
    }
    await press("Enter", 800);
    await expectFocus(
      "Season details",
      "Closing it: focus stays on the pencil",
      {
        tag: "button",
        name: /^Edit /
      }
    );
    if (await exists('lightning-input[data-field="start"]')) {
      throw new Error("The season's box did not close.");
    }
  });
  await step(
    S,
    "Activities: how often and the details beside the table",
    activityPanel
  );
  await step(
    S,
    "Activities: a priority changed in the details moves the row to its section",
    activityChangesPriority
  );
  await step(
    S,
    "Activities: a guessed how often is marked, and Looks right clears it",
    guessedMark
  );
  await step(S, "Fixed activities", async () => {
    await openFromMenu("Fixed activities", /^Fixed Activities/);
    await axe("Fixed activities");
  });
  await step(
    S,
    "Recurring activities: a row's day ticks by keyboard",
    recurringRow
  );
  await step(
    S,
    "Special events: a special day added, its details and schedule, put on a day, taken off, then deleted",
    specialEvents
  );
}

/**
 * Special events (ADR 0014 choices 11 and 12): axe on the screen; a special day typed into the
 * Special days section's blank row and added with Enter, what it left out of the regular day
 * read out (role status); its chevron opens its details beside the list with focus on their heading, axe on
 * them open, Close putting focus back on the chevron; then the row's delete and the question's
 * button delete it again (only the special day this step added).
 */
async function specialEvents() {
  const E = "Special events";
  const DAY = "Check day";
  await openFromMenu(E, /^Special Events/);
  await axe(E);
  const days = drawn('c-editable-table[data-id="special-days"]');
  const names = () =>
    shown(`${days} lightning-input[data-field="Name"] input`).evaluateAll(
      (inputs) => inputs.map((i) => i.value).filter(Boolean)
    );
  if ((await names()).includes(DAY)) {
    throw new Error(
      `"${DAY}" is already a special day: a run before this one stopped part way.`
    );
  }
  await shown(`${days} [data-row-key="add"][data-field="Name"] input`).focus();
  await type(DAY);
  // What it left out of the regular day is said, never quietly dropped ("Not copied, since they
  // don't run every day: …"), or that it has no time blocks; what it started from shows on its
  // schedule, so it is no longer said (word walk W4, commit ab2e9b0b: never '"Field Day" starts
  // from …'; lists/seeded.js). The check's camp has Library time and Morning meeting on some days
  // only, so something is always left out.
  await expectLive(
    E,
    "A special day added: what it left out is said",
    new RegExp(`^("${DAY}" has no |Not copied, since )`),
    () => press("Enter", 4000)
  );
  // Those words don't name the day, so its row's own "Check day added" is read too.
  const saidAdded = (await liveTexts()).some((t) => t === `${DAY} added`);
  if (saidAdded)
    results.pass(E, "A special day added: it is said", `Said: "${DAY} added".`);
  else
    results.fail(
      E,
      "A special day added: it is said",
      `No live region says "${DAY} added".`
    );
  if (!(await names()).includes(DAY))
    throw new Error(`"${DAY}" was not added.`);
  const inputs = shown(`${days} lightning-input[data-field="Name"] input`);
  const at = (
    await inputs.evaluateAll((els) => els.map((e) => e.value))
  ).indexOf(DAY);
  await inputs.nth(at).focus();
  const chevron = await tabTo(
    named(new RegExp(`^${DAY} Details$`), { tag: "button" }),
    { max: 20 }
  );
  if (!chevron) throw new Error(`${DAY}'s details chevron not reached.`);
  await press("Enter", 1200);
  await expectFocus(E, "Opening an item's details: focus on their heading", {
    tag: /^h[1-3]$/,
    name: new RegExp(`^${DAY} Details$`)
  });
  await axe("Special events, an item's details open");
  await specialSchedule(E, DAY);
  await putOnADay(E, DAY);
  await takeOffADay(E, DAY);
  if (
    !(await tabTo(
      named(new RegExp(`^Close ${DAY} Details$`), { tag: "button" }),
      {
        max: 8,
        back: true
      }
    ))
  )
    throw new Error("The details' Close was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(E, "Closing the details: focus back on the row's chevron", {
    tag: "button",
    name: new RegExp(`^${DAY} Details$`)
  });
  // On a day, it can't be deleted (ADR 0014 choice 8): takeOffADay took it off.
  await inputs.nth(at).focus();
  if (!(await tabTo(named(new RegExp(`^Delete ${DAY}$`)), { max: 20 })))
    throw new Error(`"${DAY}"'s delete not reached with Tab.`);
  await press("Enter", 300);
  await toDeleteQuestionsYes();
  await press("Enter", 3000);
  if ((await names()).includes(DAY))
    throw new Error(`"${DAY}" was not deleted: delete it by hand.`);
}

/**
 * The schedule inside a special day (ADR 0014 choices 14 and 15), from its details: View schedule
 * opens it with focus on its name, axe looks at it, a name typed into a cell is saved and said,
 * and "Special events" goes back with focus on View schedule. The cell typed in is the special
 * day's own, which the step deletes after.
 */
async function specialSchedule(E, DAY) {
  // "View schedule": opening is View, "Open" is the empty cell's word (Greg's pick 2026-11-12,
  // commit 55cce447; specialDetails.html).
  if (!(await tabTo(named(/^View Schedule$/, { tag: "button" }), { max: 12 })))
    throw new Error("View schedule was not reached with Tab.");
  await press("Enter", 3000);
  await expectFocus(E, "View schedule: focus on the schedule's name", {
    tag: /^h[1-3]$/,
    name: new RegExp(`^${DAY}$`)
  });
  await axe("Special events, a special day's schedule");
  const cell = await tabTo(grid, { max: 40 });
  if (!cell)
    throw new Error("No cell of the special day's grid reached with Tab.");
  await press("Enter", 500);
  await expectFocus(
    E,
    "Enter on a special day's cell: focus in the typing box",
    {
      dataId: "slot-input"
    }
  );
  await type("Swim");
  await pause(400);
  await expectLive(
    E,
    "A name typed into a special day's cell: its save is said",
    /Swim/,
    () => press("Enter")
  );
  if (
    !(await tabTo(named(/^Special Events$/, { tag: "button" }), {
      max: 40,
      back: true
    }))
  )
    throw new Error("The schedule's way back was not reached with Tab.");
  await press("Enter", 2000);
  await expectFocus(E, "Back to Special events: focus on View schedule", {
    tag: "button",
    name: /^View Schedule$/
  });
}

/**
 * Put on a day (ADR 0014 slice 4), in the special day's details: from View schedule, Shift+Tab
 * reaches "Put on a day"; Enter opens the week and day with focus on the week (axe looks at it);
 * Tab reaches "Put on" and Enter puts it on the first week's first day, what was done said (role
 * status) and focus back on "Put on a day".
 */
async function putOnADay(E, DAY) {
  if (
    !(await tabTo(named(/^Put on a Day$/, { tag: "button" }), {
      max: 12,
      back: true
    }))
  )
    throw new Error("Put on a day was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(E, "Put on a day: focus on the week", {
    dataId: "place-week"
  });
  await axe("Special events, putting a special day on a day");
  if (!(await tabTo(named(/^Put On$/, { tag: "button" }), { max: 4 })))
    throw new Error("Put on was not reached with Tab.");
  await expectLive(
    E,
    "Put on a day: what was done is said",
    // The day by its week's name, then the weekday: "Week 2 · Tuesday" (word walk W1, commit
    // a91a0939; SpecialDates.onDay), once 'Tuesday of "Week 2"'.
    new RegExp(`^"${DAY}" is on .+ · (\\w+day|Day \\d+)\\.$`),
    () => press("Enter", 3000)
  );
  await expectFocus(E, "Put on: focus back on Put on a day", {
    tag: "button",
    name: /^Put on a Day$/
  });
}

/**
 * Take off (ADR 0014 slice 6), in the special day's details: from "Put on a day", Shift+Tab
 * reaches the Take off of the day it was just put on (under Placed on); Enter takes it off, what
 * comes back is said (role status) and focus goes to Put back, the way to undo it (axe looks).
 */
async function takeOffADay(E, DAY) {
  if (
    !(await tabTo(
      named(new RegExp(`^Take ${DAY} Off .+ · \\w+day$`), { tag: "button" }),
      { max: 6, back: true }
    ))
  )
    throw new Error("Take off was not reached with Tab.");
  await expectLive(
    E,
    "Take off: what comes back is said",
    new RegExp(`has its regular schedule again\\. "${DAY}" stays saved\\.$`),
    () => press("Enter", 3000)
  );
  await expectFocus(E, "Take off: focus on Put back", {
    tag: "button",
    name: new RegExp(`^Put Back ${DAY} on \\w+day$`)
  });
  await axe("Special events, a special day just taken off a day");
}

/** The first saved row's name box in the screen's tables, reached with Tab. */
/**
 * Programs on the shared setup table (wiki decision 56, programs.png): a program typed into the
 * blank row and Enter adds it, said; it has no time blocks, so its count carries the
 * needs-a-look corner; then its trash can deletes it after the question, said. Only the row this
 * step added is deleted, never the camp's own programs.
 */
async function programRow() {
  const P = "Programs";
  const NAME = "Check program";
  await openFromMenu(P, /^Programs\b/);
  await axe(P);
  const table = drawn('c-editable-table[data-id="programs"]');
  const inputs = () =>
    shown(`${table} lightning-input[data-field="Name"] input`);
  const names = () =>
    inputs().evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
  if ((await names()).includes(NAME)) {
    throw new Error(
      `"${NAME}" is already a program: a run before this one stopped part way.`
    );
  }
  await shown(`${table} [data-row-key="add"][data-field="Name"] input`).focus();
  await type(NAME);
  await expectLive(
    P,
    "A program added from the blank row: it is said",
    new RegExp(`^${NAME} added`),
    () => press("Enter", 4000)
  );
  if (!(await names()).includes(NAME))
    throw new Error(`"${NAME}" was not added.`);
  const marks = await shown(`${table} [data-id="problem"]`).count();
  if (marks > 0) {
    results.pass(
      P,
      "No time blocks: the needs-a-look corner",
      `${marks} shown.`
    );
  } else {
    results.fail(P, "No time blocks: the needs-a-look corner", "None shown.");
  }
  await axe("Programs, a program without time blocks");
  const at = (
    await inputs().evaluateAll((els) => els.map((e) => e.value))
  ).indexOf(NAME);
  await inputs().nth(at).focus();
  if (!(await tabTo(named(new RegExp(`^Delete ${NAME}$`)), { max: 20 })))
    throw new Error(`"${NAME}"'s delete not reached with Tab.`);
  await press("Enter", 300);
  await toDeleteQuestionsYes();
  await expectLive(
    P,
    `Deleting ${NAME}: it is said`,
    new RegExp(`^Deleted ${NAME}`),
    () => press("Enter", 3000)
  );
  await expectFocusKept(P, "After the delete: focus stays in the table");
  if ((await names()).includes(NAME))
    throw new Error(`"${NAME}" was not deleted: delete it by hand.`);
}

/**
 * Settings (repo ADR 0023): opened from the menu's foot by keyboard, it shows What Shoresh has
 * learned straight away as one running list: no groups, every line saying how it came to be
 * (what Shoresh already knew comes last), then axe.
 */
async function settingsList() {
  const S = "Settings";
  await openFromMenu(S, /^Settings/, /^Settings$/);
  await axe(S);
  const list = drawn("c-learned");
  const title = await shown(`${list} [data-id="list-title"]`)
    .first()
    .textContent()
    .catch(() => "");
  const lines = shown(`${list} li[data-line], ${list} li[data-rule]`);
  const count = await lines.count();
  const hows = await shown(`${list} li [data-id="how"]`).allTextContents();
  // One list: a single ul of lines, no headed groups inside it.
  const lists = await shown(`${list} ul[data-id="lines"]`).count();
  const groups =
    (await shown(`${list} .list h3, ${list} .list h4`).count()) +
    (lists === 1 ? 0 : 1);
  const lastHow = hows[hows.length - 1] || "";
  // Past 25 lines the rest wait behind "Show 25 more", what Shoresh already knew with them.
  const more = await shown(`${list} [data-id="more"]`).count();
  if (
    title.trim() === "What Shoresh Has Learned" &&
    count > 0 &&
    hows.length === count &&
    hows.every((h) => h.trim()) &&
    groups === 0 &&
    (more > 0 || lastHow.trim() === "Shoresh already knew this")
  ) {
    results.pass(
      S,
      "One running list, each line saying how",
      `${count} lines, no groups; the last: "${lastHow.trim()}".`
    );
  } else {
    await shot(S, "list");
    results.fail(
      S,
      "One running list, each line saying how",
      `Title "${title.trim()}", ${count} lines, ${hows.length} with how, ${groups} groups, last how "${lastHow.trim()}".`
    );
  }
}

/**
 * Settings' About and Legal (after Help, on the Settings screen settingsList leaves open): About's
 * two footnote numbers are links, Enter on Note 1 moves focus to its note at the foot and the
 * note's way back returns it; Legal shows the copyright line, the licence's full text and the
 * code. With --shots it saves both sections for docs/design/screens/.
 */
const ABOUT_NOTES = 2;

async function aboutLegal() {
  const S = "Settings";
  const about = drawn("c-about");
  const refs = await shown(`${about} a.ref`).count();
  const notes = await shown(`${about} li[data-note]`).count();
  // Greg's About (2026-12-13) has two footnotes: the first for the story, the second for its credit line.
  if (refs === ABOUT_NOTES && notes === ABOUT_NOTES) {
    results.pass(
      S,
      `About: ${ABOUT_NOTES} footnotes, each linked`,
      `${ABOUT_NOTES} and ${ABOUT_NOTES}.`
    );
  } else {
    results.fail(
      S,
      `About: ${ABOUT_NOTES} footnotes, each linked`,
      `${refs} links, ${notes} notes.`
    );
  }
  if (!(await tabTo(named(/^Note 1$/, { tag: "a" }), { max: 200 })))
    throw new Error("About's Note 1 was not reached with Tab.");
  await press("Enter", 600);
  if ((await focusedAttr("data-note")) === "1") {
    results.pass(S, "Enter on Note 1: focus on the note", "On note 1.");
  } else {
    await shot(S, "note");
    results.fail(S, "Enter on Note 1: focus on the note", "Not on note 1.");
  }
  if (
    !(await tabTo(named(/^Back to Note 1 in the Text$/, { tag: "a" }), {
      max: 3
    }))
  )
    throw new Error("Note 1's way back was not reached with Tab.");
  await press("Enter", 600);
  await expectFocus(S, "The way back: focus on Note 1 in the text", {
    tag: /^a$/,
    name: /^Note 1$/
  });
  const legal = await shown(`${about} [data-id="legal"]`)
    .first()
    .innerText()
    .catch(() => "");
  const STEP = "Legal: copyright, the licence's full text, the code";
  if (
    legal.includes(
      "Copyright 2026 Gregory Feitel, doing business as Shoresh"
    ) &&
    (await exists(`${about} a[data-id="licence-text"]`)) &&
    (await exists(`${about} a[data-id="code"]`))
  ) {
    results.pass(S, STEP, "All three shown.");
  } else {
    await shot(S, "legal");
    results.fail(S, STEP, "Something is missing.");
  }
  await axe("Settings, About and Legal");
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    for (const [id, name] of [
      ["about", "settings-about.png"],
      ["legal", "settings-legal.png"]
    ]) {
      const section = shown(`${about} [data-id="${id}"]`).first();
      await section.scrollIntoViewIfNeeded();
      await page.mouse.move(2, 2);
      await pause(300);
      await section.screenshot({ path: join(shotsDir, name) });
    }
  }
}

/**
 * Camp words, one box per word (wiki decision 56, camp-words-b): the Group row's word typed,
 * its plural guessed beside it, saved and said when the box is left; then put back as it was.
 */
async function campWord() {
  const W = "Camp words";
  await openFromMenu(W, /^Camp Words/, /^Camp Words$/);
  await axe(W);
  const box = (field) =>
    shown(`c-camp-labels input[data-term="Group"][data-field="${field}"]`);
  const before = await box("singular").inputValue();
  const word = before === "Cabin" ? "Hut" : "Cabin";
  await box("singular").focus();
  await press("ControlOrMeta+a", 50);
  await type(word);
  const guess = await box("plural").getAttribute("placeholder");
  if (guess === `${word}s`) {
    results.pass(
      W,
      "The plural is guessed as the word is typed",
      `"${guess}".`
    );
  } else {
    results.fail(
      W,
      "The plural is guessed as the word is typed",
      `"${guess}", expected "${word}s".`
    );
  }
  await axe("Camp words, a word of the camp's own");
  await expectLive(W, "Leaving a changed word: Saved is said", SAVED, () =>
    press("Tab", 200)
  );
  await box("singular").focus();
  await press("ControlOrMeta+a", 50);
  if (before) await type(before);
  else await press("Backspace");
  await expectLive(W, "Putting the word back: Saved is said again", SAVED, () =>
    press("Tab", 200)
  );
}

/**
 * Electives in the camp's words (wiki decision 66, repo ADR 0018 choice 62): on Camp words (where
 * campWord leaves the page) the Elective row's word typed and saved; the menu then reads its
 * guessed plural for Electives and "<word> seats" for Elective seats. Then put back as it was.
 */
async function electiveCampWord() {
  const W = "Camp words";
  const box = (field) =>
    shown(`c-camp-labels input[data-term="Elective"][data-field="${field}"]`);
  const before = await box("singular").inputValue();
  const word = before === "Chug" ? "Bechira" : "Chug";
  await box("singular").focus();
  await press("ControlOrMeta+a", 50);
  await type(word);
  const guess = await box("plural").getAttribute("placeholder");
  await expectLive(W, "Electives: leaving the word, Saved is said", SAVED, () =>
    press("Tab", 200)
  );
  await pause(2000);
  const menu = page.locator(APP).locator(drawn("c-menu"));
  const label = async (key) =>
    ((await menu.locator(`[data-item="${key}"]`).textContent()) || "")
      .replace(/\s+/g, " ")
      .trim();
  const electives = await label("electives");
  const seats = await label("electiveSeats");
  const STEP = "Electives: the menu uses the camp's word";
  if (electives.startsWith(guess) && seats.startsWith(`${word} Seats`)) {
    results.pass(W, STEP, `"${electives}" and "${seats}".`);
  } else {
    results.fail(
      W,
      STEP,
      `"${electives}" and "${seats}", expected "${guess}" and "${word} Seats".`
    );
  }
  await box("singular").focus();
  await press("ControlOrMeta+a", 50);
  if (before) await type(before);
  else await press("Backspace");
  await expectLive(
    W,
    "Electives: putting the word back, Saved is said again",
    SAVED,
    () => press("Tab", 200)
  );
}

const rowNameBox = (max = 30) =>
  tabTo(
    (f) =>
      f.tag === "input" &&
      f.type !== "checkbox" &&
      f.components.includes("c-editable-table") &&
      !/^Add /.test(f.name),
    { max }
  );

/**
 * Activities in the step 3b layout (docs/design/setup/activities.html): from a row's name box,
 * Tab reaches its "how often" numbers (bars at rest, the numbers in their place while the row is
 * edited); its chevron opens its details beside the table with focus on their heading, axe looks
 * at them open, and Close puts focus back on the chevron.
 */
async function activityPanel() {
  const A = "Activities";
  await openFromMenu(A, /^Activities\b/);
  await axe("Activities");
  if (!(await rowNameBox()))
    throw new Error("No activity's name box was reached with Tab.");
  const often = await tabTo(named(/: at least$/, { tag: "input" }), { max: 6 });
  const STEP =
    "While a row is edited, how often's numbers show and Tab reaches them";
  if (often) results.pass(A, STEP, `Reached "${often.name}".`);
  else {
    await shot(A, "How often");
    results.fail(
      A,
      STEP,
      "No 'at least' box was reached from the row's name box."
    );
  }
  const chevron = await tabTo(named(/ Details$/, { tag: "button" }), {
    max: 40
  });
  if (!chevron) throw new Error("The row's details chevron was not reached.");
  await press("Enter", 1500);
  await expectFocus(A, "Opening a row's details: focus on their heading", {
    tag: /^h[1-3]$/,
    name: / Details$/
  });
  await axe("Activities, a row's details open");
  if (args.includes("--shots")) {
    mkdirSync(shotsDir, { recursive: true });
    await page.mouse.move(2, 2);
    await pause(400);
    await page.screenshot({
      path: join(shotsDir, "setup-activities-details.png")
    });
  }
  if (
    !(await tabTo(named(/^Close .* Details$/, { tag: "button" }), { max: 6 }))
  )
    throw new Error("The details' Close was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(A, "Closing the details: focus back on the row's chevron", {
    tag: "button",
    name: new RegExp(`^${chevron.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)
  });
}

/**
 * Rules Shoresh guessed are marked for a look (decision 45; ADR 0006 §21): the activity seeded
 * as guessed (seedGuess) carries the corner on its how often. By keyboard: Tab reaches the mark,
 * Enter opens its words with the cursor on Looks right, Escape closes them with the cursor back
 * on the mark; Enter again and Looks right clears the mark, said, with the cursor on the row's
 * "at least" box. axe looks at the page with the words open.
 */
async function guessedMark() {
  const A = "Activities";
  await openFromMenu(A, /^Activities\b/);
  const escaped = guessed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Named with the camp's word for the column, "Times per week" (camp words on every screen,
  // 2026-11-12, commit a91a0939; campSetup.js readGuessesByRecord), once "How often".
  const markName = new RegExp(
    `^Times per week for ${escaped}: guessed from your file$`
  );
  const mark = await tabTo(named(markName, { tag: "button" }), { max: 200 });
  if (!mark) throw new Error(`${guessed}'s guessed mark was not reached.`);
  results.pass(A, "A guessed how often: Tab reaches its mark", mark.name);
  await press("Enter", 400);
  await expectFocus(A, "Opening the mark: the cursor on Looks right", {
    tag: "button",
    name: /^Looks Right$/
  });
  await axe("Activities, a guessed mark open");
  await press("Escape", 300);
  await expectFocus(A, "Escape: the cursor back on the mark", {
    tag: "button",
    name: markName
  });
  await press("Enter", 400);
  await expectLive(
    A,
    "Looks right: said",
    new RegExp(`^${escaped}: looks right$`),
    () => press("Enter", 200)
  );
  await expectFocus(A, "Looks right: the cursor on the row's at least box", {
    tag: "input",
    name: /: at least$/
  });
  const left = await shown('c-guess-mark[data-id="guess"]').count();
  if (left === 0)
    results.pass(A, "Looks right: the mark is gone", "None left.");
  else results.fail(A, "Looks right: the mark is gone", `${left} still shown.`);
}

/**
 * Activities grouped by priority (desktop ActivitiesScreen.jsx, decision 45): an activity whose
 * priority is changed in its details moves to the other section, its row still marked open and
 * the cursor kept on Priority; Close puts the cursor on its chevron in the section it is in now.
 * The step changes the first activity to the other priority and back, so the camp ends as it
 * began.
 */
async function activityChangesPriority() {
  const A = "Activities";
  await openFromMenu(A, /^Activities\b/);
  const sections = drawn('c-editable-table[data-id="activities"]');
  // Which section shows the activity (each is its own table), and whether its row is marked
  // open there.
  const sectionOf = (name) =>
    page
      .locator(APP)
      .locator(sections)
      .evaluateAll((tables, n) => {
        for (const t of tables) {
          const box = [
            ...t.shadowRoot.querySelectorAll(
              'lightning-input[data-field="Name"]'
            )
          ].find((i) => i.value === n && i.dataset.rowKey !== "add");
          if (box) {
            const chevron = t.shadowRoot.querySelector(
              `[data-id="details"][data-row-key="${box.dataset.rowKey}"]`
            );
            return {
              priority: t.dataset.priority,
              open: chevron && chevron.getAttribute("aria-expanded") === "true"
            };
          }
        }
        return null;
      }, name);
  const inputs = shown(`${sections} lightning-input[data-field="Name"] input`);
  const name = (await inputs.evaluateAll((els) => els.map((e) => e.value)))[0];
  if (!name) throw new Error("No activity in the camp.");
  const from = (await sectionOf(name)).priority;
  const to = from === "High" ? "Low" : "High";
  await inputs.first().focus();
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const chevron = await tabTo(
    named(new RegExp(`^${escaped} Details$`), { tag: "button" }),
    { max: 40 }
  );
  if (!chevron) throw new Error(`${name}'s details chevron not reached.`);
  await press("Enter", 1500);
  /** Priority, by keyboard: Enter opens it, the arrow picks the other, Enter chooses it. */
  const onPriority = (f) =>
    !!f && f.role === "combobox" && /^Priority/.test(f.name);
  // When it runs (ADR 0031; the details' grid since 2026-11-26, commit 2f2713cc) sits between the
  // details' Close and Priority, one tick per time block and day: Tab budgets count them.
  const whenItRunsTicks = () =>
    shown('c-activity-details input[data-field="whenItRuns"]').count();
  const change = async (want, arrow) => {
    const runsBoxes = await whenItRunsTicks();
    // The cursor stays on Priority after a change, so it may be there already.
    if (
      !onPriority(await focus()) &&
      !(await tabTo(onPriority, { max: 20 + runsBoxes }))
    )
      throw new Error(`${name}'s Priority not reached with Tab.`);
    await press("Enter", 400);
    await press(arrow, 200);
    await press("Enter", 3000);
    const now = await sectionOf(name);
    const STEP = `${name} to ${want}: its row moves to the ${want} section, still marked open`;
    if (now && now.priority === want && now.open) {
      results.pass(A, STEP, `In the ${want} section, its chevron expanded.`);
    } else {
      await shot(A, STEP);
      results.fail(
        A,
        STEP,
        `Section ${now && now.priority}, chevron expanded ${now && now.open}.`
      );
    }
    await expectFocus(A, `${name} to ${want}: the cursor stays on Priority`, {
      role: "combobox",
      name: /^Priority/
    });
  };
  // The choices are High, then Low.
  await change(to, to === "High" ? "ArrowUp" : "ArrowDown");
  await change(from, from === "High" ? "ArrowUp" : "ArrowDown");
  await change(to, to === "High" ? "ArrowUp" : "ArrowDown");
  if (
    !(await tabTo(named(/^Close .* Details$/, { tag: "button" }), {
      max: 20 + (await whenItRunsTicks()),
      back: true
    }))
  )
    throw new Error("The details' Close was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(
    A,
    `Closing the details: focus on ${name}'s chevron in the ${to} section`,
    { tag: "button", name: new RegExp(`^${escaped} Details$`) }
  );
  // Back as it began: the details again, Priority back.
  await press("Enter", 1500);
  await change(from, from === "High" ? "ArrowUp" : "ArrowDown");
  if (
    !(await tabTo(named(/^Close .* Details$/, { tag: "button" }), {
      max: 20 + (await whenItRunsTicks()),
      back: true
    }))
  )
    throw new Error("The details' Close was not reached with Tab.");
  await press("Enter", 800);
}

/**
 * Recurring activities in sections (docs/design/setup/fixed.html): from a row's name box, Tab
 * reaches its day ticks (the days in words at rest, a tick per day while the row is edited).
 * Nothing is changed.
 */
async function recurringRow() {
  const R = "Recurring activities";
  await openFromMenu(R, /^Recurring Activities/);
  await axe("Recurring activities");
  if (!(await rowNameBox())) {
    results.notRun(
      R,
      "A row's day ticks by keyboard",
      "No recurring activity in the camp."
    );
    return;
  }
  const day = await tabTo(
    (f) =>
      f.tag === "input" &&
      f.type === "checkbox" &&
      /^(Monday|Tuesday|Wednesday|Thursday|Friday)$/.test(f.name),
    { max: 8 }
  );
  const STEP = "While a row is edited, its day ticks show and Tab reaches them";
  if (day) results.pass(R, STEP, `Reached "${day.name}".`);
  else {
    await shot(R, "Day ticks");
    results.fail(R, STEP, "No day tick was reached from the row's name box.");
  }
}

/** Build when it needs a look says so in its name ("Build, needs a look: 3 Open"). */
const BUILD = /^Build(, needs a look: .*)?$/;

/** Opens a menu of the bar, and a row's pop-over beside it (c-rail-sub) with Right. */
async function openBeside(menu, row) {
  const word = await openRailMenu(menu);
  if (!word) return null;
  const beside = await arrowTo(row);
  if (beside) await press("ArrowRight", 500);
  return beside && word;
}

/**
 * What the week needs looked at: a row of Build (Greg 2026-12-25) that opens beside it. Axe looks
 * at it open; Escape goes back to its row, and a second closes Build with focus on it. With nothing
 * to look at, the row isn't there.
 */
async function counterMenu(S) {
  const word = await openBeside(BUILD, WHY);
  if (!word) {
    await press("Escape", 300);
    results.notRun(S, "What needs a look", "Nothing to look at this week.");
    return;
  }
  await axe(`${S}: what needs a look, open`);
  await press("Escape", 400);
  await expectFocus(S, "Escape: focus back on its row in Build", { name: WHY });
  await press("Escape", 400);
  await expectFocus(S, "A second Escape: Build closed, focus on it", {
    name: BUILD
  });
}

/** Its row, in words: "6 Open · 3 short · 1 over". */
const WHY = /\d+ (Open|short|over|to look at|notes?)\b/;

/** Manual Build's "Start a blank week", when the week is not started; focus must not be lost. */
async function startBlankWeek(S) {
  if (!(await exists('[data-id="start-week"]'))) {
    results.pass(S, "Start the week (when not started)", "Already started.");
    return;
  }
  if (!(await tabTo(named(/^Start a Blank/))))
    throw new Error("Start not reached with Tab.");
  await expectLive(S, "Start a blank week: it is said", /Started/i, () =>
    press("Enter")
  );
  await expectFocusKept(
    S,
    "Start a blank week: focus not lost when the button goes"
  );
}

async function manualBuild(openManual) {
  const S = "Manual Build";
  await step(S, "Open", openManual);
  await step(S, "Start the week (when not started)", () => startBlankWeek(S));
  // The bar (and its week drop-down) is drawn once the week has a schedule: after Start, not before.
  await step(S, "The week's drop-down", () => weekPicker(S));
  await step(S, "axe", () => axe(S));
  await step(S, "Rail", () => toolbarReach(S));
  await step(S, "The counter: open, Escape", () => counterMenu(S));
  await step(S, "The counter: Accept a line with the keyboard", () =>
    acceptLine(S)
  );
  await step(S, "Place an activity by typing", async () => {
    const cell = await tabTo(grid);
    if (!cell) throw new Error("No grid cell reached with Tab.");
    // Down to the second time block: the first holds the made-up camp's Morning meeting.
    await press("ArrowDown", 200);
    const here = (await focus()).name;
    const activity = /Swim/.test(here) ? "Art" : "Swim";
    await press("Enter", 500);
    await expectFocus(S, "Enter on a cell: focus in the typing box", {
      dataId: "slot-input"
    });
    await type(activity);
    await pause(400);
    await expectLive(
      S,
      `Return places ${activity}: it is said`,
      new RegExp(activity),
      () => press("Enter")
    );
    await expectFocus(S, "After placing: focus back on the cell", {
      inGrid: true
    });
    await press("Enter", 500);
    await press("Escape", 400);
    await expectFocus(S, "Escape in the typing box: focus back on the cell", {
      inGrid: true
    });
  });
  await step(
    S,
    "Ctrl+Z and Ctrl+Shift+Z, with focus anywhere but a box",
    async () => {
      // The step before left focus on the cell it placed an activity in: that placing is the
      // newest step.
      await expectLive(
        S,
        "Ctrl+Z on the grid: Undone is said",
        /^Undone: /,
        () => press("ControlOrMeta+z")
      );
      // Focus on the page itself, as after a click on the background or a drag.
      const cell = await page.evaluateHandle(() => {
        let el = document.activeElement;
        while (el && el.shadowRoot && el.shadowRoot.activeElement) {
          el = el.shadowRoot.activeElement;
        }
        return el;
      });
      await cell.evaluate((el) => el.blur());
      if (await focus()) throw new Error("Focus did not leave the grid.");
      await expectLive(
        S,
        "Ctrl+Shift+Z with nothing focused: Redone is said",
        /^Redone: /,
        () => press("ControlOrMeta+Shift+z")
      );
      // A box keeps its own Ctrl+Z: typing in Filter and undoing it changes no schedule.
      const filter = shown('c-build-palette [data-id="palette-filter"]');
      await filter.focus();
      await watchLive();
      await type("x");
      await press("ControlOrMeta+z", 1500);
      const said = await page.evaluate(() => window.__a11yLive || []);
      if (said.some((t) => /^Undone: /.test(t))) {
        await shot(S, "Ctrl+Z in Filter");
        results.fail(
          S,
          "Ctrl+Z in the Filter box: no schedule Undo",
          `Said: "${said.join('", "')}".`
        );
      } else {
        results.pass(
          S,
          "Ctrl+Z in the Filter box: no schedule Undo",
          "Nothing undone."
        );
      }
      await filter.fill("");
      await cell.evaluate((el) => el.focus());
    }
  );
  await step(S, "Stretch by the handle with the mouse, then its Undo", () =>
    stretchByHandle(S)
  );
  await step(S, "The drawer: hold a tile, its outlines and fits here", () =>
    holdTile(S)
  );
  await step(S, "Same-activity outlines: point at a cell", () =>
    hoverOutlines(S, { arrange: true })
  );
  await step(S, "Clear day, then its Undo", async () => {
    // Clear day is in the rail's Edit menu, after Undo and Redo.
    if (!(await openRailMenu(/^Edit$/))) {
      throw new Error("Edit not reached with Tab.");
    }
    await expectFocus(S, "Edit opens: focus on its first row", {
      role: "menuitem"
    });
    if (!(await arrowTo(/^Clear Day$/))) {
      throw new Error("Clear day not reached with the arrows in Edit.");
    }
    // Clear asks first with its preview when the day has anything on it (WEEK-6.15, Greg
    // 2026-11-26), and keeps the week as "Before Clear <day>" on Clear (WEEK-6.14). With
    // nothing to clear, only that is said.
    let asked = false;
    const said = await expectLive(
      S,
      "Clear day: it is said",
      /Cleared|Nothing to clear/i,
      async () => {
        await press("Enter");
        const question = await waitFocus({ inDialog: true }, 5000);
        if (!question || !question.inDialog) return;
        asked = true;
        const words = await page
          .locator(APP)
          .locator('[role="dialog"], [role="alertdialog"]')
          .filter({ visible: true })
          .first()
          .innerText()
          .catch(() => "");
        if (
          /Clear \w+day\?/.test(words) &&
          / · \w+day: \S/.test(words) &&
          /"Before Clear /.test(words)
        )
          results.pass(
            S,
            "Clear day: asked first, naming what it takes off and the version it keeps",
            words.replace(/\s+/g, " ").trim().slice(0, 160)
          );
        else {
          await shot(S, "Clear day's question");
          results.fail(
            S,
            "Clear day: asked first, naming what it takes off and the version it keeps",
            `The question said: "${words.replace(/\s+/g, " ").trim()}".`
          );
        }
        if (!(await tabTo(named(/^Clear$/, { inDialog: true }), { max: 6 })))
          throw new Error("The question's Clear not reached with Tab.");
        await press("Enter");
      }
    );
    // A day with something on it is never cleared without the question (WEEK-6.15).
    // ("Cleared Monday", toolLabel; never "Nothing cleared on …", which rightly asks nothing.)
    if (said && /^Cleared /.test(said) && !asked)
      results.fail(
        S,
        "Clear day: asked first, naming what it takes off and the version it keeps",
        `"${said}" was said with no question first.`
      );
    const f = await expectFocus(S, "Clear day: focus on the line's Undo", {
      dataId: "tool-undo"
    });
    if (f && f.dataId === "tool-undo") {
      await expectLive(S, "Its Undo: it is said", /^Undone/, () =>
        press("Enter")
      );
      await expectFocusKept(S, "Its Undo: focus not lost");
    }
  });
  await step(S, "Copy day to…, then focus", async () => {
    if (!(await openRailMenu(/^Edit$/)))
      throw new Error("Edit not reached with Tab.");
    if (!(await arrowTo(/^Copy Day To/)))
      throw new Error("Copy day to… not reached with the arrows in Edit.");
    // Enter opens its days under it; Down goes to the first.
    await press("Enter", 400);
    await press("ArrowDown", 200);
    await expectFocus(S, "Copy day to… opens: Down reaches its first day", {
      role: "menuitem",
      name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/
    });
    await press("Escape", 400);
    await expectFocus(S, "Escape: focus back on Edit", { name: /^Edit$/ });
    await press("Enter", 500);
    if (!(await arrowTo(/^Copy Day To/)))
      throw new Error("Copy day to… not reached again.");
    await press("Enter", 400);
    await press("ArrowDown", 200);
    await expectLive(S, "Choosing a day: it is said", /Copied|Nothing/i, () =>
      press("Enter")
    );
    const f = await expectFocus(S, "After copying: focus on the line's Undo", {
      dataId: "tool-undo"
    });
    if (f && f.dataId === "tool-undo") await press("Enter", 1500);
  });
  await step(S, "Copy and paste cells with the keys, then its Undo", () =>
    copyPasteCells(S)
  );
}

/** The drawer's activity names, in its order (with its elective sets first, withSets). */
async function drawerNames(withSets = false) {
  return shown("c-build-palette")
    .first()
    .evaluate(
      (d, sets) =>
        [
          ...(d.shadowRoot || d).querySelectorAll(
            "[data-id='drawer-tiles'] .tile-name"
          )
        ]
          // Activities only: an elective set's tile (first in the drawer when the camp has one)
          // places the set, whose cell reads "<set> (2)", not its name.
          .filter((n) => sets || !n.closest("[data-kind='elective']"))
          .map((n) => n.textContent.trim())
          .filter(Boolean),
      withSets
    );
}

/**
 * Copy and paste (Greg decision 45, ADR 0008 part 9), keyboard only. Bunks 1 and 2 must hold an
 * activity each in the second time block (one is typed in first when Open), and a later block
 * must be Open for both. Shift+Right chooses the two cells (said, and both marked chosen),
 * Ctrl/Cmd+C copies them, Down lets the choice go and moves to that Open block, Ctrl/Cmd+V
 * pastes there with focus kept on the grid, and the two cells must then hold the copied
 * activities. Ctrl/Cmd+Z takes the paste back in one step: both cells Open again. "Nothing to
 * paste" is never a pass. Whatever was typed in to arrange it is undone after.
 */
async function copyPasteCells(S) {
  const name = "Copy and paste: the pasted cells hold the copied activities";
  const at = (cells, key) => cells.find((c) => c.key === key);
  let cells = await gridCells();
  const from = ["0-1", "1-1"];
  const names = await drawerNames();
  // As found, to put back: the activity in each, or null for Open.
  const found = from.map((k) => {
    const c = at(cells, k);
    return c && isPlaced(c) ? c.name : null;
  });
  let placed = 0;
  let to = null;
  try {
    for (const key of from) {
      const c = at(cells, key);
      if (c && isPlaced(c)) continue;
      if (!c || !isFreeOpen(c) || !names.length) {
        results.notRun(
          S,
          name,
          `${key} holds neither an activity nor an Open cell to type one into.`
        );
        return;
      }
      // Counted first: a typing that fails halfway may still have saved.
      placed += 1;
      await placeAt(key, names[(placed - 1) % names.length]);
      cells = await gridCells();
    }
    const copied = from.map((k) => at(cells, k).name);
    const rows = [...new Set(cells.map((c) => Number(c.key.split("-")[1])))]
      .filter((r) => r > 1)
      .sort((x, y) => x - y);
    const row = rows.find((r) =>
      ["0", "1"].every((g) => {
        const c = at(cells, `${g}-${r}`);
        return c && isFreeOpen(c);
      })
    );
    if (row === undefined) {
      results.notRun(
        S,
        name,
        "No later time block is Open for both Bunk 1 and Bunk 2 to paste onto."
      );
      return;
    }
    to = ["0", "1"].map((g) => `${g}-${row}`);
    await focusCell(from[0]);
    await expectLive(
      S,
      "Shift+Right: two cells chosen, said",
      /^2 selected$/,
      () => press("Shift+ArrowRight", 300)
    );
    const chosen = (await gridCells()).filter((c) =>
      /\bcell_chosen\b/.test(c.classes)
    );
    if (chosen.length === 2) {
      results.pass(S, "Shift+Right: two cells marked chosen", "2 marked.");
    } else {
      await shot(S, "Two cells chosen");
      results.fail(
        S,
        "Shift+Right: two cells marked chosen",
        `${chosen.length} marked.`
      );
    }
    await expectLive(S, "Ctrl+C: Copied is said", /^Copied /, () =>
      press("ControlOrMeta+c")
    );
    // Down lets the choice go and moves on; the paste lands at the cell with focus, Bunk 1's.
    for (let r = 1; r < row; r++) await press("ArrowDown", 200);
    if ((await focusedCellKey()) !== to[0]) await focusCell(to[0]);
    const said = await expectLive(
      S,
      "Ctrl+V on an Open block: it is said",
      /^(Pasted |Nothing pasted|Nothing to paste)/,
      () => press("ControlOrMeta+v")
    );
    await expectFocus(S, "After pasting: focus stays on the grid", {
      inGrid: true
    });
    if (!said || !/^Pasted /.test(said)) {
      results.notRun(
        S,
        name,
        `Nothing was pasted (${said ? `"${said}"` : "nothing said"}), so the paste and its Undo were not checked.`
      );
      return;
    }
    await pause(500);
    cells = await gridCells();
    const now = to.map((k) => (at(cells, k) || {}).name);
    if (now.every((n, i) => n === copied[i])) {
      results.pass(S, name, `${to.join(", ")} now hold ${copied.join(", ")}.`);
    } else {
      await shot(S, "Pasted cells");
      results.fail(
        S,
        name,
        `Copied ${copied.join(", ")}; ${to.join(", ")} hold ${now.join(", ")}.`
      );
    }
    await expectLive(
      S,
      "Ctrl+Z: the paste is undone in one step",
      /^Undone: Pasted /,
      () => press("ControlOrMeta+z")
    );
    await pause(500);
    cells = await gridCells();
    const back = to.map((k) => at(cells, k));
    if (back.every((c) => c && isFreeOpen(c))) {
      results.pass(
        S,
        "One Undo: both pasted cells are Open again",
        `${to.join(", ")} Open.`
      );
    } else {
      await shot(S, "After undoing the paste");
      results.fail(
        S,
        "One Undo: both pasted cells are Open again",
        `${to.map((k, i) => `${k} ${(back[i] || {}).name}`).join(", ")}.`
      );
    }
  } finally {
    // Put the camp back whatever happened above: the paste first (its cells were Open), then
    // what was typed in, each Undo said and stopping once the cells are as found.
    const isBack = async (keys, want) => {
      const now = await gridCells();
      return keys.every((k, i) => {
        const c = at(now, k);
        return c && (want[i] === null ? isFreeOpen(c) : c.name === want[i]);
      });
    };
    await focusCell(from[0]);
    if (to) {
      await undoSteps(1, {
        re: /^Undone: Pasted /,
        done: () => isBack(to, [null, null])
      });
    }
    await undoSteps(placed, { done: () => isBack(from, found) });
  }
}

/**
 * Greg's drag (2026-10-21): the activity placed in Bunk 1's second time block, its bottom handle
 * pressed a little below the visible bar (still in the handle's area, as a trackpad press lands),
 * moved down in small steps past the next block's line into the fixed activity after it (a
 * filled cell: a stretch runs only over Open ones, so it stops there), and let go. While moving, the cell itself must span two blocks and the fixed activity carry the ghost;
 * after, the placement runs two blocks and that is said. Ctrl+Z puts it back.
 */
async function stretchByHandle(S) {
  const editGrid = shown('c-schedule-grid[data-id="edit-grid"]').first();
  const cellAt = (key) => editGrid.locator(`[data-cell="${key}"]`);
  const [from, open, stop] = ["0-1", "0-2", "0-3"].map(cellAt);
  const textOf = async (cell) =>
    ((await cell.textContent()) || "").replace(/\s+/g, " ").trim();
  if (!/\S/.test(await textOf(from)) || (await textOf(open)) !== "Open") {
    throw new Error(
      `Bunk 1 is not an activity then Open (it shows "${await textOf(from)}", "${await textOf(open)}").`
    );
  }
  // A stretch runs only over Open cells (moves.js resizeEdit; the grid's canTake), so any filled
  // cell stops it. A fixed activity is filled: it still stops a stretch, though since Greg's
  // 2026-10-26 decision it can be moved or covered by hand (so it is draggable now).
  if (!/\bcell_set-time\b/.test((await stop.getAttribute("class")) || "")) {
    throw new Error(
      "The third time block is not a fixed activity in the made-up camp."
    );
  }
  const name = await textOf(from);
  await from.scrollIntoViewIfNeeded();
  await stop.scrollIntoViewIfNeeded();
  const bar = await from.locator("[data-handle-bar]").boundingBox();
  const target = await stop.boundingBox();
  if (!bar || !target)
    throw new Error("The handle or the slot below is not on screen.");
  const x = bar.x + bar.width / 2;
  const y = bar.y + bar.height / 2 + 6;
  const toY = target.y + target.height / 2;
  await page.mouse.move(x, y);
  await pause(200);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(x, y + ((toY - y) * i) / 20);
    await pause(30);
  }
  const during = await editGrid.evaluate((g) => {
    const root = g.shadowRoot || g;
    const growing = root.querySelector(".cell_stretching");
    const ghost = root.querySelector(".cell_stretch-blocked");
    return {
      growing: growing ? growing.dataset.cell : null,
      span: growing
        ? (/span (\d+);/.exec(growing.getAttribute("style")) || [])[1]
        : null,
      ghost: ghost ? `${ghost.dataset.cell} ${ghost.dataset.ghost}` : null
    };
  });
  if (during.growing === "0-1" && during.span === "2") {
    results.pass(
      S,
      "Stretch: the cell grows live under the pointer",
      "It spans 2 blocks while held."
    );
  } else {
    await shot(S, "Stretch while held");
    results.fail(
      S,
      "Stretch: the cell grows live under the pointer",
      `While held: growing ${during.growing || "nothing"}, span ${during.span || "none"}.`
    );
  }
  if (during.ghost === `0-3 ${name}`) {
    results.pass(
      S,
      "Stretch: the slot that stops it shows a ghost",
      `Ghost of ${name} on the fixed activity.`
    );
  } else {
    results.fail(
      S,
      "Stretch: the slot that stops it shows a ghost",
      `Ghost: ${during.ghost || "none"}.`
    );
  }
  await expectLive(
    S,
    "Stretch: letting go keeps it longer, and it is said",
    new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} runs 2 `),
    () => page.mouse.up()
  );
  await pause(1000);
  const span = await from.getAttribute("aria-rowspan");
  if (span === "2") {
    results.pass(
      S,
      "Stretch: the placement runs 2 blocks after letting go",
      "aria-rowspan 2."
    );
  } else {
    await shot(S, "Stretch after letting go");
    results.fail(
      S,
      "Stretch: the placement runs 2 blocks after letting go",
      `aria-rowspan ${span}.`
    );
  }
  await expectLive(S, "Stretch: Ctrl+Z puts it back", /^Undone: /, () =>
    press("ControlOrMeta+z")
  );
}

/**
 * The grid's cells on screen, as { key, name, classes, span } (through the grid's shadow root);
 * span is how many time blocks the cell runs.
 */
async function gridCells() {
  return shown('c-schedule-grid[data-id="edit-grid"]')
    .first()
    .evaluate((g) =>
      [...(g.shadowRoot || g).querySelectorAll("[data-cell]")].map((c) => {
        const name = c.querySelector(".cell-name");
        return {
          key: c.dataset.cell,
          name: name ? name.textContent.trim() : "",
          classes: c.className,
          span: Number(c.getAttribute("aria-rowspan") || 1)
        };
      })
    );
}

/** A one-block cell a director can type an activity into: Open, not locked or away. */
const isFreeOpen = (c) =>
  /\bcell_open\b/.test(c.classes) &&
  !/\bcell_(locked|locked-empty|away)\b/.test(c.classes) &&
  c.span === 1;

/** A one-block placed activity a director put there (not a fixed one, not locked). */
const isPlaced = (c) =>
  /\bcell_activity\b/.test(c.classes) &&
  !/\bcell_locked\b/.test(c.classes) &&
  c.span === 1 &&
  c.name;

/** Puts focus on a grid cell by its key ("bunk-block"), as a click would. */
async function focusCell(key) {
  await shown('c-schedule-grid[data-id="edit-grid"]')
    .first()
    .locator(`[data-cell="${key}"]`)
    .focus();
  await pause(200);
}

/** The key of the grid cell with focus, or null. */
async function focusedCellKey() {
  return page.evaluate(() => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    const cell = el && el.closest && el.closest("[data-cell]");
    return cell ? cell.dataset.cell : null;
  });
}

/**
 * Arranging a step: types an activity into a cell (Enter, its name, Return) and waits until the
 * grid shows it there. Undo takes it back as one step. Throws if it never shows.
 */
async function placeAt(key, activity) {
  await focusCell(key);
  await press("Enter", 500);
  const f = await focus();
  if (!f || f.dataId !== "slot-input")
    throw new Error(`Enter on ${key} did not open the typing box.`);
  await type(activity);
  await pause(400);
  await press("Enter", 300);
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const c = (await gridCells()).find((x) => x.key === key);
    if (c && c.name === activity) return;
    await pause(200);
  }
  throw new Error(`${activity} did not show in ${key} after typing it.`);
}

/**
 * Undoes up to `n` steps with Ctrl/Cmd+Z (arranging, not checked). Each press must be said
 * ("Undone: ...", matching `re` when given) before the next; one that is not stops it, so a later
 * press can't take back a change the check did not make. `done`, when given, is asked first each
 * time and stops it once the cells are back as found.
 */
async function undoSteps(n, { re = /^Undone: /, done } = {}) {
  for (let i = 0; i < n; i++) {
    if (done && (await done())) return;
    await watchLive();
    await press("ControlOrMeta+z");
    const end = Date.now() + 15000;
    let said = null;
    while (!said && Date.now() < end) {
      const texts = await page.evaluate(() => window.__a11yLive || []);
      said = texts.find((t) => /^Undone: /.test(t));
      if (!said) await pause(100);
    }
    if (!said || !re.test(said)) {
      say(
        `Putting the camp back: Undo ${said ? `said "${said}"` : "said nothing"}; stopped there.`
      );
      return;
    }
  }
}

/**
 * The drawer (ADR 0008 part 8): Tab to a tile, Enter holds it (focus goes to the grid). Every
 * cell of its activity is outlined, "fits here" lands only on Open cells, and the tile says it
 * is held. Escape lets go and the outlines go. A screenshot of the hold goes next to the
 * mock-up's hold-archery.png when --shots is given.
 */
async function holdTile(S) {
  // An activity's tile: the elective sets come first in the drawer (ADR 0018 slice E5), and
  // theirs say how many electives they have ("Chugim, Elective set, 3 electives": the camp's
  // Elective word, never "offerings", since commit 9a013035; weekEditor.js electiveTiles).
  const isTile = (f) =>
    f.tag === "button" &&
    f.components.includes("c-build-palette") &&
    f.dataId !== "palette-filter" &&
    f.type === "button" &&
    !/, Elective set(,|$)/.test(f.name) &&
    !/\d+ electives?$/.test(f.name);
  const tile = await tabTo(isTile, { max: 200 });
  if (!tile) throw new Error("No drawer tile reached with Tab.");
  const name = tile.name.split(",")[0].trim();
  await press("Enter", 800);
  await expectFocus(S, "Holding a tile: focus goes to the grid", {
    inGrid: true
  });
  const held = await gridCells();
  const same = held.filter((c) => /\bcell_same\b/.test(c.classes));
  const fits = held.filter((c) => /\bcell_fits\b/.test(c.classes));
  const ofIt = held.filter((c) => c.name === name);
  if (
    same.length === ofIt.length &&
    same.every((c) => c.name === name) &&
    fits.every((c) => /\bcell_open\b/.test(c.classes))
  ) {
    results.pass(
      S,
      "Holding a tile: its cells outlined, fits here only on Open cells",
      `${name}: ${same.length} outlined, ${fits.length} fit.`
    );
  } else {
    await shot(S, "Holding a tile");
    results.fail(
      S,
      "Holding a tile: its cells outlined, fits here only on Open cells",
      `${name}: ${same.length} outlined of ${ofIt.length}; fits on ${fits.map((c) => `${c.key} ${c.classes}`).join("; ") || "none"}.`
    );
  }
  const pressed = await shown("c-build-palette")
    .first()
    .evaluate(
      (d) =>
        (d.shadowRoot || d).querySelector('button[aria-pressed="true"]') !==
        null
    );
  if (pressed) {
    results.pass(
      S,
      "Holding a tile: the tile says it is held",
      "aria-pressed."
    );
  } else {
    results.fail(
      S,
      "Holding a tile: the tile says it is held",
      "No tile is aria-pressed."
    );
  }
  if (args.includes("--shots")) {
    await page.screenshot({ path: join(shotsDir, "hold-tile.png") });
  }
  await axe(`${S}: a tile held`);
  await expectLive(S, "Escape lets go: it is said", /^Put back\.$/, () =>
    press("Escape", 400)
  );
  const after = await gridCells();
  const left = after.filter((c) => /\bcell_(same|fits)\b/.test(c.classes));
  if (left.length) {
    results.fail(
      S,
      "Escape: the outlines go",
      `Still outlined: ${left.map((c) => c.key).join(", ")}.`
    );
  } else {
    results.pass(S, "Escape: the outlines go", "None left.");
  }
}

/**
 * Same-activity outlines with the mouse (wiki decision 38): pointing at a placed activity
 * outlines every other cell of it, and never an Open cell. With `arrange` (Manual Build), when no
 * activity is placed twice on the day, one placed activity is typed into an Open cell of another
 * bunk first, and that is undone after.
 */
async function hoverOutlines(S, { arrange = false } = {}) {
  const tally = (list) => {
    const counts = new Map();
    list
      .filter((c) => /\bcell_activity\b/.test(c.classes) && c.name)
      .forEach((c) => counts.set(c.name, (counts.get(c.name) || 0) + 1));
    return counts;
  };
  let cells = await gridCells();
  let counts = tally(cells);
  let [name] = [...counts].find(([, n]) => n > 1) || [];
  let placed = 0;
  let undoAt = null;
  try {
    if (!name && arrange) {
      const first = cells.find(isPlaced);
      const bunk = first && first.key.split("-")[0];
      const open =
        first &&
        cells.find((c) => isFreeOpen(c) && c.key.split("-")[0] !== bunk);
      if (first && open) {
        placed = 1;
        undoAt = open.key;
        await placeAt(open.key, first.name);
        await page.mouse.move(2, 2);
        cells = await gridCells();
        counts = tally(cells);
        [name] = [...counts].find(([, n]) => n > 1) || [];
      }
    }
    if (!name) {
      results.notRun(
        S,
        "Pointing at a cell outlines its activity",
        "No activity is placed twice on this day."
      );
      return;
    }
    const target = cells.find((c) => c.name === name);
    const editGrid = shown('c-schedule-grid[data-id="edit-grid"]').first();
    const at = editGrid.locator(`[data-cell="${target.key}"]`);
    await at.scrollIntoViewIfNeeded();
    await at.hover();
    await pause(300);
    const now = await gridCells();
    const same = now.filter((c) => /\bcell_same\b/.test(c.classes));
    if (
      same.length === counts.get(name) - 1 &&
      same.every((c) => c.name === name && c.key !== target.key)
    ) {
      results.pass(
        S,
        "Pointing at a cell outlines its activity",
        `${name}: the other ${same.length} outlined.`
      );
    } else {
      await shot(S, "Hover outlines");
      results.fail(
        S,
        "Pointing at a cell outlines its activity",
        `${name}: outlined ${same.map((c) => `${c.key} ${c.name}`).join(", ") || "none"}.`
      );
    }
    if (args.includes("--shots")) {
      await page.screenshot({ path: join(shotsDir, "hover-cell.png") });
    }
    await page.mouse.move(2, 2);
    await pause(200);
  } finally {
    if (placed) {
      await page.mouse.move(2, 2);
      await focusCell(undoAt);
      // Done once the cell typed into is Open again.
      const done = async () => {
        const c = (await gridCells()).find((x) => x.key === undoAt);
        return Boolean(c && isFreeOpen(c));
      };
      await undoSteps(placed, { done });
    }
  }
}

/**
 * Accept (decision 43): open the counter, Down to a line's Accept, Enter. The line goes, it is
 * said, the dropdown stays open and focus moves on to a line (or the counter).
 */
async function acceptLine(S) {
  if (!(await openBeside(BUILD, WHY))) {
    await press("Escape", 300);
    results.notRun(S, "Accept in the counter", "Nothing to look at this week.");
    return;
  }
  const accept = await arrowTo(/^Accept: /, { max: 30 });
  if (!accept) {
    await press("Escape", 300);
    results.notRun(
      S,
      "Accept in the counter",
      "No line with Accept this week (nothing under, over or spread)."
    );
    return;
  }
  const line = accept.name.replace(/^Accept: /, "");
  // Accept is kept with the week since #213 (CORE-6.9; ADR 0008 part 7 item 9): it says
  // "Accepted: Swim, 3 of 4.", no longer "for this visit".
  await expectLive(S, "Accept: it is said", /^Accepted: /, () =>
    press("Enter", 500)
  );
  const left = await page
    .locator(APP)
    .locator(drawn("c-week-checks >> visible=true"))
    .first()
    .evaluate(
      (el, said) =>
        [...el.shadowRoot.querySelectorAll(".accept")].some(
          (b) => b.getAttribute("aria-label") === `Accept: ${said}`
        ),
      line
    );
  if (left) {
    results.fail(S, "Accept: the line goes", `Still listed: ${line}.`);
  } else {
    results.pass(S, "Accept: the line goes", `Hidden: ${line}.`);
  }
  await expectFocus(S, "Accept: focus on the next line or the counter", {
    name: /\S/
  });
  const f = await focus();
  if (!f || !f.components.includes("c-week-checks")) {
    results.fail(
      S,
      "Accept: focus stays in the counter",
      `Focus on ${formatFocus(f)}.`
    );
  } else {
    results.pass(
      S,
      "Accept: focus stays in the counter",
      `Focus on ${formatFocus(f)}.`
    );
  }
  await press("Escape", 400);
}

async function generated(openGenerated) {
  const S = "Generated Schedule";
  await step(S, "Open", openGenerated);
  await step(S, "Generate (when not generated)", async () => {
    if (!(await exists('[data-id="generate"]'))) {
      results.pass(S, "Generate (when not generated)", "Already generated.");
      return;
    }
    if (!(await tabTo(named(/^Generate a Schedule/))))
      throw new Error("Generate not reached.");
    // How long Generate takes in the org's page (Lightning and its sandbox around the engine),
    // to set beside npm run time:engine:browser (docs/engine/protocol.md); from Enter to
    // "171 of 171 placed.", so it includes saving the week.
    const generateStarted = Date.now();
    await expectLive(
      S,
      "Generate: it is said when it ends",
      BUILD_SAID,
      () => press("Enter"),
      90000
    );
    const generateSeconds = ((Date.now() - generateStarted) / 1000).toFixed(1);
    results.pass(S, "Generate: how long", `${generateSeconds} s.`);
    await expectFocusKept(S, "Generate: focus not lost when the button goes");
  });
  // The bar (and its week drop-down) is drawn once the week has a schedule: after Generate, not before.
  if (only !== "locks") {
    await step(S, "The week's drop-down", () => weekPicker(S));
    await step(S, "axe", () => axe(S));
    await step(S, "Rail", () => toolbarReach(S));
    await step(S, "The counter: open, Escape", () => counterMenu(S));
    await step(S, "The counter: Accept a line with the keyboard", () =>
      acceptLine(S)
    );
    await step(S, "Same-activity outlines: point at a cell", () =>
      hoverOutlines(S)
    );
    // Greg 2026-11-12: Rebuild keeps the week as a version first and asks nothing; Undo is next.
    await step(
      S,
      "Rebuild: at once, said when it ends, focus on its Undo",
      async () => {
        if (!(await openRailMenu(BUILD))) throw new Error("Build not reached.");
        await expectFocus(S, "Build opens: focus on its first row", {
          role: "menuitem"
        });
        await axe("Generated Schedule: Build open");
        if (!(await arrowTo(/^Rebuild$/))) {
          throw new Error("Rebuild not reached with the arrows in Build.");
        }
        await expectLive(
          S,
          "Rebuild: it is said when it ends",
          BUILD_SAID,
          () => press("Enter"),
          90000
        );
        await expectFocus(S, "After Rebuild: focus on its Undo", {
          name: /^Undo Rebuilt /
        });
      }
    );
  }
  await step(S, "Lock, in Edit: open, Escape, lock a cell", async () => {
    if (!(await tabTo(grid))) throw new Error("No grid cell reached with Tab.");
    await press("ArrowDown", 200);
    // Lock's choices are in the rail's Edit menu, with the other hand edits (ADR 0010 §58).
    if (!(await openRailMenu(/^Edit$/))) {
      throw new Error("Edit not reached.");
    }
    await expectFocus(S, "Edit opens: focus on its first row", {
      role: "menuitem"
    });
    await press("Escape", 400);
    await expectFocus(S, "Escape: focus back on Edit", { name: /^Edit$/ });
    await press("Enter", 500);
    if (!(await arrowTo(/^(Lock|Unlock) /))) {
      throw new Error("No Lock choice in Edit.");
    }
    await expectLive(S, "Choosing Lock/Unlock: it is said", /lock/i, () =>
      press("Enter")
    );
    await expectFocusKept(S, "After locking: focus not lost");
  });
  await step(S, "The lock's look", () => lockLook(S));
  await step(
    S,
    "A hand edit: no padlock, free to change, kept by Rebuild",
    () => handEditRule(S)
  );
  if (only === "locks") return;
  await step(S, "Start over, then its Undo", async () => {
    if (!(await openRailMenu(BUILD))) {
      throw new Error("Build not reached.");
    }
    if (!(await arrowTo(/^Start Over$/i))) {
      throw new Error("Start over not reached in Build.");
    }
    // No question: Start over keeps its Undo instead (ADR 0010).
    await expectLive(
      S,
      "Start over: it is said when it ends",
      BUILD_SAID,
      () => press("Enter"),
      90000
    );
    const f = await expectFocus(
      S,
      "After Start over: focus on its line's Undo",
      {
        dataId: "start-over-undo"
      }
    );
    if (f && f.dataId === "start-over-undo") {
      await press("Enter", 300);
      // The line's Undo is a row of Edit now (ADR 0008 part 7; c/generatedSchedule's test): focus
      // goes to Edit, never to Build and never to the page.
      await expectFocus(S, "Its Undo: focus back on Edit", AFTER_LINE_UNDO);
      await pause(3000);
    }
  });
  await step(S, "Rainy day…, then its Undo", () => rainyDay(S));
}

/**
 * Rainy day (ADR 0019): Build > Rainy Day… opens the week's days one step in; a day keeps the week
 * as "Before rainy <day>" and switches its outdoor activities (the check's camp has Soccer
 * outdoors with Gym games as its rain plan, seedCamp), the receipt is said, focus goes to its
 * Undo, and Undo is said. A day with nothing outdoors switches nothing, so the next day is tried;
 * when no day of the week switches anything (Soccer never read as outdoors), the check fails.
 */
async function rainyDay(S) {
  const DAY = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/;
  const tried = [];
  for (let i = 0; i < 7; i++) {
    if (!(await openRailMenu(BUILD))) throw new Error("Build not reached.");
    if (!(await arrowTo(/^Rainy Day/))) {
      throw new Error("Rainy Day… not reached with the arrows in Build.");
    }
    await press("Enter", 400);
    await press("ArrowDown", 200);
    for (let n = 0; n < i; n++) await press("ArrowDown", 200);
    const day =
      i === 0
        ? await expectFocus(S, "Rainy day… opens: Down reaches its first day", {
            role: "menuitem",
            name: DAY
          })
        : await focus();
    // Past the last day (the menu ends or wraps): every day has been tried.
    if (!day || !DAY.test(day.name || "") || tried.includes(day.name)) {
      await press("Escape", 300);
      await press("Escape", 300);
      break;
    }
    tried.push(day.name);
    const said = await expectLive(
      S,
      `Choosing ${day.name}: the receipt is said`,
      /^Rainy /,
      () => press("Enter"),
      20000
    );
    if (!said) return;
    if (/nothing outdoors to switch/.test(said)) continue;
    const f = await expectFocus(
      S,
      "After the switch: focus on the line's Undo",
      {
        dataId: "tool-undo"
      }
    );
    if (f && f.dataId === "tool-undo") {
      await expectLive(S, "Its Undo: it is said", /^Undone/, () =>
        press("Enter")
      );
      await expectFocusKept(S, "Its Undo: focus not lost");
    }
    return;
  }
  await shot(S, "Rainy day: a day switched");
  results.fail(
    S,
    "Rainy day: a day switched",
    `No day had anything outdoors to switch (tried ${tried.join(", ") || "none"}); the camp's Soccer is outdoors.`
  );
}

/**
 * LOCK-1.1 (docs/protocol, Greg 2026-12-27: "Yes, no padlock"): a cell changed by hand on
 * Generated Schedule shows no padlock and stays free to change; a Rebuild keeps it; only a cell
 * a person locks shows a padlock and refuses a change. On the check's own camp, after the lock's
 * look (so a locked cell is there): a free placed cell is typed over with another activity, then
 * changed again by dragging a tile from the bar below the grid with a real mouse, Rebuild is
 * chosen from the Build menu, and the locked cell is tried. The judging is
 * handEditProblems / lockRefusalProblems (a11y-browser-check-lib.js). The cell is put back to its
 * first activity after.
 */
async function handEditRule(S) {
  const before = await gridCells();
  const cell = before.find(isPlaced);
  const lockedCell = before.find((c) => /\bcell_locked\b/.test(c.classes));
  const used = new Set([cell && cell.name]);
  const [one, two] = before
    .filter((c) => /\bcell_activity\b/.test(c.classes) && c.name)
    .map((c) => c.name)
    .filter((n) => !used.has(n) && used.add(n));
  if (!cell || !one || !two) {
    throw new Error(
      "The grid has no free placed cell with two other activities to change it to."
    );
  }
  const key = cell.key;
  const first = cell.name;
  const facts = async (k) => {
    const c = (await gridCells()).find((x) => x.key === k);
    if (!c) return undefined;
    const padlock = await shown('c-schedule-grid[data-id="edit-grid"]')
      .first()
      .evaluate((g, at) => {
        const cellEl = (g.shadowRoot || g).querySelector(`[data-cell="${at}"]`);
        const lock =
          cellEl && cellEl.querySelector(window.__own(".cell-lock c-lock"));
        const svg = lock && (lock.shadowRoot || lock).querySelector("svg");
        if (!svg) return false;
        const r = svg.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }, k);
    return {
      name: c.name,
      locked: /\bcell_locked\b/.test(c.classes),
      padlock
    };
  };
  const judge = async (row, k, want, detail) => {
    const problems = handEditProblems(await facts(k), want);
    if (problems.length) {
      await shot(S, row);
      results.fail(S, row, `${k} ${problems.join("; ")}.`);
    } else {
      results.pass(S, row, detail);
    }
  };
  const settle = async () => {
    await page.mouse.move(2, 2);
    await pause(1500);
  };
  try {
    // 1. By keyboard (Enter, the name, Enter): the new name, no padlock.
    await placeAt(key, one);
    await settle();
    await judge(
      "A cell changed by hand: its new name, no padlock",
      key,
      { name: one, padlock: false },
      `${key}: ${first} changed to ${one} by keyboard.`
    );
    if (args.includes("--shots")) {
      await shown('c-schedule-grid[data-id="edit-grid"]')
        .first()
        .locator(`[data-cell="${key}"]`)
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(shotsDir, "hand-edited-cell.png") });
    }
    // 2. Again, free to change: a real mouse drag of a tile from the bar below the grid.
    const tile = shown("c-build-palette")
      .first()
      .locator("[draggable=true]")
      .filter({
        hasText: new RegExp(
          `^\\s*${two.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`
        )
      })
      .first();
    const target = shown('c-schedule-grid[data-id="edit-grid"]')
      .first()
      .locator(`[data-cell="${key}"]`);
    // Both must be on screen at once, as a person's drag needs: the cell is scrolled to first.
    await target.scrollIntoViewIfNeeded();
    const from = await tile.boundingBox();
    const to = await target.boundingBox();
    const view = page.viewportSize();
    const inView = (b) =>
      b && b.y >= 0 && b.y + b.height <= view.height && b.x >= 0;
    if (!inView(from) || !inView(to)) {
      throw new Error(
        `The ${two} tile and the cell ${key} are not on screen together.`
      );
    }
    const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const [a, z] = [middle(from), middle(to)];
    await page.mouse.move(a.x, a.y);
    await pause(200);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(
        a.x + ((z.x - a.x) * i) / 15,
        a.y + ((z.y - a.y) * i) / 15
      );
      await pause(40);
    }
    await page.mouse.up();
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      const c = (await gridCells()).find((x) => x.key === key);
      if (c && c.name === two) break;
      await pause(200);
    }
    await settle();
    await judge(
      "The same cell changed again by a mouse drag: allowed, no padlock",
      key,
      { name: two, padlock: false },
      `${key}: ${one} changed to ${two} by dragging its tile.`
    );
    // 3. Rebuild keeps the hand's choice.
    if (!(await openRailMenu(BUILD))) throw new Error("Build not reached.");
    if (!(await arrowTo(/^Rebuild$/))) {
      throw new Error("Rebuild not reached with the arrows in Build.");
    }
    await expectLive(
      S,
      "Rebuild after a hand edit: it is said when it ends",
      BUILD_SAID,
      () => press("Enter"),
      90000
    );
    await settle();
    await judge(
      "Rebuild keeps a cell changed by hand, with no padlock",
      key,
      { name: two, padlock: false },
      `${key}: still ${two} after Rebuild.`
    );
    // 4. A cell a person locked keeps its padlock and refuses a change.
    if (!lockedCell) {
      results.notRun(
        S,
        "A locked cell: its padlock stays and a change is refused",
        "No locked cell on the day shown."
      );
      return;
    }
    const lockedName = (await facts(lockedCell.key)) || {};
    await judge(
      "A cell a person locked still shows its padlock after Rebuild",
      lockedCell.key,
      { name: lockedName.name, padlock: true },
      `${lockedCell.key}: padlock shown.`
    );
    await focusCell(lockedCell.key);
    await press("Enter", 600);
    const notice = shown('[data-id="notice"]').first();
    await notice.waitFor({ timeout: 5000 }).catch(() => {});
    const said = ((await notice.count()) && (await notice.innerText())) || "";
    await press("Escape", 200);
    await focusCell(lockedCell.key);
    await press("Delete", 800);
    const after = await facts(lockedCell.key);
    const problems = lockRefusalProblems({
      said,
      before: lockedName.name,
      after: after && after.name
    });
    if (problems.length) {
      await shot(S, "A locked cell refuses a change");
      results.fail(
        S,
        "A locked cell refuses a change, saying why",
        `${lockedCell.key} ${problems.join("; ")}.`
      );
    } else {
      results.pass(
        S,
        "A locked cell refuses a change, saying why",
        `${lockedCell.key}: "${said.trim()}", unchanged.`
      );
    }
  } finally {
    // Put the camp back for the steps after: the cell holds its first activity again.
    try {
      await page.mouse.up();
      const now = (await gridCells()).find((x) => x.key === key);
      if (now && now.name !== first) await placeAt(key, first);
    } catch (e) {
      say(`Putting the hand-edited cell back: ${e.message}`);
    }
  }
}

/**
 * The lock's look (Greg, 2026-10-22; ADR 0015 choice 6): every locked cell on the grid shows the
 * padlock (c-lock) inside its bottom-right corner, draws no border or outline for the
 * lock, and the padlock doesn't overlap the cell's name. Nothing from the checks is on the grid
 * (Greg, engine care plan Q18, 2026-10-25): no cell carries a corner mark, so nothing is arranged.
 */
async function lockLook(S) {
  const name =
    "Locked cells: the padlock bottom right, no edge, clear of the name";
  const { cells, dots } = await measureLocks();
  await judgeLocks(S, name, cells, dots);
}

/** Every locked cell's box, padlock, name and corner mark, measured on screen, and how many dots the grid has. */
async function measureLocks() {
  return shown('c-schedule-grid[data-id="edit-grid"]')
    .first()
    .evaluate((g) => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          l: r.left,
          t: r.top,
          r: r.right,
          b: r.bottom,
          w: r.width,
          h: r.height
        };
      };
      const seen = (el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return (
          st.visibility !== "hidden" &&
          st.display !== "none" &&
          r.width > 0 &&
          r.height > 0
        );
      };
      const root = g.shadowRoot || g;
      const dots = root.querySelectorAll(window.__own("c-dot")).length;
      const cells = [...root.querySelectorAll(".cell_locked")].map((c) => {
        const inner = c.querySelector(".cell-inner");
        const st = getComputedStyle(inner);
        const outlined = /\bcell_(picked|chosen|same|fits|stretching)\b/.test(
          c.className
        );
        const lock = c.querySelector(window.__own(".cell-lock c-lock"));
        const svg = lock && (lock.shadowRoot || lock).querySelector("svg");
        const nameEl = c.querySelector(".cell-name:not(.slds-assistive-text)");
        return {
          key: c.dataset.cell,
          cell: box(inner),
          border: ["Top", "Right", "Bottom", "Left"].some(
            (side) => parseFloat(st[`border${side}Width`]) > 0
          ),
          outline:
            !outlined &&
            st.outlineStyle !== "none" &&
            parseFloat(st.outlineWidth) > 0,
          lock: svg && seen(svg) ? box(svg) : null,
          name: nameEl && nameEl.textContent.trim() ? box(nameEl) : null
        };
      });
      return { cells, dots };
    });
}

async function judgeLocks(S, name, found, dots) {
  if (!found.length) {
    results.notRun(S, name, "No locked cell on the day shown.");
    return;
  }
  const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const wrong = [];
  found.forEach((c) => {
    if (!c.lock) {
      wrong.push(`${c.key}: no padlock`);
      return;
    }
    if (c.border || c.outline)
      wrong.push(`${c.key}: an edge drawn for the lock`);
    const inCorner =
      c.lock.r <= c.cell.r &&
      c.lock.b <= c.cell.b &&
      c.lock.l >= c.cell.l + c.cell.w / 2 &&
      c.lock.t >= c.cell.t + c.cell.h / 2;
    if (!inCorner)
      wrong.push(`${c.key}: the padlock is not in the bottom-right corner`);
    if (c.name && overlap(c.lock, c.name))
      wrong.push(`${c.key}: the padlock covers the name`);
  });
  if (args.includes("--shots")) {
    await page.screenshot({ path: join(shotsDir, "locked-cell.png") });
  }
  if (wrong.length) {
    await shot(S, "Lock look");
    results.fail(S, name, wrong.join("; ") + ".");
  } else {
    results.pass(S, name, `${found.length} locked cell(s).`);
  }
  const clean = "A locked cell shows its padlock; the grid has no dot";
  if (dots) {
    results.fail(S, clean, `${dots} dot(s) on the grid.`);
  } else {
    results.pass(
      S,
      clean,
      `${found.length} locked cell(s), no mark or dot on the grid.`
    );
  }
}

/** The green menu at the bar's end: Publish, or Published once the week is. */
const PUBLISH = /^Publish(ed)?\b/;

async function versions(S, openScreen) {
  await step(S, "Versions", async () => {
    await openScreen();
    // Versions is a row of Publish, its list beside it (Greg 2026-12-25).
    if (!(await openRailMenu(PUBLISH)))
      throw new Error("Publish not reached with Tab.");
    if (!(await arrowTo(/^Versions$/)))
      throw new Error("Versions not reached with the arrows in Publish.");
    // Watch aria-expanded, to tell "never opened" from "opened and closed again".
    const button = shown('[data-id="versions-row"] [data-id="button"]').first();
    await button.evaluate((el) => {
      el.__a11yExpanded = [];
      new MutationObserver(() =>
        el.__a11yExpanded.push(el.getAttribute("aria-expanded"))
      ).observe(el, { attributes: true, attributeFilter: ["aria-expanded"] });
    });
    await press("Enter", 600);
    const open = await button.getAttribute("aria-expanded");
    if (open !== "true") {
      const seen = await button.evaluate((el) => el.__a11yExpanded.join(" → "));
      await shot(S, "Versions opens");
      results.fail(
        S,
        "Versions: Enter opens the list",
        seen
          ? `The list opened and closed again at once (aria-expanded: ${seen}).`
          : "The list did not open (aria-expanded stayed false)."
      );
      results.notRun(
        S,
        "Versions: Escape, Save version, rename",
        "The list does not open."
      );
      return;
    }
    results.pass(S, "Versions: Enter opens the list", "aria-expanded is true.");
    await axe(`${S}: Versions open`);
    await press("Escape", 400);
    await expectFocus(S, "Versions: Escape closes it, focus on Versions", {
      name: /^Versions$/
    });
    await press("Enter", 600);
    // Past every version in the list: three stops each, and the week keeps the schedules each
    // run published (kept history), so the list grows run after run.
    // The list grows run after run (kept history): the limit is its own focusable stops, counted.
    const listStops = await shown(
      "c-versions button, c-versions input"
    ).count();
    if (
      !(await tabTo((f) => f.dataId === "save-name", {
        max: Math.max(400, listStops + 100)
      }))
    ) {
      throw new Error("Name current version… not reached.");
    }
    const name = `Keyboard check ${new Date().toISOString().slice(11, 19)}`;
    await type(name);
    await expectLive(
      S,
      "Save version: it is said",
      new RegExp(`Saved ${name}`),
      () => press("Enter")
    );
    await expectFocusKept(S, "Save version: focus not lost");
    // Back past every version, as above: the list grows run after run (kept history), so the
    // limit follows the versions shown, three stops each, rather than a fixed number.
    const versionStops = (await shown("c-versions button").count()) * 2;
    const rename = await tabTo(
      named(new RegExp(`rename.*${name}|${name}.*rename`, "i")),
      { back: true, max: Math.max(400, versionStops + 100) }
    );
    if (!rename) throw new Error("The new version's rename not reached.");
    await press("Enter", 500);
    await expectFocus(S, "rename: focus in the name box", {
      dataId: "rename-input"
    });
    await press("Escape", 500);
    await expectFocus(S, "Escape in the name box: focus back on its rename", {
      name: rename.name
    });
    await press("Escape", 400);
  });
}

async function publish(S, openScreen) {
  await step(S, "Publish and Unpublish", async () => {
    await openScreen();
    // Publish is the first row of the green menu.
    const toPublish = async () =>
      (await openRailMenu(PUBLISH)) && (await arrowTo(/^Publish$/));
    if (!(await toPublish())) throw new Error("Publish not reached.");
    // The question comes after the server's preview: waited for, not a fixed pause (a slow
    // round trip once left it opening after the check had moved on).
    // Choosing Publish shuts the menu there and then, before the server's answer: the screen holds
    // Publish at once, and a menu that looked at the held row first stayed open under the question
    // (2026-12-26), so the next Enter shut it instead of opening the question. Read in the page,
    // as soon as the click's own task is over, before the question can open.
    await page.evaluate(() => {
      window.__menuAfterPublishClick = null;
      document.addEventListener(
        "click",
        (e) => {
          const host = e
            .composedPath()
            .find((n) => n.tagName && /rail-pop$/i.test(n.tagName));
          setTimeout(() => {
            window.__menuAfterPublishClick = host
              ? host.shadowRoot
                  .querySelector('[data-id="button"]')
                  .getAttribute("aria-expanded")
              : "no menu";
          }, 0);
        },
        { capture: true, once: true }
      );
    });
    await press("Enter", 300);
    const menuAfterClick = await page.evaluate(
      () => window.__menuAfterPublishClick
    );
    if (menuAfterClick === "false") {
      results.pass(S, "Publish: the menu shuts as it is chosen", "Shut.");
    } else {
      results.fail(
        S,
        "Publish: the menu shuts as it is chosen",
        menuAfterClick === "true"
          ? "The Publish menu was still open when the click was over (before the question), and stayed open under it."
          : `The menu was not found when Publish was chosen (${menuAfterClick}).`
      );
    }
    let f = await waitFocus({ inDialog: true }, 8000);
    if (f && f.inDialog) {
      results.pass(
        S,
        "Publish asks first: focus in the question",
        `Focus on ${formatFocus(f)}.`
      );
      await axe(`${S}: Publish question`);
      await press("Escape", 600);
      await expectFocus(S, "Escape: focus back on Publish", { name: PUBLISH });
      if (!(await toPublish())) throw new Error("Publish not reached again.");
      await press("Enter", 300);
      const again = await waitFocus({ inDialog: true }, 8000);
      if (!(await tabTo(named(/^Publish$/, { inDialog: true }), { max: 6 }))) {
        throw new Error(
          `The question's Publish not reached (the question opened again: ${again && again.inDialog ? "yes" : "no"}; focus on ${formatFocus(await focus())}).`
        );
      }
    }
    await expectLive(
      S,
      "Publish: it is said",
      /Published |already published/i,
      async () => {
        await press("Enter");
      }
    );
    await expectFocusKept(S, "After Publish: focus not lost");
    // Unpublish is in the same menu, now Published.
    const toUnpublish = async () =>
      (await openRailMenu(/^Published\b/)) && (await arrowTo(/^Unpublish$/));
    if (!(await toUnpublish())) throw new Error("Unpublish not reached.");
    await press("Enter", 800);
    await expectFocus(S, "Unpublish asks: focus on Cancel", {
      inDialog: true,
      name: /^Cancel$/
    });
    await press("Escape", 600);
    await expectFocus(S, "Escape: focus back on Published", {
      name: /^Published\b/
    });
    if (!(await toUnpublish())) throw new Error("Unpublish not reached again.");
    await press("Enter", 800);
    if (!(await tabTo(named(/^Unpublish$/, { inDialog: true }), { max: 6 }))) {
      throw new Error("The question's Unpublish not reached.");
    }
    await expectLive(S, "Unpublish: it is said", /Unpublished/i, () =>
      press("Enter")
    );
    f = await expectFocusKept(
      S,
      "After Unpublish (its button goes): focus not lost"
    );
  });
}

const CHECK_DAY = "Check visit day";
const CHECK_EVENT = "Check event";
const CHECK_VERSION = "Check specials (made up)";

/** Deletes the check's special day, event and version from its camp, if a run left them. */
function clearSpecials() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
delete [SELECT Id FROM Schedule__c WHERE Name = '${CHECK_VERSION}' AND Status__c = 'Version' AND PublishedAt__c = NULL AND Program__r.Season__r.Camp__c = :camp.Id];
delete [SELECT Id FROM SpecialDate__c WHERE (SpecialDay__r.Name = '${CHECK_DAY}' OR SpecialEvent__r.Name = '${CHECK_EVENT}') AND Season__r.Camp__c = :camp.Id];
delete [SELECT Id FROM PlanPart__c WHERE (SpecialDay__r.Name = '${CHECK_DAY}' OR SpecialEvent__r.Name = '${CHECK_EVENT}') AND Season__r.Camp__c = :camp.Id];
delete [SELECT Id FROM SpecialDay__c WHERE Name = '${CHECK_DAY}' AND Season__r.Camp__c = :camp.Id];
delete [SELECT Id FROM SpecialEvent__c WHERE Name = '${CHECK_EVENT}' AND Season__r.Camp__c = :camp.Id];
`);
}

/**
 * A special day on Tuesday of the check's week (starting from the regular day, as one added on
 * the Special events screen does), an event with one time block and one station, and a version
 * of the week's Manual Build draft with the event in the first bunk's first time block on Monday,
 * chosen in Saved versions' Versions by the step (openVersion).
 */
function seedSpecials() {
  clearSpecials();
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Week__c week = [SELECT Id, Season__c FROM Week__c WHERE Season__r.Camp__c = :camp.Id AND Name = '${week}' ORDER BY StartDate__c DESC LIMIT 1];
Schedule__c draft = [SELECT Id, Program__c FROM Schedule__c WHERE Week__c = :week.Id AND Status__c = 'Draft' AND Origin__c = 'Manual' LIMIT 1];
Id dayId = SetupTablesController.saveRow(new SpecialDay__c(Season__c = week.Season__c, Name = '${CHECK_DAY}', SortOrder__c = 99), null, null).id;
SpecialDates.place(dayId, week.Id, 'Tuesday');
SpecialEvent__c event = new SpecialEvent__c(Season__c = week.Season__c, Name = '${CHECK_EVENT}');
insert event;
SpecialFrameChange block = new SpecialFrameChange();
block.action = 'addBlock';
block.name = 'Relays';
block.startTime = '09:00';
block.endTime = '10:00';
SpecialScheduleController.changeFrame(event.Id, null, block);
SpecialFrameChange station = new SpecialFrameChange();
station.action = 'addStation';
station.name = 'Blue';
SpecialScheduleController.changeFrame(event.Id, 1, station);
List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
for (Integer i = 0; i < days.size(); i++) {
  ScheduleGrid grid = days[i].grid;
  if (i == 0) {
    grid.items.add(new ScheduleGrid.Item('S', event.Id, '${CHECK_EVENT}'));
    grid.rows[0][0] = String.valueOf(grid.items.size());
  }
  saves.add(new ScheduleDaySaves.DaySave(days[i].day, grid, null));
}
Schedule__c version = new Schedule__c(Program__c = draft.Program__c, Week__c = week.Id, Name = '${CHECK_VERSION}', Status__c = 'Version', Origin__c = 'Manual', VersionReason__c = 'SavedByHand');
insert version;
ScheduleDaySaves.write(version.Id, saves);
`);
}

/** Loads the app again (and its camp), so what the check just made by Apex is in what it read. */
async function reloadApp() {
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator(APP).locator(drawn("c-menu")).waitFor({ timeout: 60000 });
  await pause(3000);
  if (await exists('lightning-combobox[data-id="camp"]')) {
    if (!(await tabTo(named(/^Camp\b/, { tag: "button" }), { max: 40 })))
      throw new Error("The Camp picker was not reached with Tab.");
    await chooseOption(new RegExp(`^${CAMP.replace(/[()]/g, "\\$&")}$`));
    await pause(4000);
  }
}

/**
 * Saved versions: the version named `name` opened from Versions by its View (once "Open", Greg's
 * pick 2026-11-12; versions.js actionName). A reload stays on the version the tab last showed
 * (Greg 2026-11-12, c/place), so the newest no longer opens by itself.
 */
async function openVersion(name) {
  if (!(await tabTo((f) => f.dataId === "versions-button", { max: 40 })))
    throw new Error("Versions was not reached with Tab.");
  await press("Enter", 600);
  const view = named(
    new RegExp(`^View ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    { tag: "button" }
  );
  if (!(await tabTo(view, { max: 80 })))
    throw new Error(`"View ${name}" was not reached with Tab.`);
  await press("Enter", 2500);
}

/**
 * The Saved versions page (ADR 0014 slice 5), on the version seedSpecials makes: the Tuesday pill
 * names the special day, and chosen, its line shows under the grid (axe); Monday's event is
 * listed under its grid, its View reached by Tab shows the event's own schedule with focus on
 * "← Monday" (axe), and Enter there goes back with focus on that View.
 */
async function schedulesPage() {
  const S = "Saved versions";
  await step(S, "A special day and an event's own schedule", async () => {
    seedSpecials();
    try {
      // The special day must be in the camp's setup the app read, for its block to open it.
      await reloadApp();
      await openFromMenu(S, /^Saved Versions$/);
      await pickWeek();
      await openVersion(CHECK_VERSION);
      // "Tue" and the special day's flag on the rail, named "Tue, Jun 30, <special day>" (its title says "Tuesday, Jun 30").
      const tuesday = named(new RegExp(`^Tue\\b.*, ${CHECK_DAY}$`), {
        tag: "button"
      });
      if (
        !(await tabTo(tuesday, { max: 40, back: true })) &&
        !(await tabTo(tuesday, { max: 40 }))
      )
        throw new Error(
          `No Tuesday pill naming "${CHECK_DAY}" was reached with Tab.`
        );
      await press("Enter", 800);
      if (await exists('[data-id="special-line"]')) {
        results.pass(
          S,
          "A replaced day: its pill names the special day, its line is under the grid",
          `"${CHECK_DAY}" on Tuesday.`
        );
      } else {
        await shot(S, "A replaced day's line");
        results.fail(
          S,
          "A replaced day: its pill names the special day, its line is under the grid",
          "No special day's line under Tuesday's grid."
        );
      }
      await axe("Saved versions, a day a special day replaces");
      if (
        !(await tabTo(named(/^Mon\b/, { tag: "button" }), {
          max: 10,
          back: true
        }))
      )
        throw new Error("The Monday pill was not reached with Tab.");
      await press("Enter", 800);
      // "View <event>" (Schedules in Greg's words, 2026-11-12, commit 55cce447), once "Open".
      const open = named(new RegExp(`^View ${CHECK_EVENT}$`), {
        tag: "button"
      });
      if (!(await tabTo(open, { max: 80 })))
        throw new Error(`"View ${CHECK_EVENT}" was not reached with Tab.`);
      await press("Enter", 800);
      await expectFocus(
        S,
        "Open an event's own schedule: focus on the way back",
        {
          tag: "button",
          name: /^← Monday$/
        }
      );
      await axe("Saved versions, an event's own schedule");
      await press("Enter", 800);
      await expectFocus(S, "Back from the event: focus on its View again", {
        tag: "button",
        name: new RegExp(`^View ${CHECK_EVENT}$`)
      });
      // Group View (Greg 2026-10-29): Tuesday is one block named for the special day; Enter on
      // it opens that special day's own schedule.
      if (!(await tabTo(named(/^Group$/, { tag: "button" }), { back: true })))
        throw new Error("The Group view was not reached with Tab.");
      await press("Enter", 800);
      const block = named(new RegExp(`^${CHECK_DAY}: `), { tag: "button" });
      if (!(await tabTo(block, { max: 80 })))
        throw new Error(
          `No block named for "${CHECK_DAY}" was reached with Tab in Group View.`
        );
      await axe("Saved versions, a special day's block in Group View");
      await schedulesShot("schedules-group-special-day");
      await press("Enter", 1500);
      if (await exists('[data-id="special-schedule"]')) {
        results.pass(
          S,
          "Group View: a replaced day is one block; Enter opens its special day's schedule",
          `"${CHECK_DAY}" opened on Special events.`
        );
      } else {
        await shot(S, "A special day's block opened");
        results.fail(
          S,
          "Group View: a replaced day is one block; Enter opens its special day's schedule",
          "Enter on the block did not open the special day's schedule."
        );
      }
    } finally {
      clearSpecials();
    }
  });
  await step(S, "The rail: Versions, Excel, Print, and each view", async () => {
    await openFromMenu(S, /^Saved Versions$/);
    await pickWeek();
    await schedulesShot("schedules-daily");
    // Right of the rail, in order: Versions (naming the version on screen), Excel, then Print.
    const versionsButton = await tabTo((f) => f.dataId === "versions-button", {
      max: 40
    });
    if (!versionsButton) throw new Error("Versions was not reached with Tab.");
    const order = [versionsButton.name];
    for (let i = 0; i < 2; i++) {
      await press("Tab", 200);
      const f = await focus();
      order.push(f ? f.name : "nowhere");
    }
    const named3 =
      / Versions$/.test(order[0]) &&
      order[0] !== "Versions" &&
      // Excel is named "Download Excel" (Greg's pick 2026-11-12; commit e015bf31, printMenu.js).
      order[1] === "Download Excel" &&
      /^Print$/.test(order[2]);
    // Print is a menu since 2026-11-21 (ADR 0005 choice 15: "Print still the filled button"):
    // its filled look is on the button inside it, so the class is looked for under Print's own
    // element, through its shadow roots (the printout's [data-id="print"] has no button).
    const filled = await page.evaluate(() => {
      const all = (root, out = []) => {
        for (const el of root.querySelectorAll("*")) {
          out.push(el);
          if (el.shadowRoot) all(el.shadowRoot, out);
        }
        return out;
      };
      return all(document)
        .filter((el) => el.getAttribute("data-id") === "print" && el.shadowRoot)
        .some((print) =>
          all(print.shadowRoot).some(
            (el) =>
              el.tagName === "BUTTON" &&
              el.classList.contains("scheduler-item_primary")
          )
        );
    });
    if (named3 && filled) {
      results.pass(
        S,
        "The rail's end: Versions names the version, then Excel, then Print (filled)",
        order.join(" → ")
      );
    } else {
      await shot(S, "The rail's end");
      results.fail(
        S,
        "The rail's end: Versions names the version, then Excel, then Print (filled)",
        `Tab reached ${order.join(" → ")}; Print ${filled ? "is" : "is not"} the filled button.`
      );
    }
    if (args.includes("--shots")) {
      if (await tabTo((f) => f.dataId === "versions-button", { back: true })) {
        await press("Enter", 800);
        await schedulesShot("schedules-versions");
        await press("Escape", 400);
      }
    }
    // Group View: the bunk on the rail, its week in the grid.
    if (!(await tabTo(named(/^Group$/, { tag: "button" }), { back: true })))
      throw new Error("The Group view was not reached with Tab.");
    await press("Enter", 800);
    if (
      (await exists('[data-id="group-picker"]')) &&
      (await exists('[data-id="group-grid"]'))
    ) {
      results.pass(
        S,
        "Group View: the bunk chosen on the rail, its week shown",
        "The rail's bunk choice and the bunk's week are there."
      );
    } else {
      await shot(S, "Group View");
      results.fail(
        S,
        "Group View: the bunk chosen on the rail, its week shown",
        "No bunk choice on the rail, or no grid."
      );
    }
    await axe("Saved versions, Group View");
    await schedulesShot("schedules-group");
    // Activity View: a card opens its grid, focus on the rail's choice naming it.
    if (!(await tabTo(named(/^Activity$/, { tag: "button" }), { max: 10 })))
      throw new Error("The Activity view was not reached with Tab.");
    await press("Enter", 800);
    await axe("Saved versions, Activity View's cards");
    const card = await tabTo(named(/\btimes? this /, { tag: "button" }), {
      max: 20
    });
    if (!card) throw new Error("No activity card was reached with Tab.");
    await press("Enter", 800);
    const f = await waitFocus({ tag: "button" });
    if (
      f &&
      f.components.includes("c-rail-picker") &&
      (await exists('[data-id="activity-grid"]'))
    ) {
      results.pass(
        S,
        "Activity View: a card opens its grid, focus on the rail's choice",
        `Focus on ${formatFocus(f)}.`
      );
    } else {
      await shot(S, "Activity View");
      results.fail(
        S,
        "Activity View: a card opens its grid, focus on the rail's choice",
        `Focus on ${formatFocus(f)}.`
      );
    }
    await axe("Saved versions, an activity's week");
    await schedulesShot("schedules-activity");
  });
}

const CHECK_RAIN_VERSION = "Check rainy Monday (made up)";

/** Deletes the check's rainy version, if a run left it. */
function clearRain() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
delete [SELECT Id FROM Schedule__c WHERE Name = '${CHECK_RAIN_VERSION}' AND Status__c = 'Version' AND PublishedAt__c = NULL AND Program__r.Season__r.Camp__c = :camp.Id];
`);
}

/**
 * A version of the week's Manual Build draft whose first bunk's Monday first time block holds Gym
 * games, switched there by a rainy day (its "|switched" mark, saved by ScheduleDaySaves, which
 * keeps it only while the cell holds Gym games), chosen in Saved versions' Versions by the step
 * (openVersion).
 */
function seedRain() {
  clearRain();
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Week__c week = [SELECT Id FROM Week__c WHERE Season__r.Camp__c = :camp.Id AND Name = '${week}' ORDER BY StartDate__c DESC LIMIT 1];
Schedule__c draft = [SELECT Id, Program__c FROM Schedule__c WHERE Week__c = :week.Id AND Status__c = 'Draft' AND Origin__c = 'Manual' LIMIT 1];
Activity__c gym = [SELECT Id FROM Activity__c WHERE Name = 'Gym games' AND Season__r.Camp__c = :camp.Id ORDER BY CreatedDate DESC LIMIT 1];
List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
for (Integer i = 0; i < days.size(); i++) {
  ScheduleGrid grid = days[i].grid;
  ScheduleDaySaves.DaySave save = new ScheduleDaySaves.DaySave(days[i].day, grid, null);
  if (i == 0) {
    grid.items.add(new ScheduleGrid.Item('A', gym.Id, 'Gym games'));
    grid.rows[0][0] = String.valueOf(grid.items.size());
    save.rain = new List<String>{ grid.groups[0].id + '|' + grid.blocks[0].id + '|' + gym.Id + '|switched' };
  }
  saves.add(save);
}
Schedule__c version = new Schedule__c(Program__c = draft.Program__c, Week__c = week.Id, Name = '${CHECK_RAIN_VERSION}', Status__c = 'Version', Origin__c = 'Manual', VersionReason__c = 'SavedByHand');
insert version;
ScheduleDaySaves.write(version.Id, saves);
`);
}

/** Every raindrop drawn on the grid shown: what its cell says (its text, read as a reader would). */
async function raindrops() {
  return page.evaluate(() => {
    const found = [];
    const walk = (root) => {
      root.querySelectorAll('[data-id="rain-drop"]').forEach((drop) => {
        const cell = drop.closest("[data-cell]");
        if (cell) found.push(cell.textContent.replace(/\s+/g, " ").trim());
      });
      root.querySelectorAll("*").forEach((el) => {
        if (el.shadowRoot) walk(el.shadowRoot);
      });
    };
    walk(document);
    return found;
  });
}

/** One check of the raindrops on the grid shown: exactly one, and it says `said`. */
async function expectRaindrop(S, name, said) {
  const drops = await raindrops();
  if (drops.length === 1 && said.test(drops[0])) {
    results.pass(S, name, `One raindrop, its cell read "${drops[0]}".`);
  } else {
    await shot(S, name);
    results.fail(
      S,
      name,
      `Raindrops on the grid: ${drops.length ? drops.map((d) => `"${d}"`).join(", ") : "none"}.`
    );
  }
}

/**
 * The Saved versions page's raindrop (issue #129), on the version seedRain makes: the Monday pill names
 * the rainy day, and Daily, Group and Activity View each draw the one switched cell's raindrop
 * before its name, said after it; axe on each.
 */
async function schedulesRain() {
  const S = "Saved versions";
  await step(S, "A rainy day's raindrop", async () => {
    seedRain();
    try {
      // The page keeps the week's versions as it read them: load it again, so the version just
      // made is in Versions.
      await reloadApp();
      await openFromMenu(S, /^Saved Versions$/);
      await pickWeek();
      await openVersion(CHECK_RAIN_VERSION);
      const rainyMonday = named(/^Mon\b.*, rainy day$/, { tag: "button" });
      const monday =
        (await tabTo(rainyMonday, { max: 40, back: true })) ||
        (await tabTo(rainyMonday, { max: 40 }));
      if (monday) {
        results.pass(
          S,
          "A rainy day: its pill is named for it",
          `Focus on ${formatFocus(monday)}.`
        );
      } else {
        await shot(S, "A rainy day's pill");
        results.fail(
          S,
          "A rainy day: its pill is named for it",
          'No Monday pill named "…, rainy day" was reached with Tab.'
        );
      }
      await expectRaindrop(
        S,
        "Daily View: the switched cell's raindrop, said after its name",
        /^Gym games, rain plan$/
      );
      await axe("Saved versions, a rainy day in Daily View");
      await schedulesShot("schedules-rain");
      if (!(await tabTo(named(/^Group$/, { tag: "button" }), { back: true })))
        throw new Error("The Group view was not reached with Tab.");
      await press("Enter", 800);
      await expectRaindrop(
        S,
        "Group View: the first bunk's week shows the raindrop",
        /^Gym games, rain plan$/
      );
      await axe("Saved versions, a rainy day in Group View");
      if (!(await tabTo(named(/^Activity$/, { tag: "button" }), { max: 10 })))
        throw new Error("The Activity view was not reached with Tab.");
      await press("Enter", 800);
      if (
        !(await tabTo(named(/^Gym games\b.*times? this /, { tag: "button" }), {
          max: 30
        }))
      )
        throw new Error("Gym games' card was not reached with Tab.");
      await press("Enter", 800);
      await expectRaindrop(
        S,
        "Activity View: the raindrop before the bunk the switch put there",
        /, rain plan$/
      );
      await axe("Saved versions, a rainy day in Activity View");
    } finally {
      clearRain();
    }
  });
}

/**
 * The menu's Schedules title is a doorway (wiki decision 61): a button in the menu (the other
 * section titles are plain headings) that opens the season's weeks; a week's Manual Build opens
 * that screen on that week. Picks a week other than the check's when there is one, so the
 * picker shows the doorway moved it.
 */
async function scheduleDoor() {
  const S = "Schedules";
  await step(S, "The menu's Schedules title opens the weeks", async () => {
    const door = (f) =>
      f.tag === "button" &&
      f.components.includes("c-menu") &&
      // Its words are set in capitals (innerText reads them so); the name is "Schedules".
      /^Schedules$/i.test(f.name);
    const found =
      (await tabTo(door, { back: true })) || (await tabTo(door, { max: 280 }));
    if (!found)
      throw new Error("The menu's Schedules title was not reached with Tab.");
    results.pass(
      S,
      "The Schedules title is a button in the menu",
      `Focus on ${formatFocus(found)}.`
    );
    await press("Enter", 1500);
    await expectFocus(S, "Open from the title: focus on the heading", {
      tag: /^h[1-3]$/,
      name: /^Schedules$/
    });
    await axe("Schedules, the weeks");
    // innerText reads the hidden ", Week n" after the label with a space before its comma.
    const nameOf = (f) => f.name.replace(/\s+,/g, ",");
    const toManual = (f) =>
      f.tag === "button" && /^Manual Build, /.test(nameOf(f));
    const other = await tabTo(
      (f) => toManual(f) && nameOf(f) !== `Manual Build, ${week}`,
      { max: 80 }
    );
    const chosen = other ? nameOf(other).replace(/^Manual Build, /, "") : week;
    if (
      !other &&
      !(await tabTo(
        (f) => toManual(f) && nameOf(f) === `Manual Build, ${week}`,
        {
          back: true,
          max: 80
        }
      ))
    )
      throw new Error(`"Manual Build, ${week}" was not reached with Tab.`);
    await press("Enter", 2500);
    await expectFocus(S, "A week's Manual Build: focus on its heading", {
      tag: /^h[1-3]$/,
      name: /^Manual Build$/
    });
    // The picker says its choice once, its group "Week" (word walk 2026-11-12, commit 9f1bc218).
    const picker = await tabTo(
      (f) => f.tag === "button" && f.name === chosen && f.group === "Week",
      { max: 20 }
    );
    if (picker) {
      results.pass(
        S,
        "A week's Manual Build opens on that week",
        `The Week picker shows ${chosen}.`
      );
    } else {
      await shot(S, "Manual Build on the chosen week");
      results.fail(
        S,
        "A week's Manual Build opens on that week",
        `No Week picker showing ${chosen} was reached with Tab.`
      );
    }
  });
}

/** With --shots: the Saved versions page as it is now, by name, for docs/design/screens/. */
async function schedulesShot(name) {
  if (!args.includes("--shots")) return;
  mkdirSync(shotsDir, { recursive: true });
  await page.mouse.move(2, 2);
  await pause(400);
  await page.screenshot({ path: join(shotsDir, `${name}.png`) });
}

/** Deletes the made-up fixed activity by keyboard; false when it isn't there. */
async function deleteSetupChange(S) {
  await openFromMenu(S, /^Fixed Activities/);
  const del = await tabTo(named(new RegExp(`^Delete ${SETUP_CHANGE}$`)), {
    max: 40
  });
  if (!del) return false;
  // The question comes after the server's delete preview (SetupDelete, #256, commit 3e6f7036):
  // waited for, not a fixed pause, as Publish's is.
  await press("Enter", 300);
  const f = await waitFocus({ inDialog: true }, 8000);
  if (f && f.inDialog) {
    // Shoresh's own question (c-ask), or Salesforce's confirm box (OK).
    const own = f.components.includes(APP_NAME);
    results.pass(
      S,
      `Delete ${SETUP_CHANGE} asks: focus in the question`,
      `Focus on ${formatFocus(f)}${own ? "" : ", in Salesforce's own confirm box (lightning-confirm), not c-ask"}.`
    );
    await toDeleteQuestionsYes();
    await expectLive(
      S,
      `Deleting ${SETUP_CHANGE}: it is said`,
      /Deleted|deleted|Saved/,
      () => press("Enter")
    );
  } else {
    results.notRun(
      S,
      `Deleting ${SETUP_CHANGE}: it is said`,
      "Deleted without a question."
    );
  }
  await expectFocusKept(S, `After deleting ${SETUP_CHANGE}: focus not lost`);
  return true;
}

/** Adds the made-up fixed activity in the blank row, by keyboard. */
async function addSetupChange(S) {
  await openFromMenu(S, /^Fixed Activities/);
  const blank = await tabTo(named(/^Add Fixed Activity\b/, { tag: "input" }), {
    max: 40
  });
  if (!blank) throw new Error("The blank row's name box not reached.");
  await type(SETUP_CHANGE);
  await press("Tab", 200);
  await chooseOption(SETUP_CHANGE_BLOCK);
  // Back to its name box: Enter there adds the row (its length is in the row's details now).
  await press("Shift+Tab", 200);
  await expectLive(
    S,
    `Adding ${SETUP_CHANGE} with Enter: it is said`,
    /Saved|Added/i,
    () => press("Enter")
  );
  await expectFocus(
    S,
    "After adding: focus back in the blank row's first box",
    {
      tag: "input",
      name: /^Add Fixed Activity\b(?!.*(Length|Week))/
    }
  );
}

/**
 * Deletes the made-up fixed activity (adding it first if it isn't there) and adds it again,
 * so both a delete and an add are checked every run, and this run's week, started before,
 * no longer matches setup.
 */
async function changeSetup() {
  const S = "Fixed activities";
  await step(
    S,
    `Delete and add ${SETUP_CHANGE} (so the week no longer matches setup)`,
    async () => {
      if (!(await deleteSetupChange(S))) {
        await addSetupChange(S);
        if (!(await deleteSetupChange(S)))
          throw new Error(`${SETUP_CHANGE} was not added.`);
      }
      await addSetupChange(S);
    }
  );
}

async function updateToMatch(S, openScreen) {
  await step(S, "Update to match setup", async () => {
    await openScreen();
    await pause(2000);
    // Said at the menu's foot only (ADR 0015 §9): the screen has no box of its own.
    if (await exists('[data-id="update-to-match"]')) {
      results.fail(
        S,
        "Setup changed: said at the menu's foot only",
        "The screen still shows its own Update to match setup."
      );
    }
    if (!(await exists('[data-id="menu-update-to-match"]'))) {
      throw new Error(
        "No Update to match setup at the menu's foot after the setup change."
      );
    }
    if (
      !(await tabTo((f) => f.dataId === "menu-update-to-match", {
        back: true,
        max: 200
      }))
    ) {
      results.fail(
        S,
        "Update to match setup: reachable by Tab",
        "Not reached with Tab."
      );
      return;
    }
    await press("Enter", 1500);
    await expectFocus(S, "It opens: focus on Cancel", {
      inDialog: true,
      name: /^(Cancel|Close)$/
    });
    await axe(`${S}: Update to match setup`);
    await press("Escape", 600);
    await expectFocus(S, "Escape: focus back on Update to match setup", {
      dataId: "menu-update-to-match"
    });
    await press("Enter", 1500);
    // One row first, then the rest.
    if (await tabTo((f) => f.dataId === "update-one", { max: 10 })) {
      const said = await expectLive(
        S,
        "One row's Update: it is said",
        UPDATE_SAID,
        () => press("Enter")
      );
      if (said && /nothing was updated/i.test(said)) {
        const f = await waitFocus({ dataId: "menu-update-to-match" });
        await shot(S, "One row's Update refused");
        results.fail(
          S,
          "One row's Update: the cell is updated",
          `Refused with no one else editing: "${said}" The dialog closed; focus on ${formatFocus(f)}.`
        );
        // Update all, tried the same way, to see whether it is refused too.
        if (
          !(await tabTo((g) => g.dataId === "menu-update-to-match", {
            back: true,
            max: 200
          }))
        ) {
          throw new Error("Update to match setup not reached again.");
        }
        await press("Enter", 1500);
        if (!(await tabTo((g) => g.dataId === "update-all", { max: 40 }))) {
          throw new Error("Update all not reached.");
        }
        // The same words as the row's refusal may already be on screen, so look at the
        // result rather than for new words.
        await press("Enter", 4000);
        const now = await liveTexts();
        if (
          (await exists('[data-id="menu-update-to-match"]')) &&
          now.some((t) => /nothing was updated/i.test(t))
        ) {
          results.fail(
            S,
            "Update all: the week is updated",
            "Refused too: the week still doesn't match setup, and the screen says nothing was updated."
          );
          results.notRun(
            S,
            "Update all leaves nothing: focus on the grid",
            "Nothing was updated, so nothing to check."
          );
          return;
        }
        await expectFocus(S, "Update all leaves nothing: focus on the grid", {
          inGrid: true
        });
        return;
      }
      await expectFocus(S, "One row's Update: focus stays in the dialog", {
        inDialog: true
      });
    } else {
      results.fail(
        S,
        "One row's Update: reachable by Tab",
        "No row's Update reached with Tab."
      );
    }
    if (!(await tabTo((f) => f.dataId === "update-all", { max: 40 }))) {
      throw new Error("Update all not reached.");
    }
    await expectLive(S, "Update all: it is said", UPDATE_SAID, () =>
      press("Enter")
    );
    await expectFocus(S, "Update all leaves nothing: focus on the grid", {
      inGrid: true
    });
  });
}

// ---------- Electives setup (repo ADR 0018, slice E4) ----------

const CHECK_SET = "Check chugim";
const CHECK_LINKED = "Check double";

/** The check's elective set, gone (with its offerings and linked choices). */
function clearElectives() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
delete [SELECT Id FROM ElectiveSet__c WHERE Name = '${CHECK_SET}' AND Season__r.Camp__c = :camp.Id];
`);
}

/**
 * In the season the page opens (the latest), an elective set with three of the camp's
 * activities: the first with 12 seats and a linked choice on Tuesday's first two time blocks, the
 * second proposed (10 seats), the third with its seats not filled in. Returns their names.
 */
function seedElectivesSetup() {
  clearElectives();
  const logs = apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Season__c season = [SELECT Id FROM Season__c WHERE Camp__c = :camp.Id ORDER BY StartDate__c DESC LIMIT 1];
List<Activity__c> activities = [SELECT Id, Name FROM Activity__c WHERE Season__c = :season.Id ORDER BY Name LIMIT 3];
List<TimeBlock__c> blocks = [SELECT Id FROM TimeBlock__c WHERE Program__r.Season__c = :season.Id ORDER BY Program__r.SortOrder__c NULLS LAST, Program__r.Name, StartTime__c LIMIT 2];
ElectiveSet__c chugim = new ElectiveSet__c(Season__c = season.Id, Name = '${CHECK_SET}');
insert chugim;
List<Offering__c> offerings = new List<Offering__c>{
  new Offering__c(ElectiveSet__c = chugim.Id, Activity__c = activities[0].Id, Seats__c = 12),
  new Offering__c(ElectiveSet__c = chugim.Id, Activity__c = activities[1].Id, Seats__c = 10, Proposed__c = true),
  new Offering__c(ElectiveSet__c = chugim.Id, Activity__c = activities[2].Id)
};
insert offerings;
LinkedChoice__c linked = new LinkedChoice__c(ElectiveSet__c = chugim.Id, Name = '${CHECK_LINKED}', Offering__c = offerings[0].Id, AppliesTo__c = 'All', SortOrder__c = 1);
insert linked;
List<LinkedChoiceTime__c> times = new List<LinkedChoiceTime__c>();
for (TimeBlock__c block : blocks) {
  times.add(new LinkedChoiceTime__c(LinkedChoice__c = linked.Id, Weekday__c = 'Tuesday', TimeBlock__c = block.Id));
}
insert times;
for (Integer i = 0; i < 3; i++) {
  System.debug('A11Y_OFFERING' + i + '[' + activities[i].Name + ']');
}
`);
  // One line each: the debug log writes a "|" inside a message as "&#124;".
  const names = [0, 1, 2].map((i) => {
    const found = new RegExp(`A11Y_OFFERING${i}\\[([^\\]']+)\\]`).exec(logs);
    return found && found[1];
  });
  if (names.some((n) => !n))
    throw new Error("The check's offerings were not reported back.");
  return { linked: names[0], proposed: names[1], blank: names[2] };
}

/** The check's linked choice as saved: its name and how many periods it has. */
function linkedChoiceSaved() {
  const logs = apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
LinkedChoice__c linked = [SELECT Name, (SELECT Id FROM Times__r) FROM LinkedChoice__c WHERE ElectiveSet__r.Name = '${CHECK_SET}' AND ElectiveSet__r.Season__r.Camp__c = :camp.Id LIMIT 1];
System.debug('A11Y_LINKED[' + linked.Name + '::' + linked.Times__r.size() + ']');
`);
  const found = /A11Y_LINKED\[(.+?)::(\d+)\]/.exec(logs);
  return found ? { name: found[1], periods: Number(found[2]) } : null;
}

/**
 * The linked choices editor (repo ADR 0018 slice E8), keyboard only, from the details' heading:
 * the name typed and left is saved; Space on a linked period unticks it with the cursor kept on
 * it, and again ticks it back; each change is in the org.
 */
async function editLinkedChoice(E) {
  if (
    !(await tabTo(named(/^Name on the sheet$/, { tag: "input" }), { max: 10 }))
  )
    throw new Error("The linked choice's name was not reached with Tab.");
  await press(process.platform === "darwin" ? "Meta+A" : "Control+A");
  await type(`${CHECK_LINKED} 2`);
  await press("Tab", 3000);
  const renamed = linkedChoiceSaved();
  if (renamed && renamed.name === `${CHECK_LINKED} 2`)
    results.pass(E, "A linked choice's name saved when left", renamed.name);
  else
    results.fail(
      E,
      "A linked choice's name saved when left",
      `In the org: ${JSON.stringify(renamed)}.`
    );
  // The period's own button (data-id "period"), not its needs-a-look mark, whose name starts
  // the same way; leaving the name may already have put the cursor on it.
  const isPeriod = (f) =>
    !!f && f.dataId === "period" && /^Tuesday /.test(f.name);
  const here = await focus();
  const period = isPeriod(here)
    ? here
    : await tabTo(isPeriod, {
        max: 10
      });
  if (!period) throw new Error("A linked period was not reached with Tab.");
  await press("Space", 3000);
  await expectFocus(E, "A period unticked: focus kept on it", {
    tag: "button",
    name: new RegExp(`^${period.name.replace(/[()]/g, "\\$&")}$`)
  });
  const unticked = linkedChoiceSaved();
  await press("Space", 3000);
  const ticked = linkedChoiceSaved();
  if (unticked && ticked && unticked.periods === 1 && ticked.periods === 2)
    results.pass(
      E,
      "A period unticked and ticked again, each saved",
      "1, then 2 periods in the org."
    );
  else
    results.fail(
      E,
      "A period unticked and ticked again, each saved",
      `In the org: ${JSON.stringify(unticked)}, then ${JSON.stringify(ticked)}.`
    );
}

/**
 * The Electives screen (repo ADR 0018, slice E4), opened from the menu with no page address
 * (slice E11: both electives entries built, not Coming): focus on its heading and axe; an offering's chevron opens its linked choices beside the list, focus on their
 * heading (axe), Close back on the chevron; Looks right on a guessed elective, not shown at rest
 * and shown once Tab reaches it, is saved and said, the
 * cursor kept in its row on its first field; the seats corner opens its words with the cursor kept on it, Escape closing it. Then the check's
 * set is deleted.
 */
async function electives() {
  const E = "Electives";
  await step(
    E,
    "Linked choices, Looks right and the seats corner by keyboard",
    async () => {
      const names = seedElectivesSetup();
      try {
        const origin = new URL(page.url()).origin;
        // Since slice E11 the menu opens Electives (ADR 0018 choice 59): the page is loaded
        // with no address, and both electives entries must be listed as built, not Coming.
        await page.goto(`${origin}${campTab()}`, {
          waitUntil: "domcontentloaded",
          timeout: 60000
        });
        await page
          .locator(APP)
          .locator(drawn("c-menu"))
          .waitFor({ timeout: 60000 });
        await pause(3000);
        const menu = page.locator(APP).locator(drawn("c-menu"));
        const coming = [];
        for (const key of ["electives", "electiveSeats"]) {
          const entry = menu.locator(`[data-item="${key}"]`);
          if (
            (await entry.count()) !== 1 ||
            (await entry.getAttribute("aria-disabled")) === "true" ||
            (await entry.locator(".menu-coming").count()) > 0
          )
            coming.push(key);
        }
        if (coming.length)
          results.fail(
            E,
            "In the menu, not Coming",
            `Still coming or not openable: ${coming.join(", ")}.`
          );
        else
          results.pass(
            E,
            "In the menu, not Coming",
            "Electives and Elective seats are listed as built."
          );
        // The heading is checked the way a director arrives: the menu.
        await openFromMenu(E, /^Electives\b/);
        await page
          .locator(APP)
          .locator(drawn('[data-screen="electives"] c-editable-table'))
          .first()
          .waitFor({ timeout: 60000 });
        await axe(E);
        const chevron = named(new RegExp(`^${names.linked} Details$`), {
          tag: "button"
        });
        if (!(await tabTo(chevron, { max: 80 })))
          throw new Error(`${names.linked}'s details chevron not reached.`);
        await press("Enter", 1200);
        await expectFocus(
          E,
          "An offering's chevron: focus on its details' heading",
          {
            tag: /^h[1-3]$/,
            name: new RegExp(`^${names.linked} Details$`)
          }
        );
        const shownName = await page
          .locator(APP)
          .locator(drawn('c-elective-details [data-id="choice-name"] input'))
          .first()
          .inputValue()
          .catch(() => "");
        if (shownName !== CHECK_LINKED)
          results.fail(
            E,
            "Its linked choices shown",
            `"${CHECK_LINKED}" not shown (the name field holds "${shownName}").`
          );
        await axe("Electives, an offering's linked choices open");
        await editLinkedChoice(E);
        await axe("Electives, a linked choice edited");
        if (
          !(await tabTo(
            named(new RegExp(`^Close ${names.linked} Details$`), {
              tag: "button"
            }),
            { max: 60, back: true }
          ))
        )
          throw new Error("The details' Close was not reached with Tab.");
        await press("Enter", 800);
        await expectFocus(
          E,
          "Closing the details: focus back on the row's chevron",
          {
            tag: "button",
            name: new RegExp(`^${names.linked} Details$`)
          }
        );
        // Looks right (Greg's pick 2026-11-12, commit 9a013035: Guessed + Looks right, never
        // Proposed/Confirm; named "<activity>: Guessed. Looks Right") as the mock-up draws it:
        // faded out at rest, shown under the pointer or with the keyboard in its row (repo ADR
        // 0018 choice 15).
        const confirmShown = () =>
          page
            .locator(APP)
            .locator('button[data-id="end-action"]')
            .first()
            .evaluate((b) => Number(getComputedStyle(b).opacity));
        await page.mouse.move(2, 2);
        await pause(300);
        const atRest = await confirmShown();
        if (atRest === 0)
          results.pass(E, "Looks right at rest: not shown", "Opacity 0.");
        else
          results.fail(
            E,
            "Looks right at rest: not shown",
            `Opacity ${atRest}; expected 0.`
          );
        if (
          !(await tabTo(
            named(
              new RegExp(
                `^${names.proposed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: Guessed\\. Looks Right$`
              )
            ),
            { max: 30 }
          ))
        )
          throw new Error(
            `Looks right on ${names.proposed} was not reached with Tab.`
          );
        await pause(300);
        const focused = await confirmShown();
        if (focused === 1)
          results.pass(
            E,
            "Looks right with the keyboard on it: shown",
            "Opacity 1."
          );
        else
          results.fail(
            E,
            "Looks right with the keyboard on it: shown",
            `Opacity ${focused}; expected 1.`
          );
        await expectLive(
          E,
          "Looks right on a guessed elective: its save is said",
          new RegExp(`^${names.proposed} saved`),
          () => press("Enter", 3000)
        );
        // Looks right is gone once saved: the cursor stays in the row, on its first field, named
        // with the camp's Elective word since 9a013035 (once "Offering") (WCAG 2.4.3).
        await expectFocus(
          E,
          "Looks right on a guessed elective: the cursor on the row's first field",
          // The activity is typed into a box since 2026-11-10 (commit 7bddf4e4, c/namePick), once
          // a picklist's button.
          { tag: "input", name: /^Elective\b/ }
        );
        const mark = named(
          new RegExp(
            `^Seats for ${names.blank}: Choose how many seats "${names.blank}" has$`
          ),
          { tag: "button" }
        );
        if (!(await tabTo(mark, { max: 40 })))
          throw new Error(
            `The seats corner on ${names.blank} was not reached.`
          );
        await press("Enter", 400);
        await expectFocus(
          E,
          "The seats corner opened: the cursor stays on it",
          {
            tag: "button",
            name: new RegExp(`^Seats for ${names.blank}: `)
          }
        );
        await axe("Electives, the seats corner open");
        await press("Escape", 300);
        await expectFocus(E, "Escape: the cursor back on the corner", {
          tag: "button",
          name: new RegExp(`^Seats for ${names.blank}: `)
        });
      } finally {
        clearElectives();
      }
    }
  );
  await step(
    E,
    "Import a list and Download this list by keyboard",
    async () => {
      const names = seedElectivesSetup();
      try {
        await electivesImport(E, names);
      } finally {
        clearElectives();
      }
    }
  );
}

/**
 * An elective set on the week grid (repo ADR 0018 slice E5; decision 53.2), on Manual Build,
 * keyboard only: with the check's set seeded fresh (the page read again so it is in the season),
 * the drawer's first tile is the set; Enter picks it up with focus going to the grid; Space on an
 * Open cell puts it down, focus staying on that cell, which now reads "<set> (2)" (its
 * confirmed, open offerings: one with seats, one with seats not filled in; the proposed one is
 * not counted) with the set's mark (putting down is not said on its own, for a set as for any
 * activity: the focused cell's new name is what a screen reader reads); axe; Ctrl/Cmd+Z takes it
 * back, said. The set is deleted after.
 */
async function electivesOnGrid(openManual) {
  const S = "Manual Build";
  await step(S, "An elective set on the grid by keyboard", async () => {
    seedElectivesSetup();
    try {
      const origin = new URL(page.url()).origin;
      await page.goto(`${origin}${campTab()}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000
      });
      await page
        .locator(APP)
        .locator(drawn("c-menu"))
        .waitFor({ timeout: 60000 });
      await pause(3000);
      await openManual();
      if (await exists('[data-id="start-week"]')) {
        if (!(await tabTo(named(/^Start a Blank/))))
          throw new Error("Start not reached with Tab.");
        await expectLive(S, "Start a blank week: it is said", /Started/i, () =>
          press("Enter")
        );
      }
      const first = (await drawerNames(true))[0];
      if (first === CHECK_SET) {
        results.pass(S, "The drawer: elective sets first", `${first}.`);
      } else {
        results.fail(
          S,
          "The drawer: elective sets first",
          `The first tile is "${first}".`
        );
      }
      // "Check chugim, Elective set, 2 electives": the camp's Elective word, never "offering" on
      // screen (Greg's pick 2026-11-12, commit 9a013035; weekEditor.js electiveTiles).
      const tile = named(
        new RegExp(`^${CHECK_SET}, .* electives?, Elective set$`),
        {
          tag: "button"
        }
      );
      if (!(await tabTo(tile, { max: 200 })))
        throw new Error("The set's tile was not reached with Tab.");
      await press("Enter", 800);
      await expectFocus(S, "Picking up a set: focus goes to the grid", {
        inGrid: true
      });
      const open = (await gridCells()).find(isFreeOpen);
      if (!open) throw new Error("No Open cell to put the set in.");
      await focusCell(open.key);
      await press(" ");
      const label = `${CHECK_SET} (2)`;
      const end = Date.now() + 15000;
      let cell = null;
      while (!cell && Date.now() < end) {
        cell = (await gridCells()).find((c) => c.name === label);
        if (!cell) await pause(200);
      }
      // Putting down is not said (as for any activity): focus stays on the cell, which reads it.
      const focused = await focusedCellKey();
      if (cell && focused === cell.key) {
        results.pass(
          S,
          "Space puts the set down: focus stays on its cell",
          `Focus on ${cell.key}.`
        );
      } else {
        await shot(S, "Space puts the set down");
        results.fail(
          S,
          "Space puts the set down: focus stays on its cell",
          cell
            ? `Focus on ${focused || "no cell"}; the set is in ${cell.key}.`
            : `No cell reads "${label}".`
        );
      }
      const marked =
        cell &&
        (await shown('c-schedule-grid[data-id="edit-grid"]')
          .first()
          .locator(`[data-cell="${cell.key}"] .flag`)
          .count()) > 0;
      if (cell && marked) {
        results.pass(
          S,
          "The cell reads the set and its count, with its mark",
          `"${label}" in ${cell.key}.`
        );
      } else {
        await shot(S, "An elective set on the grid");
        results.fail(
          S,
          "The cell reads the set and its count, with its mark",
          cell ? "No mark before the name." : `No cell reads "${label}".`
        );
      }
      await axe(`${S}: an elective set on the grid`);
      await expectLive(
        S,
        "Ctrl+Z takes the set back: it is said",
        /^Undone: /,
        () => press("ControlOrMeta+z")
      );
    } finally {
      clearElectives();
    }
  });
}

/** The offerings' list in the file "Download this list" saves: [[heading, ...], [cell, ...]]. */
function downloadedRows(path) {
  const XLSX = require("xlsx");
  const book = XLSX.readFile(path);
  return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
    header: 1,
    defval: ""
  });
}

/**
 * The Electives rail's Import a list and Download this list (plan §6.2, ADR 0018 choice 19), by
 * keyboard: the download is the offerings in the list's layout; Import a list opens with focus
 * on its heading (axe); the download, edited (one offering's seats), is read back as that one
 * difference, Changed and Saved (said), and saved in the org; then a file of camper choices is
 * not read as electives: it says so, nothing is saved, focus on Import choices (axe), which
 * opens that screen with focus on its heading.
 */
async function electivesImport(E, names) {
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}${campTab({ preview: "electives" })}`, {
    waitUntil: "domcontentloaded",
    timeout: 60000
  });
  await page
    .locator(APP)
    .locator(drawn('[data-screen="electives"] c-editable-table'))
    .first()
    .waitFor({ timeout: 60000 });
  await pause(3000);
  await openFromMenu(E, /^Electives\b/);
  if (
    !(await tabTo(named(/^Download This List$/, { tag: "button" }), {
      max: 40
    }))
  )
    throw new Error("Download this list was not reached with Tab.");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    press("Enter", 500)
  ]);
  const rows = downloadedRows(await download.path());
  const heading = rows[0].slice(1).join(", ");
  const linked = rows.find((r) => r[0] === CHECK_SET && r[1] === names.linked);
  if (
    // "Guessed", never "Proposed" (Greg's pick 2026-11-12, commit 9a013035).
    heading === "Activity, Seats, Minimum, Guessed" &&
    linked &&
    Number(linked[2]) === 12
  )
    results.pass(
      E,
      "Download this list: the offerings in the list's layout",
      `${download.suggestedFilename()}: ${rows.length - 1} offerings; ${names.linked} with 12 seats.`
    );
  else
    results.fail(
      E,
      "Download this list: the offerings in the list's layout",
      `Headings "${rows[0].join(", ")}"; ${names.linked}'s row ${JSON.stringify(linked || null)}.`
    );
  if (
    !(await tabTo(named(/^Import a List$/, { tag: "button" }), {
      max: 10,
      back: true
    }))
  )
    throw new Error("Import a list was not reached with Tab.");
  await press("Enter", 800);
  await expectFocus(E, "Import a list: focus on its heading", {
    tag: /^h3$/,
    name: /^Import a List$/
  });
  await axe("Electives, Import a list open");
  const input = page
    .locator(APP)
    .locator(
      drawn('[data-screen="electives"] c-list-import input[data-id="file"]')
    );
  // The download, with one offering's seats changed.
  const edited = rows
    .map((r) => (r === linked ? [r[0], r[1], 14, r[3], r[4]] : r))
    .map((r) =>
      r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")
    )
    .join("\n");
  await input.setInputFiles({
    name: "check-offerings.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(edited, "utf8")
  });
  // "Use the file's" (Greg's pick 2026-11-12, commit 8f52423a; lists/plan.js changeAllLabel).
  // Waited for, not a set time: on a slow org Tab once went round before it was there (2026-12-27).
  await page
    .locator(APP)
    .getByRole("button", { name: /^Use the file's for all: 1 change$/ })
    .waitFor({ timeout: 30000 });
  await pause(500);
  if (
    !(await tabTo(
      named(/^Use the file's for all: 1 change$/, { tag: "button" }),
      { max: 60, anywhere: true }
    ))
  )
    throw new Error("Use the file's for all: 1 change was not reached.");
  await press("Enter", 600);
  // The button that says what saving does is on the rail, above the table, each count with its
  // kind (word walk W1, commit b340ae5b): "Change 1 elective", in the camp's Elective word.
  if (
    !(await tabTo(named(/^Change 1 Elective$/, { tag: "button" }), {
      max: 40,
      back: true
    }))
  )
    throw new Error("Save (Change 1 elective) was not reached with Shift+Tab.");
  await expectLive(E, "Import a list: Change 1 saved and said", /^Saved/, () =>
    press("Enter", 3000)
  );
  const seatsInOrg = () => {
    const logs = apex(`
Offering__c o = [SELECT Seats__c FROM Offering__c WHERE ElectiveSet__r.Name = '${CHECK_SET}' AND Activity__r.Name = '${names.linked}' LIMIT 1];
System.debug('A11Y_SEATS[' + o.Seats__c.intValue() + ']');
`);
    return /A11Y_SEATS\[(\d+)\]/.exec(logs);
  };
  const seats = seatsInOrg();
  if (seats && seats[1] === "14")
    results.pass(
      E,
      "Import a list: the change is in the org",
      `${names.linked}: 14 seats.`
    );
  else
    results.fail(
      E,
      "Import a list: the change is in the org",
      `${names.linked}: ${seats ? seats[1] : "not read"} seats; expected 14.`
    );
  // A file of camper choices: said, nothing saved, and Import choices offered.
  if (
    !(await tabTo(named(/^Close$/, { tag: "button" }), { max: 40, back: true }))
  )
    throw new Error("Close was not reached with Tab.");
  await press("Enter", 600);
  await expectFocus(E, "Close: focus back on Import a list", {
    tag: "button",
    name: /^Import a List$/
  });
  await press("Enter", 800);
  // What a choices file read as electives, or as choices, would save: the set's offerings and
  // their seats, the season's activities, campers and their choices. Read before and after.
  const campState = () => {
    const logs = apex(`
List<String> seats = new List<String>();
for (Offering__c o : [SELECT Activity__r.Name, Seats__c FROM Offering__c WHERE ElectiveSet__r.Name = '${CHECK_SET}' ORDER BY Activity__r.Name]) seats.add(o.Activity__r.Name + '=' + o.Seats__c);
Integer activities = [SELECT COUNT() FROM Activity__c WHERE Season__r.Camp__r.Name = '${CAMP}'];
Integer campers = [SELECT COUNT() FROM Camper__c WHERE Season__r.Camp__r.Name = '${CAMP}'];
Integer choices = [SELECT COUNT() FROM Preference__c WHERE Camper__r.Season__r.Camp__r.Name = '${CAMP}'];
System.debug('A11Y_STATE[' + String.join(seats, ';') + '|' + activities + '|' + campers + '|' + choices + ']');
`);
    // [^\]'] skips the line of Apex itself, which the log also echoes.
    const m = /A11Y_STATE\[([^\]']*)\]/.exec(logs);
    return m ? m[1] : null;
  };
  const before = campState();
  await input.setInputFiles({
    name: "check-choices.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(choicesSheet([names.linked, names.proposed]), "utf8")
  });
  // "Import choices", never "Bring in" on screen (Greg's pick 2026-11-12, commits 6ef16d90 and
  // 9a013035; listImport.html).
  await expectFocus(E, "A choices file: focus on Import choices", {
    tag: "button",
    name: /^Import Choices$/
  });
  const said = await page
    .locator(APP)
    .locator('[data-screen="electives"] [data-id="choices-file"]')
    .textContent();
  // Word walk W4 (commit ab2e9b0b) dropped "Nothing was saved." from the line: that nothing was
  // saved is read in the org instead (offerings, seats, activities, campers and choices as before).
  await pause(1500);
  const after = campState();
  if (
    /that file is camper choices, not electives\./.test(said) &&
    before &&
    after === before
  )
    results.pass(
      E,
      "A choices file: said, nothing saved",
      `${said.replace(/\s+/g, " ").trim()} The org unchanged: ${after}.`
    );
  else
    results.fail(
      E,
      "A choices file: said, nothing saved",
      `Said: "${said}"; the org before ${before}, after ${after}.`
    );
  await axe("Electives, a choices file given to Import a list");
  await press("Enter", 1500);
  await expectFocus(E, "Import choices: that screen, focus on its heading", {
    tag: /^h2$/,
    name: /^Import Choices$/
  });
}

// ---------- Bring in choices (electives slice E6; ADR 0017 choices 10 to 21) ----------

// The check's elective set (CHECK_SET, above): the Electives step deletes its own copy when done,
// and this one is made again once in the check camp's season with two of its activities.

/**
 * The check's elective set (made once): two of the camp's activities offered. Returns their names,
 * for the sheet the check brings in. Nothing about campers is made: the check brings none in.
 */
function seedElectives() {
  const logs = apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Season__c season = [SELECT Id FROM Season__c WHERE Camp__c = :camp.Id ORDER BY CreatedDate LIMIT 1];
List<Activity__c> activities = [SELECT Id, Name FROM Activity__c WHERE Season__c = :season.Id ORDER BY Name LIMIT 2];
List<ElectiveSet__c> sets = [SELECT Id FROM ElectiveSet__c WHERE Season__c = :season.Id AND Name = '${CHECK_SET}'];
if (sets.isEmpty()) {
  ElectiveSet__c item = new ElectiveSet__c(Season__c = season.Id, Name = '${CHECK_SET}');
  insert item;
  List<Offering__c> offerings = new List<Offering__c>();
  for (Activity__c activity : activities) {
    offerings.add(new Offering__c(ElectiveSet__c = item.Id, Activity__c = activity.Id, NoSeatLimit__c = true));
  }
  insert offerings;
}
System.debug('A11Y_OFFERED[' + activities[0].Name + '::' + activities[1].Name + ']');
`);
  // "::", not "|": the debug log writes a "|" inside a message as "&#124;".
  const offered = /A11Y_OFFERED\[([^\]']+?)::([^\]']+)\]/.exec(logs);
  if (!offered)
    throw new Error("The check's offerings were not reported back.");
  return [offered[1], offered[2]];
}

/** A choices sheet as a camp's form exports it: made-up names (docs/samples/choices/names.json). */
function choicesSheet([first, second]) {
  return [
    "Timestamp,Camper ID,Child's name,Chug choice 1,Chug choice 2,Anything we should know?,Parent email",
    `6/2 9:14,SYN-9001,Maya Fernwood,${first},${second},,made-up@example.com`,
    `6/2 9:20,SYN-9002,Eli Marblecrest,Photo club,${first},Prefers mornings,`,
    `6/3 8:31,SYN-9003,Ruby Pebblestone,"${first}, ${second}",,,`
  ].join("\n");
}

/**
 * Import choices, opened as a director does (slice E11): Elective seats from the menu, the
 * check's set and week chosen there, then Import choices in its Build menu, focus on that
 * screen's heading,
 * which starts on the same set and week (ADR 0018 choice 61). Then a sheet chosen, the three
 * cards walked with the keyboard (focus on each card's heading, axe on each), an unknown name
 * left out, the count said, then Cancel: nothing saved.
 */
async function bringInChoices() {
  const S = "Import choices";
  await step(S, "The cards, by keyboard", async () => {
    const offered = seedElectives();
    await page.goto(new URL(campTab(), page.url()).href, {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });
    await page
      .locator(APP)
      .locator(drawn("c-menu"))
      .waitFor({ timeout: 60000 });
    await pause(3000);
    await openFromMenu("Elective seats", /^Elective Seats\b/);
    await page
      .locator(APP)
      .locator(drawn("c-elective-seats"))
      .waitFor({ timeout: 60000 });
    await pause(1500);
    // The check's week, then its set, on Elective seats. The set picker says its choice once,
    // in the group named "Elective Set" (word walk 2026-11-12, commit 9f1bc218).
    await pickWeek();
    if (await tabTo(isSetPicker, { max: 10 })) {
      await chooseOption(new RegExp(`^${CHECK_SET}$`));
      await pause(1500);
    }
    // Import choices, in the rail's Build menu with Assign again (commit e4861fd5, the rail kept
    // to one row at 1440; electiveSeats.html), named so in Greg's words 2026-11-12 (commit
    // 6ef16d90), once a "Bring in choices" button.
    if (!(await openRailMenu(BUILD, { max: 20 })))
      throw new Error("Build was not reached with Tab.");
    if (!(await arrowTo(/^Import Choices$/)))
      throw new Error("Import Choices was not reached in Build.");
    await press("Enter", 3000);
    await expectFocus(S, "Opened from Elective seats: focus on its heading", {
      tag: /^h2$/,
      name: /^Import Choices$/
    });
    const setsShown = await page
      .locator(APP)
      .locator(drawn('c-choices-import [data-id="set"]'))
      .first()
      .evaluate(
        (p) => ((p.options || []).find((o) => o.value === p.value) || {}).label
      );
    const weekShown = await page
      .locator(APP)
      .locator(drawn('c-choices-import [data-id="week"]'))
      .first()
      .evaluate(
        (p) => ((p.options || []).find((o) => o.value === p.value) || {}).label
      );
    if (setsShown === CHECK_SET && weekShown === week)
      results.pass(
        S,
        "Opened from Elective seats: on the same set and week",
        `${setsShown}, ${weekShown}.`
      );
    else
      results.fail(
        S,
        "Opened from Elective seats: on the same set and week",
        `Set ${setsShown}, week ${weekShown}; expected ${CHECK_SET}, ${week}.`
      );
    await axe(`${S}: the start`);
    await page
      .locator(APP)
      .locator(drawn('c-choices-import input[data-id="file"]'))
      .setInputFiles({
        name: "check-choices.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(choicesSheet(offered), "utf8")
      });
    await expectFocus(S, "A sheet chosen: focus on card 1's heading", {
      tag: /^h3$/,
      name: /^How the Sheet Was Read$/
    });
    await axe(`${S}: 1 of 3`);
    if (!(await tabTo(named(/^That's right$/, { tag: "button" }), { max: 90 })))
      throw new Error("That's right was not reached with Tab.");
    await press("Enter", 800);
    await expectFocus(S, "That's right: focus on card 2's heading", {
      tag: /^h3$/,
      name: /^What Needs a Look$/
    });
    await axe(`${S}: 2 of 3`);
    if (
      !(await tabTo(named(/^Leave Out Photo club$/, { tag: "button" }), {
        max: 40
      }))
    )
      throw new Error("Leave out was not reached with Tab.");
    await press("Enter", 500);
    if (
      !(await tabTo(named(/^Next$/, { tag: "button" }), {
        max: 60,
        back: true
      }))
    )
      throw new Error("Next was not reached with Tab.");
    // "Ready to import." and "Nothing was imported." (Greg's words 2026-11-12, commit 6ef16d90).
    await expectLive(
      S,
      "Next: the count is ready, and said",
      /Ready to import/,
      () => press("Enter")
    );
    await expectFocus(S, "Next: focus on card 3's heading", {
      tag: /^h3$/,
      name: /^What Comes In$/
    });
    await axe(`${S}: 3 of 3`);
    if (
      !(await tabTo(named(/^Cancel$/, { tag: "button" }), {
        max: 20,
        back: true
      }))
    )
      throw new Error("Cancel was not reached with Tab.");
    await expectLive(
      S,
      "Cancel: nothing imported, and said",
      /Nothing was imported/,
      () => press("Enter")
    );
    await expectFocus(S, "Cancel: focus on Choose a file", {
      name: /^Choose a File$/
    });
  });
}

// ---------- Elective seats (electives slice E7; repo ADR 0018 choices 28 to 37) ----------

const SEATS_SET = "Check seats";
// The seats' state menu: "Chugim · Week 1: Draft", never "Committed" (Greg's pick 2026-11-12,
// commit 6ef16d90; electiveSeats.js stateName).
const DRAFT_MENU = /(^|: )Draft\b/;
/** Elective seats' set picker: its button says the set, its group "Elective Set" (commit 9f1bc218). */
const isSetPicker = (f) => f.tag === "button" && f.group === "Elective Set";
const SEATS_ACTIVITIES = ["Check seats archery", "Check seats drama"];

/** The seats check's set, run, campers and activities gone, and its cells taken off the draft. */
function clearSeats() {
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
List<ElectiveRun__c> runs = [SELECT Id, FinalSchedule__c FROM ElectiveRun__c WHERE ElectiveSet__r.Name = '${SEATS_SET}' AND Season__r.Camp__c = :camp.Id];
Set<Id> versions = new Set<Id>();
for (ElectiveRun__c run : runs) {
  if (run.FinalSchedule__c != null) versions.add(run.FinalSchedule__c);
}
delete runs;
delete [SELECT Id FROM Schedule__c WHERE Id IN :versions];
delete [SELECT Id FROM Camper__c WHERE Season__r.Camp__c = :camp.Id AND CamperNumber__c LIKE 'SYN-91%'];
for (ElectiveSet__c item : [SELECT Id FROM ElectiveSet__c WHERE Name = '${SEATS_SET}' AND Season__r.Camp__c = :camp.Id]) {
  for (Schedule__c draft : [SELECT Id FROM Schedule__c WHERE Program__r.Season__r.Camp__c = :camp.Id AND Status__c = 'Draft']) {
    List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
    for (ScheduleDays.DayGrid day : ScheduleDays.read(draft.Id)) {
      if (day.grid == null) continue;
      Boolean changed = false;
      for (Integer i = 0; i < day.grid.items.size(); i++) {
        if (day.grid.items[i].id != String.valueOf(item.Id)) continue;
        for (List<String> row : day.grid.rows) {
          for (Integer b = 0; b < row.size(); b++) {
            if (row[b] == String.valueOf(i + 1)) { row[b] = ''; changed = true; }
          }
        }
      }
      if (changed) {
        day.grid.dropUnusedItems();
        saves.add(new ScheduleDaySaves.DaySave(day.day, day.grid, day.revision));
      }
    }
    if (!saves.isEmpty()) ScheduleDaySaves.write(draft.Id, saves);
  }
  delete item;
}
delete [SELECT Id FROM Activity__c WHERE Season__r.Camp__c = :camp.Id AND Name IN ('${SEATS_ACTIVITIES.join("','")}')];
`);
}

/**
 * The seats check's camp: two activities with no place (so Finalize finds nothing double-booked
 * of theirs), "Check seats" offering both (no limit, and 1 seat), placed in the last time block of
 * the first day of the check week's Manual Build draft for its first bunk, and a committed run of
 * three made-up campers in that bunk, each choosing both. Returns the first activity's name.
 */
function seedSeats() {
  clearSeats();
  apex(`
Camp__c camp = [SELECT Id FROM Camp__c WHERE Name = '${CAMP}' LIMIT 1];
Season__c season = [SELECT Id FROM Season__c WHERE Camp__c = :camp.Id ORDER BY CreatedDate LIMIT 1];
Week__c week = [SELECT Id, Name FROM Week__c WHERE Season__c = :season.Id AND Name = '${week}' LIMIT 1];
Schedule__c draft = [SELECT Id FROM Schedule__c WHERE Week__c = :week.Id AND Status__c = 'Draft' AND Origin__c = 'Manual' LIMIT 1];
List<Activity__c> activities = new List<Activity__c>();
for (String name : new List<String>{ '${SEATS_ACTIVITIES.join("', '")}' }) {
  activities.add(new Activity__c(Season__c = season.Id, Name = name, Length__c = 1, TimesPerWeekMin__c = 0, TimesPerWeekMax__c = 1, Priority__c = 'Low', GroupsAtOnce__c = 1));
}
insert activities;
ElectiveSet__c item = new ElectiveSet__c(Season__c = season.Id, Name = '${SEATS_SET}');
insert item;
insert new List<Offering__c>{
  new Offering__c(ElectiveSet__c = item.Id, Activity__c = activities[0].Id, NoSeatLimit__c = true),
  new Offering__c(ElectiveSet__c = item.Id, Activity__c = activities[1].Id, Seats__c = 1)
};
ScheduleDays.DayGrid day = ScheduleDays.read(draft.Id)[0];
day.grid.items.add(new ScheduleGrid.Item('E', item.Id, '${SEATS_SET}'));
Integer last = day.grid.blocks.size() - 1;
day.grid.rows[0][last] = String.valueOf(day.grid.items.size());
ScheduleDaySaves.write(draft.Id, new List<ScheduleDaySaves.DaySave>{ new ScheduleDaySaves.DaySave(day.day, day.grid, day.revision) });
Id groupId = Id.valueOf(day.grid.groups[0].id);
List<Camper__c> campers = new List<Camper__c>{
  new Camper__c(Season__c = season.Id, Name = 'Maya Fernwood', CamperNumber__c = 'SYN-9101'),
  new Camper__c(Season__c = season.Id, Name = 'Eli Marblecrest', CamperNumber__c = 'SYN-9102', ParentComments__c = 'Prefers mornings.'),
  new Camper__c(Season__c = season.Id, Name = 'Ruby Pebblestone', CamperNumber__c = 'SYN-9103')
};
insert campers;
ElectiveRun__c run = new ElectiveRun__c(Season__c = season.Id, Name = '${SEATS_SET} · ' + week.Name, ElectiveSet__c = item.Id, Week__c = week.Id, Schedule__c = draft.Id, Status__c = 'Committed', Revision__c = 1);
insert run;
String choices = '[{"n":"A","a":"' + activities[1].Id + '","r":1,"k":"ranked"},{"n":"B","a":"' + activities[0].Id + '","r":2,"k":"ranked"}]';
List<Preference__c> prefs = new List<Preference__c>();
for (Camper__c camper : campers) {
  prefs.add(new Preference__c(ElectiveRun__c = run.Id, Camper__c = camper.Id, Group__c = groupId, Choices__c = choices));
}
insert prefs;
`);
  return SEATS_ACTIVITIES[0];
}

/**
 * Elective seats (electives slice E7), opened from the menu (slice E11): focus on its heading; the check's set and week chosen by keyboard (axe); Assign Seats
 * said, then the counter and Finalize there (axe); a cell's roster opened with Enter, focus on its
 * heading (axe); the padlock pressed with Space, said; Escape back on the cell; By Camper (axe);
 * Finalize, from the state menu, said (or, if the
 * camp's own week is double-booked at that time, its refusal said). Everything it made is deleted
 * after.
 */
async function electiveSeats() {
  const S = "Elective seats";
  await step(
    S,
    "Assign, the roster, the padlock and Finalize, by keyboard",
    async () => {
      const first = seedSeats();
      try {
        // From the menu since slice E11 (ADR 0018 choice 59), as a director arrives.
        const address = new URL(campTab(), page.url()).href;
        await page.goto(address, {
          waitUntil: "domcontentloaded",
          timeout: 60000
        });
        await page
          .locator(APP)
          .locator(drawn("c-menu"))
          .waitFor({ timeout: 60000 });
        await pause(3000);
        await openFromMenu(S, /^Elective Seats\b/);
        await page
          .locator(APP)
          .locator(drawn("c-elective-seats"))
          .waitFor({ timeout: 60000 });
        await pause(1500);
        await pickWeek();
        // Said once, in its group "Elective Set" (word walk 2026-11-12, commit 9f1bc218).
        // A camp with one set has nothing to pick: its name stands there as plain words.
        const rail = page.locator(APP).locator(drawn("c-elective-seats"));
        const plain = rail
          .locator('[data-id="set-name"]')
          .filter({ hasText: new RegExp(`^${SEATS_SET}$`) });
        const picker = rail
          .getByRole("group", { name: "Elective Set" })
          .getByRole("button");
        if ((await picker.count()) || (await plain.count()) !== 1) {
          if (!(await tabTo(isSetPicker, { max: 20 })))
            throw new Error("The set picker was not reached with Tab.");
          await chooseOption(new RegExp(`^${SEATS_SET}$`));
          await pause(2500);
        }
        await axe(`${S}: the start`);
        if (
          !(await tabTo(named(/^Assign Seats$/, { tag: "button" }), {
            max: 40
          }))
        )
          throw new Error("Assign Seats was not reached with Tab.");
        await expectLive(
          S,
          "Assign Seats: how it went is said",
          // "10 of 10 placed." (Greg's words 2026-11-12, commit 6ef16d90).
          /^\d+ of \d+ placed\.$/,
          () => press("Enter")
        );
        await axe(`${S}: By offering`);
        if (
          !(await tabTo(named(new RegExp(`^${first}, `), { tag: "button" }), {
            max: 60,
            back: true
          }))
        )
          throw new Error("A cell was not reached with Tab.");
        await press("Enter", 800);
        // The roster is a full screen (c/electiveTime), over everything, with an h2.
        await expectFocus(S, "A cell opened: focus on its roster's heading", {
          tag: /^h2$/,
          name: new RegExp(`^${first} · `)
        });
        await axe(`${S}: the roster, full screen`);
        if (!(await tabTo(named(/^Lock /, { tag: "button" }), { max: 20 })))
          throw new Error("The padlock was not reached with Tab.");
        await expectLive(
          S,
          "The padlock locks a seat: it is said",
          /^Locked /,
          () => press(" ")
        );
        await press("Escape", 800);
        await expectFocus(
          S,
          "Escape: back on the cell that opened the roster",
          {
            tag: "button",
            name: new RegExp(`^${first}, `)
          }
        );
        if (
          !(await tabTo(named(/^By Camper$/, { tag: "button" }), {
            max: 60,
            back: true
          }))
        )
          throw new Error("By Camper was not reached with Tab.");
        await press("Enter", 800);
        await axe(`${S}: By camper`);
        // Finalize is a row of the state menu (named "Finalize, <set> · <week>: Draft").
        if (!(await openRailMenu(DRAFT_MENU, { max: 40 })))
          throw new Error("The state menu was not reached with Tab.");
        if (!(await arrowTo(/^Finalize$/)))
          throw new Error("Finalize was not reached with the arrow keys.");
        await expectLive(
          S,
          "Finalize: done, or why not, is said",
          /^Finalized: |^Not finalized\. /,
          () => press("Enter")
        );
        await seatsDownloadsAndClear(S);
      } finally {
        clearSeats();
      }
    }
  );
}

/**
 * The downloads and end-of-season Clear (electives slice E10; ADR 0018 choices 51 to 58), after
 * Finalize: the state menu (Download once final) opened by keyboard (axe), or, if Finalize was
 * refused, the run's menu saying Download comes after Finalize; then Clear…, a row of the Build
 * menu, focus on its heading (axe), one week picked, axe, and Escape back on Build. It never
 * presses Clear and downloads nothing.
 */
async function seatsDownloadsAndClear(S) {
  await pause(1500);
  // The state menu ("Download, <set> · <week>: Final" once final, else the run's "...: Draft") holds
  // Download as a submenu; Clear is a row of the Build menu.
  const menu = await openRailMenu(/^Download\b|(^|: )(Draft|Final)\b/, {
    max: 40
  });
  if (!menu)
    throw new Error("The Download or run menu was not reached with Tab.");
  const final = /Final\b/.test(menu.name);
  await axe(final ? `${S}: the Download menu` : `${S}: the run's menu`);
  await press("Escape", 500);
  if (!(await openRailMenu(/^Build\b/, { max: 40 })))
    throw new Error("The Build menu was not reached with Tab.");
  if (!(await arrowTo(/^Clear…/)))
    throw new Error("Clear was not reached with the arrow keys.");
  await press("Enter", 2500);
  await expectFocus(S, "Clear: focus on its heading", {
    tag: /^h2$/,
    name: /^Clear /
  });
  await axe(`${S}: Clear, the whole season`);
  if (!(await tabTo(named(/^Week /, { tag: "button" }), { max: 10 })))
    throw new Error("The week was not reached with Tab.");
  await press("Enter", 500);
  await axe(`${S}: Clear, one week`);
  await press("Escape", 800);
  await expectFocus(S, "Escape: back on the Build menu Clear came from", {
    tag: /^button$/,
    name: /^Build\b/
  });
}

/** The org's namespace, and our components' tags and the tab's address with it. */
function readNamespace() {
  try {
    NAMESPACE = orgNamespace(ORG);
  } catch (e) {
    say(`${e.message} (is it expired? scripts/renew-test-org.sh)`);
    process.exit(1);
  }
  APP = drawn(APP_NAME);
}

async function main() {
  refuseInCi();
  refuseWhileCiRuns();
  readNamespace();
  week = seedCamp();
  const leftovers = clearLeftovers();
  if (leftovers)
    say(
      `Deleted ${leftovers} record(s) an earlier run of the check left behind.`
    );
  guessed = seedGuess();
  seedPlacedWeek();
  if (!only) seedHandEvent();
  const url = signInUrl();
  const browser = await chromium.launch({
    channel: "chrome",
    // Lets the check ask Chrome for a clean-up before Roots' first trips (collectGarbage).
    args: ["--js-flags=--expose-gc"],
    headless: !headed
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }
  });
  // What our components' tags start with, for the checks that look inside the page itself.
  // window.__own(selector) writes a selector naming our components (c-lock) so it matches them
  // drawn either way, and window.__isOwn(el, "editable-table") tests a tag the same way.
  await context.addInitScript(
    `(() => {
      const ownTagsFor = ${ownTagsFor.toString()};
      const isOwnTag = ${isOwnTag.toString()};
      const prefix = ${JSON.stringify(tagPrefix(NAMESPACE))};
      window.__own = (selector) => ownTagsFor(selector, prefix);
      window.__isOwn = (el, name) => isOwnTag(el.tagName, name, prefix);
    })();`
  );
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  let commit = "unknown";
  try {
    commit = run("git", ["rev-parse", "--short", "HEAD"]).trim();
  } catch {
    // Not in a git checkout: the report says unknown.
  }
  try {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page
        .locator(APP)
        .locator(drawn("c-menu"))
        .waitFor({ timeout: 60000 });
    } catch {
      throw new Error(
        "Could not open the Shoresh Scheduling tab in the test org."
      );
    }
    await pause(3000);
    // Camp picker: shown only when the org has several camps.
    if (await exists('lightning-combobox[data-id="camp"]')) {
      await step("Camp setup", `Choose ${CAMP}`, async () => {
        if (!(await tabTo(named(/^Camp\b/, { tag: "button" }), { max: 40 }))) {
          throw new Error("The Camp picker was not reached with Tab.");
        }
        await chooseOption(new RegExp(`^${CAMP.replace(/[()]/g, "\\$&")}$`));
        await pause(4000);
      });
    }
    const openManual = async () => {
      await openFromMenu("Manual Build", /^Manual Build/);
      await pickWeek();
    };
    const openGenerated = async () => {
      await openFromMenu("Generated Schedule", /^Generated Schedule/);
      await pickWeek();
    };
    if (only === "settings") {
      await step(
        "Camp setup",
        "Settings: what Shoresh has learned, one running list",
        settingsList
      );
      await step("Settings", "About and Legal", aboutLegal);
    } else if (only === "roots") {
      // Roots' axe check and the season form (its date pickers), for a change to either.
      await step("Camp setup", "Roots", async () => {
        if (!(await tabTo(isMenuLink(/^Roots/)))) {
          throw new Error("The menu was not reached with Tab.");
        }
        await press("Enter", 1500);
        await expectFocus("Roots", "Open from the menu: focus on the heading", {
          tag: /^h[1-3]$/,
          name: /^Roots$/
        });
        await axe("Roots");
      });
      await step(
        "Camp setup",
        "Season details: a blank name says why, readably",
        seasonError
      );
    } else if (only === "publish") {
      // Publish and Unpublish on their own: the week is opened and started first, as the whole
      // run does, since the question needs a week with a schedule.
      await step("Manual Build", "Open", openManual);
      await step("Manual Build", "Start the week (when not started)", () =>
        startBlankWeek("Manual Build")
      );
      await publish("Manual Build", openManual);
    } else if (only === "locks") {
      await generated(openGenerated);
    } else if (only === "lists") {
      await step(
        "Camp setup",
        "Groups: Import a list laid into the table",
        listIntoTable
      );
      await step(
        "Camp setup",
        "Groups: cells pasted into Import a list",
        pasteIntoTable
      );
      await step(
        "Camp setup",
        "Programs: Import a list laid into the table",
        programsListIntoTable
      );
      await step(
        S_EVENTS,
        "Import a list and Download this list by keyboard",
        async () => {
          seedSpecialListEvent();
          try {
            await specialListIntoTable();
          } finally {
            clearSpecialListEvent();
          }
        }
      );
      await step(
        "Electives",
        "Import a list and Download this list by keyboard",
        async () => {
          const names = seedElectivesSetup();
          try {
            await electivesImport("Electives", names);
          } finally {
            clearElectives();
          }
        }
      );
    } else if (only !== "electives" && only !== "seats") {
      await campSetup();
      await manualBuild(openManual);
      await generated(openGenerated);
      await versions("Manual Build", openManual);
      await versions("Generated Schedule", openGenerated);
      // Update to match setup before Publish, so a refusal there can't come from publishing.
      await changeSetup();
      await updateToMatch("Manual Build", openManual);
      await updateToMatch("Generated Schedule", openGenerated);
      await publish("Manual Build", openManual);
      await publish("Generated Schedule", openGenerated);
      await schedulesPage();
      await schedulesRain();
      await scheduleDoor();
    }
    if (
      only !== "lists" &&
      only !== "seats" &&
      only !== "settings" &&
      only !== "roots" &&
      only !== "publish" &&
      only !== "locks"
    ) {
      await electives();
      await electivesOnGrid(openManual);
    }
    if (!only) {
      await bringInChoices();
    }
    if (only === "seats") {
      // The seats are placed in the week's Manual Build draft, which the whole run has by now.
      await step("Manual Build", "Open", openManual);
      await step("Manual Build", "Start the week (when not started)", () =>
        startBlankWeek("Manual Build")
      );
    }
    if (!only || only === "seats") {
      await electiveSeats();
    }
  } finally {
    if (!only) {
      try {
        clearHandEvent();
      } catch (e) {
        say(`The hand's made-up event could not be deleted: ${e.message}`);
      }
    }
    const version = browser.version();
    await browser.close();
    // What this run's steps left in the camp goes now, after a failure too, not only at the start
    // of the next run (a person's own records stay: clearLeftovers matches names letter for letter).
    try {
      const left = clearLeftovers();
      if (left) say(`Deleted ${left} record(s) this run left behind.`);
    } catch (e) {
      say(`The run's leftovers could not be deleted: ${e.message}`);
      results.fail(
        "Clean-up",
        "What this run left in the check's camp is deleted",
        e.message.split("\n")[0]
      );
    }
    // axe must have reported on every screen this mode visits: a missing one is a failure, not
    // a screen that quietly went unchecked.
    for (const screen of missingAxeScreens(results, only)) {
      results.fail(
        screen,
        "axe",
        "axe did not report on this screen (the step before it stopped, or axe itself failed)."
      );
    }
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(
      reportPath,
      renderReport(results, {
        date: today,
        commit,
        browser: `Google Chrome ${version}${headed ? "" : " (headless)"}`,
        axeVersion: results.axeVersion || "not run",
        camp: CAMP,
        week
      })
    );
  }
  say(
    `${results.count("pass")} passed, ${results.count("fail")} failed, ${results.count("not run")} not run.`
  );
  say(`Report: ${reportPath}`);
  if (shotCount) say(`Screenshots of each failure: ${shotsDir}`);
  // Red when anything failed or was not run: a green exit means every step ran and passed.
  if (results.count("fail") || results.count("not run")) process.exitCode = 1;
}

main().catch((e) => {
  say(`The check stopped: ${e.message}`);
  process.exit(1);
});
