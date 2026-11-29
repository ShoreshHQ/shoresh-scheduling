const fs = require("fs");
const os = require("os");
const path = require("path");
const { lowered, main } = require("../apex-coverage-floors-guard");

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
