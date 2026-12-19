/**
 * The rulebook's pattern cases (cases/patterns/cases.json), run against today's c/patterns: each
 * case's ask must give exactly its reply, byte for byte (rulebook/README.md, "A rules case").
 */
import { answerOf } from "../js/patternCalls";
import { canonical } from "../js/canonical";

const fs = require("fs");
const path = require("path");

const { cases } = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "cases", "patterns", "cases.json"),
    "utf8"
  )
);

it("has pattern cases", () => {
  expect(cases.length).toBeGreaterThan(0);
});

it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
  const answer = answerOf(JSON.parse(JSON.stringify(c.ask)));
  expect(canonical({ answer: answer === undefined ? null : answer })).toBe(
    canonical(c.reply)
  );
});
