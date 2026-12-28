/** The check that no Apex test still expects words the rulebook has changed (scripts/old-words.js). */
const { goneWords, stillSaid } = require("../old-words");

const file = (...cases) => ({
  cases: cases.map(([id, title, ask = {}]) => ({
    id,
    name: `Case ${id}`,
    ask,
    reply: { answer: { title } }
  }))
});
const test = (...lines) =>
  ["@IsTest", "private class ATest {", ...lines, "}"].join("\n");

describe("the words a change takes out of the rulebook", () => {
  it("are those no answer says any more", () => {
    const before = file(["a", "Elective seats"], ["b", "Chug seats"]);
    const after = file(["a", "Elective Seats"], ["b", "Chug seats"]);
    expect(goneWords(before, after)).toEqual(["Elective seats"]);
  });

  it("are not those another case says still, nor those of a case taken out", () => {
    const before = file(["a", "Not placed"], ["b", "All placed"]);
    const after = file(["a", "All placed"]);
    after.cases.push(file(["c", "Not placed"]).cases[0]);
    expect(goneWords(before, after)).toEqual([]);
  });

  it("are not a made-up camp's own names, nor what another file says still", () => {
    const before = file(
      ["a", "Group A", { group: "Group A" }],
      ["b", "Not placed"]
    );
    const after = file(["a", "Group 1", { group: "Group 1" }], ["b", "Left"]);
    expect(goneWords(before, after)).toEqual(["Not placed"]);
    const other = file(["z", "Not placed"]);
    expect(goneWords(before, after, [after, other])).toEqual([]);
  });

  it("are not what a case asks, nor a single word, which is right in too many places", () => {
    const before = file(["a", "Seat", { word: "Old words" }]);
    const after = file(["a", "Place", { word: "New words" }]);
    expect(goneWords(before, after)).toEqual([]);
  });
});

describe("an Apex test that still says them", () => {
  const said = (...lines) => stillSaid(test(...lines), ["Elective seats"]);

  it("is found by its line, inside a longer sentence", () => {
    expect(
      said("  // one", "  String s = 'once on the Elective seats screen';")
    ).toEqual([{ line: 4, words: "Elective seats" }]);
  });

  it("is not one that says it in a comment, in other capitals, or inside another word", () => {
    expect(
      said(
        "  // the Elective seats screen",
        "  String s = 'the elective seats';",
        "  String t = 'Elective seatsX';"
      )
    ).toEqual([]);
  });
});
