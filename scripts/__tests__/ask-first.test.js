/**
 * Every change that asks the person first (`AgentAskFirst.Preview`) refuses in run() when nobody
 * was asked (API-1.106): a new one that forgets `AgentAskFirst.requireAsked(this)` fails here.
 */
const fs = require("fs");
const path = require("path");

const CLASSES = path.join(__dirname, "../../force-app/main/default/classes");
const ASKS_FIRST = /\bimplements\b[^{]*\bAgentAskFirst\.Preview\b/;
const CHECKS = /\bAgentAskFirst\.requireAsked\(this\)/;
// Its run() is AgentCells.run, which checks for it.
const RUNS_ELSEWHERE = { AgentClearCells: "AgentCells" };

const codeOf = (name) =>
  fs
    .readFileSync(path.join(CLASSES, `${name}.cls`), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

const asking = fs
  .readdirSync(CLASSES)
  .filter((file) => file.endsWith(".cls") && !/Test(Calls)?\.cls$/.test(file))
  .map((file) => file.slice(0, -4))
  .filter((name) => ASKS_FIRST.test(codeOf(name)));

it("finds the ask-first changes", () => {
  expect(asking).toContain("AgentDeleteSeason");
  expect(asking.length).toBeGreaterThan(20);
});

it.each(asking)("%s refuses when nobody was asked", (name) => {
  expect(codeOf(RUNS_ELSEWHERE[name] || name)).toMatch(CHECKS);
});
