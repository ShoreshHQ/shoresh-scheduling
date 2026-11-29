const fs = require("fs");
const path = require("path");
const {
  systemModeUses,
  registered,
  check,
  scan,
  INHERITED_SHARING,
  sharingNotStated
} = require("../system-mode-register");

const NOTES = `# Notes

## Register of system-mode use

| #   | What        | Where                                    | Why    |
| --- | ----------- | ---------------------------------------- | ------ |
| 1   | Save checks | WeekTriggerHandler, ElectiveSeatSaves.deleteForGood (from ElectiveClear and seat saves); OutgoingRows.seasonsSeen and seasonsSaid (used by SeasonToOpen, AgentSeasons) | Reason |

## Permission choices

| 2   | Not the register | Elsewhere | x |
`;

const cls = (name, body) => ({
  rel: `force-app/main/default/classes/${name}.cls`,
  source: `public with sharing class ${name} {\n${body}\n}`
});
const whats = (source) => systemModeUses(source).map((u) => u.what);

// CI-4 (docs/ci-setup.md): every class that uses system mode is in the reviewer notes' register.
describe("CI-4: system-mode register", () => {
  it("reads only the first name of each item in the register's Where column", () => {
    const names = registered(NOTES);
    expect([...names].sort()).toEqual([
      "ElectiveSeatSaves",
      "OutgoingRows",
      "WeekTriggerHandler"
    ]);
    // Names in parentheses or prose, and outside the register, don't count.
    for (const n of [
      "ElectiveClear",
      "SeasonToOpen",
      "AgentSeasons",
      "seasonsSaid",
      "Elsewhere"
    ]) {
      expect(names.has(n)).toBe(false);
    }
    expect(() => registered("# no register")).toThrow(/Register/);
  });

  it("finds each way Apex runs in system mode", () => {
    expect(
      whats(`void a() {
  List<Week__c> w = [SELECT Id FROM Week__c WITH SYSTEM_MODE];
  Database.update(rows, AccessLevel.SYSTEM_MODE);
  Database.query('SELECT Id FROM Week__c WITH SYSTEM_MODE');
  Database.insert(rows);
  Database.emptyRecycleBin(rows);
  insert rows;
  if (x) delete old;
  List<Week__c> v = [SELECT Id FROM Week__c];
}`)
    ).toEqual([
      "SYSTEM_MODE",
      "SYSTEM_MODE",
      "SYSTEM_MODE",
      "Database.insert without an access level",
      "Database.emptyRecycleBin",
      "insert statement",
      "delete statement",
      "a query without WITH USER_MODE"
    ]);
  });

  it("finds SOSL, cursors, the Immediate and Async saves, a save with brackets, and sharing", () => {
    expect(
      whats(`void a() {
  Search.query(q);
  Search.find(q, AccessLevel.USER_MODE);
  Search.suggest(q, 'Week__c', null);
  Database.getCursor(q);
  Database.getPaginationCursor(q, AccessLevel.USER_MODE);
  Database.insertImmediate(rows);
  Database.deleteAsync(rows);
  insert(rows);
  update (rows);
  insert as system rows;
}`)
    ).toEqual([
      "Search.query without an access level",
      "Search.suggest without an access level",
      "Database.getCursor without an access level",
      "Database.insertImmediate without an access level",
      "Database.deleteAsync without an access level",
      "insert statement",
      "update statement",
      "insert statement"
    ]);
    expect(
      systemModeUses("public without sharing class Open { }", "Open").map(
        (u) => u.what
      )
    ).toEqual(["without sharing"]);
  });

  it("finds the calls that always run in system mode, and a save after a brace-less do", () => {
    expect(
      whats(`void a() {
  Database.getDeleted('Week__c', s, e);
  Database.getUpdated('Week__c', s, e);
  Approval.process(req);
  Approval.lock(ids);
  Approval.unlock(ids);
  Flow.Interview.createInterview('Send', vars).start();
  do insert row; while (more());
}`)
    ).toEqual([
      "Database.getDeleted",
      "Database.getUpdated",
      "Approval.process",
      "Approval.lock",
      "Approval.unlock",
      "Flow.Interview (a flow run from Apex)",
      "insert statement"
    ]);
  });

  it("reads sharing whatever order the modifiers come in", () => {
    for (const decl of [
      "public inherited sharing virtual class Loose { }",
      "public virtual inherited sharing class Loose { }",
      "public abstract inherited sharing class Loose { }",
      "inherited sharing abstract class Loose { }"
    ]) {
      expect(systemModeUses(decl, "Loose").map((u) => u.what)).toEqual([
        "inherited sharing"
      ]);
    }
    expect(
      systemModeUses(
        "public with sharing class ImportUndo {\n  private virtual inherited sharing class Reversal { }\n}",
        "ImportUndo"
      )
    ).toEqual([]);
    for (const decl of [
      "public virtual without sharing class Open { }",
      "global abstract without sharing class Open { }"
    ]) {
      expect(systemModeUses(decl, "Open").map((u) => u.what)).toEqual([
        "without sharing"
      ]);
    }
    expect(sharingNotStated("public with sharing virtual class A { }")).toEqual(
      []
    );
    expect(sharingNotStated("public virtual with sharing class A { }")).toEqual(
      []
    );
  });

  it("a top-level class, and an inner class Salesforce starts on its own, must say its sharing", () => {
    expect(
      sharingNotStated("public class Bare { }").map((u) => u.what)
    ).toEqual(["class Bare doesn't say its sharing"]);
    expect(
      sharingNotStated(`public with sharing class Outer {
  public class Row { public String name; }
  private class Job implements Queueable { public void execute(QueueableContext c) {} }
  private with sharing class Saver implements Database.Batchable<Object> { }
  private class Later implements Schedulable, System.Finalizer { }
}`).map((u) => `${u.line} ${u.what}`)
    ).toEqual([
      "3 inner class Job runs on its own and doesn't say its sharing",
      "5 inner class Later runs on its own and doesn't say its sharing"
    ]);
    const out = check(
      [
        {
          rel: "force-app/main/default/classes/Plain.cls",
          source: "public class Plain { }"
        }
      ],
      NOTES,
      {}
    );
    expect(out.map((o) => [o.name, o.why])).toEqual([
      ["Plain", "must say its sharing (with sharing)"]
    ]);
  });

  it("inherited sharing counts, except for the four inner classes the notes name", () => {
    const inner = (outer, cls) =>
      systemModeUses(
        `public with sharing class ${outer} {\n  private inherited sharing class ${cls} { }\n}`,
        outer
      ).map((u) => u.what);
    expect(inner("ImportUndo", "Reversal")).toEqual([]);
    expect(inner("ImportUndo", "Other")).toEqual(["inherited sharing"]);
    expect(
      systemModeUses("public inherited sharing class Loose { }", "Loose").map(
        (u) => u.what
      )
    ).toEqual(["inherited sharing"]);
    // The notes' count of such inner classes is the list's.
    const notes = fs.readFileSync(
      path.join(__dirname, "../../docs/security-review/reviewer-notes.md"),
      "utf8"
    );
    expect(notes).toContain(
      `(${INHERITED_SHARING.size} inner classes are \`inherited sharing\``
    );
  });

  it("user mode, comments and words in strings are not system mode", () => {
    expect(
      whats(`// WITH SYSTEM_MODE in a comment; insert rows;
void a() {
  List<Week__c> w = [SELECT Id FROM Week__c WHERE Name = :n WITH USER_MODE];
  Database.update(rows, AccessLevel.USER_MODE);
  Database.query(q, AccessLevel.USER_MODE);
  String s = 'insert rows; [SELECT Id FROM Week__c]';
  Integer inserted = update;
  insert as user rows;
  update as user (rows);
  rows.insert(x);
}`)
    ).toEqual([]);
  });

  it("fails a class that uses system mode outside the register, naming each place", () => {
    const out = check(
      [
        cls(
          "StaffMemberTriggerHandler",
          "  List<StaffMember__c> s = [SELECT Id FROM StaffMember__c WITH SYSTEM_MODE];"
        ),
        cls(
          "WeekTriggerHandler",
          "  List<Week__c> w = [SELECT Id FROM Week__c WITH SYSTEM_MODE];"
        ),
        cls(
          "ElectiveSeatSaves",
          "  void d() { Database.emptyRecycleBin(rows); }"
        ),
        cls(
          "UserOnly",
          "  List<Week__c> w = [SELECT Id FROM Week__c WITH USER_MODE];"
        )
      ],
      NOTES,
      { WeekTriggerHandler: 1, ElectiveSeatSaves: 1 }
    );
    expect(out.map((o) => [o.name, o.why, o.uses])).toEqual([
      [
        "StaffMemberTriggerHandler",
        "not in the register",
        [{ line: 2, what: "SYSTEM_MODE" }]
      ]
    ]);
  });

  it("a registered class must stay at its pinned count of sites: a new site fails, and so does a stale pin", () => {
    const week = (n) =>
      cls(
        "WeekTriggerHandler",
        Array.from(
          { length: n },
          () => "  List<Week__c> w = [SELECT Id FROM Week__c WITH SYSTEM_MODE];"
        ).join("\n")
      );
    expect(check([week(1)], NOTES, { WeekTriggerHandler: 1 })).toEqual([]);
    expect(
      check([week(2)], NOTES, { WeekTriggerHandler: 1 }).map((o) => o.why)
    ).toEqual([
      "2 system-mode sites, pinned at 1 in scripts/system-mode-sites.json"
    ]);
    expect(check([week(1)], NOTES, {}).map((o) => o.why)).toEqual([
      "1 system-mode sites and no pin in scripts/system-mode-sites.json"
    ]);
    expect(
      check([week(1)], NOTES, { WeekTriggerHandler: 1, Gone: 2 }).map(
        (o) => `${o.name}: ${o.why}`
      )
    ).toEqual([
      "Gone: pinned, but uses no system mode: take it out of scripts/system-mode-sites.json"
    ]);
  });

  it("test classes are left out; triggers are checked", () => {
    const out = check(
      [
        {
          rel: "force-app/main/default/classes/WeekTest.cls",
          source:
            "@IsTest\nprivate class WeekTest {\n  @IsTest static void t() { insert new Week__c(); }\n}"
        },
        {
          rel: "force-app/main/default/triggers/CampTrigger.trigger",
          source:
            "trigger CampTrigger on Camp__c (before insert) {\n  delete [SELECT Id FROM Week__c WITH SYSTEM_MODE];\n}"
        }
      ],
      NOTES,
      {}
    );
    expect(out.map((o) => o.name)).toEqual(["CampTrigger"]);
  });

  it("every class in this repository that uses system mode is in the register, at its pinned count", () => {
    expect(scan()).toEqual([]);
  });
});
