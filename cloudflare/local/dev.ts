/**
 * `npm run dev`: Shoresh on this computer until Ctrl+C, or an hour at most, signed in as the made-up
 * owner. The camp stays between runs (.wrangler/state); `npm run dev -- --afresh` empties it.
 */
import { localCamp } from "./camp.ts";
import { OWNER, startLocal } from "./server.ts";

const MINUTES = 60;
/** More steps than there are: every table as it is now (src/storage/migrations.ts). */
const EVERY_STEP = 1_000_000;

const server = await startLocal({
  minutes: MINUTES,
  port: 8787,
  signsOwnerIn: true,
  settings: { LOCAL_PEOPLE: undefined }
});
if (process.argv.includes("--afresh")) {
  await localCamp(server, "camp").startAt(EVERY_STEP);
}
console.log(
  `Ready. Open Shoresh, signed in as the made-up ${OWNER}:
  ${server.url}/
Ctrl+C stops it (it stops by itself after ${String(MINUTES)} minutes).
To begin again with an empty camp: npm run dev -- --afresh`
);
const stop = (): void => {
  void server.stop().then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
