/** `npm run dev`: the Worker on this computer until Ctrl+C, or an hour at most. */
import { OWNER, startLocal } from "./server.ts";

const MINUTES = 60;
const server = await startLocal({
  minutes: MINUTES,
  port: 8787,
  signsOwnerIn: true
});
console.log(
  `Ready: POST ${server.url}/week, signed in as the made-up ${OWNER}. Ctrl+C stops it (it stops by itself after ${String(MINUTES)} minutes).`
);
const stop = (): void => {
  void server.stop().then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
