const fs = require("fs");
const path = require("path");
const {
  select,
  hasTestMethods,
  MIRRORED_SCREENS,
  EXAMPLES_READ_BY
} = require("../ci-apex-tests");

const DIR = "force-app/main/default/classes";

// A small camp of classes: electives on one side, the week editor on the other.
const CLASSES = {
  ElectiveClear: "public class ElectiveClear { }",
  AgentElectives:
    "public class AgentElectives { void a() { ElectiveClear.run(); } }",
  ElectiveClearTest:
    "@IsTest private class ElectiveClearTest { @IsTest static void t() { new ElectiveClear(); } }",
  AgentElectivesTest:
    "@IsTest private class AgentElectivesTest { @IsTest static void t() { agentelectives.go(); } }",
  AgentCell: "public class AgentCell { }",
  AgentCellTest:
    "@IsTest private class AgentCellTest { @IsTest static void t() { AgentCell c; } }",
  // Names in comments and strings are not uses.
  UnrelatedTest:
    "@IsTest private class UnrelatedTest { // ElectiveClear\n @IsTest static void t() { String s = 'AgentElectives'; } }",
  TestData: "@IsTest public class TestData { }",
  CellExamplesTest:
    "@IsTest private class CellExamplesTest { @IsTest static void t() { } }"
};

describe("ci-apex-tests", () => {
  it("an electives change runs the tests that reach it, directly or through other classes", () => {
    const r = select([`${DIR}/ElectiveClear.cls`], CLASSES);
    expect(r.tests).toEqual(["AgentElectivesTest", "ElectiveClearTest"]);
    expect(r.why).toContain(
      "AgentElectivesTest <- AgentElectives <- ElectiveClear"
    );
  });

  it("a changed test class runs itself; docs and plain screens add nothing", () => {
    expect(
      select(
        [
          `${DIR}/AgentCellTest.cls`,
          `${DIR}/AgentCellTest.cls-meta.xml`,
          "docs/ci-setup.md",
          "skills/helper-brief/heavy-lock.sh",
          "force-app/main/default/lwc/campSetupGrid/campSetupGrid.js"
        ],
        CLASSES
      ).tests
    ).toEqual(["AgentCellTest"]);
  });

  it("a screen Apex repeats runs its Apex class's tests", () => {
    expect(
      select(["force-app/main/default/lwc/weekEditor/weekEditor.js"], CLASSES)
        .tests
    ).toEqual(["AgentCellTest"]);
  });

  it("shared examples run the Apex test that reads them, and only it; other static resources add nothing", () => {
    for (const f of [
      "force-app/main/default/staticresources/CellExamples.json",
      "force-app/main/default/staticresources/CellExamples.resource-meta.xml"
    ]) {
      const r = select([f], CLASSES);
      expect([r.tests, r.reason]).toEqual([
        ["CellExamplesTest"],
        "1 test class reach CellExamplesTest"
      ]);
    }
    expect(
      select(
        ["force-app/main/default/staticresources/Connector/manifest.json"],
        CLASSES
      ).tests
    ).toEqual([]);
  });

  it("the connector's version and manifest run no Apex test", () => {
    const r = select(
      [
        "connect/extension/version.json",
        "connect/extension/manifest.json",
        "force-app/main/default/staticresources/Connector.resource-meta.xml"
      ],
      CLASSES
    );
    expect(r.tests).toEqual([]);
    expect(select(["connect/camp.js"], CLASSES).tests).toEqual([]);
  });

  it("names every Apex class that reads a static resource, by the resource it reads", () => {
    const dir = path.join(__dirname, "../../", DIR);
    const read = {};
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".cls"))) {
      const source = fs.readFileSync(path.join(dir, file), "utf8");
      for (const m of source.matchAll(
        /FROM\s+StaticResource\s+WHERE\s+Name\s*=\s*'(\w+)'/gi
      )) {
        read[m[1]] = [...(read[m[1]] || []), file.slice(0, -4)].sort();
      }
    }
    expect(Object.keys(read).length).toBeGreaterThan(0);
    expect(read).toEqual(EXAMPLES_READ_BY);
  });

  // The maps name screens and resources as text, which no compiler checks: a renamed screen or
  // resource would silently stop choosing its Apex tests.
  it("every screen and resource the maps name exists", () => {
    const root = path.join(__dirname, "../../force-app/main/default");
    const screens = fs.readdirSync(path.join(root, "lwc"));
    const resources = fs
      .readdirSync(path.join(root, "staticresources"))
      .filter((f) => f.endsWith(".resource-meta.xml"))
      .map((f) => f.replace(".resource-meta.xml", ""));
    for (const screen of Object.keys(MIRRORED_SCREENS)) {
      expect(screens).toContain(screen);
    }
    for (const resource of Object.keys(EXAMPLES_READ_BY)) {
      expect(resources).toContain(resource);
    }
  });

  it("a test data builder runs everything", () => {
    const r = select(
      [`${DIR}/ElectiveClear.cls`, `${DIR}/TestData.cls`],
      CLASSES
    );
    expect(r.tests).toBe("all");
    expect(r.reason).toContain("TestData");
  });

  it.each([
    "force-app/main/default/triggers/WeekTrigger.trigger",
    "force-app/main/default/objects/Week__c/fields/StartDate__c.field-meta.xml",
    "force-app/main/default/permissionsets/Scheduler.permissionset-meta.xml",
    "sfdx-project.json",
    ".github/workflows/ci-org.yml",
    "scripts/ci-apex-tests.js",
    "something-new.txt"
  ])("%s runs everything", (file) => {
    expect(select([`${DIR}/AgentCell.cls`, file], CLASSES).tests).toBe("all");
  });

  // CI-1 (docs/ci-setup.md): a test reaches a trigger by saving a record, never by naming it.
  describe("CI-1: a class a trigger calls runs everything", () => {
    const camp = {
      ...CLASSES,
      FormerNames: "public class FormerNames { }",
      ActivityTriggerHandler:
        "public class ActivityTriggerHandler { void a() { FormerNames.keep(); } }",
      FormerNamesTest:
        "@IsTest private class FormerNamesTest { @IsTest static void t() { FormerNames f; } }"
    };
    const triggers = {
      ActivityTrigger:
        "trigger ActivityTrigger on Activity__c (before insert) { ActivityTriggerHandler.run(); }",
      // A name in a trigger's comment is not a call.
      WeekTrigger:
        "trigger WeekTrigger on Week__c (before insert) { // AgentCell\n }"
    };

    it("a handler, and a class a handler reaches, run everything, saying why", () => {
      const r = select([`${DIR}/ActivityTriggerHandler.cls`], camp, triggers);
      expect(r.tests).toBe("all");
      expect(r.reason).toContain(
        "ActivityTriggerHandler runs inside ActivityTrigger"
      );
      const through = select([`${DIR}/FormerNames.cls`], camp, triggers);
      expect(through.tests).toBe("all");
      expect(through.reason).toContain(
        "ActivityTriggerHandler <- FormerNames runs inside ActivityTrigger"
      );
    });

    it("a class no trigger reaches still runs only its tests", () => {
      expect(select([`${DIR}/AgentCell.cls`], camp, triggers).tests).toEqual([
        "AgentCellTest"
      ]);
    });

    it("changing ActivityTriggerHandler, or any class a trigger calls, never selects 0 tests in this repository", () => {
      const read = (dir, ext) => {
        const full = path.join(__dirname, "../../", dir);
        return Object.fromEntries(
          fs
            .readdirSync(full)
            .filter((f) => f.endsWith(ext))
            .map((f) => [
              f.slice(0, -ext.length),
              fs.readFileSync(path.join(full, f), "utf8")
            ])
        );
      };
      const classes = read(DIR, ".cls");
      const repoTriggers = read("force-app/main/default/triggers", ".trigger");
      expect(
        select([`${DIR}/ActivityTriggerHandler.cls`], classes, repoTriggers)
          .tests
      ).toBe("all");
      const zero = Object.keys(classes).filter((name) => {
        if (hasTestMethods(classes[name])) return false;
        const r = select([`${DIR}/${name}.cls`], classes, repoTriggers);
        return r.tests !== "all" && r.tests.length === 0;
      });
      // A class no test and no trigger reaches would select none: there is none today.
      expect(zero).toEqual([]);
    });
  });

  // CI-6 (docs/ci-setup.md): a changed class no test reaches is tested by running everything.
  it("CI-6: a changed class that no test class reaches runs everything, never none", () => {
    const withNew = {
      ...CLASSES,
      BrandNew: "public class BrandNew { }"
    };
    const r = select([`${DIR}/BrandNew.cls`, `${DIR}/AgentCell.cls`], withNew);
    expect(r.tests).toBe("all");
    expect(r.reason).toContain("no test class reaches BrandNew");
    // A deleted class (no longer in the pull request) has nothing to test.
    expect(select([`${DIR}/Gone.cls`], CLASSES).tests).toEqual([]);
  });

  it("no changed files runs everything", () => {
    expect(select([], CLASSES).tests).toBe("all");
  });

  it("more than 40 test classes runs everything", () => {
    const many = { Core: "public class Core { }" };
    for (let i = 0; i < 41; i++) {
      many[`T${i}Test`] =
        `@IsTest private class T${i}Test { @IsTest static void t() { Core c; } }`;
    }
    const r = select([`${DIR}/Core.cls`], many);
    expect(r.tests).toBe("all");
    expect(r.reason).toContain("41 test classes");
  });

  // 2026-12-28: a batch with one class and the online app beside it ran all 261.
  it.each([
    "cloudflare/src/worker.ts",
    "core/engine/src/cell.rs",
    "screens/records/records.ts",
    "scripts/ready.js",
    "package.json",
    ".github/workflows/ci.yml"
  ])("%s beside a class adds nothing to that class's tests", (file) => {
    const alone = select([`${DIR}/AgentCell.cls`], CLASSES).tests;
    expect(alone.length).toBeGreaterThan(0);
    expect(select([`${DIR}/AgentCell.cls`, file], CLASSES).tests).toEqual(
      alone
    );
  });
});
