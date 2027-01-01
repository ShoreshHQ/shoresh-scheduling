# Shut it, or delete it

## Shut the door and keep the records

First choice if something is wrong. The person, in the dashboard: **Workers & Pages**, `camp-scheduling`,
**Variables and Secrets**, delete `OWNER_EMAIL`, **Deploy**. Nobody gets in. Adding it again opens
it.

## Delete everything

Records included; it cannot be undone. Shutting the door (above) is the other way. Other Workers in
the account that use this one would stop working, and the script can't see whether any do.

    sh skills/install-cloudflare/take-down.sh camp-scheduling       # looks
    # after the person's yes, the command it printed

## After deleting (the person)

1. **Zero Trust**, **Access controls**, **Applications**: delete the application for the address.
   Then **Access controls**, **Policies**: delete the policy made for it, if it is still listed. If
   the team's session duration was changed ([sign-in.md](sign-in.md)), see it is back.
2. The [**Durable Objects** page](https://dash.cloudflare.com/?to=/:account/workers/durable-objects)
   of the account the script named: nothing named `camp-scheduling` listed. The script doesn't look.
   If something is, **the take-down isn't finished** and the records are still there. Run
   `take-down.sh` again and do what it says. If it says there is no Worker and they are still listed
   ten minutes later, stop and tell the person the records are not deleted, and install nothing under
   that name. Removing them takes an upload that
   [deletes the class](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/),
   which no script here does.
3. The domain's **DNS** records: none left for the address. **SSL/TLS**, **Edge Certificates**:
   delete the address's certificate, which
   [stays behind](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
4. In `cloudflare/`: `node node_modules/wrangler/bin/wrangler.js logout`. If an API token was used
   instead, delete it in the dashboard.

## If it says it won't touch something

The account has a `camp-scheduling` without the `SCHEDULER_INSTALL` setting, which every upload of this skill
carries. Nothing is changed. The person looks in the dashboard and decides.
