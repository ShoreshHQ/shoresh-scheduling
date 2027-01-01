/**
 * `npm run dev`: Shoresh on this computer until Ctrl+C, or an hour at most, with one made-up camp in
 * it. The camp stays between runs (.wrangler/state); `npm run dev -- --afresh` puts it back as it
 * was, its week not built.
 */
import type { CampWeek } from "../../screens/records/records.ts";
import { localCamp } from "./camp.ts";
import { campToTry } from "./made-up.ts";
import { OWNER, startLocal } from "./server.ts";

const MINUTES = 60;
/** More steps than there are: every table as it is now (src/storage/migrations.ts). */
const EVERY_STEP = 1_000_000;

/** Where the page opens this camp's week. */
function pageOf(url: string, { season, program, week }: CampWeek): string {
  const which = new URLSearchParams({
    season: season.id,
    program: program.id,
    week: week.id
  });
  return `${url}/?${which.toString()}`;
}

const server = await startLocal({
  minutes: MINUTES,
  port: 8787,
  signsOwnerIn: true,
  settings: { LOCAL_PEOPLE: undefined }
});
const camp = campToTry();
const { records, put, startAt } = localCamp(server, "camp");
if (process.argv.includes("--afresh")) {
  await startAt(EVERY_STEP);
}
const there = await records.read({
  what: "week",
  season: camp.season.id,
  program: camp.program.id,
  week: camp.week.id
});
if ("failure" in there && there.failure.kind === "refused") {
  await put(camp);
}
console.log(
  `Ready. Open the made-up camp's week, signed in as the made-up ${OWNER}:
  ${pageOf(server.url, camp)}
The whole app, on a camp of its own that starts empty:
  ${server.url}/app/
Ctrl+C stops it (it stops by itself after ${String(MINUTES)} minutes).
To see the week not built yet again: npm run dev -- --afresh`
);
const stop = (): void => {
  void server.stop().then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
