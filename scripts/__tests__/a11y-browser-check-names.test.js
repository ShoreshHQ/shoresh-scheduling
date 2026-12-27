/**
 * The names the real-browser check looks for (scripts/a11y-browser-check.mjs) are names the screens
 * hold, and a button's or heading's keeps the wording rule (scripts/a11y-browser-check-names.js).
 * The org check ran after "every heading, button, tab and menu name capitalizes each word" and 20
 * of its lines looked for the old names (2026-12-27); no Jest test read the script. Each plant
 * below is a rename or a slip made in a copy of the script's text (never in a file); every one must
 * be caught.
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  expectedNames,
  phrase,
  problemsIn,
  screens
} = require("../a11y-browser-check-names.js");

const SOURCE = fs.readFileSync(
  path.join(__dirname, "..", "a11y-browser-check.mjs"),
  "utf8"
);

// Under the wording rule's letter but right as they are, and why each stays.
const STAYS = {
  "That's right":
    "An answer to an import's question (choicesImport.js), small letters by decision.",
  "Leave Out Photo club": "Photo club is the made-up camp's own typed name.",
  "Same location? pool":
    "The camp's own word and a made-up name, the question as the screen asks it.",
  "Mon{x}, rainy day":
    "A grid cell's name: a day, an activity and a note, data.",
  "Gym games{x}times? this": "A grid cell's name: data, a sentence.",
  "{x}, {x} electives?, Elective set": "A tile's name: data, a sentence.",
  "Use the file's for all: 1 change":
    "A sentence on a button, its colon the rule's."
};

// Names a screen builds while it runs, from the camp's words or its data, so no screen file holds
// them whole. Listed by name: a rename in the script is caught, a rename in the screen is not.
const ELSEWHERE = {
  "Not electives": "importEngine/questions.js: `Not ${the camp's word}`",
  "Pool Details": "`${name} Details` (editableTable) on the made-up location",
  "Season Actions": "campSetup labels.seasonActions",
  "Note 1": "about.js: `Note ${note}`",
  "Back to Note 1 in the Text": "about.js: `Back to Note ${note} in the Text`",
  "Add Fixed Activity": 'program.js: `Add ${t.s("FixedActivity")}`',
  "Change 1 Elective":
    "plan.js saveListLabel: `Change ${count} ${the camp's word}`",
  "Assign Seats": 'electiveSeats: `Assign ${t.p("Seats")}`',
  "By Camper": "electiveSeats's two views, named with the camp's words",
  "Undo Rebuilt": "a line's own Undo, named for what it did",
  "← Monday": "a day's way back, named for the day",
  "Period 6": "a time block of the made-up camp"
};

const SCREENS = screens();
const problems = (source) => problemsIn(source, SCREENS, STAYS, ELSEWHERE);

describe("the real-browser check expects names the screens hold, in the wording rule's form", () => {
  it("reads the names it should (not an empty list passing)", () => {
    expect(expectedNames(SOURCE).length).toBeGreaterThan(120);
  });

  it("holds none that breaks the rule or that no screen holds", () => {
    expect(problems(SOURCE)).toEqual([]);
  });

  it("lists nothing in STAYS or ELSEWHERE that the script no longer looks for", () => {
    const looked = new Set(expectedNames(SOURCE).map((n) => n.words.trim()));
    const unused = [...Object.keys(STAYS), ...Object.keys(ELSEWHERE)].filter(
      (k) => !looked.has(k.trim())
    );
    expect(unused).toEqual([]);
  });

  it("knows words from more than words", () => {
    expect(phrase("Bunk 1 details")).toBe("Bunk 1 details");
    expect(phrase("(Re-import|Import) Last Year")).toBeNull();
  });

  describe("plants: each is caught", () => {
    const PLANTS = [
      [
        "a heading renamed in small letters",
        "name: /^Import a List$/",
        "name: /^Import a list$/"
      ],
      [
        "a heading renamed, capitalized, to a name no screen holds",
        "name: /^How the Sheet Was Read$/",
        "name: /^How the File Was Read$/"
      ],
      [
        "a button renamed to small letters",
        'named(/^Cancel$/, { tag: "button" })',
        'named(/^cancel$/, { tag: "button" })'
      ],
      [
        "a button renamed right to a name no screen holds (Back to Roots to Back to Table)",
        'named(/^Back to Roots$/, { tag: "button" })',
        'named(/^Back to Table$/, { tag: "button" })'
      ],
      [
        "a lower-case look-up of Import Last Year",
        "(Re-import|Import) Last Year$/",
        "(Re-import|Import) last year$/"
      ],
      [
        "a camp's word beside lower-case words (Take X off)",
        "`^Take ${DAY} Off ",
        "`^Take ${DAY} off "
      ],
      [
        "a link renamed to a name no screen holds",
        'named(/^Back to Note 1 in the Text$/, { tag: "a" })',
        'named(/^Back to Note 1 in the Article$/, { tag: "a" })'
      ],
      [
        "an input renamed to a name no screen holds",
        'named(/^Name on the sheet$/, { tag: "input" })',
        'named(/^Sheet name$/, { tag: "input" })'
      ],
      [
        "a choice renamed to a name no screen holds",
        "SETUP_CHANGE_BLOCK = /^Period 6$/",
        "SETUP_CHANGE_BLOCK = /^Period Six$/"
      ]
    ];
    it.each(PLANTS)("%s", (_what, from, to) => {
      expect(SOURCE.includes(from)).toBe(true);
      expect(problems(SOURCE.replace(from, to)).length).toBeGreaterThan(0);
    });
  });
});
