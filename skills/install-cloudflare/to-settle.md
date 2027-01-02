# To settle in the rehearsal

Nothing on a computer can answer these. Try each on the real account and write down what happened.

1. Does a key limited to one Worker work for the first upload, and see nothing else? (Trial A.)
2. Can Access sit in front of a free `workers.dev` address? (Trial B.)
3. Can sign-in for programs (Cloudflare's Managed OAuth) be turned on for one path alone?
4. After a change to the camp's tables, do the code and the records both come back?
5. After a change of address in the dashboard ([account.md](account.md), "A new address"), are the
   records there, and does the next update leave the new address as it is?
6. Does the header rule ([account.md](account.md), "The secure address") add its header to the answers
   Cloudflare's sign-in gives a stranger, which is all `check-camp.sh` sees? If not, its `NOTE` is wrong.
7. After an update that fails its check, does the version before really come back (`wrangler
rollback`, here a stand-in), with its settings and the camp's records as they were? The sign-in
   hides a broken Shoresh, so to cause it, on a made-up camp only: the person adds an Access policy,
   **Bypass** for **Everyone**, on the camp's application [not seen]; upload a commit that answers
   every request 500; delete that policy right after. This step ends only when `check-camp.sh` ends 0.
8. The same for `deploy-camp.sh back` on that made-up camp: does `wrangler deployments list` give the
   past versions as the script reads them, and does the version before come back with its settings
   and records? The script takes it that the list shows a version put back as a second entry, and
   only the 10 latest: an old version put back in the dashboard after about nine others would look new
   to it, so `back` could offer the one just left.
9. Shut it both ways ([remove.md](remove.md)): delete `OWNER_EMAIL`, then remove the address under
   **Domains & Routes** and add it again. Are the camp's records all still there each time?
10. Is every step marked [not seen] as written? Mark each one seen, with the date, only once it was.

## Signing in

- How a sign-in ends, with both clocks short ("To see a sign-in end" below): is a half-made change
  kept, and saved once?
- Renewal: when only the application's session runs out, is a save made at once, or does the page ask
  to sign in again? Does a reload need a code?
- Sign Out: which Cloudflare page shows, is a code asked for next time, and are other tabs and
  browsers signed out too?
- The issuer: is Access's token from exactly the address in `ACCESS_TEAM_DOMAIN`? If not, nobody gets
  in and the Worker's log says `Refused: from another team`.
- Signing in twice: the same person in two browsers, and with a capital letter in the email, is one
  person who sees the same camp.

### To see a sign-in end

For a rehearsal only. The application's session is one of
[two clocks](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/);
set it to 15 minutes. The other is the whole team's, 24 hours unless changed, and while it runs
Access makes a new application sign-in by itself. It reaches **every** application in the account:
change it only if this one is the only application there.

- **Zero Trust**, **Access controls**, **Access settings**, **Set your global session duration**:
  write down the value there, then set 15 minutes.
- Sign in afresh, wait 20 minutes, then try to save a change.
- **Put the old value back.**

## Size

- A large camp: how long it takes to save and to open, and whether the free plan's processor time or
  memory ever stops it.
- The largest row Cloudflare takes: its page says 8 MB, and it was 2 MB before. Which is it?

## From bringing records back

What the piece that restores records could not prove:

- Go back: the camp really returns to the chosen time, and sending the reverse puts it back.
- Go back: how close the restored time is to the time asked for.
- Go back: the way-back object is untouched by a restore of the camp.
- Go back: a bad, too-old or before-the-camp-existed bookmark fails at the request, changes nothing
  and leaves nothing waiting.
- Go back: asking for the restore, noting it in way-back and restarting all complete in one call,
  while other requests are held.
- Go back: which of two requested restores wins, if two ever get through.
- Go back: whether four quick tries outlast a large camp's restart.
- Go back: how a requested restore behaves if the camp is not restarted, and whether it can be
  cancelled.

## The trials

Both trials are by hand: the scripts here use a full sign-in and refuse a `workers.dev` address. Use a
second made-up name, such as `camp-scheduling-trial`, never `camp-scheduling`, and delete it afterwards. Each needs
the person's yes first, and the key and the delete are the person's own clicks.

## Trial A: a key for one Worker

1. The person makes an empty Worker `camp-scheduling-trial` in the dashboard. Creating one needs
   [more than a one-Worker key has](https://developers.cloudflare.com/workers/authorization/workers/).
2. The person makes an API token for that Worker only, role **Editor**, ending in one day. It is
   never typed into a chat, a file or a command line that is kept.
3. With it, try a first upload that also creates the camp's storage (`cloudflare/wrangler.jsonc`
   under the trial name). Write down whether it works. Custom domains
   [can't be limited to one Worker](https://developers.cloudflare.com/workers/authorization/workers/),
   so note what the address needs.
4. With the same key, try to list or read another Worker. It should be refused.
5. The person deletes the key and the Worker.

## Trial B: Access on `workers.dev`

It could spare a camp from getting a domain. Cloudflare says Access
[can protect a `workers.dev` address](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/),
and also recommends a domain of one's own for anything that matters.

1. On the trial Worker, the person turns on its `workers.dev` address and Access for it.
2. Write down: is a team domain and AUD tag given, for the three settings in [sign-in.md](sign-in.md)?
   Does One-time PIN work? Is a stranger sent to sign in, at the preview addresses too?
3. To build on it, the upload would have to keep `workers.dev` on (`cloudflare/wrangler.jsonc` turns
   it off, so each upload closes it) and the scripts would have to accept the address. Until then they
   refuse it.
