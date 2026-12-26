/**
 * rulebook/regenerate.js with stand-in steps, in a small repository of its own: what a look keeps,
 * what a write does, and each stop.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { look, write } = require("../regenerate");

const LETTERS = "core/engine/src/letters.rs";
const GENERATED = ["rulebook/cases", LETTERS];
const dirs = [];

/** A committed repository holding these files. */
function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "regenerate-test-"));
  dirs.push(root);
  const git = (...a) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], {
      cwd: root
    });
  git("init", "-q");
  put(root, files);
  git("add", "-A");
  git("commit", "-qm", "start");
  return root;
}

function put(root, files) {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
}

/** A step that runs this JavaScript in the copy. */
const step = (name, code) => ({ name, cmd: ["node", "-e", code] });
const rewrite = (file, text) =>
  step(
    "rewrite",
    `require("fs").writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(text)})`
  );
const at = (root, f) => fs.readFileSync(path.join(root, f), "utf8");
const START = {
  "rulebook/cases/a.json": '{"cases":[\n{"id":"a-1","w":"one"}\n]}\n',
  [LETTERS]: "L1\n",
  "other.txt": "x\n"
};

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => {
  jest.restoreAllMocks();
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

describe("rulebook:regenerate", () => {
  it("looks without writing, then writes exactly what it kept", () => {
    const root = repo(START);
    const steps = [
      rewrite(
        "rulebook/cases/a.json",
        '{"cases":[\n{"id":"a-1","w":"two"}\n]}\n'
      ),
      rewrite("rulebook/cases/b.json", '{"cases":[]}\n'),
      rewrite(LETTERS, "L2\n")
    ];
    const seen = look(root, { steps, generated: GENERATED });
    expect(seen.changed).toEqual([
      "rulebook/cases/a.json",
      "rulebook/cases/b.json"
    ]);
    expect(seen.areas).toEqual(["a", "b"]);
    expect(seen.letters).toBe(true);
    expect(at(root, "rulebook/cases/a.json")).toContain("one");
    const shown = console.log.mock.calls.map((c) => c[0]).join("\n");
    expect(shown).toMatch(/a\.json: 1 lines out, 1 lines in\n\s+ids: a-1/);
    expect(shown).toContain(`${LETTERS} differs`);
    expect(write(root).wrote).toEqual(seen.changed);
    expect(at(root, "rulebook/cases/a.json")).toContain("two");
    expect(at(root, LETTERS)).toBe("L1\n");
    // The files the write left are not "edits" to the next look, which finds nothing more.
    expect(look(root, { steps, generated: GENERATED }).changed).toEqual([]);
  });

  it("sees a same-length edit, a changed top-level key, a reorder and a doubled id", () => {
    const text =
      '{"from":"x","cases":[\n{"id":"a-1","w":"one"},\n{"id":"a-2","w":"two"}\n]}\n';
    const root = repo({ ...START, "rulebook/cases/a.json": text });
    for (const changed of [
      text.replace("one", "uno"),
      text.replace('"from":"x"', '"from":"y"'),
      '{"from":"x","cases":[\n{"id":"a-2","w":"two"},\n{"id":"a-1","w":"one"}\n]}\n',
      text.replace("a-2", "a-1")
    ]) {
      const seen = look(root, {
        steps: [rewrite("rulebook/cases/a.json", changed)],
        generated: GENERATED
      });
      expect(seen.changed).toEqual(["rulebook/cases/a.json"]);
    }
  });

  it("stops, keeping nothing, when a step changes a file that is not generated", () => {
    const root = repo(START);
    const seen = look(root, {
      steps: [rewrite("other.txt", "y\n")],
      generated: GENERATED
    });
    expect(seen).toMatchObject({ stopped: "outside", strays: ["other.txt"] });
    expect(write(root).stopped).toBe("look again");
    expect(at(root, "other.txt")).toBe("x\n");
  });

  it("refuses to start when a generated file holds someone's own edit", () => {
    const root = repo(START);
    put(root, { "rulebook/cases/a.json": "edited by hand\n" });
    expect(look(root, { steps: [], generated: GENERATED }).stopped).toBe(
      "edits"
    );
  });

  it("says to look again when the tree changed between the look and the write", () => {
    const root = repo(START);
    look(root, {
      steps: [rewrite("rulebook/cases/a.json", "new\n")],
      generated: GENERATED
    });
    put(root, { "other.txt": "changed since\n" });
    expect(write(root).stopped).toBe("look again");
    expect(at(root, "rulebook/cases/a.json")).toContain("one");
  });

  it("keeps the log of a step that fails", () => {
    const root = repo(START);
    const failing = step("breaks", 'console.error("because"); process.exit(3)');
    expect(() =>
      look(root, { steps: [failing], generated: GENERATED })
    ).toThrow(/log\.txt/);
    const log = path.join(root, ".git", "rulebook-regenerate", "log.txt");
    expect(fs.readFileSync(log, "utf8")).toContain("because");
  });
});
