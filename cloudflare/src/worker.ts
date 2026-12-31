/** What Cloudflare runs. */
import { answering } from "./requests/requests.ts";

export { Camp } from "./storage/camp.ts";

export default answering({
  ask: () => (url, init) => fetch(url, init),
  now: () => Date.now()
});
