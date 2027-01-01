---
name: install-cloudflare
description: Install a made-up camp's signed-in Shoresh in a Cloudflare account, for a rehearsal of going online, check it, and shut it or delete it. Any agent with a shell can follow it from nothing. Use only when the person has asked for it and named the address. Never with real campers, families or staff.
---

# Install Shoresh in a camp's Cloudflare account (rehearsal)

Made-up camps only. The Worker is `camp-scheduling`; that name is lasting, because the records belong to it.

## Rules for the agent

- **The person's own steps**, never yours: passwords, cards, terms, one-time codes, signing in, and
  choosing who gets in. Never ask to be told a password, card or token, and never write one down.
  Don't copy email addresses or account ids from what the commands print into files or messages.
- **Ask before anything that costs money or accepts terms.** An offer to upgrade, a price, new terms
  or a card: stop there.
- **Look, show, ask, then go.** `deploy-camp.sh` and `take-down.sh` first only look. Show the person
  what they printed, all of it, and run `go <code>` only after their yes to that. The code works
  once, for an hour, for that address, build and account as they were.
- **What the code can't prove:** that a person said yes. You can read it and pass it straight back.
  Not doing that is your rule to keep; nothing in the script can tell.
- Every command ends **0** done, **1** stopped or **2** the person is needed, and says the next step
  (`deploy-camp.sh` also **3**: the Shoresh there has another address, "A new address" below).
  A run that was cut off is safe to start again, from the look.

## Steps

1. **The code and the tools**, on macOS or Linux. git, Node 22.19 or newer, Rust through `rustup` (it reads
   `core/rust-toolchain.toml`), `curl` and `dig`. Ask before installing anything. Then:

       git clone https://github.com/ShoreshHQ/shoresh-scheduling.git && cd shoresh-scheduling
       npm ci && (cd cloudflare && npm ci)

2. **The account and address** (the person): [account.md](account.md). It has the two places that
   can cost money or ask for a card.
3. **Sign wrangler in** (the person): in `cloudflare/`,
   `node node_modules/wrangler/bin/wrangler.js login`. A browser asks them to allow it. With more
   than one account, the script lists them; the person says which is the camp's, and
   `CLOUDFLARE_ACCOUNT_ID=<its id>` goes in front of **each** command (a new shell forgets it). The
   id is also in the dashboard
   ([how to find it](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)).
   If the shell sets `XDG_CONFIG_HOME`, the scripts may say wrangler isn't signed in: they clear it,
   so they look where wrangler keeps the sign-in without it. Sign in (and later out) with it unset:
   `env -u XDG_CONFIG_HOME node node_modules/wrangler/bin/wrangler.js login`.
4. **Install.** From the top folder, `sh skills/install-cloudflare/deploy-camp.sh <address>`, then,
   after the person's yes, the command it printed.
5. **Check it's shut.** The upload prints the command,
   `sh skills/install-cloudflare/check-camp.sh <address> <commit>`. It should say that commit answered
   and lets nobody in (2). A new address can take some minutes. If the only FAIL lines say
   "no answer", wait up to 30 minutes and check again; if it still fails, or anything else failed,
   shut the site as [remove.md](remove.md) says and tell the person.
6. **The sign-in** (the person): [sign-in.md](sign-in.md).
7. **Check again**: `check-camp.sh <address>` ends 0. Then the person opens `https://<address>/` in a
   private window and signs in: the check can't see the Worker's own settings, so only this shows
   that anyone gets in. The camp starts empty. They name it, add a season, close the window and
   sign in again: both should still be there. Note how fast it opens and saves, and what happens when
   the sign-in ends ([sign-in.md](sign-in.md), "To see a sign-in end").

Still to be found out on a real account: [to-settle.md](to-settle.md).

To shut it, delete it, or if something went wrong: [remove.md](remove.md).
A newer Shoresh over this one: `deploy-camp.sh update`, the same way (address, settings and records
stay; it takes effect at once). Its look and its last line show the address recorded. Behind the sign-in no
script can see which version answers: after `check-camp.sh <address> <commit>` the person reads it,
as it says.

## A new address

Change it in the dashboard, and **never delete anything to change an address**. That the camp's
records stay is our reading, since they belong to the Worker and not to its address; Cloudflare's
pages don't state it, and the rehearsal has to confirm it. The person, not yet clicked through:

1. **Workers & Pages**, `camp-scheduling`, **Settings**, **Domains & Routes**, **Add**, **Custom Domain**: the
   new name, one nothing uses
   ([Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
2. **Zero Trust**, **Access controls**, **Applications**: put the new name on the application, and
   see that its AUD tag is still the one in `ACCESS_AUD` ([sign-in.md](sign-in.md)).
3. **Settings**, **Variables and Secrets**: change `SCHEDULER_ADDRESS` to the new name, **Deploy**
   ([variables](https://developers.cloudflare.com/workers/configuration/environment-variables/)).
   The scripts know the camp's address only from this. Left at the old name, a first install run with
   that name could offer to "finish an install" there once the old name is deleted.
4. `check-camp.sh <new address>` ends 0, and the person signs in there.
5. Then, under **Domains & Routes**, delete the old name. We expect an update to leave the addresses
   as they are, since `cloudflare/wrangler.jsonc` names none; Cloudflare's
   [page on this](https://developers.cloudflare.com/workers/wrangler/configuration/) speaks of routes,
   not custom domains, so the rehearsal has to confirm that too.

## What this doesn't check yet

- That the code is a released version: any clean commit can be uploaded.
- That a person said yes: an AI can read the code and pass it back.

On the shared Mac, `go` builds, so it takes a turn: `bash skills/helper-brief/heavy-lock.sh run <name>
"install" --minutes 15 -- <the command>`.
