const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  lowered,
  runnerLoosened,
  main
} = require("../apex-coverage-floors-guard");

// CI-2 (docs/ci-setup.md): a coverage floor may only go up.
describe("CI-2: coverage floors only go up", () => {
  const base = { AgentChecks: 80, ElectiveClear: 70 };

  it("passes a raised floor and a class taken out (it now needs 90%)", () => {
    expect(lowered(base, { AgentChecks: 85 })).toEqual([]);
    expect(lowered(base, base)).toEqual([]);
  });

  it("fails a lowered floor", () => {
    expect(lowered(base, { AgentChecks: 79, ElectiveClear: 70 })).toEqual([
      "AgentChecks: 80% -> 79%"
    ]);
  });

  it("fails a class added to the file: its bar was 90%", () => {
    expect(lowered(base, { ...base, NewClass: 60 })).toEqual([
      "NewClass: added at 60% (it needed 90%)"
    ]);
  });

  it("fails a floor that isn't a number", () => {
    expect(lowered(base, { AgentChecks: "80" })).toEqual([
      'AgentChecks: "80" is not a number'
    ]);
  });

  describe("the runner's limits (scripts/run-apex-tests.mjs)", () => {
    const runner = (cover, perClass, file) =>
      `const MIN_COVERAGE = ${cover};\nconst MIN_CLASS_COVERAGE = ${perClass};\nconst FLOORS_FILE = "${file}";\n`;
    const main_ = runner(75, 90, "scripts/apex-coverage-floors.json");

    it("passes the same or higher limits", () => {
      expect(runnerLoosened(main_, main_)).toEqual([]);
      expect(
        runnerLoosened(
          main_,
          runner(80, 95, "scripts/apex-coverage-floors.json")
        )
      ).toEqual([]);
    });

    it("fails a lowered limit, another floors file, or a limit it can't read", () => {
      expect(
        runnerLoosened(main_, runner(70, 85, "scripts/other.json"))
      ).toEqual([
        "MIN_COVERAGE: 75 -> 70",
        "MIN_CLASS_COVERAGE: 90 -> 85",
        'FLOORS_FILE: "scripts/apex-coverage-floors.json" -> "scripts/other.json"'
      ]);
      expect(
        runnerLoosened(
          main_,
          "const MIN_COVERAGE = 75;\nconst FLOORS_FILE = x;\n"
        )
      ).toEqual([
        "MIN_CLASS_COVERAGE: 90 -> can't be read",
        'FLOORS_FILE: "scripts/apex-coverage-floors.json" -> can\'t be read'
      ]);
      expect(runnerLoosened(main_, null)).toEqual([
        "scripts/run-apex-tests.mjs: taken out"
      ]);
    });

    it("reads this repository's runner", () => {
      const source = fs.readFileSync(
        path.join(__dirname, "../run-apex-tests.mjs"),
        "utf8"
      );
      expect(runnerLoosened(source, source)).toEqual([]);
      expect(
        runnerLoosened(
          source,
          source.replace(/MIN_CLASS_COVERAGE = \d+/, "MIN_CLASS_COVERAGE = 0")
        )
      ).toEqual(["MIN_CLASS_COVERAGE: 90 -> 0"]);
    });
  });

  describe("from the files", () => {
    let dir;
    const write = (name, value) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, value);
      return file;
    };
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "floors-"));
      jest.spyOn(console, "log").mockImplementation(() => {});
      jest.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
      jest.restoreAllMocks();
    });

    it("exits 1 naming the class, and 0 when nothing goes down", () => {
      const b = write("base.json", JSON.stringify(base));
      expect(main([b, write("down.json", '{"AgentChecks": 50}')])).toBe(1);
      expect(console.error).toHaveBeenCalledWith("  AgentChecks: 80% -> 50%");
      expect(main([b, write("up.json", '{"AgentChecks": 81}')])).toBe(0);
    });

    it("exits 1 when the pull request's runner lowers a limit", () => {
      const b = write("base.json", JSON.stringify(base));
      const r = write("base-runner.mjs", "const MIN_COVERAGE = 75;\n");
      expect(
        main([b, b, r, write("r.mjs", "const MIN_COVERAGE = 74;\n")])
      ).toBe(1);
      expect(console.error).toHaveBeenCalledWith("  MIN_COVERAGE: 75 -> 74");
      expect(main([b, b, r, r])).toBe(0);
    });

    it("no base file, or no pull request file, has nothing lowered", () => {
      const head = write("head.json", JSON.stringify(base));
      expect(main([path.join(dir, "none.json"), head])).toBe(0);
      expect(main([write("empty.json", ""), head])).toBe(0);
      expect(
        main([write("b.json", JSON.stringify(base)), path.join(dir, "gone")])
      ).toBe(0);
    });

    it("a file that isn't a list of classes fails", () => {
      const b = write("base.json", JSON.stringify(base));
      expect(main([b, write("bad.json", "[1]")])).toBe(1);
      expect(main([b, write("broken.json", "{")])).toBe(1);
    });
  });
});
