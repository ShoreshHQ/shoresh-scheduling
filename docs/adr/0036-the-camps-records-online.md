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

## Why a Durable Object and not D1

Greg asked, and accepted this on 2027-01-01. Cloudflare's other database, D1, is SQLite too. On the free plan, by
Cloudflare's pages that day:

|                      | The camp's object                                                                                                                                                    | D1                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Room                 | [5 GB for the account](https://developers.cloudflare.com/durable-objects/platform/limits/); for one object the same page says 1 GB in one place and 10 GB in another | [500 MB a database](https://developers.cloudflare.com/d1/platform/limits/), and 5 GB for the account                                  |
| Put back to any time | [the last 30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)                                                                        | [the last 7 days](https://developers.cloudflare.com/d1/platform/limits/)                                                              |
| Saves at once        | our code looks at the revision, decides and writes with nothing in between                                                                                           | [one query at a time](https://developers.cloudflare.com/d1/platform/limits/), so another save can come between our look and our write |

The last is what choice 4 rests on. D1 would need every check written into the SQL of one batch.

## What the browser loads, and what it sends

Greg asked on 2027-01-01 for the large camp to open and save in half the time. Measured first (`npm run
camp:speed`, in `cloudflare/`), a summer's seats and campers' choices were 9.3 of its 9.9 MB, and on a camp's
internet most of a save was the sending.

1. **A camp opens without any run's seats and choices**, this summer's or an older one's. A run is one elective
   set's seats in one week. Everything else of every summer comes at once, about 0.7 MB a summer before it is
   compressed. The reply names the runs it left out, and a run's are asked for when something first looks at
   them: Roots asks for the shown week's, Clear and a delete for the whole season's.
   Finer than the "only the current summer" first planned: most weeks of a summer aren't looked at either.
2. **What isn't here is never taken as none.** Reading or keeping to a run that wasn't brought fails out loud
   (`cloudflare/app/door/shared/camp.ts`, `inRuns`; lint refuses the old way in the app), and the page refuses a
   save that touches one before it is sent. A run is brought at the page's own revision: saved since by someone
   else, and theirs is taken in first (an AI's request starts again from theirs, once); put back since, and the page must
   be reloaded. The first run that doesn't come stops the rest, and an ended sign-in is asked for once for them all.
3. **A save over 20 KB is sent packed (gzip).** The browser packs it and the camp's object unpacks it, not the
   Worker in front, whose 10 ms is the hard limit. The 16 MB a save may be is counted as it unpacks. The object
   already spent far longer than unpacking takes on reading and checking a save; whether the free plan allows it
   that is still the rehearsal's to say (`docs/conversion/cloudflare.md`).
4. **Replies aren't packed by us.** Cloudflare's page says its edge compresses JSON on its way
   ([compression](https://developers.cloudflare.com/speed/optimization/content/compression/), read 2027-01-01);
   it doesn't say so of a Worker's replies, so the rehearsal must look.

Measured on one Mac, 2027-01-01, five runs each, the middle one, with five summers of 616 campers and 8 weeks. The
line is a stand-in: 10 megabits down and 3 up, or 100 and 20; replies compressed as Cloudflare's page says.
"Roots ready" is its weeks card on the screen; its last words are the shown week's seats, which are asked for after it.

|                                             | Before, 10/3 | After, 10/3 | Before, 100/20 | After, 100/20 |
| ------------------------------------------- | ------------ | ----------- | -------------- | ------------- |
| Open in Chrome, coming back, to Roots ready | 3.60 s       | 1.10 s      | 2.10 s         | 0.95 s        |
| The same, to Roots' last words              | 3.91 s       | 1.52 s      | 2.42 s         | 1.32 s        |
| To Roots ready, with one summer             | 1.44 s       | 0.96 s      | 1.12 s         | 0.94 s        |
| To its last words, with one summer          | 1.76 s       | 1.39 s      | 1.45 s         | 1.31 s        |
| Lock a cell                                 | 0.27 s       | 0.10 s      | 0.17 s         | 0.07 s        |
| Assign a week                               | 1.70 s       | 0.21 s      | 0.35 s         | 0.09 s        |
| Finalize a week                             | 1.84 s       | 0.23 s      | 0.38 s         | 0.09 s        |
| Save an Import of a summer's choices        | 15.16 s      | 0.67 s      | 2.52 s         | 0.30 s        |
| Open a week's seats, the first time         | 0.03 s       | 0.12 s      | 0.03 s         | 0.08 s        |

The made-up Import packs better than a real one: with random ids it is about 390 KB, not 150, so nearer 1.3 s than
0.67 on the slower line (worked out, not timed).

**One summer doesn't open in half the time.** About 0.8 s of it is the browser drawing the screens, whatever the
camp's size: every screen is drawn as the app opens, Generated Schedule's hidden week and its checks among them.
Those screens are the ones in Salesforce too (`force-app`), so drawing them later is its own change, with the
Salesforce tests and review.

## What follows

- Someone signed in and let in could, with a page of their own making or through a mistake in ours, save a
  well-formed row that breaks a rule (two groups in one place, a camper in a full seat). The server will keep
  it. They could as easily do it by hand, having the same rights.
- Two people saving at once: the server refuses the second. Its page reads the camp again by itself and,
  where the action holds each change to what the person saw (`cloudflare/app/door/shared/again.ts`), does it
  again; otherwise the person is told it wasn't saved, and it works the next time. The read is the camp as it opens;
  one made on coming back to the page, with nothing new, answers only that.
- A camp put back to an earlier time: a page opened before does nothing more until it is reloaded. Each
  put-back makes a new mark, given with each read. What a page counts weeks and special schedules by goes back
  with the camp, so it could otherwise pass for what is there now.
- An archived season is refused by the app, not the server; a page that hasn't seen the archive is stale,
  and its save is refused for that.
- A delete of a seat or choice the server doesn't hold refuses the whole save. A page that joins several
  changes into one save must leave out a row both made and deleted since its last save, or that save would
  be refused each time it is sent.
- A camp of several summers is more than the object's memory holds at once, so a read gives it in pieces of
  about 4 MB, all at one revision; the page joins them, and starts again if someone saved in between. Chosen
  over refusing saves past what opens in one piece, which would have stopped a large camp within a few
  summers. Only the families' rows are in pieces: every season and built week comes whole with the first,
  about 0.3 MB a summer, so a camp can still save more than can be opened. Measured in review on a computer
  with the heap held to 120 MB: 100 summers of weeks (25 MB) opened, 150 ran out. The browser holds
  every summer's setup, weeks and versions, and the seats it has looked at. A save takes 16 MB, and goes to the object as bytes (one call takes 32 MiB); the page
  measures a save first, so one too big is refused in words before it is sent. The largest single action
  measured is an Import, 5.3 MB: if the rehearsal shows memory errors, the limit can come down toward 12 MB,
  which still takes a whole summer. Whether this fits Cloudflare's 128 MB and the free plan's processor time is still to be
  seen online: `npm run camp:measure` measures a computer's.
- `/records/` and `/setup/` keep their own tables and their own checks. Until the two are made one, the same
  week can be kept twice, so no real camp may use this before then.
