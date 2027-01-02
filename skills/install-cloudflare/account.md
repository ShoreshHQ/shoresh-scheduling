# The account and the address (the person's steps)

The account is the camp's own: sign up with an address the camp owns, not one that leaves with a
director. Screen names are from Cloudflare's pages, read 2027-01-01, and marked [not seen] because
nobody here has clicked through them. If a screen differs, stop and say what it shows.

| Step                                                                                                                                                                                                                                                                        | Watch for                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Cloudflare account, on the free plan [not seen]                                                                                                                                                                                                                           | Signing up accepts Cloudflare's terms. That is the camp's to do.                                                                                                                                                                                   |
| **Two-step sign-in**: **My Profile**, **Authentication**, add an authenticator app or a security key, and keep the backup codes somewhere safe ([2FA](https://developers.cloudflare.com/fundamentals/user-profiles/2fa/)) [not seen]                                        | Whoever gets into this account can read and delete the camp's records.                                                                                                                                                                             |
| A domain active in it: **Domains**, the domain, its **Overview** shows the status **Active** ([statuses](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/)) [not seen]                                                                            | If it isn't there or isn't Active, stop: the person decides. Buying one costs money. Moving a domain to Cloudflare changes how the whole site is found.                                                                                            |
| Only when SKILL.md step 4 asks for it: **Zero Trust**, turned on once: a team name and a plan. Then, under **Zero Trust**, **Settings**, note `<team>.cloudflareaccess.com` ([where](https://developers.cloudflare.com/cloudflare-one/faq/getting-started-faq/)) [not seen] | Asks for **payment details, even for the free plan**, which [Cloudflare says](https://developers.cloudflare.com/cloudflare-one/setup/) is not charged. Free is for [50 people](https://www.cloudflare.com/plans/zero-trust-services/) who sign in. |

**The address** is one of its own: a name under the domain that nothing uses, such as
`camp.<domain>`. Never a path on the camp's website, and never a name something else is on.

No paid Workers plan is needed: the records' kind of storage is on the free one
([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Past a free limit,
requests fail; nothing is billed.

## The secure address

After the upload, so that a browser never uses the address without encryption. Ask the person whether
anything else is on the domain. Only if they are sure it serves **nothing else** will the two switches
for the whole domain do:

1. The domain, **SSL/TLS**, **Edge Certificates**: turn on **Always Use HTTPS** [not seen].
2. In the same place, **HTTP Strict Transport Security (HSTS)**, **Enable HSTS**. Leave preload off
   [not seen].

If the domain has a website or anything else on it, or they aren't sure, **don't use those**: they
change every name on it, and HSTS can't be taken back quickly. Make two rules for this one name
instead, changing no rule that is there. Skip the first if `check-camp.sh` printed no `NOTE` that plain
http isn't sent on to https:

1. The domain, **Rules**, **Overview**, **Create rule**, **Redirect Rule**: when the hostname is the
   address and the request is plain http, send it to the same page at `https://`, status 301
   ([how](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/create-dashboard/))
   [not seen].
2. **Create rule**, **Response Header Transform Rule**: when the hostname is the address, **Set
   static** `Strict-Transport-Security` to `max-age=31536000`
   ([how](https://developers.cloudflare.com/rules/transform/response-header-modification/create-dashboard/))
   [not seen].

`check-camp.sh` says whether both are seen from outside.

## A new address

Change it in the dashboard, and **never delete anything to change an address**. That the camp's
records stay is our reading, since they belong to the Worker and not to its address; Cloudflare's
pages don't state it.

1. **Workers & Pages**, `camp-scheduling`, **Settings**, **Domains & Routes**, **Add**, **Custom Domain**:
   the new name, one nothing uses
   ([Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/))
   [not seen].
2. **Zero Trust**, **Access controls**, **Applications**: put the new name on the application, and see
   that its AUD tag is still the one in `ACCESS_AUD` [not seen].
3. **Settings**, **Variables and Secrets**: change `SCHEDULER_ADDRESS` to the new name, **Deploy**
   ([variables](https://developers.cloudflare.com/workers/configuration/environment-variables/))
   [not seen]. The scripts know the camp's address only from this.
4. Make the secure-address settings for the new name, as above.
5. `check-camp.sh <new address>` ends 0, and the person signs in there.
6. Then, under **Domains & Routes**, delete the old name [not seen]. We expect an update to leave the
   addresses as they are, since `cloudflare/wrangler.jsonc` names none.
