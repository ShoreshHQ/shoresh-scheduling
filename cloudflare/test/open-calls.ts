/**
 * Every call today's screens make that this page does not answer yet, and which component of
 * today's app makes it: each is a button or a screen that answers "That isn't here yet." Run it before
 * the app goes online (skills/put-trial-online): `npm run app:open-calls`.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { answerWith, campInThisTab, doorOver, FILES } from "./app-doors.ts";
import { isAnswered } from "../app/door/shared/calls.ts";

const LWC = path.resolve(
  import.meta.dirname,
  "../../force-app/main/default/lwc"
);
/** A tab that keeps nothing: this asks no camp for anything. */
const nothing = {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
  clear: () => undefined
} as Storage;

answerWith(doorOver(campInThisTab("", nothing)));
const components = readdirSync(LWC, { withFileTypes: true })
  .filter((one) => one.isDirectory())
  .flatMap((one) =>
    readdirSync(path.join(LWC, one.name))
      .filter((file) => file.endsWith(".js"))
      .map((file) => ({
        name: one.name,
        text: readFileSync(path.join(LWC, one.name, file), "utf8")
      }))
  );

const all = Object.entries(FILES).flatMap(([family, calls]) =>
  (calls as readonly string[]).map((call) => ({ family, call }))
);
const open = all.filter(({ call }) => !isAnswered(call));
for (const { family, call } of open) {
  const by = [
    ...new Set(
      components
        .filter(({ text }) => text.includes(`@salesforce/apex/${call}"`))
        .map(({ name }) => name)
    )
  ];
  console.log(`${family.padEnd(13)} ${call.padEnd(48)} ${by.join(", ")}`);
}
console.log(
  `${String(all.length - open.length)} of ${String(all.length)} answered, ${String(open.length)} open.`
);
