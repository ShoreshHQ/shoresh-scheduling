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

const git = (root, ...a) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], {
    cwd: root
  });
const commit = (root) => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "c");
};
const keptFile = (root, f) =>
  path.join(root, ".git", "rulebook-regenerate", "files", f);
const leftovers = (root) =>
  execFileSync("find", [
    root,
    "-name",
    "*.regenerating",
    "-not",
    "-path",
    "*/.git/*"
  ])
    .toString()
    .trim();

/** A committed repository holding these files. */
function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "regenerate-test-"));
  dirs.push(root);
  git(root, "init", "-q");
  put(root, files);
  commit(root);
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

  const A = "rulebook/cases/a.json";
  const B = "rulebook/cases/b.json";
  const two = () => [rewrite(A, "new a\n"), rewrite(B, "new b\n")];

  it("removes its temporary files when a write fails in the copy phase", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    fs.rmSync(keptFile(root, B));
    expect(() => write(root)).toThrow();
    expect(leftovers(root)).toBe("");
    expect(at(root, A)).toContain("one");
  });

  it("finishes a write that was cut off between the renames", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    // The first rename happened; the second file is still its temporary copy.
    fs.copyFileSync(keptFile(root, A), path.join(root, A));
    fs.copyFileSync(keptFile(root, B), path.join(root, `${B}.regenerating`));
    expect(write(root).wrote).toEqual([A, B]);
    expect([at(root, A), at(root, B), leftovers(root)]).toEqual([
      "new a\n",
      "new b\n",
      ""
    ]);
  });

  it("stops a look after a cut-off write, keeping the plan, until the files are put back", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    fs.copyFileSync(keptFile(root, A), path.join(root, A));
    fs.copyFileSync(keptFile(root, B), path.join(root, `${B}.regenerating`));
    expect(look(root, { steps: two(), generated: GENERATED }).stopped).toBe(
      "cut off"
    );
    expect(console.log.mock.calls.flat().join("\n")).toContain(
      "a write was cut off"
    );
    expect(leftovers(root)).toBe("");
    // The plan is kept: the write still finishes it.
    expect(write(root).wrote).toEqual([A, B]);
  });

  it("looks again after the files a cut-off write left are put back with git", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    fs.copyFileSync(keptFile(root, A), path.join(root, A));
    git(root, "checkout", "--", A);
    expect(look(root, { steps: two(), generated: GENERATED }).changed).toEqual([
      A,
      B
    ]);
  });

  it("is not stopped when a commit brought a file the plan would have written", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    fs.copyFileSync(keptFile(root, A), path.join(root, A));
    commit(root);
    expect(look(root, { steps: two(), generated: GENERATED }).changed).toEqual([
      B
    ]);
  });

  it("writes the deletion of a generated file, and stops at a hand deletion", () => {
    const root = repo(START);
    const gone = step(
      "deletes",
      `require("fs").unlinkSync(${JSON.stringify(A)})`
    );
    expect(look(root, { steps: [gone], generated: GENERATED }).changed).toEqual(
      [A]
    );
    expect(write(root).removed).toEqual([A]);
    expect(fs.existsSync(path.join(root, A))).toBe(false);
    expect(look(root, { steps: [], generated: GENERATED }).stopped).not.toBe(
      "edits"
    );
    put(root, { [A]: "back\n" });
    commit(root);
    look(root, { steps: [], generated: GENERATED });
    fs.rmSync(path.join(root, A));
    expect(look(root, { steps: [], generated: GENERATED }).stopped).toBe(
      "edits"
    );
    expect(console.log.mock.calls.flat().join("\n")).toContain("git checkout");
  });

  it("says to look again when a commit was made between the look and the write", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    put(root, { "other.txt": "committed\n" });
    commit(root);
    expect(write(root).stopped).toBe("look again");
    expect(at(root, A)).toContain("one");
  });

  it("keeps nothing when the tree changes while the look runs", () => {
    const root = repo(START);
    const meddling = rewrite(path.join(root, "other.txt"), "changed during\n");
    expect(
      look(root, { steps: [meddling, ...two()], generated: GENERATED }).stopped
    ).toBe("changed");
    expect(write(root).stopped).toBe("look again");
  });

  it("is not stopped by a plan file that was itself cut off while being written", () => {
    const root = repo(START);
    look(root, { steps: two(), generated: GENERATED });
    const keep = path.join(root, ".git", "rulebook-regenerate");
    fs.writeFileSync(path.join(keep, "plan.json.tmp"), '{"fingerprint":"ab');
    expect(look(root, { steps: two(), generated: GENERATED }).changed).toEqual([
      A,
      B
    ]);
  });
});
