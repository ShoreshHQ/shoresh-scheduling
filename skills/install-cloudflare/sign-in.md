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
   camp's own email domain once, and Settings alone then says who gets in. For a rehearsal, choose the shortest **Session Duration** offered, so that how a
   sign-in ends can be seen. Then **Create**.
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
