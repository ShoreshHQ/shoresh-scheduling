const { problems, compare } = require("../connector-version-guard");

const v = (version, contents) => ({ version, contents });

describe("connector-version-guard", () => {
  it("passes an unchanged file, a new one, and new contents under a higher version", () => {
    expect(problems(v("1.0.5", "aa"), v("1.0.5", "aa"))).toEqual([]);
    expect(problems(null, v("1.0.5", "aa"))).toEqual([]);
    expect(problems(v("1.0.5", "aa"), v("1.0.6", "bb"))).toEqual([]);
  });

  it("fails new contents under the same or a lower version (a hash edited by hand)", () => {
    expect(
      problems(v("1.0.5", "aaaaaaaaa"), v("1.0.5", "bbbbbbbbb"))
    ).toHaveLength(1);
    expect(problems(v("1.0.5", "aa"), v("1.0.4", "bb"))[0]).toMatch(/--bump/);
  });

  it("fails a version that moved with the same contents, and a removed file", () => {
    expect(problems(v("1.0.5", "aa"), v("1.0.6", "aa"))).toHaveLength(1);
    expect(problems(v("1.0.5", "aa"), null)).toHaveLength(1);
  });

  it("compares numbers, not text: 1.0.10 is above 1.0.9", () => {
    expect(compare("1.0.10", "1.0.9")).toBe(1);
    expect(problems(v("1.0.9", "aa"), v("1.0.10", "bb"))).toEqual([]);
  });
});
