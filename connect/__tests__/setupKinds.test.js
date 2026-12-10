/**
 * The shared setup-kinds description (force-app/.../staticresources/SetupKinds.json), which the
 * server (SetupKindsTest) and the screens (setupKinds.test.js) also pass: the fields the AI is
 * told each kind has are exactly the ones the server sets by plain name (API-1.49, API-1.50), so
 * a field added to a kind is never left out of what the AI is told, nor one told that isn't there.
 */
const fs = require("fs");
const path = require("path");
const { byName } = require("../capabilities");

const { kinds } = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      "../../force-app/main/default/staticresources/SetupKinds.json"
    ),
    "utf8"
  )
);

const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
];

/** "TimeBlock" -> "time block": the kind as the description says it. */
const spoken = (term) => term.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** Text with what it says in brackets left out, brackets inside brackets too. */
function withoutBrackets(text) {
  let depth = 0;
  let kept = "";
  for (const ch of text) {
    if (ch === "(") depth += 1;
    if (depth === 0) kept += ch;
    if (ch === ")") depth -= 1;
  }
  return kept.replace(/ +([,;.])/g, "$1").replace(/ +$/, "");
}

/** The plain names a kind's piece of the description lists ("monday to sunday": each day). */
function namesIn(piece) {
  return piece
    .split(", ")
    .flatMap((name) => (name === "monday to sunday" ? DAYS : [name]));
}

// API-1.49, API-1.50
describe("the setup fields the AI is told each kind has", () => {
  const described =
    byName("add_to_setup").inputSchema.properties.fields.description;
  // What is said in brackets is about a field, not a field: left out, with its own semicolons.
  const [, each] = described.split("Each kind's fields: ").map(withoutBrackets);
  const [list, onlyAName] = each.split(". ");
  const pieces = list.split("; ");
  const kindOfPiece = (term) =>
    pieces.find((piece) => piece.startsWith(`${spoken(term)} `));

  it("change_in_setup is told the same fields as add_to_setup", () => {
    expect(
      byName("change_in_setup").inputSchema.properties.fields.description
    ).toContain(described);
  });

  it.each(
    kinds
      .filter((k) => k.foundByName && k.fields.length)
      .map((k) => [k.kind, k])
  )("a %s's", (term, example) => {
    const piece = kindOfPiece(term);
    expect(piece).toBeDefined();
    const told = namesIn(piece.slice(spoken(term).length + 1));
    expect(told).toEqual(example.fields.map((f) => f.name));
  });

  it("names every kind with only a name as having only a name", () => {
    const bare = kinds.filter((k) => k.foundByName && !k.fields.length);
    expect(bare.length).toBeGreaterThan(0);
    bare.forEach((k) => {
      expect(onlyAName.toLowerCase()).toContain(spoken(k.kind).split(" ")[0]);
      expect(kindOfPiece(k.kind)).toBeUndefined();
    });
    expect(pieces).toHaveLength(
      kinds.filter((k) => k.foundByName && k.fields.length).length
    );
  });

  it("change_elective is told an elective's fields", () => {
    const offering = kinds.find((k) => k.kind === "Offering");
    const told =
      byName("change_elective").inputSchema.properties.fields.description;
    // "What to set: seats (...), no_seat_limit (...), minimum_to_run (...)."
    const names = withoutBrackets(told)
      .replace(/^What to set: /, "")
      .replace(/\.$/, "");
    expect(namesIn(names)).toEqual(offering.fields.map((f) => f.name));
  });
});

/** A tool's inputs: its own, and the names its "fields" says it sets ("What to set: ..."). */
function inputsOf(tool) {
  const { properties } = tool.inputSchema;
  const fields = properties.fields ? properties.fields.description || "" : "";
  return [
    ...Object.keys(properties),
    ...(withoutBrackets(fields).match(/[a-z]+(?:_[a-z]+)*/g) || [])
  ];
}

// API-1.49
describe("where the AI sets what a kind's own tools don't", () => {
  const elsewhere = kinds.flatMap((k) =>
    k.elsewhere.map((e) => [k.kind, e.field, e.how])
  );

  it.each(elsewhere)(
    "a %s's %s names tools and inputs the AI has",
    (term, field, how) => {
      // "change_season start_date", "archive_season, bring_back_season", "none yet"
      const words = how.match(/[a-z]+(?:_[a-z]+)+/g) || [];
      let tool = null;
      words.forEach((word) => {
        if (byName(word)) {
          tool = byName(word);
          return;
        }
        expect(tool).not.toBeNull();
        expect(inputsOf(tool)).toContain(word);
      });
      expect(words.length > 0 || how.includes("none yet")).toBe(true);
    }
  );
});
