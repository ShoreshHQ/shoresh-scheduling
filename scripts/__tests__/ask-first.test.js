/**
 * Every change that asks the person first (`AgentAskFirst.Preview`) refuses in run() when nobody
 * was asked (API-1.106): each such class, one by one even when a file holds several, begins its
 * own run(...) with `AgentAskFirst.requireAsked(this)`, or with a one-line method that is only
 * that call. A new one that forgets it, or checks after doing something, fails here.
 */
const fs = require("fs");
const path = require("path");

const CLASSES = path.join(__dirname, "../../force-app/main/default/classes");
const RUN = /\bString\s+run\s*\(\s*Map<String,\s*Object>\s+\w+\s*\)\s*\{/g;
const CHECK = "AgentAskFirst.requireAsked(this)";

// Comments go, and a string becomes '' (a brace or `//` inside one is not code).
const codeOf = (file) =>
  fs
    .readFileSync(path.join(CLASSES, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$|'(?:\\.|[^'\\])*'/gm, (m) =>
      m[0] === "'" ? "''" : ""
    );

// The text between the brace that opens at `open` and its closing brace.
const bodyFrom = (code, open) => {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    if (code[i] === "}" && --depth === 0) return code.slice(open + 1, i);
  }
  throw new Error("a brace is never closed");
};

const depthAt = (text, at) => {
  let depth = 0;
  for (let i = 0; i < at; i++)
    depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
  return depth;
};

// The classes that implement AgentAskFirst.Preview, as "File" or "File.Inner", with their bodies.
const asking = [];
for (const file of fs.readdirSync(CLASSES)) {
  if (!file.endsWith(".cls") || /Test(Calls)?\.cls$/.test(file)) continue;
  const code = codeOf(file);
  const top = file.slice(0, -4);
  for (const m of code.matchAll(/\bclass\s+(\w+)([^{]*)\{/g)) {
    if (!/\bimplements\b[\s\S]*\bAgentAskFirst\.Preview\b/.test(m[2])) continue;
    asking.push({
      name: m[1] === top ? top : `${top}.${m[1]}`,
      body: bodyFrom(code, m.index + m[0].length - 1)
    });
  }
}

// The run(...) the class itself has, not an inner class's, and what it does first.
const firstStatementOfRun = (body) => {
  for (const m of body.matchAll(RUN)) {
    if (depthAt(body, m.index) !== 0) continue;
    const inside = bodyFrom(body, m.index + m[0].length - 1);
    return inside.slice(0, inside.indexOf(";") + 1).trim();
  }
  return null;
};

// Two that ask another way, each pinned to what it does and why.
const EXCEPTIONS = {
  // It has no run() of its own: it extends AgentCells, whose run() begins with askedFirst().
  "AgentClearCells.Clear": () => {
    const cells = codeOf("AgentCells.cls");
    expect(firstStatementOfRun(bodyFrom(cells, cells.indexOf("{")))).toBe(
      "askedFirst();"
    );
    expect(cells).toMatch(
      /void askedFirst\(\)\s*\{\s*if \(this instanceof AgentAskFirst\.Preview\)\s*\{\s*AgentAskFirst\.requireAsked\(this\);\s*\}\s*\}/
    );
  },
  // Unasked, an unreadable plan is answered; only the replace_edited flag would replace what is
  // the person's, so only then does it need the question. (A string reads as '' here.)
  AgentImportSpecialSchedule: ({ body }) => {
    const flag = "body.get('replace_edited') == true";
    expect(
      fs.readFileSync(
        path.join(CLASSES, "AgentImportSpecialSchedule.cls"),
        "utf8"
      )
    ).toContain(flag);
    const m = [...body.matchAll(RUN)].find((r) => depthAt(body, r.index) === 0);
    const opening = bodyFrom(body, m.index + m[0].length - 1)
      .replace(/\s+/g, " ")
      .trim();
    expect(opening.startsWith(`if (body.get('') == true) { ${CHECK}; }`)).toBe(
      true
    );
  }
};

it("finds the ask-first changes", () => {
  const names = asking.map((a) => a.name);
  expect(names).toContain("AgentDeleteSeason");
  expect(names).toContain("AgentClearCells.Clear");
  expect(names.length).toBeGreaterThan(20);
});

it.each(asking.map((a) => [a.name, a]))(
  "%s refuses when nobody was asked",
  (name, found) => {
    if (EXCEPTIONS[name]) return EXCEPTIONS[name](found);
    const first = firstStatementOfRun(found.body);
    expect(first).not.toBeNull();
    if (first === `${CHECK};`) return;
    const helper = first.match(/^(\w+)\(\);$/);
    expect(helper).not.toBeNull();
    expect(found.body).toMatch(
      new RegExp(
        `\\bvoid ${helper[1]}\\(\\)\\s*\\{\\s*${CHECK.replace(/[().]/g, "\\$&")};\\s*\\}`
      )
    );
  }
);
