# Changing or refreshing the camp's copy

Only when the camp asks. The update is this camp's own copy of the code, changed as they asked or
refreshed from where they got it, and uploaded over what is there. The address, the sign-in, the
settings and the records stay. Run each command from the code's top folder unless it says
`cloudflare/`. Until these steps are rehearsed, made-up camps only, after an update too
([SKILL.md](SKILL.md), top).

1. **Save a camp file first** (the person, an admin): open Shoresh, **Settings**, **Save Camp File**. Keep it
   somewhere private and outside the code folder. It must be saved today: the update stops without it.
2. **Get the change.** Make it in the code and commit it; or, for the newest code,
   `git pull --no-rebase`, then `npm ci && (cd cloudflare && npm ci)`. If git says it is up to date
   and `camp-health.sh` shows the camp running the commit this copy is at, there is nothing to
   upload: say so. Either way, before it goes anywhere, these pass in `cloudflare/`:
   `npm run types`, `npm run lint`, and the tests, which build first, take a while, and may first
   wait in line behind other heavy work on this computer:

       bash ../skills/helper-brief/heavy-lock.sh run camp-update "tests" --minutes 30 -- sh -c 'sh ../core/build-wasm.sh && sh ../core/build-wasm.sh --features live --target-dir target/live && npm test'

3. **Look,** once step 2 has passed, since the go-ahead lasts an hour:
   `sh skills/install-cloudflare/deploy-camp.sh update "<the camp file>"`. It says what runs now (keep
   that commit: it is the way back), what the file holds, and prints the command to run. Show the
   person all of it, and say what changes for them: what they will see or do differently
   (`git log --oneline <the commit that runs>..HEAD` lists the changes), or that they won't notice.
4. After their yes, run that command. It takes effect at once. It then checks from outside, as a
   stranger. If an update made that fail, it **puts the version from before back by itself** and says
   `WENT BACK`, unless the camp's tables or a sign-in setting changed: then it says so and stops. Tell the person either
   way. A mend is never taken back. With the sign-in in front, **a broken Shoresh looks the same from
   outside**, so this will usually not go back by itself: do step 5 right away.
5. **Check what no script can see.** The person signs in, reloads and sees their camp. If they can't,
   that is "A camp that won't open", below. `camp-health.sh` ([health.md](health.md)) ends 0.
6. **Every record the same?** Before anyone changes anything, the person saves another camp file:
   `node skills/install-cloudflare/camp-file.mjs "<the file of step 1>" "<the new one>"` says `SAME`.
   If it doesn't, tell the person what it counted, and ask whether anyone changed something since
   the first file. If someone did, leave it. If nobody did, offer **Settings**, **Open Camp File**
   with the first file, saying it replaces everything the camp keeps.

Which version answers can't be seen from outside the sign-in: `check-camp.sh <address> <commit>` says
how the person reads it.

## Undoing an update

- **The old code back:** check out the commit that ran before, run step 2's two
  `npm ci` again (the older code may need older packages), then steps 3 and 4 with the camp file
  saved before the update. Going back to an earlier commit takes a file of any day. It is refused if
  the camp's tables changed in between, since the old code would refuse them: then go forward, with a
  fix (below, if Shoresh won't open).
  If that commit's script says it doesn't know the words, bring today's with you and commit them:
  `git checkout <the commit you came from> -- skills/install-cloudflare && git commit -qm "newer install scripts"`.
  Then steps 3 and 4 with a file saved today, or `mend` if Shoresh won't open.
- **The records back:** [go-back.md](go-back.md), or an admin, in Shoresh, **Settings**, **Open Camp File** with
  that file, which replaces all the camp keeps.
- If the older code says a newer Shoresh saved the camp, upload the newer commit again.

## A camp that won't open

An update broke it, so nobody can save today's camp file. Only when the person says Shoresh won't
open. There is no support after setup: you, the camp's own AI, find the cause and fix it. Shut
nothing unless a stranger is answered ([remove.md](remove.md), "When to shut").

**First, put the version before straight back.** `sh skills/install-cloudflare/deploy-camp.sh back`
looks. Show the person all it says, and after their yes run the command it printed. Then steps 5
and 6, comparing with the newest file they have. It needs no camp file and touches no records: what
the broken version did to them stays. If the page is still blank, the update may not be the cause: look
at the error log ([health.md](health.md)) before changing anything.

**If it refuses, or Shoresh still won't open because of the update, mend it,** never to save them
the trouble of saving a file:

1. Fix the code and commit it, with step 2's checks. Or check out the commit that ran before and run
   step 2's two `npm ci` again (see "Undoing an update" if its script doesn't know the words).
2. `sh skills/install-cloudflare/deploy-camp.sh mend "<the newest camp file they have>"`. A file of
   any day will do. Show the person all it says: what was saved after that file isn't in it. The
   upload itself changes no records; the file is what is left if they are lost.
3. After their yes, run the command it printed. Then steps 5 and 6, and save a camp file.
