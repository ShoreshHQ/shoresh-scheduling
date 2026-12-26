/** The walks' wording check, on its own: what it fails, and what it leaves to the camp. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  withoutCampWords,
  wordingBreaks,
  type Named
} from "./wording-check.ts";

const button = (name: string): Named => ({ kind: "button", name });

describe("the wording rule after a walk", () => {
  it("fails a button, a heading, a tab and a menu item that break it, naming each", () => {
    assert.deepEqual(
      wordingBreaks([
        button("Try another"),
        { kind: "heading", name: "Saved versions" },
        { kind: "tab", name: "Needs A Look" },
        { kind: "menuitem", name: "Fill the Open Cells" },
        button("Start Over")
      ]),
      [
        'button "Try another": the screens say "Try Another"',
        'heading "Saved versions": the screens say "Saved Versions"',
        'tab "Needs A Look": the screens say "Needs a Look"'
      ]
    );
  });

  it("leaves a camp's own words and names outside, but not Shoresh's around them", () => {
    assert.equal(withoutCampWords("Assign Seats"), "Assign {x}");
    assert.equal(withoutCampWords("Staff members"), "{x}");
    assert.deepEqual(
      wordingBreaks([
        button("Assign Seats"),
        button("Time blocks"),
        button("Elective sets"),
        { kind: "heading", name: "Bunk" }
      ]),
      []
    );
    assert.deepEqual(wordingBreaks([button("Go home and Assign Seats")]), [
      'button "Go home and Assign Seats": home'
    ]);
    // A word the camp chose is theirs too.
    assert.deepEqual(wordingBreaks([button("Add a Bunk")], ["Bunk"]), []);
  });

  it("leaves sentences, names with numbers or commas, and the listed exceptions", () => {
    assert.deepEqual(
      wordingBreaks([
        button("Swim, Monday 9:00 to 9:45"),
        button("Week 3 of the summer"),
        button("This is something said to a person, not a button name at all."),
        button("not at camp"),
        button("×")
      ]),
      []
    );
  });

  it("takes a name made of a name and the marks read beside it, piece by piece", () => {
    assert.deepEqual(
      wordingBreaks([
        {
          kind: "button",
          name: "Menu Needs a look Changed since",
          pieces: ["Menu", "Needs a look", "Changed since"]
        }
      ]),
      []
    );
    assert.deepEqual(
      wordingBreaks([
        {
          kind: "button",
          name: "Menu Not a mark here",
          pieces: ["Menu", "Not a mark here"]
        }
      ]),
      ['button "Menu Not a mark here": mark here']
    );
  });

  it("leaves what a person typed in alone, in a name built from it", () => {
    assert.deepEqual(
      wordingBreaks([button("Restore The good one")], [], ["The good one"]),
      []
    );
    assert.deepEqual(wordingBreaks([button("Restore the good one")]), [
      'button "Restore the good one": good one'
    ]);
  });
});
