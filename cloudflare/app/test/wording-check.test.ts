/** The walks' wording check, on its own: what it fails, and what it leaves to the camp. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  SPOKEN,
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
      'button "Time blocks": the screens say "Time Blocks"'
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
        { kind: "heading", name: "not at camp" },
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

  it("leaves a count beside a name as a note, but not a count inside a button's own words", () => {
    assert.deepEqual(
      wordingBreaks([
        {
          kind: "heading",
          name: "High Priority 5 activities",
          pieces: ["High Priority", "5", "activities"]
        },
        {
          kind: "button",
          name: "Roots 3 electives",
          pieces: ["Roots", "3 electives"]
        }
      ]),
      []
    );
    assert.deepEqual(wordingBreaks([button("Add 1 activity")]), [
      'button "Add 1 activity": activity'
    ]);
  });

  it("lets off only the spoken lines that the screens' files still say", () => {
    const lwc = path.join(
      import.meta.dirname,
      "../../../force-app/main/default/lwc"
    );
    const text = readdirSync(lwc, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".js") && !file.includes("__tests__"))
      .map((file) => readFileSync(path.join(lwc, file), "utf8"))
      .join("\n");
    for (const one of SPOKEN) {
      assert.ok(one.why.length > 20, one.part);
      assert.ok(text.includes(one.source), `${one.part}: ${one.source}`);
    }
    const said = (name: string): Named => ({
      kind: "button",
      name,
      labelled: true
    });
    // The counter's and the problem lines' words are let off in the page, not here.
    assert.notDeepEqual(wordingBreaks([said("3 short · 10 to look at")]), []);
    assert.deepEqual(
      wordingBreaks([said("Music has no location.")], ["Music"]),
      []
    );
    assert.deepEqual(wordingBreaks([said("Change Swim is an activity")]), []);
    assert.deepEqual(wordingBreaks([said("Music has no spot.")], ["Music"]), [
      'button "Music has no spot.": has no spot'
    ]);
    // Only a label said aloud may be one: words shown are judged, and a pattern holds to its own shape.
    assert.notDeepEqual(
      wordingBreaks([button("Music has no location.")], ["Music"]),
      []
    );
    assert.notDeepEqual(wordingBreaks([button("What is a Season")]), []);
    assert.notDeepEqual(wordingBreaks([said("What is a Season")]), []);
    assert.notDeepEqual(
      wordingBreaks([said("Juniors, what is an elective")]),
      []
    );
  });

  it("looks at the screens' own spelling before an exception, and lets a mark off only beside a name", () => {
    // "Needs a look" is a mark's words; as the whole name of a button it is the screens' "Needs a Look".
    assert.notDeepEqual(wordingBreaks([button("Needs a look")]), []);
    assert.notDeepEqual(wordingBreaks([button("Last name")]), []);
    // The words of a problem line are no one's button: a line is let off by where it comes from
    // (a mark in the page), never by its words.
    assert.notDeepEqual(wordingBreaks([button("Still needed")]), []);
    assert.notDeepEqual(wordingBreaks([button("short")]), []);
    assert.notDeepEqual(wordingBreaks([button("to look at")]), []);
    assert.notDeepEqual(wordingBreaks([button("Change it to")]), []);
    // An answer to a question is in the question's own words, with its value; no other button is.
    assert.deepEqual(wordingBreaks([button("Change it to 10:00–10:40")]), []);
    assert.deepEqual(wordingBreaks([button("Change it to 2 time blocks")]), []);
    assert.notDeepEqual(wordingBreaks([button("Change the time")]), []);
    assert.notDeepEqual(wordingBreaks([button("Keep the thing")]), []);
    assert.deepEqual(
      wordingBreaks([
        {
          kind: "button",
          name: "Menu Last name",
          pieces: ["Menu", "Last name"]
        }
      ]),
      []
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
