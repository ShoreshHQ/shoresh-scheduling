# Changing or refreshing the camp's copy

Only when the camp asks. The update is this camp's own copy of the code, changed as they asked or
refreshed from where they got it, and uploaded over what is there. The address, the sign-in, the
settings and the records stay.

1. **Save a camp file first** (the person): open Shoresh, **Settings**, **Save Camp File**. Keep it
   somewhere private and outside the code folder. It must be saved today: the update stops without it.
2. **Make the change** in the code and commit it. Before it goes anywhere, these pass in
   `cloudflare/`: `npm run types`, `npm run lint`, and the tests, which build first and take a while:

       bash ../skills/helper-brief/heavy-lock.sh run camp-update "tests" --minutes 30 -- sh -c 'sh ../core/build-wasm.sh && sh ../core/build-wasm.sh --features live --target-dir target/live && npm test'

3. **Look:** `sh skills/install-cloudflare/deploy-camp.sh update "<the camp file>"`. It says what runs
   now (keep that commit: it is the way back), what the file holds, and prints the command to run.
   Show the person all of it, and say what changes for them.
4. After their yes, run that command. It takes effect at once. It then checks from outside, as a
   stranger. If an update made that fail, it **puts the version from before back by itself** and says
   `WENT BACK`, unless the camp's tables or a sign-in setting changed: then it says so and stops. Tell the person either
   way. A mend is never taken back. With the sign-in in front, **a broken Shoresh looks the same from
   outside**, so this will usually not go back by itself: do step 5 right away.
5. **Check what no script can see.** The person signs in, reloads and sees their camp. If they can't,
   that is "A camp that won't open", below: `back` comes first. `camp-health.sh` ([health.md](health.md)) ends 0.
6. **Every record the same?** Before anyone changes anything, the person saves another camp file:
   `node skills/install-cloudflare/camp-file.mjs "<the file of step 1>" "<the new one>"` says `SAME`.
   If it doesn't, tell the person what it counted; their first file holds the camp as it was.

Which version answers can't be seen from outside the sign-in: `check-camp.sh <address> <commit>` says
how the person reads it.

## Undoing an update

- **The old code back:** check out the commit that ran before, then steps 3 and 4 with the camp file
  saved before the update. Going back to an earlier commit takes a file of any day. It is refused if
  the camp's tables changed in between, since the old code would refuse them: then go forward, with a
  fix (below, if Shoresh won't open).
  If that commit's script says it doesn't know the words, bring today's with you and commit them:
  `git checkout <the commit you came from> -- skills/install-cloudflare && git commit -qm "newer install scripts"`.
  Then steps 3 and 4 with a file saved today, or `mend` if Shoresh won't open.
- **The records back:** [go-back.md](go-back.md), or in Shoresh, **Settings**, **Open Camp File** with
  that file, which replaces all the camp keeps.
- If the older code says a newer Shoresh saved the camp, upload the newer commit again.

## A camp that won't open

An update broke it, so nobody can save today's camp file. Only when the person says Shoresh won't
open.

**First, put the version before straight back:** `sh skills/install-cloudflare/deploy-camp.sh back`
looks. Show the person all it says, and after their yes run the command it printed. Then step 5. It
needs no camp file and touches no records: what the broken version did to them stays.

**If it refuses, or Shoresh still won't open, mend it**, never to save them the trouble of saving a
file:

1. Fix the code and commit it, with step 2's checks. Or check out the commit that ran before (see
   "Undoing an update" if its script doesn't know the words).
2. `sh skills/install-cloudflare/deploy-camp.sh mend "<the newest camp file they have>"`. A file of
   any day will do. Show the person all it says: what was saved after that file isn't in it. The
   upload itself changes no records; the file is what is left if they are lost.
3. After their yes, run the command it printed. Then step 5 above, and save a camp file.
