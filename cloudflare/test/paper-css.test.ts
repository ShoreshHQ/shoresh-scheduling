/** The rosters on paper online (app/seats/paper.css) look as the component's do (lwc/rosterPrint/rosterPrint.css). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";

const HERE = import.meta.dirname;
const rules = (file: string): string =>
  readFileSync(path.resolve(HERE, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();

it("paper.css says what rosterPrint.css says, but for the class that holds the paper", () => {
  const online = rules("../app/seats/paper.css")
    .replaceAll(".seats-paper .paper-", ".")
    .replaceAll(".seats-paper", ".herecomesthe-print");
  const today = rules(
    "../../force-app/main/default/lwc/rosterPrint/rosterPrint.css"
  );
  assert.equal(online, today);
});

it("every class the paper is drawn with has a rule in paper.css", () => {
  const drawn = readFileSync(
    path.resolve(HERE, "../app/seats/paper-drawn.ts"),
    "utf8"
  );
  const used = new Set(
    [...drawn.matchAll(/"(?:[\w-]+ )*(paper-[\w-]+)/g)].map(
      ([, name]) => name ?? ""
    )
  );
  const styled = new Set(
    [
      ...rules("../app/seats/paper.css").matchAll(
        /\.seats-paper \.(paper-[\w-]+)/g
      )
    ].map(([, name]) => name ?? "")
  );
  assert.ok(used.size >= 12, `${String(used.size)} classes found`);
  // A class today's component draws with no rule of its own (time-name) has none here either.
  const today = rules(
    "../../force-app/main/default/lwc/rosterPrint/rosterPrint.css"
  );
  assert.deepEqual(
    [...used].filter(
      (name) =>
        !styled.has(name) && today.includes(`.${name.slice("paper-".length)} `)
    ),
    []
  );
  assert.deepEqual(
    [...styled].filter((name) => !used.has(name)),
    []
  );
});
