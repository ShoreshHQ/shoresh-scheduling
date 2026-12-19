/**
 * The rulebook's "What Shoresh has learned" cases (cases/learnedScreen/cases.json), run against
 * today's c/learned: each case's ask must give exactly its reply, byte for byte (rulebook/README.md,
 * "A rules case"). And the Rust core's list headings (core/engine/src/headings.rs) are today's
 * c/lists headings, as js/headings.js writes them.
 */
import { answerOf } from "../js/learnedScreenCalls";
import { canonical } from "../js/canonical";
import { headingsRust } from "../js/headings";

const fs = require("fs");
const path = require("path");

const { cases } = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "cases", "learnedScreen", "cases.json"),
    "utf8"
  )
);

it("has learned screen cases", () => {
  expect(cases.length).toBeGreaterThan(0);
});

it("the core's list headings are today's (npm run rulebook:learnedScreen)", () => {
  expect(
    fs.readFileSync(
      path.join(__dirname, "../../core/engine/src/headings.rs"),
      "utf8"
    )
  ).toBe(headingsRust());
});

it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
  const answer = answerOf(JSON.parse(JSON.stringify(c.ask)));
  expect(canonical({ answer: answer === undefined ? null : answer })).toBe(
    canonical(c.reply)
  );
});
