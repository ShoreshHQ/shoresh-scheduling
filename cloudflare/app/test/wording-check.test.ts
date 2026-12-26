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

  it("leaves a camp's own typed words and names outside, but not Shoresh's around them", () => {
    assert.equal(withoutCampWords("Assign Seats", ["Seat"]), "Assign {x}");
    // Shoresh's own standard words are not masked: they keep the rule too.
    assert.equal(withoutCampWords("Time blocks"), "Time blocks");
    assert.deepEqual(wordingBreaks([button("Time blocks")]), [
      'button "Time blocks": blocks'
    ]);
    assert.deepEqual(wordingBreaks([button("Time Blocks")]), []);
    assert.deepEqual(
      wordingBreaks(
        [button("Assign Seats"), { kind: "heading", name: "Bunk" }],
        ["Seat", "Bunk"]
      ),
      []
    );
    assert.deepEqual(
      wordingBreaks([button("Go home and Assign Seats")], ["Seat"]),
      ['button "Go home and Assign Seats": home']
    );
    // A word the camp chose is theirs too, as typed.
    assert.deepEqual(wordingBreaks([button("Add a Bunk")], ["Bunk"]), []);
  });

  it("does not let a stop, a comma, a colon, an & or a number excuse a button, tab or menu item", () => {
    assert.deepEqual(wordingBreaks([button("save the thing.")]), [
      'button "save the thing.": save thing'
    ]);
    assert.deepEqual(wordingBreaks([button("Save the Thing, soon")]), [
      'button "Save the Thing, soon": soon'
    ]);
    assert.deepEqual(wordingBreaks([button("Save Thing: later")]), [
      'button "Save Thing: later": later'
    ]);
    assert.deepEqual(wordingBreaks([button("Save & close")]), [
      'button "Save & close": the screens say "Close"'
    ]);
    assert.deepEqual(wordingBreaks([button("Move up 3 of the week")]), [
      'button "Move up 3 of the week": up week'
    ]);
    assert.deepEqual(
      wordingBreaks([{ kind: "menuitem", name: "undo the last change?" }]),
      ['menuitem "undo the last change?": undo last change']
    );
  });

  it("leaves a heading that is a sentence, a long line, the exceptions and a bare number", () => {
    assert.deepEqual(
      wordingBreaks([
        { kind: "heading", name: "Nothing is needed here." },
        button("This is something said to a person, not a button name at all."),
        button("Swim, Monday 9:00 to 9:45"),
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
