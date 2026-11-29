const {
  systemModeUses,
  registered,
  check,
  scan
} = require("../system-mode-register");

const NOTES = `# Notes

## Register of system-mode use

| #   | What        | Where                                    | Why    |
| --- | ----------- | ---------------------------------------- | ------ |
| 1   | Save checks | WeekTriggerHandler, ElectiveSeatSaves.deleteForGood | Reason |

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
  it("reads the names in the register's Where column only", () => {
    const names = registered(NOTES);
    expect(names.has("WeekTriggerHandler")).toBe(true);
    expect(names.has("ElectiveSeatSaves")).toBe(true);
    expect(names.has("Elsewhere")).toBe(false);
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

  it("user mode, comments and words in strings are not system mode", () => {
    expect(
      whats(`// WITH SYSTEM_MODE in a comment; insert rows;
void a() {
  List<Week__c> w = [SELECT Id FROM Week__c WHERE Name = :n WITH USER_MODE];
  Database.update(rows, AccessLevel.USER_MODE);
  Database.query(q, AccessLevel.USER_MODE);
  String s = 'insert rows; [SELECT Id FROM Week__c]';
  Integer inserted = update;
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
      NOTES
    );
    expect(out.map((o) => [o.name, o.uses])).toEqual([
      ["StaffMemberTriggerHandler", [{ line: 2, what: "SYSTEM_MODE" }]]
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
      NOTES
    );
    expect(out.map((o) => o.name)).toEqual(["CampTrigger"]);
  });

  it("every class in this repository that uses system mode is in the register", () => {
    expect(scan()).toEqual([]);
  });
});
