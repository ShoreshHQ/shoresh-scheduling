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
2. **Durable Objects**: no `camp-scheduling` records left. The script doesn't look at them.
3. The domain's **DNS** records: none left for the address. **SSL/TLS**, **Edge Certificates**:
   delete the address's certificate, which
   [stays behind](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
4. In `cloudflare/`: `node node_modules/wrangler/bin/wrangler.js logout`. If an API token was used
   instead, delete it in the dashboard.

## If it says it won't touch something

The account has a `camp-scheduling` without the `SCHEDULER_INSTALL` setting, which every upload of this skill
carries. Nothing is changed. The person looks in the dashboard and decides.
