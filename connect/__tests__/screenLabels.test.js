/**
 * Every button, tab and menu item the connector names to an AI is spelled as the screens spell it
 * (the screens' own labels, read by scripts/wording.js, one wording rule: scripts/wording-rule.js).
 * An AI tells a person where to click; "Try another" where the screen says "Try Another" sends no
 * one wrong, but two spellings of one button is how the words drift apart.
 */
const fs = require("fs");
const path = require("path");
const { scanAll } = require("../../scripts/wording");

const ROOT = path.join(__dirname, "..", "..");
const CONNECT = path.join(ROOT, "connect");

/** Every file the connector's words live in: its scripts and its skill's Markdown. */
function connectorFiles(dir = CONNECT) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      return ["__tests__", "node_modules", "view"].includes(entry.name)
        ? []
        : connectorFiles(full);
    return /\.(js|md)$/.test(entry.name) ? [full] : [];
  });
}

// Words that read like a button's but are not one here, each with its reason: the connector's answer
// lines and sentences keep the sentence's own capital (the screens' words are for what a person clicks).
const NOT_BUTTONS = {
  "try again":
    "a sentence the app and the answers end with (Try again.), not the button",
  "not placed":
    "a value the screen lists and an answer says (Not placed, the cell was taken)",
  "not set up yet":
    "the hint a cell carries, which stays as it is on the screen",
  "comes in": "the label of a line in an import's answer, as a sentence",
  "last year's schedule":
    "the label of a line in an import's answer, and a kind of file",
  "changed by someone else": "the start of a sentence in a refusal",
  "high priority": "a value the checks say",
  "put back":
    "the start of a sentence in an answer (Put back: it is already there)",
  "leave out": "prose (Leave out zeros), as a verb"
};

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a match in a line is a button named as the screen does not spell it: capitalized as a
 * name (a lowercase one is prose), and not the opening words of a longer quoted sentence or title
 * ("Try another option for a week", "Import a list into one setup screen"), which keep a
 * sentence's capital.
 */
function differs(line, match, exact) {
  if (match[0] === exact || !/^[A-Z]/.test(match[0])) return false;
  const before = line[match.index - 1];
  const after = line[match.index + match[0].length];
  const opensASentence =
    /["'`]/.test(before ?? "") && !/["'`]/.test(after ?? "");
  return !opensASentence;
}

/** Each screen name that keeps the rule (a name let off is on purpose lowercase), by its lowercase. */
function screenNames() {
  const names = new Map();
  for (const { text, problems } of scanAll().found) {
    const clean = text.replace(/…$/, "").trim();
    if (problems.length > 0 || clean.split(/\s+/).length < 2) continue;
    if (/[{}$]/.test(clean) || clean.length > 40) continue;
    if (NOT_BUTTONS[clean.toLowerCase()]) continue;
    names.set(clean.toLowerCase(), clean);
  }
  return names;
}

describe("the connector's words for the screens' buttons", () => {
  it("spells every button, tab and menu item as the screen does", () => {
    const names = screenNames();
    expect(names.size).toBeGreaterThan(50);
    const wrong = [];
    for (const file of connectorFiles()) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        for (const [lower, exact] of names) {
          for (const match of line.matchAll(
            new RegExp(`(?<![\\w'’-])${escape(lower)}(?![\\w'’-])`, "gi")
          )) {
            if (differs(line, match, exact))
              wrong.push(
                `${path.relative(ROOT, file)}:${index + 1} "${match[0]}" (the screen says "${exact}")`
              );
          }
        }
      });
    }
    expect(wrong).toEqual([]);
  });

  it("tells an AI to click only buttons that are on a screen, as spelled", () => {
    const screens = screenNames();
    const said = fs
      .readdirSync(CONNECT)
      .filter((name) => name.endsWith(".js"))
      .map((name) => fs.readFileSync(path.join(CONNECT, name), "utf8"))
      .join("\n");
    for (const button of [
      "Try Another",
      "Start Over",
      "Fill the Open Cells",
      "Looks Right",
      "Update to Match Setup",
      "Import a List"
    ]) {
      // Said by the connector as spelled, and on a screen (a button there, by its lowercase).
      expect(said).toContain(button);
      expect(screens.get(button.toLowerCase())).toBe(button);
    }
  });

  it("names the menu a button is in as the screens have it", () => {
    const week = fs.readFileSync(
      path.join(ROOT, "force-app/main/default/lwc/weekEditor/weekEditor.js"),
      "utf8"
    );
    const manual = fs.readFileSync(
      path.join(ROOT, "force-app/main/default/lwc/manualBuild/manualBuild.js"),
      "utf8"
    );
    // Rainy Day… is in the Build menu (never Edit); Clear Day and Clear Week are in Edit.
    const build = week.slice(week.indexOf("buildRows"));
    expect(build).toContain("rainyItem");
    expect(manual).toContain("Clear Day");
    const misplaced = [];
    for (const file of connectorFiles()) {
      fs.readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (/Edit (>|›) Rainy|Edit menu'?s? Rainy/i.test(line))
            misplaced.push(`${path.relative(ROOT, file)}:${index + 1}`);
        });
    }
    expect(misplaced).toEqual([]);
  });
});
