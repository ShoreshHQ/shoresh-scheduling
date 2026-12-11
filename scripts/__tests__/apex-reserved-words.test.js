const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  scan,
  scanApex,
  scanDml,
  scanTestDml,
  main,
  RESERVED
} = require("../apex-reserved-words");

const found = (source, isTrigger) =>
  scanApex(source, isTrigger).map((h) => `${h.kind} ${h.name} @${h.line}`);

describe("Apex reserved-word check", () => {
  it("finds a local named number (#46, GeneratedTestData)", () => {
    expect(
      found(`@IsTest
      public class GeneratedTestData {
        public static void place(ScheduleGrid.Day day, String placed) {
          Integer number = day.items.size() + 1;
          setCell(day, cell, String.valueOf(number));
        }
      }`)
    ).toEqual(["local number @4"]);
  });

  it("finds a parameter named into (ImportUndoDeletes)", () => {
    expect(
      found(`public with sharing class ImportUndoDeletes {
        private void keep(SObject record, List<String> into) {
          into.add((String) record.get('Name'));
        }
      }`)
    ).toEqual(["parameter into @2"]);
  });

  it("finds fields, for-loop variables, inner classes and enums, ignoring case", () => {
    expect(
      found(`public class X {
        private static Map<Id, Integer> Group;
        public Integer limit { get; set; }
        void run(List<String> names) {
          for (String Object : names) {}
        }
        private class Transaction {}
        public enum Sort { A, B }
      }`)
    ).toEqual([
      "field Group @2",
      "field limit @3",
      "local Object @5",
      "class Transaction @7",
      "enum Sort @8"
    ]);
  });

  it("finds a reserved word declared after a comma, or bound in a switch-when", () => {
    expect(
      found(`public class X {
        private Integer total = 0, number = 1;
        static void run(Object record) {
          Integer a, into;
          switch on record {
            when Account group { System.debug(group); }
          }
        }
      }`)
    ).toEqual(["field number @2", "local into @4", "local group @6"]);
  });

  it("finds a reserved word in a for loop's start and among enum values", () => {
    expect(
      found(`public class X {
        public enum Sort { FIRST, Number, LAST }
        static void run() {
          for (Integer i = 0, into = 1; i < into; i++) {}
          for (Integer j = 0; j < 2; j++) {}
        }
      }`)
    ).toEqual(["enum Sort @2", "enum value Number @2", "local into @4"]);
  });

  it("does not flag keywords used as keywords, comments, strings, queries or allowed words", () => {
    expect(
      found(`public with sharing class SetupReads {
        // Integer number; List<String> into;
        public static List<Week__c> weeks(Id seasonId, Integer count) {
          Boolean first = true;
          String order = 'Integer number = 1;';
          List<Week__c> rows = [SELECT Id FROM Week__c WHERE Season__c = :seasonId ORDER BY StartDate__c LIMIT 10];
          insert as user rows;
          if (rows.isEmpty()) return null;
          switch on order { when 'a' { return rows; } when else { return null; } }
          for (Week__c week : rows) { if (week == null) continue; else break; }
          return first ? rows : new List<Week__c>();
        }
      }`)
    ).toEqual([]);
    expect(
      found(
        `trigger WeekTrigger on Week__c (before insert, after update) {
          WeekTriggerHandler.check(Trigger.new);
        }`,
        true
      )
    ).toEqual([]);
  });

  it("uses Salesforce's list, without the special keywords that can be names", () => {
    expect(RESERVED.size).toBe(121);
    for (const word of ["number", "into", "object", "group", "limit", "void"]) {
      expect(RESERVED.has(word)).toBe(true);
    }
    for (const word of [
      "after",
      "before",
      "count",
      "first",
      "last",
      "order",
      "sharing",
      "with"
    ]) {
      expect(RESERVED.has(word)).toBe(false);
    }
  });

  it("passes on this repository", () => {
    expect(scan()).toEqual({});
  });

  describe("a test never builds a DmlException by hand", () => {
    const lines = (source) => scanTestDml(source).map((h) => h.line);

    it("finds new DmlException( in a test, in any case and spacing", () => {
      expect(
        lines(`@IsTest
        private class SaveRefusalTest {
          @IsTest
          static void refused() {
            DmlException e = new DmlException('refused');
            Exception f = NEW system . dmlexception ();
          }
        }`)
      ).toEqual([5, 6]);
    });

    it("leaves comments, strings, real refusals and other classes alone", () => {
      expect(
        lines(`@IsTest
        private class SaveRefusalTest {
          // never new DmlException('x'): getNumDml() throws
          static void refused() {
            String s = 'new DmlException(';
            try {
              insert new Account();
            } catch (DmlException e) {
              Assert.areEqual(1, e.getNumDml());
            }
            throw new SchedulingException('refused');
          }
        }`)
      ).toEqual([]);
      expect(
        lines(`public class Saves {
          void x() { throw new DmlException('not a test'); }
        }`)
      ).toEqual([]);
    });

    it("exits 1 naming the file and line", () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "dml-"));
      const dir = path.join(root, "force-app", "main", "default", "classes");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "ATest.cls"),
        "@IsTest\nprivate class ATest {\n  static void a() { Exception e = new DmlException(); }\n}\n"
      );
      jest.spyOn(console, "error").mockImplementation(() => {});
      jest.spyOn(console, "log").mockImplementation(() => {});
      try {
        expect(main(root)).toBe(1);
        expect(console.error).toHaveBeenCalledWith(
          "  force-app/main/default/classes/ATest.cls"
        );
        expect(console.error).toHaveBeenCalledWith(
          "    line 3: new DmlException(...)"
        );
      } finally {
        jest.restoreAllMocks();
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    it("passes on this repository", () => {
      expect(scanDml()).toEqual({});
    });
  });
});
