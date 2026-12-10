const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, scanApex, main } = require("../refusal-advice");

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "refusal-advice-"));
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
}

const CLASSES = "force-app/main/default/classes";
const lines = (hits) => hits.map((h) => h.line);

// CI-9 (docs/ci-setup.md): only AgentRefusal says the screen's reload advice (API-1.105).
describe("CI-9: refusal advice", () => {
  it("finds the screen's reload advice said in raw words, in any case (73a3f746, 75790b3a)", () => {
    const hits = scanApex(
      `public with sharing class SetupDelete {
        static void gone() {
          throw new SchedulingException('That is no longer there. Reload the page.');
        }
        static String later() {
          return AgentRefusal.say(
            ' wasn\\'t saved: reload the page and change it again.',
            ' wasn\\'t saved.'
          );
        }
      }`,
      "SetupDelete"
    );
    expect(lines(hits)).toEqual([3, 7]);
    expect(hits[0].why).toMatch(/AgentRefusal\.reload/);
  });

  it("finds the advice split across strings or reworded", () => {
    const hits = scanApex(
      `public with sharing class SetupDelete {
        static String a = 'That is gone. Reload ' + 'the page.';
        static String b = 'That is gone. Reload to try again.';
        static String c = 'That is gone. Refresh the page.';
        static String d = 'That was reloaded.';
        static String e = 'Refresh times are set.';
      }`,
      "SetupDelete"
    );
    expect(lines(hits)).toEqual([2, 3, 4, 5]);
  });

  it("passes the advice said through AgentRefusal, and the words in comments", () => {
    expect(
      scanApex(
        `public with sharing class SetupDelete {
          // The screen then offers Reload the page.
          /* 'Reload the page.' */
          static void gone() {
            throw new SchedulingException(AgentRefusal.reload('That is no longer there.'));
          }
        }`,
        "SetupDelete"
      )
    ).toEqual([]);
  });

  it("lets AgentRefusal say it, and tests prove it", () => {
    expect(
      scanApex(
        `public with sharing class AgentRefusal {
          private static final String RELOAD = 'Reload the page';
        }`,
        "AgentRefusal"
      )
    ).toEqual([]);
    expect(
      scanApex(
        `@isTest(SeeAllData=false)
        private class SetupDeleteTest {
          static void said() {
            AgentRefusal.forAgent = true;
            Assert.areEqual('That is no longer there. Reload the page.', x);
          }
        }`,
        "SetupDeleteTest"
      )
    ).toEqual([]);
  });

  it("finds who is listening named outside the doors, and passes the doors", () => {
    const outside = `public with sharing class SlotSaves {
      static void save() {
        AgentRefusal.forAgent = false;
        if (AgentRefusal . forAgent) { return; }
      }
    }`;
    expect(lines(scanApex(outside, "SlotSaves"))).toEqual([3, 4]);
    for (const door of ["AgentRequest", "IncomingDoors", "OutgoingDoors"]) {
      expect(scanApex(outside, door)).toEqual([]);
    }
  });

  it("does not take a class for a test because an inner class is one", () => {
    expect(
      lines(
        scanApex(
          `public with sharing class SlotSaves {
            static String gone = 'Reload the page.';
            @IsTest
            private class Inner {}
          }`,
          "SlotSaves"
        )
      )
    ).toEqual([2]);
  });

  it("reads classes and triggers under force-app, naming each file", () => {
    const root = repo({
      [`${CLASSES}/Gone.cls`]:
        "public class Gone { String s = 'Reload the page.'; }",
      "force-app/main/default/triggers/Rows.trigger":
        "trigger Rows on Row__c (before insert) { String s = 'reload the page'; }",
      [`${CLASSES}/Fine.cls`]: "public class Fine { String s = 'Fine.'; }"
    });
    expect(check(root).map((h) => `${h.file}:${h.line}`)).toEqual([
      `${CLASSES}/Gone.cls:1`,
      "force-app/main/default/triggers/Rows.trigger:1"
    ]);
  });

  it("finds none in this repository", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    expect(check()).toEqual([]);
    expect(main()).toBe(0);
    log.mockRestore();
  });
});
