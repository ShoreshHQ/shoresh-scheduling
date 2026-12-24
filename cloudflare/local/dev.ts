/**
 * `npm run dev`: the Worker on this computer until Ctrl+C, or an hour at most, with one made-up camp
 * in it. The camp stays between runs (.wrangler/state; delete that folder to start it afresh).
 */
import { localCamp } from "./camp.ts";
import { benchCamp } from "./made-up.ts";
import { startLocal } from "./server.ts";

const MINUTES = 60;
const server = await startLocal({ minutes: MINUTES, port: 8787 });
const camp = benchCamp("medium");
const { records, put } = localCamp(server.url, "camp");
const week = {
  what: "week",
  season: camp.season.id,
  program: camp.program.id,
  week: camp.week.id
} as const;
const there = await records.read(week);
if ("failure" in there && there.failure.kind === "refused") {
  await put(camp);
}
console.log(
  `Ready: POST ${server.url}/week, or read the made-up camp's week:
  curl -d '${JSON.stringify(week)}' ${server.url}/records/read
Ctrl+C stops it (it stops by itself after ${String(MINUTES)} minutes).`
);
const stop = (): void => {
  void server.stop().then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
