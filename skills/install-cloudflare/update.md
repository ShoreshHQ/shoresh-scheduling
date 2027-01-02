# Changing or refreshing the camp's copy

Only when the camp asks. The update is this camp's own copy of the code, changed as they asked or
refreshed from where they got it, and uploaded over what is there. The address, the sign-in, the
settings and the records stay.

1. **Save a camp file first** (the person): open Shoresh, **Settings**, **Save Camp File**. Keep it
   somewhere private and outside the code folder. It must be saved today: the update stops without it.
2. **Make the change** in the code and commit it. In `cloudflare/`, `npm run types`, `npm run lint`
   and `npm test` pass before it goes anywhere.
3. **Look:** `sh skills/install-cloudflare/deploy-camp.sh update "<the camp file>"`. It says what runs
   now (keep that commit: it is the way back), what the file holds, and prints the command to run.
   Show the person all of it, and say what changes for them.
4. After their yes, run that command. It takes effect at once.
5. **Check:** `check-camp.sh <address>` and `camp-settings.sh` end 0. The person signs in, reloads, and
   sees their camp. Behind the sign-in no script can see which version answers:
   `check-camp.sh <address> <commit>` says how the person reads it.

## Undoing an update

- **The old code back:** check out the commit that ran before, then steps 3 and 4 with the camp file
  saved before the update. Going back to an earlier commit takes a file of any day. It is refused if
  the camp's tables changed in between, since the old code would refuse them: then go forward, with a
  fix.
- **The records back:** [go-back.md](go-back.md), or in Shoresh, **Settings**, **Open Camp File** with
  that file, which replaces all the camp keeps.
- If the older code says a newer Shoresh saved the camp, upload the newer commit again.
