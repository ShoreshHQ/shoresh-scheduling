/**
 * The skill a camp's AI reads (connect/skill/, docs/protocol/api/connector.md): it may name only
 * tools the connector has and rule IDs the protocol has, so it can't drift from either.
 */
const fs = require("fs");
const path = require("path");
const { CAPABILITIES } = require("../capabilities");
const { protocolIndex } = require("../../scripts/protocol-index.js");

const SKILL = path.join(__dirname, "../skill");

/** Every file in the skill folder, { path from connect/skill: its text }. */
function skillTexts(dir = SKILL, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) skillTexts(full, out);
    else out[path.relative(SKILL, full)] = fs.readFileSync(full, "utf8");
  }
  return out;
}

const TOOLS = new Set(CAPABILITIES.map((c) => c.name));
// The few input and answer field names the skill names that aren't tools, each checked to be one
// a tool really takes or says. Anything else snake_case must be a tool, so a misspelt tool fails.
const FIELDS = new Set(["open_questions", "cleared_by_hand", "needs_a_look"]);
const INPUTS = new Set(
  CAPABILITIES.flatMap((c) => Object.keys(c.inputSchema.properties || {}))
);
// The first word of every tool (read, change, list…): a hyphenated word starting with one, three
// words or more, is a tool written with hyphens.
const VERBS = new Set([...TOOLS].map((t) => t.split("_")[0]));

/**
 * What a text names that isn't there: every snake_case word must be a tool or on FIELDS, a tool
 * written with hyphens (`read-week-checks`, in backticks or looking like one) is named, and every
 * rule ID ("CORE-6.1", or a range "CORE-1.1 to CORE-1.39" or "CORE-1.1 to 1.39", both ends) one
 * the protocol has.
 */
function unknownNames(text, ids) {
  const unknown = [];
  for (const [word] of text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) {
    if (!TOOLS.has(word) && !FIELDS.has(word)) unknown.push(word);
  }
  for (const m of text.matchAll(/(`?)\b([a-z]+(?:-[a-z]+)+)\b(`?)/g)) {
    const [, open, word, close] = m;
    const parts = word.split("-");
    if (
      (open && close) ||
      TOOLS.has(parts.join("_")) ||
      (VERBS.has(parts[0]) && parts.length >= 3)
    )
      unknown.push(word);
  }
  const range =
    /\b([A-Z]+)-(\d+)\.(\d+)\b(?: to (?:([A-Z]+)-)?(?:(\d+)\.(\d+)))?/g;
  for (const m of text.matchAll(range)) {
    const [, prefix, layer, n, toPrefix, toLayer, toN] = m;
    const named = [`${prefix}-${layer}.${n}`];
    if (toN) named.push(`${toPrefix || prefix}-${toLayer}.${toN}`);
    for (const id of named) if (!ids.has(id)) unknown.push(id);
  }
  // A rule written loosely ("ELECT-2.x") names no rule.
  for (const [loose] of text.matchAll(/\b[A-Z]+-\d+\.[a-z]\b/g)) {
    unknown.push(loose);
  }
  return unknown;
}

// API-1.163
describe("the Shoresh skill", () => {
  const texts = skillTexts();
  const ids = new Set(protocolIndex().map((s) => s.id));

  it("namesOnlyRealToolsAndRules: every tool the skill names is in capabilities.js and every rule ID in the protocol", () => {
    expect(Object.keys(texts).length).toBeGreaterThan(1);
    for (const [file, text] of Object.entries(texts)) {
      expect([file, unknownNames(text, ids)]).toEqual([file, []]);
    }
  });

  it("catchesAMissingName: a misspelt tool, a tool's input that isn't on the list, a hyphenated tool, a rule ID or a range end that isn't there is named", () => {
    const known = new Set(["CORE-6.1", "CORE-1.1"]);
    expect(
      unknownNames(
        "Use `read_week_checks`, `open_questions`, `read_week_check`, `from_week`, `read-week-checks`, read-week-draft, `rainy-day` and a look-alike or one-off (CORE-6.1, CORE-9.99, CORE-1.1 to 1.99, ELECT-2.x).",
        known
      )
    ).toEqual([
      "read_week_check",
      "from_week",
      "read-week-checks",
      "read-week-draft",
      "rainy-day",
      "CORE-9.99",
      "CORE-1.99",
      "ELECT-2.x"
    ]);
  });

  it("listsOnlyRealFields: every field name the skill may name is one a tool really takes or answers", () => {
    // What read_week_checks answers is written by the screen's own counter (lines.js).
    const counter = fs.readFileSync(
      path.join(
        __dirname,
        "../../force-app/main/default/lwc/weekChecks/lines.js"
      ),
      "utf8"
    );
    for (const field of FIELDS)
      expect([
        field,
        INPUTS.has(field) || counter.includes(`${field}: `)
      ]).toEqual([field, true]);
  });

  it("isAnAgentSkill: SKILL.md's header has the open format's fields only, its name the folder's", () => {
    const folders = fs.readdirSync(SKILL);
    expect(folders).toEqual(["camp-scheduling"]);
    const skill = texts[path.join("camp-scheduling", "SKILL.md")];
    const [, header] = /^---\n([\s\S]*?)\n---\n/.exec(skill);
    const fields = [...header.matchAll(/^([a-z-]+):/gm)].map((m) => m[1]);
    expect(
      fields.filter(
        (f) =>
          ![
            "name",
            "description",
            "license",
            "compatibility",
            "metadata",
            "allowed-tools"
          ].includes(f)
      )
    ).toEqual([]);
    expect(/^name: (.+)$/m.exec(header)[1]).toBe("camp-scheduling");
    const description = /^description: >-\n((?: {2}.*\n?)+)/m
      .exec(header)[1]
      .replace(/\s+/g, " ")
      .trim();
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(1024);
    // Kept small: SKILL.md under 500 lines, every file it points to one level down and there.
    expect(skill.split("\n").length).toBeLessThan(500);
    for (const [, link] of skill.matchAll(/\]\(([^)]+\.md)\)/g)) {
      expect([
        link,
        fs.existsSync(path.join(SKILL, "camp-scheduling", link))
      ]).toEqual([link, true]);
    }
  });

  it("namesMadeUpCampsOnly: every camp a worked example names is marked made up", () => {
    for (const [file, text] of Object.entries(texts)) {
      // Camp Setup is a screen, not a camp.
      for (const [camp] of text.matchAll(
        /\bCamp (?!Setup)[A-Z]\w+(?: [A-Z]\w+)*/g
      )) {
        expect([file, camp, text.includes(`${camp} (made up)`)]).toEqual([
          file,
          camp,
          true
        ]);
      }
    }
  });
});

// CLOSE-4.5, CLOSE-4.9
describe("rainy day's plain words", () => {
  const {
    RAINY_DAY_RULE
  } = require("../../force-app/main/default/lwc/weekEditor/rain.js");
  const flat = (text) => text.replace(/\s+/g, " ");

  it("rainyDayRuleAsTheCodeSaysIt: the rainy_day tool and the skill's special-days note say the rule as rain.js does", () => {
    const tool = CAPABILITIES.find((c) => c.name === "rainy_day");
    expect(tool.description).toContain(RAINY_DAY_RULE);
    const note =
      skillTexts()[
        path.join("camp-scheduling", "reference", "special-days.md")
      ];
    expect(flat(note)).toContain(RAINY_DAY_RULE);
  });
});

// LOCK-4.6, API-1.30: a cell the person emptied on purpose is never offered to be filled, wherever
// an AI reads about Open cells.
describe("what an AI is told of cells cleared or changed by hand", () => {
  const texts = skillTexts();
  const guide = (name) =>
    texts[path.join("camp-scheduling", "reference", name)].replace(/\s+/g, " ");
  const told = (name) => CAPABILITIES.find((c) => c.name === name).description;

  it("read_week_checks, its guide and the publishing guide say what cleared_by_hand means", () => {
    for (const text of [
      told("read_week_checks"),
      guide("reading-checks.md"),
      guide("publishing-and-versions.md")
    ]) {
      expect(text).toMatch(/cleared_by_hand/);
      expect(text).toMatch(/emptied on purpose/);
      expect(text).toMatch(/[Nn]ever offer to fill it/);
    }
  });

  it("read_week_checks and its guide say what needs_a_look counts", () => {
    for (const text of [told("read_week_checks"), guide("reading-checks.md")]) {
      expect(text).toMatch(/needs_a_look/);
      expect(text).toMatch(/Manual Build week that is only Open or short/);
    }
  });

  it("every build says it keeps hand edits, and none calls a hand edit a lock", () => {
    for (const name of [
      "build_week",
      "try_another_option",
      "bring_back_option"
    ]) {
      expect(told(name)).toMatch(/[Ll]ocked cells and hand edits are kept/);
      expect(told(name)).not.toMatch(/hand edits that aren't locked/);
    }
    expect(told("fill_open_cells")).toMatch(
      /a cell locked empty or cleared by hand stays empty/
    );
    expect(guide("building-a-week.md")).not.toMatch(/becomes a lock/);
  });
});
