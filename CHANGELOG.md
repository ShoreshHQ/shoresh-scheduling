# Changelog

What changed in Shoresh, in a camp director's words. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Shoresh has no released version yet, so
everything is under Unreleased; each batch adds its line (`docs/ci-setup.md`, "Changes go in as
batches"). Changes before batching began (2026-11-24) are in the project's build log.

## [Unreleased]

### Added

- Your AI can look up a support code and explain it, and problems only the AI met get a code too
  (2026-11-29, #617).
- Your AI can bring in last year's schedule from a PDF through Import last year (2026-11-27, #556).
- Areas of camp: a location can have an area, and the Why list says when a bunk changes area
  two or more times in a day (2026-11-27, #553).
- Who leads an activity: a Staff members list, Who leads it on each activity, prints and Excel by
  staff member, and the Why list names a person leading two activities at once (2026-11-26,
  #549, #551).
- When an activity runs: a grid of days by time blocks on each activity, which Generate respects
  (2026-11-26, #543).
- A Shoresh skill for any camp's AI, shipped with the connector (2026-11-28, #598).
- Settings › Connect your AI shows the admin where to set how long a person's AI stays signed in
  (2026-11-28, #593).

### Changed

- Two groups with the same name are told apart by their division everywhere: column headers,
  the Why list, prints, Excel and your AI's answers (2026-11-28 and 29, #613, #617).
- An elective set says which groups its time is for and can run over a double period
  (2026-11-27, #573).
- Clear day and Clear week keep the week in Versions first, and show what they will take off
  before you confirm (2026-11-26, #543).
- Imports read real camps' schedules better: notes under a grid, sheets named for groups, rooms
  on a second line asked rather than assumed, and activities that run only in some weeks
  (2026-11-27, #571, #577, #582, #584).
- Your AI asks first, with Shoresh's own preview, before replacing hand work or clearing
  anything, and every AI request stays within Salesforce's limits (2026-11-25 and 26, #489, #529).

### Fixed

- Generate and Rebuild respect when an activity runs and who leads it (2026-11-26 and 27, #547,
  #551).
- Every failed read or save tells you in plain words, with a support code, instead of failing
  silently (2026-11-25, #502).
- Your AI says when it can't tell whether a change went through (an outage or a time limit),
  instead of guessing (2026-11-29, #626).
- An import no longer deletes an activity a special day's plan still uses (2026-11-24, #479).

### Security

- The connector ships its licence notices, takes only Shoresh's own copy from your Salesforce,
  and refuses to run when it doesn't match your camp's Shoresh (2026-11-26 to 29, #543, #626).
