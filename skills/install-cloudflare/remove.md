# Shut it, or delete it

## When to shut

Shut first when **Shoresh answers a stranger** (`check-camp.sh` says `a stranger was answered`), and
mend after. A blank page or an error (500) lets no stranger in: Shoresh is broken, so put the
version before back or mend it ([update.md](update.md), "A camp that won't open"). After shutting,
`back` refuses, since a setting changed: mend.

## Shut the door and keep the records

The first choice when it must be shut. The person, in the dashboard:

1. **Workers & Pages**, `camp-scheduling`, **Settings**, **Variables and Secrets**, delete `OWNER_EMAIL`,
   **Deploy** [not seen]. Nobody gets in. Adding it again opens it.
2. That relies on Shoresh's own code, so the agent runs
   `sh skills/install-cloudflare/check-camp.sh <address>`. If a stranger is still answered, the
   person goes to **Settings**, **Domains & Routes** and removes the address [not seen]; then check
   again, until no line says a stranger was answered ("no answer" is expected). The records should
   stay (our reading). Once it is fixed, add the address again.

## Delete everything

Records included; it cannot be undone. Shutting the door (above) is the other way. Ask whether they
want a camp file first (an admin: **Settings**, **Save Camp File**): after this there is nothing to save it from. Other Workers in
the account that use this one would stop working, and the script can't see whether any do.

    sh skills/install-cloudflare/take-down.sh camp-scheduling       # looks
    # after the person's yes, the command it printed

## After deleting (the person)

Delete only what was made for this address.

1. **Zero Trust**, **Access controls**, **Applications**: delete the application for the address.
   Then **Access controls**, **Policies**: delete the policy made for it, if it is still listed
   [not seen].
2. The [**Durable Objects** page](https://dash.cloudflare.com/?to=/:account/workers/durable-objects)
   of the account the script named: nothing named `camp-scheduling` listed. The script doesn't look
   [not seen].
   If something is, **the take-down isn't finished** and the records are still there. Run
   `take-down.sh` again and do what it says. If it says there is no Worker and they are still listed
   ten minutes later, stop and tell the person the records are not deleted, and install nothing under
   that name. Removing them takes an upload that
   [deletes the class](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/),
   which no script here does.
3. The domain's **DNS** records: none left for the address. **SSL/TLS**, **Edge Certificates**:
   delete the address's certificate, which
   [stays behind](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
   [not seen].
4. The two rules for the address, if they were made ([account.md](account.md), "The secure address"):
   the domain, **Rules**, **Overview** [not seen]. Leave the whole domain's HTTPS switches as they are.
5. In `cloudflare/`: `node node_modules/wrangler/bin/wrangler.js logout`. If an API token was used
   instead, delete it in the dashboard
   [not seen].

## If it says it won't touch something

The account has a `camp-scheduling` without the `SCHEDULER_INSTALL` setting, which every upload of this skill
carries. Nothing is changed. Under **Workers & Pages**, the person looks at when it was last changed
and what address it has [not seen]. Then either they use another account of the camp's, or, only if
they are sure it is nobody's, they remove it themselves.
