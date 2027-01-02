# Changelog

What changed in Shoresh, in a camp director's words. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Shoresh has no released version yet, so
everything is under Unreleased; each batch adds its line (`docs/ci-setup.md`, "Changes go in as
batches"). Changes before batching began (2026-11-24) are in the project's build log.

## [Unreleased]

### Added

- Online, on a camp's own site (which is not online yet), an admin can save the whole camp to a file
  from Settings and put it back from one. The file holds campers' names (2027-01-02).
- Online, a camp that is opening shows the page's outline and a bar that fills, and says when the
  connection is slow or Shoresh didn't open. Elective Seats and a slow save show the same way that
  something is on its way (2027-01-01).
- Setup's Needs a Look names a fixed or recurring activity whose time block belongs to another program or is
  blank, and a new special day lists it among what it did not copy, instead of leaving it out
  without a word (2026-12-28).
- Filter under a week can show only the activities short of their goal, each with how far; the
  "3 short" beside it is gone (2026-12-25).
- Your AI can look up a support code and explain it, and problems only the AI met get a code too
  (2026-11-29, #615 in #617).
- Your AI can bring in last year's schedule from a PDF through Import last year (2026-11-27,
  #555 in #556).
- Areas of camp: a location can have an area, and Shoresh notes which bunks change area
  two or more times in a day (2026-11-27, #552 in #553; a note apart from the Why list since 2026-12-25).
- Who leads an activity: a Staff members list, Who leads it on each activity, prints and Excel by
  staff member, and the Why list names a person leading two activities at once (2026-11-26 and
  27, #548 in #549, #550 in #551).
- When an activity runs: a grid of days by time blocks on each activity, which Generate respects
  (2026-11-26, #539 in #543).
- A Shoresh skill for any camp's AI, shipped with the connector (2026-11-28, #594 in #598).
- Settings › Connect your AI shows the admin where to set how long a person's AI stays signed in
  (2026-11-28, #592 in #593).
- The connector you download carries its licence notices, and Settings › Legal credits what it
  bundles (2026-11-26, #537 in #543).

### Changed

- A large camp on its own site, which is not online yet, opens and saves faster: electives' seats and choices come
  when a screen shows them (2027-01-01).
- The schedule screens open with the left menu folded to icons, so the grid has more room: Roots,
  Camp, Activities & Events, then each schedule screen, the one shown raised, each named on hover.
  The arrow at its foot opens the full menu; setup screens open with it full, as before. When the
  schedule can be updated to match setup, the folded menu shows Update to Match Setup (2026-12-30).
- The bar above a schedule shares its free width evenly between its groups, and Build and Edit sit
  together, instead of bunching them on the left (2026-12-30).
- Elective Seats draws no brown dot any more, only the one on the green button when the schedule changed
  since the seats were finalized: Build, its lists, a seat cell, a camper with no seat and the
  elective opened over the board say what is the matter in words, as before (2026-12-28).
- Generated Schedule: a cell you change by hand is no longer locked. Rebuild still keeps it, you can
  change it again without unlocking it, and it shows no padlock; only a cell you lock yourself does.
  Weeks saved before keep the locks they have (2026-12-28).
- Generated Schedule: a paste, a special event, an elective set or a rainy day put over cells you had
  changed by hand says so, and Apply to other weeks names them before you say yes (2026-12-28).
- Elective downloads and Print Rosters now tell a screen reader that the file is being made, and the
  Campers file says, after it downloads, how many campers it left out because their choices couldn't be
  read (the Full Report names them). The files' headings and the schedules sheet use your own word for
  a camper, where Import choices can still read the Campers file back (2026-12-28).
- Elective Seats: picking another week, schedule or version takes the seats on screen away at once, so
  Finalize, Assign and Clear can only act on the week you see named, even when the one you picked is
  slow to open or can't be opened (2026-12-27, #918).
- Elective Seats' downloaded Summary says "6th choice" for a sixth choice or later, as the screen does,
  not "Choice 6 choice" (2026-12-27, #916 in #917).
- A change is finished on the week or special schedule it was made on before another one opens, so it
  never lands on, or is lost to, the next; if it couldn't be made, that is said by name (2026-12-27).
- Roots: the worksheet bar keeps every button in the window from a phone to a wide screen, on one row
  on a laptop once no import questions are left, and the cards at the bottom read aloud with their
  words apart (2026-12-26).
- Special Events' details panel looks like the ones on Activities and Electives (2026-12-26).

- Headings, buttons, tabs and menu names capitalize each word on every screen, Shoresh's own names
  like Time Blocks and Elective Seats included; a word your camp typed stays as you typed it. The
  cards at the bottom of Roots say aloud the words they show (2026-12-26).
- Roots: a week that is set up is a filled bar, darker once it has a schedule, so a finished set of
  weeks no longer looks empty; a generated schedule shows its activities on its card, and leads the
  Schedules pile when it is the one with a schedule. A week counts as having a schedule only once
  something is placed in it, so one generated and then cleared with Start over does not (2026-12-26).

- Schedule screens (Generated Schedule, Manual Build, a special day's or event's schedule) draw no
  dot except Publish's "changed since published": the Build menu's problem rows, the drawer's tiles, the
  Match To Setup entry and the not-placed and left-out lists say it in plain words instead
  (Greg, 2026-12-26).

- The chosen row of a menu on the bar (Week, the views, Build's options) carries the check mark the
  left menu uses, not a green dot; "Changed since: setup" is also the first line in Build's list of
  things to look at, and opens Update to match setup; a special day's "Overlaps another Period" and
  "Same name as another" are never cut off by a long name (2026-12-26).

- Every screen now follows the one look: the same type, colours and spacing, buttons that stand on
  their own are 32 px tall at every window width, and a focus ring stays visible in Windows high
  contrast mode (2026-12-26).
- An elective closed for a week is offered at no time that week. When Assign is pressed again, its
  campers are placed by their own next choices, and nobody else moves; a camper with no choice left
  is Not Placed. Build lists who moved. Finalized seats never change (2026-12-25).
- Elective Seats and Clear use the schedule's own bar and grid. An elective opens over the whole
  screen with its campers' names, Not Placed on the left and the other electives along the bottom;
  a camper's name shows what they asked for and where they are (2026-12-25).
- Undo and Redo work on Elective Seats, for moves and locks made by hand (2026-12-25).
- On a schedule, bunk names and times stay in view as a week scrolls, and long names show whole
  (2026-12-25).
- When all else is equal, Generate gives a bunk the same activity on back-to-back days less often, then
  changes its area less often (2026-12-25).
- The sample camp in Getting started has a day that ends at 4:00 PM, every day of its week (2026-12-25).
- Every schedule's bar is one line that fits its window: Week, Days, Daily, Bunk and Activity, then
  Build, Edit and Publish as menus. Edit holds undo (a Rebuild's and a Start Over's too), copy,
  locks and clear; Publish also holds Print, Excel and Versions; Build holds the Why list, and
  Movement: each bunk's changes of area, its days on a click (2026-12-25).
- An activity that's off this week keeps its location when Generate builds the week around its
  locked cell, and when Fill the open cells fills around it, locked or not, so nothing else is put
  there (2026-12-11).
- When Clear is held up by elective seats left on an earlier published schedule, in a season of
  several programs its steps name the week with that program ("Publish Week 1 (Teens), then
  finalize, then clear."), and so does what your AI reads of those seats (2026-12-11).
- An elective counts as one group at its location for each division taking it, not one for every
  bunk, so six bunks sharing Archery no longer fill a field six times over, and Finalize no longer
  calls it double-booked; a location electives really do overfill is listed while you build the
  week (2026-12-11).
- Your AI app can now tell which of Shoresh's actions only read and which change something, so it
  no longer has to ask you before just looking; Shoresh's own questions stay the same (2026-12-11,
  #712 in batch 2026-12-11).
- Manual Build's Apply to other weeks works for every camp, Monday onto Monday, not only camps
  with numbered days (2026-12-10, #709 in batch 2026-12-10-3).
- The app is called Shoresh Scheduling in the App Launcher, on its tab and in Flow Builder
  (2026-12-10, #710 in batch 2026-12-10-3).
- Your AI says the same thing whenever a name finds nothing or more than one: there is no such
  thing, here are the ones there are. A remembered answer spelled exactly as the AI said wins over
  a look-alike, and a schedule download also finds a choice by its menu label, like "Pottery
  (removed)" (2026-12-10, #706 in batch 2026-12-10-2).
- After an import, your AI now says what the screen says: rows it couldn't read ("Not imported"),
  rows saved without their rain plan or a deleted place, and which hand-changed choices were kept
  (2026-12-10, #698 in batch 2026-12-10-1).
- When more than one elective is over its seats, Finalize names the first one the seat list shows
  (earliest time, then A to Z); your AI's seat moves and locks use far less memory at a large camp
  (2026-12-10, #702 in batch 2026-12-10-1).
- Shoresh keeps the record of each send to your other systems for 90 days, then clears it on its
  own the next time a send goes out, in every season the sending user can see. It always keeps each season's latest sends
  (all Settings looks at) and the last send of each thing to each place, so Settings shows failed
  sends just as before. Support codes' details are kept for good (2026-11-30).
- Two groups with the same name are told apart by their division: column headers, the Why list,
  prints, Excel and your AI's answers (2026-11-28 and 29, #611 and #612 in #613, #614 in #617).
- An elective set says which groups its time is for and can run over a double period
  (2026-11-27, #572 in #573).
- Clear day and Clear week keep the week in Versions first, and show what they will take off
  and wait for Clear, on the screen and through your AI (2026-11-26, #538 and #542 in #543).
- Imports read real camps' schedules better: notes under a grid, sheets named for groups, rooms
  on a second line asked rather than assumed, and activities that run only in some weeks
  (2026-11-27, #571, #577, #582, #584).
- Your AI asks first, with Shoresh's own preview, before replacing work you did by hand
  (2026-11-25, #485 in #489).

### Fixed

- Import Choices: the sheet's columns take the room their words need, so a label is never cut, and a
  long file name ends in "…", whole when you point at it. In a window zoomed to 400%, the file's name
  wraps and shows whole, in Import Last Year too (2026-12-31).
- On a schedule, the name in a wide cell scrolled partly out of view stays in the middle of the part you
  can see, in browsers that can do it (2026-12-31).
- Your AI can no longer do more than it was asked by a slip: something an action doesn't take (one
  group sent with Rainy Day, one day with Start Over) is refused and named, where before it was
  dropped and the whole camp or week changed (2026-12-31).
- When seats your AI assigned were saved but couldn't be counted again, it is told they were saved
  (2026-12-31).
- Online, Elective Seats no longer says a change that was made wasn't, and a change refused after your
  own save couldn't be read back is no longer blamed on someone else; Undo keeps its steps on the
  other cells (2026-12-31).
- A large camp's Assign, Finalize or Clear that was just finishing is no longer shown as "stopped
  before the end" (2026-12-30).
- The side menu folds to a strip of icons, and the schedule's bar spreads across the width with even
  gaps. A message with a button always shows whole (2026-12-31).
- Setup: a new row that gets no answer is never sent twice. The list is read again first, and what you
  typed comes back only if the row isn't there (2026-12-31).
- What Shoresh Has Learned: the keyboard's cursor stays on the button you pressed while it works
  (2026-12-31).
- Online, a change to the week that was saved is no longer said to be unsaved when the page can't
  read the answer: it says "Done, but the screen couldn't show it yet. Reload the page.", and the
  change is never sent twice (2026-12-30).
- Online, a message like "Saved." no longer covers the title of an open dialog: dialogs over the
  page keep a place above them for it (2026-12-30).
- After a very large Clear, Elective Seats says how many campers really went, with a comma in
  thousands (2026-12-30).
- Clear on Elective Seats no longer says Final for a week whose seats were never assigned or
  finalized: its Draft / Final is left empty (2026-12-30).
- In Clear on Elective Seats, the Elective Sets and Linked Choices labels capitalize each word; a
  camp's own words stay as typed (2026-12-30).
- Elective Seats: Clear says how far its own week got and how it ended. A big Clear of Week 1 left
  stopped no longer shows as the "stopped after 4,500 of 9,000" of a later Clear of Week 2, whether
  that one finished or is still going; each week keeps its own count, Week 1 stays shown as half
  cleared, and pressing Clear is refused while any week's is still going. The whole season names the
  week, and your AI is told each week's by name (2026-12-28).
- Elective Seats: a Clear of a very large season (thousands of campers) now finishes, takes the
  campers a part at a time, and a save that Salesforce stopped partway no longer blocks every
  Clear. When there are too many campers with no seats for one go, it says "Cleared 3,000 of 4,500
  campers. Press Clear again for the rest." and Clear stays on the menu until they are gone, also after the screen is opened again
  (2026-12-28).
- Generated Schedule and Manual Build: when someone else has already made the change you make, you are
  told "Already done." and Undo no longer takes their change out (2026-12-30, #947).
- Generated Schedule: when you choose Use Yours over a cell someone else locked, then Undo, their lock
  comes back with their activity, so Rebuild keeps it (2026-12-28, #934).
- Build's list counts every Open cell. It counted only those with a reason to show, so it could say
  "1 Open" for a week with 34 (2026-12-28, #934).
- Your AI says a week needs a look exactly when the screen marks it: also for Open cells with no reason
  listed, and no longer for a Manual Build week that is only unfinished (2026-12-28, #934).
- Rosters downloads no longer fail with "Nothing was downloaded." when two electives' names differ only
  by a character Excel won't take in a sheet name, like "Arts/Crafts" and "Arts Crafts" (2026-12-28).
- A download or Print Rosters that finishes after you have opened another week now says which week it was
  for, and no longer moves your place on the screen you are on (2026-12-28).
- Dragging a camper onto an elective, or files onto an import, works every time, also let go quickly or
  between two electives (2026-12-27).
- When you switch quickly between camps, seasons, weeks or saved versions, the one you chose is the
  one you see: a slow answer or failure from the one you left no longer shows over it. A
  question, an Undo, open details or a file for the camp or season you left never acts on the next.
  While your own change is being saved (a season created, copied, deleted, archived or brought back,
  an import, a week built or published, elective seats) the camp and season pickers wait and say
  so, and if a link opened another season meanwhile you are still told how it went. A change of
  yours that wasn't saved stays said until you close it or do it again (2026-12-27, #920).
- Elective Seats: "Couldn't open…" goes once seats do open, instead of staying over seats it isn't
  about (2026-12-27, #927).
- Elective Seats keeps working when a camper is withdrawn in your other system while you have their name
  open in an elective: their panel closes and the rest stays. Before, the whole screen stopped
  (2026-12-28, #940).
- Elective Seats: when the seats you were told to Assign Again are deleted in another tab, a keyboard user
  stays on the message instead of losing their place (2026-12-28, #940).
- Elective Seats: Assign Again is offered only beside the message it answers, no longer beside an Undo
  that couldn't be done (2026-12-28, #939).
- Clear on Elective Seats: when you press Cancel while it is clearing, or open another week from Roots, the
  screen says how the Clear ended, also in a big season, where it takes a while. Before, a Clear that
  failed then said nothing, and opening another week stopped the whole screen (2026-12-28).
- Dragging an activity, event or elective set from the bar under a week lands every time, also let go
  between two cells or by finger. Nothing on the screen jumps: a click on the bar no longer scrolls
  the week, a lock no longer makes its row taller, and the bar's activities keep their places while
  you work. A drag lets go of anything picked up before it. With a cell chosen, just start typing an
  activity's name to put it there (2026-12-27).
- Elective Seats no longer says a camper in no bunk can't have a linked choice whole when they were
  given it (2026-12-27).
- Roots: Undo Last Import stays whole in the window on a small laptop while an import question is
  left (2026-12-27, #901).
- A camp word typed in all capitals that ends in Y has one plural everywhere: SKY, SKYs
  (2026-12-27, #904).
- The Build button on the schedule screens no longer carries a bronze dot for what needs a look; its
  menu still lists each one, and a screen reader still hears it (2026-12-26).
- The left menu no longer puts a green dot beside the screen you are on: the raised box says it
  (2026-12-26).
- The menu now puts a check beside Electives, Special events and Staff once they have something in them,
  as the desktop does for Electives and Special events (2026-12-26).
- A cell joined across many bunks (every bunk's elective set, a special event, a fixed or recurring
  activity) keeps its name in view as you scroll sideways, and a long activity keeps its name in view as
  you scroll down (2026-12-26).
- That name now sits in the middle of the part of the cell you can see, wherever the week is scrolled,
  and a long one wraps inside it instead of running out of view; a locked cell does the same
  (2026-12-26).
- Elective Seats: an elective's name shows whole on its tile along the bottom of the full screen, at
  every width, and the bar shows "Week 1" whole on the narrowest phones. The season's menu is easier
  to press, and a screen reader hears each day and elective as it is written (2026-12-26).
- Last year's schedules, when two programs each have a day with its own times on the same day of a
  week: a third program's groups are in the special day you choose, whichever it is. They were left
  out when the second was chosen.
- Import last year links an elective's double periods also when one day of the week has its own
  times (a short Friday), and reads how long an activity runs the same way; importing the same
  files again no longer adds a second copy of a week beside a special day (2026-12-25).
- Import last year: on a phone each question's answers sit under it, so a menu no longer runs off the
  page, and a long answer takes the lines it needs; a screen reader hears which item each Keep and
  Remove is for; and an import that added nothing no longer shows an empty "Added" (2026-12-25).
- Import choices fits a phone and a window at 400%: the bar's words no longer print over each other,
  long names and reasons take the lines they need, and the sheet scrolls by itself. The keyboard's
  place shows in high contrast, "Add as an activity" is said as it is written, and a refusal goes once Import is pressed again
  (2026-12-25).
- Import a list: closing it while a file is still being read drops that file; opened again, it no longer
  shows that file's rows or its refusal, or checks the next file against the older setup (2026-12-25).
- Roots shows the season as it is right after you undo or import on it, without leaving and coming
  back; the keyboard stays where it was (2026-12-25).
- When two time blocks or bunks in an imported week are kept as one, the week holds that block or
  bunk once, and whatever had no room is listed instead of going missing, also when the week is
  copied, restored or published (2026-12-25, #861).
- When an import can't read a file, the keyboard goes back to Choose a file, so another can be picked
  at once (2026-12-25, imports batch).
- Elective seats made against a published week stay with it: publish the week again and its
  choices, seats and final seats are on the new published schedule; unpublish it and they are on
  the schedule you build on. If that already has seats for the same electives, Unpublish says the
  published ones come back when you publish again. Before, they dropped out of sight
  (2026-12-11, #714).
- A bunk, activity or time block you rename after building a week on Generated Schedule shows its
  new name on the screen, when you publish, and to your AI, every day of the week; a special day's
  own schedule does too, on both build screens (2026-12-11, #715).
- Your AI no longer says Update to match setup replaces what you chose by hand unless you did; it
  still asks you first (2026-12-11, #715).
- Publish's list of changes, Apply to other weeks and "Locked: …" messages all use setup's names
  now, and two bunks of one name are said with their division (2026-12-11, #715).
- Update to match setup's list, and your AI's read of a week, name two bunks of one name with
  their division (2026-12-11, #715).
- A Flow that sends your schedules as a connection user shown the season Read Only (as the setup
  guide's Flow steps say; they now also say which user a Flow runs as) now has its failed sends shown on Settings; before, they were lost
  (2026-11-30).
- Generate and Rebuild respect when an activity runs (2026-11-26, #546 in #547), and Generated
  Schedule's Why list, prints and Excel know who leads each activity (2026-11-27, #550 in #551).
- Every failed read or save tells you in plain words, with a support code, instead of failing
  silently (2026-11-25, #502).
- Your AI says when it can't tell whether a change went through (an outage or a time limit),
  instead of guessing (2026-11-29, #624 in #626).
- An import no longer deletes an activity a special day's plan still uses (2026-11-24, #477 in
  #479).

### Security

- The connector refuses to run when its version doesn't match your camp's Shoresh (2026-11-26,
  #513 in #529).
- The connector takes only Shoresh's own copy from your Salesforce, and reads a PDF on your
  computer only after you click Yes on a dialog naming it (2026-11-29, #624 in #626).
