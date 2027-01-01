/** What the camp's owner sets when installing (README.md, "What the camp's owner sets"). */
import type { Camp } from "./storage/camp.ts";
import { emailOf } from "./access/people.ts";

export interface Env {
  /**
   * "this computer", set by local/server.ts, or "cloudflare", set by the upload
   * skills/install-cloudflare/deploy-camp.sh makes. Anything else and every request is refused.
   */
  readonly RUNS_ON?: string;
  /** The commit the upload was built from, set by deploy-camp.sh and said on every answer. */
  readonly SCHEDULER_COMMIT?: string;
  /** The address given at the first install, set by deploy-camp.sh so it can say it again. */
  readonly SCHEDULER_ADDRESS?: string;
  /** Where on its site the Worker lives (wrangler.jsonc; base-path.ts). */
  readonly BASE_PATH: string;
  /** The camp's Cloudflare Access address, `https://<team>.cloudflareaccess.com`. */
  readonly ACCESS_TEAM_DOMAIN?: string;
  /** The Application Audience (AUD) tag Access gave this app. */
  readonly ACCESS_AUD?: string;
  /** The first person let in, always an admin. */
  readonly OWNER_EMAIL?: string;
  /** "on" lets the owner put the camp back to an earlier time (requests/go-back.ts); else off. */
  readonly GO_BACK?: string;
  /** The camp's records and its list of people (camp.ts). */
  readonly CAMP: DurableObjectNamespace<Camp>;
}

export interface Settings {
  readonly team: string;
  readonly audience: string;
  readonly owner: string;
}

const TEAM = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;
const AUDIENCE = /^[0-9a-f]{64}$/;

/** The settings, or null when any is missing or isn't what it should be: then nobody is let in. */
export function settingsOf(env: Env): Settings | null {
  const team = env.ACCESS_TEAM_DOMAIN ?? "";
  const audience = env.ACCESS_AUD ?? "";
  const owner = emailOf(env.OWNER_EMAIL);
  return TEAM.test(team) && AUDIENCE.test(audience) && owner !== null
    ? { team, audience, owner }
    : null;
}
