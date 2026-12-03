const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  goodFloor,
  badFloors,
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

  describe("each floor is a whole number from 0 to 89, as the runner accepts", () => {
    it("accepts 0 to 89", () => {
      expect(badFloors({ A: 0, B: 62, C: 89 })).toEqual([]);
      expect(goodFloor(89)).toBe(true);
    });

    it("fails 90 or more: such a class leaves the file (the 2026-12-01 mistake)", () => {
      expect(badFloors({ A: 92, B: 99, C: 96, D: 90 })).toEqual([
        "A: 92 is not a whole number from 0 to 89 (a class at 90% or more leaves the file)",
        "B: 99 is not a whole number from 0 to 89 (a class at 90% or more leaves the file)",
        "C: 96 is not a whole number from 0 to 89 (a class at 90% or more leaves the file)",
        "D: 90 is not a whole number from 0 to 89 (a class at 90% or more leaves the file)"
      ]);
    });

    it.each([
      ["a fraction", 80.5],
      ["a negative number", -1],
      ["text", "80"],
      ["nothing", null],
      ["a list", [80]]
    ])("fails %s", (_, value) => {
      expect(goodFloor(value)).toBe(false);
      expect(badFloors({ A: value })).toHaveLength(1);
    });

    it("follows the runner's per-class limit", () => {
      expect(goodFloor(92, 95)).toBe(true);
      expect(goodFloor(95, 95)).toBe(false);
    });

    it("leaves a floor that isn't a number to badFloors, not lowered", () => {
      expect(lowered(base, { AgentChecks: "80" })).toEqual([]);
    });

    it("this repository's floors file passes", () => {
      const floors = JSON.parse(
        fs.readFileSync(
          path.join(__dirname, "../apex-coverage-floors.json"),
          "utf8"
        )
      );
      expect(badFloors(floors)).toEqual([]);
    });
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

    it("exits 1 on a raised floor of 90 or more, naming the class", () => {
      const b = write("base.json", JSON.stringify(base));
      expect(
        main([
          b,
          write("high.json", '{"AgentChecks": 92, "ElectiveClear": 99}')
        ])
      ).toBe(1);
      expect(console.error).toHaveBeenCalledWith(
        "  AgentChecks: 92 is not a whole number from 0 to 89 (a class at 90% or more leaves the file)"
      );
      expect(console.error).toHaveBeenCalledWith(
        "  ElectiveClear: 99 is not a whole number from 0 to 89 (a class at 90% or more leaves the file)"
      );
    });

    it("exits 1 on a bad floor even with no base file to compare", () => {
      expect(
        main([path.join(dir, "none.json"), write("h.json", '{"A": 80.5}')])
      ).toBe(1);
    });

    it("reads the per-class limit from the pull request's runner", () => {
      const b = write("base.json", JSON.stringify(base));
      const r = write("r.mjs", "const MIN_CLASS_COVERAGE = 95;\n");
      const h = write("h.json", '{"AgentChecks": 92}');
      expect(main([b, h, r, r])).toBe(0);
      const r90 = write("r90.mjs", "const MIN_CLASS_COVERAGE = 90;\n");
      expect(main([b, h, r90, r90])).toBe(1);
    });

    it("no base file, or no pull request file, has nothing lowered", () => {
      const head = write("head.json", JSON.stringify(base));
      expect(main([path.join(dir, "none.json"), head])).toBe(0);
      expect(main([write("empty.json", ""), head])).toBe(0);
      expect(
        main([write("b.json", JSON.stringify(base)), path.join(dir, "gone")])
      ).toBe(0);
    });

    it("an empty pull request file fails, as the runner can't read it", () => {
      const b = write("base.json", JSON.stringify(base));
      expect(main([b, write("empty.json", " \n")])).toBe(1);
    });

    it("a file that isn't a list of classes fails", () => {
      const b = write("base.json", JSON.stringify(base));
      expect(main([b, write("bad.json", "[1]")])).toBe(1);
      expect(main([b, write("broken.json", "{")])).toBe(1);
    });
  });
});
