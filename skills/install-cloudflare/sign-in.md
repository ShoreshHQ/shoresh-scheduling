# The sign-in and who gets in (the person's steps)

The person does these, since they choose who gets in. Screen names are from Cloudflare's pages and
marked [not seen]: nobody here has clicked through them. In the Cloudflare dashboard:

1. **Zero Trust**, **Integrations**, **Identity providers**, **Add new identity provider**,
   **One-time PIN**, which emails each person a code. Without it, people with no Cloudflare login
   can't get in: a new account
   [no longer has it on](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
   [not seen].
2. **Zero Trust**, **Access controls**, **Applications**, **Create new application**,
   **Self-hosted and private**, **Add public hostname**: the address, path left empty. Never the bare
   domain and never `*` [not seen].
3. Under **Access policies**, a new policy with the action **Allow**, one of the two ways in "Who
   gets in" below. Never **Everyone**. **Session Duration**: 24 hours is a usual day; never an
   immediate timeout, which could end the sign-in at every request. Then **Create** [not seen].
4. **Edit** the application, **Advanced settings**, **Cookie settings**: turn on **HttpOnly** and
   **Cookie Path Attribute**, set **SameSite** to **Lax**, then **Save**
   ([cookie settings](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/))
   [not seen].
5. **Edit** the application again, **Additional settings**: copy the **Application Audience (AUD)
   Tag**, 64 letters and numbers
   ([AUD tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/))
   [not seen].
6. **Workers & Pages**, `camp-scheduling`, **Settings**, **Variables and Secrets**, **Add** each of the
   three below as plain text, not as a secret, then **Deploy** [not seen]. Tell the agent, which runs
   `sh skills/install-cloudflare/camp-settings.sh` at once.

| Setting              | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, with no `/` at the end           |
| `ACCESS_AUD`         | The tag from step 5                                                     |
| `OWNER_EMAIL`        | One whole email address: the owner's, as they sign in to Access with it |

A missing or wrong one lets nobody in. An update keeps them.

Then, under the Worker's **Domains & Routes**, check the address is the only one: no `workers.dev`
and no preview address [not seen].

## Who gets in

Two doors, and a person must pass both: Cloudflare's sign-in (the policy), then Shoresh's own list
(**Settings**, **People**, where an admin adds and removes them). **Shoresh's list decides either
way**: someone Cloudflare lets through who isn't on it sees nothing of the camp. The camp picks how
the first door works: **the camp's own email** if its staff each have an address at the camp's own
domain, otherwise **named one by one**.

| Way                      | The policy's selector                                                                                                                            | Adding a person                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| **Named one by one**     | **Emails**: each address [not seen]                                                                                                              | Add them in the policy and in **People** |
| **The camp's own email** | **Emails ending in**: `@<the camp's domain>` ([policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)) [not seen] | Add them in **People** only              |

Never use the ending of a free mail service, such as `@gmail.com`: that lets anyone reach the
sign-in. With the camp's own ending, include the owner's address too if it is another one. To remove
someone, take them off **People**: they are refused at their next request. With names one by one,
take them out of the policy too.
