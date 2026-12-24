/** What Cloudflare runs. Only the owner is let in until the records piece keeps a list of people. */
import { shoresh } from "./shoresh.ts";

export default shoresh({
  people: () => ({ all: () => Promise.resolve([]) }),
  ask: () => (url, init) => fetch(url, init),
  now: () => Date.now()
});
