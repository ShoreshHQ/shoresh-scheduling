/** What Cloudflare runs. */
import { answering } from "./requests.ts";

export { Camp } from "./camp.ts";

export default answering({
  ask: () => (url, init) => fetch(url, init),
  now: () => Date.now()
});
