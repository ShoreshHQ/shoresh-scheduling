/**
 * The rulebook's seat cases, run against today's elective seat solver (rulebook/README.md, "A
 * seat case"): every case's input must give exactly the seats the case holds, byte for byte, and
 * where it holds what is said of its linked choices (ELECT-6.9), exactly that.
 */
import { assignSeats, linkedGiven } from "c/electiveEngine";
import { canonical } from "../js/canonical";

const fs = require("fs");
const path = require("path");

const SEATS = path.join(__dirname, "..", "cases", "seats");
const files = fs
  .readdirSync(SEATS)
  .filter((f) => f.endsWith(".json"))
  .sort();

it("has seat cases", () => {
  expect(files.length).toBeGreaterThan(0);
});

describe.each(files)("seat cases: %s", (file) => {
  const { cases } = JSON.parse(fs.readFileSync(path.join(SEATS, file), "utf8"));
  it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
    expect(canonical(assignSeats(c.input))).toBe(canonical(c.seats));
    if (c.linkedGiven) {
      expect(canonical(linkedGiven(c.input))).toBe(canonical(c.linkedGiven));
    }
  });
});
