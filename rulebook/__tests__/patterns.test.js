/**
 * The rulebook's pattern cases (cases/patterns/cases.json), run against today's c/patterns: each
 * case's ask must give exactly its reply, byte for byte (rulebook/README.md, "A rules case").
 */
import { templatesOf, patternsOf } from "c/patterns";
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
  const answer =
    c.ask.call === "patternTemplates"
      ? templatesOf(c.ask.question, c.ask.answer)
      : patternsOf(c.ask.rows);
  expect(canonical({ answer })).toBe(canonical(c.reply));
});
