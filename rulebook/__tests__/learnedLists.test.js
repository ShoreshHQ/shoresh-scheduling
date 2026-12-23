// The Rust core's learned-answer lists (core/engine/src/learned.rs) are today's: the pattern
// templates are c/patterns TEMPLATES (and LearnedAnswers.TEMPLATES), the families' answers
// LearnedChoices.BY_FAMILY, and an answer's room ImportAnswer__c.Answer__c's length. A change
// there must be made in the core too.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const rust = read("core/engine/src/learned.rs");
const between = (text, start, end) => {
  const from = text.indexOf(start);
  return text.slice(from, text.indexOf(end, from));
};
const words = (text) =>
  [...text.matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => m[1] ?? m[2]);

it("the core's pattern templates are the screens' and Apex's, in their order", () => {
  const core = words(between(rust, "pub const TEMPLATES", "];"));
  const screens = words(
    between(
      read("force-app/main/default/lwc/patterns/patterns.js"),
      "TEMPLATES = ",
      ");"
    )
  );
  const apex = words(
    between(
      read("force-app/main/default/classes/LearnedAnswers.cls"),
      "TEMPLATES = ",
      "};"
    )
  );
  expect(core.length).toBeGreaterThan(0);
  expect(core).toEqual(screens);
  expect(core).toEqual(apex);
});

it("the core's families and their answers are LearnedChoices'", () => {
  const apex = read("force-app/main/default/classes/LearnedChoices.cls");
  const family = (text) =>
    [
      ...text.matchAll(
        /["']([A-Za-z]+)["']\s*(?:=>|,\s*&)\s*(?:new Set<String>)?\[?\{?([^}\]]*)[}\]]/g
      )
    ].map((m) => [m[1], words(m[2])]);
  const core = family(between(rust, "pub const FAMILIES", "];"));
  expect(core.length).toBe(7);
  expect(core).toEqual(family(between(apex, "BY_FAMILY", "};\n")));
  expect(words(between(rust, "const KEEP_OR_CHANGE", ";"))).toEqual(
    words(between(apex, "KEEP_OR_CHANGE = ", "};"))
  );
});

it("the core's answer room is the answer field's length", () => {
  const field = read(
    "force-app/main/default/objects/ImportAnswer__c/fields/Answer__c.field-meta.xml"
  ).match(/<length>(\d+)<\/length>/)[1];
  expect(rust).toContain(`pub const ANSWER_ROOM: usize = ${field};`);
});

it("the core's guessed fields by kind are SetupGuessValues'", () => {
  const apex = between(
    read("force-app/main/default/classes/SetupGuessValues.cls"),
    "FIELDS_OF = ",
    "};\n"
  );
  const fieldsOf = (name) =>
    ({
      OFTEN: "often",
      WHO: "who",
      FITS: "fits",
      DIVISION: "division",
      PERIODS: "periods"
    })[name];
  const apexKinds = [
    ...apex.matchAll(/(\w+)__c\.SObjectType => new Set<String>\{([^}]*)\}/g)
  ].map((m) => [m[1], m[2].split(",").map((f) => fieldsOf(f.trim()))]);
  const core = [
    ...between(rust, "pub const GUESSED_FIELDS", "];").matchAll(
      /\("(\w+)", &\[([^\]]*)\]\)/g
    )
  ].map((m) => [m[1], words(m[2])]);
  expect(core.length).toBe(4);
  expect(core).toEqual(apexKinds);
});

it("the core's camp words are c/patterns CAMP_WORDS, in their order", () => {
  const { CAMP_WORDS } = require("c/patterns");
  const core = [
    ...between(
      read("core/engine/src/patterns/camp_words.rs"),
      "pub const CAMP_WORDS",
      "];"
    ).matchAll(/\(\s*"([^"]*)",\s*"(\w+)",\s*&\[([^\]]*)\],?\s*\)/g)
  ].map((m) => [m[1], m[2], words(m[3])]);
  expect(core.length).toBeGreaterThan(0);
  expect(core).toEqual(CAMP_WORDS.map((w) => [w.name, w.kind, w.also]));
});
