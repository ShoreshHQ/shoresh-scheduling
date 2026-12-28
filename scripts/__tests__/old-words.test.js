/** The check that no Apex test still expects words the rulebook has changed (scripts/old-words.js). */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");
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
    const before = file(["a", "Not placed"], ["b", "Taken out"]);
    const after = file(["a", "All placed"], ["c", "Not placed"]);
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

  it("are not a case's own label or the rules it cites", () => {
    const before = file(["a", "All placed"]);
    const after = file(["a", "All placed"]);
    Object.assign(before.cases[0], {
      name: "Old label",
      protocol: ["Old rule"]
    });
    Object.assign(after.cases[0], {
      name: "New label",
      protocol: ["New rule"]
    });
    expect(goneWords(before, after)).toEqual([]);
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

  it("is found where the words come again, after a longer word that has them", () => {
    expect(said("  String s = 'Elective seatsX, Elective seats';")).toEqual([
      { line: 3, words: "Elective seats" }
    ]);
  });

  it("is found whatever marks the words have", () => {
    const words = "Half-day (1 of 2) + $5 a/b?";
    expect(stillSaid(test(`  String s = '${words}';`), [words])).toEqual([
      { line: 3, words }
    ]);
  });

  it("is not one that says it in a comment, in other capitals, or inside another word", () => {
    expect(
      said(
        "  // it said 'Elective seats' before",
        "  /* 'Elective seats' */",
        "  String r = 'xElective seats';",
        "  String s = 'the elective seats';",
        "  String t = 'Elective seatsX';"
      )
    ).toEqual([]);
  });
});

describe("the script, run as CI runs it", () => {
  const CASES = "rulebook/cases/campWords/cases.json";
  const APEX = "force-app/main/default/classes/IncomingTest.cls";
  let repo, seal;
  const git = (...args) =>
    execFileSync("git", ["-C", repo, ...args], { env: seal.env() });
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(
      path.join(repo, name),
      typeof text === "string" ? text : JSON.stringify(text, null, 2)
    );
  };
  const run = (...base) => {
    const script = path.join(__dirname, "..", "old-words.js");
    const { status, stdout, stderr } = spawnSync("node", [script, ...base], {
      cwd: repo,
      encoding: "utf8",
      env: seal.env()
    });
    return { status, said: stdout + stderr };
  };
  const OLD = file(["a", "Elective seats"], ["b", "Not placed yet"]);
  const NEW = file(["a", "Elective Seats"], ["b", "Not placed yet"]);

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "old-words-"));
    seal = createSeal();
    seal.expectLocalGit();
    git("init", "-q");
    write(CASES, OLD);
    write("rulebook/cases/rows.json", { rows: ["Old row"] });
    write(APEX, test("  String s = 'on the Elective seats screen';"));
    git("add", ".");
    git(
      ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
      ...["-c", "core.hooksPath=/dev/null", "commit", "-qm", "before"]
    );
  });
  afterEach(() => {
    seal.finish();
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it("fails on #932's mistake, by file and line, and passes once it is mended", () => {
    write(CASES, NEW);
    const { status, said } = run("HEAD");
    expect(status).toBe(1);
    expect(said).toContain(`${APEX}:3 says "Elective seats"`);
    write(APEX, test("  String s = 'on the Elective Seats screen';"));
    expect(run("HEAD")).toEqual({
      status: 0,
      said: expect.stringContaining("passed: 1 ")
    });
  });

  it("leaves words alone that another file still says", () => {
    write(CASES, NEW);
    write("rulebook/cases/other.json", OLD);
    expect(run("HEAD").status).toBe(0);
  });

  it("reads every test class, whatever its name, says how many, and no other class", () => {
    const old = "  String s = 'the Elective seats screen';";
    const classes = path.dirname(APEX);
    write(CASES, NEW);
    write(APEX, test("  // mended"));
    write(
      `${classes}/Plain.cls`,
      `// @IsTest\npublic class Plain {\n${old}\n}`
    );
    write(
      `${classes}/PlaceCases.cls`,
      test("  // none").replace("@IsTest", "@isTest(SeeAllData=false)")
    );
    expect(run("HEAD")).toEqual({
      status: 0,
      said: expect.stringContaining("none left in 2 Apex test classes")
    });
    write(`${classes}/PlaceCases.cls`, test(old));
    const { status, said } = run("HEAD");
    expect(status).toBe(1);
    expect(said).toContain(`${classes}/PlaceCases.cls:3 says`);
    expect(said).not.toContain("Plain.cls");
  });

  it("fails when it finds no test class to read", () => {
    write(CASES, NEW);
    write(APEX, "public class IncomingTest {}");
    expect(run("HEAD")).toEqual({
      status: 1,
      said: expect.stringContaining("No Apex test class")
    });
  });

  it.each(["atCamp", "cells", "work"])(
    "has nothing to compare in %s, which holds no cases, and only there",
    (name) => {
      write(`rulebook/cases/${name}.json`, { [name]: ["Old row"] });
      git("add", ".");
      git(
        ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
        ...["-c", "core.hooksPath=/dev/null", "commit", "-qm", "more"]
      );
      write(`rulebook/cases/${name}.json`, { [name]: ["New row"] });
      expect(run("HEAD")).toEqual({
        status: 0,
        said: expect.stringContaining("Nothing to compare")
      });
      write(CASES, NEW);
      expect(run("HEAD").status).toBe(1);
    }
  );

  it("follows a file that was renamed", () => {
    git("mv", CASES, "rulebook/cases/words.json");
    write("rulebook/cases/words.json", NEW);
    git("add", ".");
    const { status, said } = run("HEAD");
    expect(status).toBe(1);
    expect(said).toContain(`${APEX}:3`);
  });

  it("fails, naming it, on a file whose cases are no longer under that name", () => {
    write(CASES, { rows: NEW.cases });
    expect(run("HEAD")).toEqual({
      status: 1,
      said: expect.stringContaining(`${CASES} has no cases`)
    });
  });

  it("counts all a deleted file said as gone, and fails only on what a test still says", () => {
    git("rm", "-q", CASES);
    const { status, said } = run("HEAD");
    expect(status).toBe(1);
    expect(said).toContain(`${APEX}:3 says "Elective seats"`);

    write(APEX, test("  String s = 'on the Elective Seats screen';"));
    expect(run("HEAD")).toEqual({
      status: 0,
      said: expect.stringContaining("passed: 2 ")
    });
  });

  it("lets a deleted file's words stand where another file says them", () => {
    git("rm", "-q", CASES);
    write("rulebook/cases/other.json", OLD);
    expect(run("HEAD")).toEqual({
      status: 0,
      said: expect.stringContaining("passed: 0 ")
    });
  });

  it("fails on a changed file that never had cases, which it can't read", () => {
    write("rulebook/cases/rows.json", { rows: ["New row"] });
    expect(run("HEAD")).toEqual({
      status: 1,
      said: expect.stringContaining("rows.json has no cases")
    });
  });

  it("doesn't say it passed when there was nothing to compare, or no base", () => {
    const { status, said } = run("HEAD");
    expect(status).toBe(0);
    expect(said).toContain("Nothing to compare");
    expect(said).not.toContain("passed");
    expect(run().status).toBe(2);
    expect(run("no-such-commit").status).not.toBe(0);
  });
});
