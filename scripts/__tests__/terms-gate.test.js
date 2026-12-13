/**
 * The terms gate can't be skipped (CI-10, docs/ci-setup.md): every way into Shoresh's Apex asks
 * TermsGate.require() first (scripts/terms-gate.js). Each rule is proved on made-up classes, then
 * the check is run over the repository's own.
 */
const path = require("node:path");
const { scan, scanSources, classFiles, EXEMPT } = require("../terms-gate");

const DOORS = [
  {
    name: "AgentRequest",
    source: `public class AgentRequest {
  public static void answer(Change change) { try { TermsGate.require(); } catch (Exception e) {} }
  public static void answer(Read read) { try { TermsGate.require(); } catch (Exception e) {} }
}`
  },
  {
    name: "IncomingBatch",
    source: `public class IncomingBatch {
  public static List<IncomingResult> run(Capability c, List<Object> r, Map<Integer, String> u) {
    TermsGate.require();
    return null;
  }
}`
  },
  {
    name: "IncomingDoors",
    source: `public class IncomingDoors {
  public static void byWeb(Capability c, System.Type t, Set<String> f) { try { TermsGate.require(); } catch (Exception e) {} }
}`
  },
  {
    name: "OutgoingDoors",
    source: `public class OutgoingDoors {
  public static void byWeb(Capability capability) { try { TermsGate.require(); } finally {} }
  private class Sender {
    OutgoingResult send(Send each, Delivery__c log) { try { TermsGate.require(); } catch (Exception e) {} return null; }
  }
}`
  }
];

const whys = (classes) => scanSources([...DOORS, ...classes]).map((m) => m.why);

// CORE-6.36
describe("every screen action asks first", () => {
  it("passes a screen action that starts with TermsGate.require()", () => {
    expect(
      whys([
        {
          name: "WeekController",
          source: `public with sharing class WeekController {
  // Comments and 'strings' don't count.
  @AuraEnabled(cacheable=true)
  public static List<Week__c> weeks(Id seasonId) {
    TermsGate.require();
    return null;
  }
}`
        }
      ])
    ).toEqual([]);
  });

  it("fails one that doesn't, or asks only after something else", () => {
    expect(
      whys([
        {
          name: "WeekController",
          source: `public with sharing class WeekController {
  @AuraEnabled
  public static void save(Id weekId) {
    // TermsGate.require();
    update new Week__c(Id = weekId);
  }
  @AuraEnabled
  public static void later() {
    Integer i = 1;
    TermsGate.require();
  }
}`
        }
      ])
    ).toEqual([
      "WeekController.save doesn't start with TermsGate.require();",
      "WeekController.later doesn't start with TermsGate.require();"
    ]);
  });

  it("reads array and generic return types, @RemoteAction and webservice methods too", () => {
    expect(
      whys([
        {
          name: "WeekController",
          source: `global with sharing class WeekController {
  @AuraEnabled
  public static String[] names() { return null; }
  @AuraEnabled(cacheable=true)
  public static Map<String, List<Week__c>> byName() { return null; }
  @AuraEnabled
  public String label { get; set; }
  @RemoteAction
  global static List<Id>[] remote() { return null; }
  webservice static String[] soap() { return null; }
}`
        }
      ])
    ).toEqual([
      "WeekController.names doesn't start with TermsGate.require();",
      "WeekController.byName doesn't start with TermsGate.require();",
      "WeekController.remote doesn't start with TermsGate.require();",
      "WeekController.soap doesn't start with TermsGate.require();"
    ]);
  });

  it("fails when it finds an annotated method it can't read, instead of passing it unseen", () => {
    expect(
      whys([
        {
          name: "WeekController",
          source: `public with sharing class WeekController {
  @AuraEnabled
  public static void read() { TermsGate.require(); }
  @AuraEnabled
  void unread() { }
}`
        }
      ])
    ).toEqual([
      "WeekController has 2 @AuraEnabled method(s), but the check could read 1"
    ]);
  });

  it("lets only reading and accepting the terms, and keeping a support code, go first", () => {
    expect([...EXEMPT.keys()]).toEqual([
      "TermsGate.state",
      "TermsGate.accept",
      "ErrorCodes.keepFromScreen"
    ]);
  });
});

// API-1.184, API-4.13
describe("every web address and Flow action goes through a door that asks", () => {
  it("fails a web address or Flow action that answers on its own", () => {
    expect(
      whys([
        {
          name: "AgentSideDoor",
          source: `@RestResource(urlMapping='/v1/side')
global with sharing class AgentSideDoor {
  @HttpGet
  global static void get() { RestContext.response.statusCode = 200; }
  @HttpPost
  global static void post() { AgentRequest.answer(new AgentSideDoor()); }
  @InvocableMethod(label='side')
  global static List<String> side(List<String> asks) { return asks; }
}`
        }
      ])
    ).toEqual([
      "AgentSideDoor.get doesn't start by answering its web address through AgentRequest.answer, IncomingDoors.byWeb or OutgoingDoors.byWeb",
      "AgentSideDoor.side doesn't start by answering its Flow action through IncomingDoors.byFlow or OutgoingDoors.bySend"
    ]);
  });

  it("passes a door call that is the method's first statement, returned or not", () => {
    expect(
      whys([
        {
          name: "IncomingWeek",
          source: `@RestResource(urlMapping='/v1/in/week')
global with sharing class IncomingWeek {
  @HttpPost
  global static void post() { IncomingDoors.byWeb(new IncomingWeek(), Record.class, FIELDS); }
  @InvocableMethod(label='week')
  global static List<IncomingResult> week(List<Record> records) {
    return IncomingDoors.byFlow(new IncomingWeek(), records);
  }
}`
        }
      ])
    ).toEqual([]);
  });

  it("fails a door call that comes after something else, or only in code that never runs", () => {
    expect(
      whys([
        {
          name: "AgentLateDoor",
          source: `@RestResource(urlMapping='/v1/late')
global with sharing class AgentLateDoor {
  @HttpPost
  global static void post() {
    insert new Week__c();
    AgentRequest.answer(new AgentLateDoor());
  }
  @HttpGet
  global static void get() {
    if (false) {
      AgentRequest.answer(new AgentLateDoor());
    }
  }
  @InvocableMethod(label='late')
  global static List<OutgoingResult> late(List<String> asks) {
    delete [SELECT Id FROM Week__c];
    return OutgoingDoors.bySend(new AgentLateDoor(), null);
  }
}`
        }
      ])
    ).toEqual([
      "AgentLateDoor.get doesn't start by answering its web address through AgentRequest.answer, IncomingDoors.byWeb or OutgoingDoors.byWeb",
      "AgentLateDoor.post doesn't start by answering its web address through AgentRequest.answer, IncomingDoors.byWeb or OutgoingDoors.byWeb",
      "AgentLateDoor.late doesn't start by answering its Flow action through IncomingDoors.byFlow or OutgoingDoors.bySend"
    ]);
  });

  it("fails a door that stopped asking", () => {
    const doors = DOORS.map((d) =>
      d.name === "IncomingBatch"
        ? { ...d, source: d.source.replace("TermsGate.require();", "") }
        : d
    );
    expect(scanSources(doors).map((m) => m.why)).toEqual([
      "every run in IncomingBatch.cls must ask TermsGate.require() (0 of 1 do)"
    ]);
  });
});

// CORE-6.36, API-1.184, API-4.13
describe("Shoresh's own classes", () => {
  it("reads every classes folder under force-app, not only main/default", () => {
    const files = classFiles(path.resolve(__dirname, "../.."), "force-app");
    expect(files).toContain(
      path.join("force-app", "main", "default", "classes", "TermsGate.cls")
    );
    expect(files.length).toBeGreaterThan(100);
  });

  it("every screen action, web address and Flow action asks TermsGate.require() first", () => {
    expect(scan().map((m) => `${m.cls} line ${m.line}: ${m.why}`)).toEqual([]);
  });
});
