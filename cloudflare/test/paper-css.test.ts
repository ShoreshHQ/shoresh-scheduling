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
