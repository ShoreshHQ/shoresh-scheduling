// The shared stand-ins for Apex methods (jest/apex-stand-ins.js): each name in the list must be a
// real @AuraEnabled method, so a typo or a method Apex no longer has cannot hide behind a stand-in;
// a stand-in answers like an Apex import nobody mocked; and no suite declares a plain copy again.
const { readFileSync, readdirSync } = require("fs");
const { join } = require("path");
const list = require("../apex-stand-ins-list");

const ROOT = join(__dirname, "..", "..");
const CLASSES = join(ROOT, "force-app/main/default/classes");
const LWC = join(ROOT, "force-app/main/default/lwc");

// Every method that follows an @AuraEnabled line (other annotations may sit between).
function auraMethods(apexClass) {
  const text = readFileSync(join(CLASSES, `${apexClass}.cls`), "utf8");
  const found = new Set();
  const method =
    /@AuraEnabled[^\n]*\n(?:\s*@[^\n]*\n)*\s*(?:public|global)\s+static\s+[^(;=]*?\b(\w+)\s*\(/g;
  for (let m = method.exec(text); m; m = method.exec(text)) found.add(m[1]);
  return found;
}

describe("shared Apex stand-ins", () => {
  const entries = Object.entries(list).flatMap(([apexClass, methods]) =>
    methods.map((method) => [apexClass, method])
  );

  it.each(entries)("%s.%s is an @AuraEnabled method", (apexClass, method) => {
    expect([...auraMethods(apexClass)]).toContain(method);
  });

  it("keeps each class's methods sorted and each once", () => {
    for (const methods of Object.values(list)) {
      expect(methods).toEqual([...new Set(methods)].sort());
    }
    expect(Object.keys(list)).toEqual(Object.keys(list).sort());
  });

  it("gives a fresh stand-in that answers with a resolved promise", async () => {
    const getVersions =
      require("@salesforce/apex/SchedulesController.getVersions").default;
    expect(jest.isMockFunction(getVersions)).toBe(true);
    expect(getVersions.mock.calls).toEqual([]);
    await expect(getVersions({ weekId: "w" })).resolves.toBeUndefined();
    expect(getVersions).toHaveBeenCalledWith({ weekId: "w" });
  });

  it("registers only the listed methods", () => {
    expect(() =>
      require("@salesforce/apex/AppVersion.installedVersion")
    ).toThrow(/Cannot find module/);
  });

  it("is not declared again in a suite as a plain copy", () => {
    const plain =
      /jest\.mock\(\s*"@salesforce\/apex\/(\w+\.\w+)",\s*\(\)\s*=>\s*(?:apex\(\)|\(\{\s*default:\s*jest\.fn\(\)\s*\}\)),\s*\{\s*virtual:\s*true\s*\}/g;
    const again = [];
    for (const dir of readdirSync(LWC)) {
      let tests;
      try {
        tests = readdirSync(join(LWC, dir, "__tests__"));
      } catch (e) {
        continue;
      }
      for (const file of tests.filter((name) => name.endsWith(".test.js"))) {
        const text = readFileSync(join(LWC, dir, "__tests__", file), "utf8");
        for (let m = plain.exec(text); m; m = plain.exec(text)) {
          const [apexClass, method] = m[1].split(".");
          if ((list[apexClass] || []).includes(method)) {
            again.push(`${dir}/__tests__/${file}: ${m[1]}`);
          }
        }
      }
    }
    expect(again).toEqual([]);
  });
});
