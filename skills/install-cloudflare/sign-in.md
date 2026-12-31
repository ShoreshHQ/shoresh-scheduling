# The sign-in (the person's steps)

The person does these, since they choose who gets in. Screen names are from Cloudflare's own pages,
read 2026-12-24, and haven't been clicked through. In the Cloudflare dashboard:

1. **Zero Trust**, **Access controls**, **Applications**, **Create new application**,
   **Self-hosted and private**, **Add public hostname**: the address, path left empty.
2. Under **Access policies**, a policy that allows the emails of the people who may use Shoresh.
   Never "everyone". For a rehearsal, choose the shortest **Session Duration** offered, so that how a
   sign-in ends can be seen. Then **Create**.
3. **Edit** the application, **Advanced settings**, **Cookie settings**: turn on **HttpOnly** and the
   cookie's path, and set **SameSite** to **Lax**.
4. In the same place, **Additional settings**: copy the Application Audience (AUD) tag, 64 letters
   and numbers.
5. **Workers & Pages**, `shoresh`, **Settings**, **Variables and Secrets**, **Add** each of the three
   below, then **Deploy**.

| Setting              | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, with no `/` at the end           |
| `ACCESS_AUD`         | The tag from step 4                                                     |
| `OWNER_EMAIL`        | One whole email address: the owner's, as they sign in to Access with it |

A missing or wrong one lets nobody in. A newer upload keeps them.

Then, under the Worker's **Domains & Routes**, check the address is the only one: no `workers.dev`
and no preview address.
