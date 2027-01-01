# The sign-in (the person's steps)

The person does these, since they choose who gets in. Screen names are from Cloudflare's own pages,
read 2026-12-24, and haven't been clicked through. In the Cloudflare dashboard:

1. **Zero Trust**, **Integrations**, **Identity providers**, **Add new identity provider**,
   **One-time PIN**. Without it, people with no Cloudflare login can't get in: a new account
   [no longer has it on](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/).
2. **Zero Trust**, **Access controls**, **Applications**, **Create new application**,
   **Self-hosted and private**, **Add public hostname**: the address, path left empty.
3. Under **Access policies**, a policy that allows the emails of the people who may use Shoresh.
   Never "everyone". Getting in takes this and Shoresh's own list (**Settings**, **People**, where an
   admin adds and removes them), so either add each new person's email here as well, or allow the
   camp's own email domain once, and Settings alone then says who gets in. For a rehearsal, set
   **Session Duration** to **15 minutes**, never an immediate timeout, which could end the sign-in at
   every request. Then **Create**.
4. **Edit** the application, **Advanced settings**, **Cookie settings**: turn on **HttpOnly** and the
   cookie's path, and set **SameSite** to **Lax**.
5. In the same place, **Additional settings**: copy the Application Audience (AUD) tag, 64 letters
   and numbers.
6. **Workers & Pages**, `camp-scheduling`, **Settings**, **Variables and Secrets**, **Add** each of the three
   below, then **Deploy**.

| Setting              | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, with no `/` at the end           |
| `ACCESS_AUD`         | The tag from step 5                                                     |
| `OWNER_EMAIL`        | One whole email address: the owner's, as they sign in to Access with it |

A missing or wrong one lets nobody in. A newer upload keeps them.

Then, under the Worker's **Domains & Routes**, check the address is the only one: no `workers.dev`
and no preview address.

## To see a sign-in end (rehearsal)

The application's session is one of
[two clocks](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/).
The other is the whole team's, 24 hours unless changed, and while it runs Access makes a new
application sign-in by itself, so a real end won't be seen in one sitting. The team's clock reaches
**every** application in the account: change it only if this one is the only application there.

1. **Zero Trust**, **Access controls**, **Access settings**, **Set your global session duration**:
   write down the value there, then set 15 minutes.
2. Sign in afresh, wait 20 minutes, then try to save a change.
3. **Put the old value back.**

## Putting a camp back (optional)

Off unless a camp turns it on. It lets the owner put the camp back to how it was at a time in the
last 30 days, for a mistake or a bad update that can't be undone any other way. Everything saved
since then is lost, the People list goes back too, and there is no screen for it yet, so nothing
shows beforehand what will be taken back. For a rehearsal that tries it, or a real rescue:

1. **Workers & Pages**, `camp-scheduling`, **Settings**, **Variables and Secrets**, **Add** `GO_BACK`
   with the value `on`, then **Deploy**.
2. Follow [Putting a camp back](../../docs/conversion/cloudflare.md#putting-a-camp-back). The answer
   holds an `undo` code, good for 30 days: keep it, as sending it takes the put-back back.
3. In the same place, delete `GO_BACK`, then **Deploy**.
