/** What Cloudflare runs. */
import { theCamp } from "./camp.ts";
import { listFrom } from "./people.ts";
import { answering } from "./requests.ts";

export { Camp } from "./camp.ts";

export default answering({
  people: (env) => listFrom(theCamp(env)),
  ask: () => (url, init) => fetch(url, init),
  now: () => Date.now()
});
