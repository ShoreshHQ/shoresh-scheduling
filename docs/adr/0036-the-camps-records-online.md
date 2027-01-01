# 0036. A camp's records online: the rules run in the browser, the camp's object keeps them

Date: 2026-12-30. Status: accepted (coordinator's technical call).

## Context

The online app keeps a whole camp through one narrow doorway in the browser (`cloudflare/app/door/shelf.ts`),
in one tab. The camp's object on Cloudflare had tables for setup and one built week only: nothing for
versions, published weeks, campers, seats, imports or what Shoresh has learned. The plan's line said the
camp's program "keeps the records and checks what is saved". Cloudflare's free plan gives a request
10 ms, and the app's rules and the shape of each family's row live in the app, which the Worker doesn't load.

## Choices

1. **The scheduling rules run in the person's browser.** The app decides what a change does; the camp's
   object keeps the result.
2. **The server checks less than "what is saved" suggests.** It checks the sign-in and role; that the save
   was made from the camp as it is now (its revision); the shapes of a season's setup and of a week; and of
   a family's row only its envelope: a known form number, kind and id, one object, a size. It does not
   check a row's contents, any scheduling rule, or that rows point at rows that are there. The page checks
   every row's shape at each write and read (`cloudflare/app/door/shared/kept.ts`).
3. **One doorway for every kind.** A new kind of row is one line in `screens/records/kept-camp.ts` and no new
   table; a test compares that list with the app's.
4. **All or none, never over someone else's change.** A stale save is refused whole. The same save sent
   again is done once.
5. **A run's seats and choices are stored together**, so an Assign writes a few rows, not thousands (the
   free plan allows 100,000 written a day). The page names the run as the bundle: the server refuses a
   seat or choice whose own `run` isn't that, and a delete under a bundle that doesn't hold the row. A row
   doesn't move between runs; a page that did that would have to delete it in an earlier save (both in one
   save is refused as sent twice).

## What follows

- Someone signed in and let in could, with a page of their own making or through a mistake in ours, save a
  well-formed row that breaks a rule (two groups in one place, a camper in a full seat). The server will keep
  it. They could as easily do it by hand, having the same rights.
- Two people saving at once: the server refuses the second. Its page reads the camp again by itself and,
  where the action holds each change to what the person saw (`cloudflare/app/door/shared/again.ts`), does it
  again; otherwise the person is told it wasn't saved, and it works the next time. The read is the whole camp;
  one made on coming back to the page, with nothing new, answers only that.
- A camp put back to an earlier time: a page opened before does nothing more until it is reloaded. Each
  put-back makes a new mark, given with each read. What a page counts weeks and special schedules by goes back
  with the camp, so it could otherwise pass for what is there now.
- An archived season is refused by the app, not the server; a page that hasn't seen the archive is stale,
  and its save is refused for that.
- A delete of a seat or choice the server doesn't hold refuses the whole save. A page that joins several
  changes into one save must leave out a row both made and deleted since its last save, or that save would
  be refused each time it is sent.
- The whole camp is streamed to the Worker, as one call's answer may be at most 32 MiB. The object still
  builds the whole reply in memory, so memory is the next limit, and saves past it would still be accepted.
  An estimate from the review (the read code in Node with its heap held to 128 MB, rows shaped like seats;
  not Cloudflare, and without the scheduling core or the streamed copy): plain names, 45 MB opened using
  about 121 MB and 60 MB ran out; one Hebrew name in each row, 34 MB used about 122 MB and 45 MB ran out.
  Before any real camp uses this, opening a camp of several summers, Hebrew names included, is to be
  measured on Cloudflare's own limits, and then either read in pieces at one revision or a save that would
  pass what can be opened refused in plain words.
- `/records/` and `/setup/` keep their own tables and their own checks. Until the two are made one, the same
  week can be kept twice, so no real camp may use this before then.
