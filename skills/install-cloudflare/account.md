# The account and the address (the person's steps)

| What                           | Watch for                                                                                                                                                                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Cloudflare account           | Signing up accepts Cloudflare's terms.                                                                                                                                                                                                       |
| A domain active in it          | Buying one costs money. Moving a domain to Cloudflare changes how the whole site is found. Pick a name under it that nothing uses, such as `camp.<domain>`: that is the address.                                                             |
| **Zero Trust**, turned on once | Asks for a team name, a plan and **payment details, even for the free plan**, which [Cloudflare says](https://developers.cloudflare.com/cloudflare-one/setup/) is not charged. Then, under **Settings**, note `<team>.cloudflareaccess.com`. |

No paid Workers plan is needed: the records' kind of storage is on the free one
([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Past a free limit,
requests fail; nothing is billed.
