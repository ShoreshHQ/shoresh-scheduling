/** What Cloudflare runs. */
import { answering } from "./requests/requests.ts";
import type { Env } from "./settings.ts";

export { Camp } from "./storage/camp.ts";

const site = answering<Env>({
  ask: () => (url, init) => fetch(url, init),
  now: () => Date.now()
});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await site.fetch(request, env);
    if (env.SCHEDULER_COMMIT === undefined) {
      return response;
    }
    // Which version answered, for check-camp.sh and for whoever looks after it.
    const said = new Response(response.body, response);
    said.headers.set("camp-scheduling-version", env.SCHEDULER_COMMIT);
    return said;
  }
};
