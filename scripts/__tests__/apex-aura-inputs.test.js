const {
  scan,
  scanSources,
  scanCalls,
  scanScreens,
  scanAdapters,
  scanInnerParams,
  scanParams
} = require("../apex-aura-inputs");

const found = (files) =>
  Object.entries(scanSources(files)).flatMap(([rel, hits]) =>
    hits.map((h) => `${rel} ${h.name} @${h.line}`)
  );

// SetupMatch.Ask as it was on 2026-10-20: plain fields, so every update arrived with no
// revisions and was refused as "Someone else changed this week since".
const CONTROLLER = {
  rel: "SetupMatchController.cls",
  source: `public with sharing class SetupMatchController {
    @AuraEnabled
    public static SetupMatch.Updated updateToMatchSetup(Id scheduleId, SetupMatch.Ask ask) {
      return SetupMatch.make(scheduleId, ask);
    }
  }`
};
const askWith = (members) => ({
  rel: "SetupMatch.cls",
  source: `public with sharing class SetupMatch {
    public class Ask {
${members}
    }
    // Only sent back to the screen: plain fields serialize.
    public class Updated {
      @AuraEnabled
      public String refused;
    }
  }`
});

describe("Lightning-input check", () => {
  it("finds the plain fields of a class a screen sends (SetupMatch.Ask, 2026-10-20)", () => {
    expect(
      found([
        CONTROLLER,
        askWith(`      @AuraEnabled
      public List<String> keys;
      @AuraEnabled
      public String seenRevisions;
      @AuraEnabled
      public Boolean versionKept = false;`)
      ])
    ).toEqual([
      "SetupMatch.cls SetupMatch.Ask.keys @4",
      "SetupMatch.cls SetupMatch.Ask.seenRevisions @6",
      "SetupMatch.cls SetupMatch.Ask.versionKept @8"
    ]);
  });

  it("passes properties, and what is only sent back", () => {
    expect(
      found([
        CONTROLLER,
        askWith(`      @AuraEnabled
      public List<String> keys { get; set; }
      @AuraEnabled
      public String seenRevisions { get; set; }`)
      ])
    ).toEqual([]);
  });

  it("follows lists and the classes a sent class holds, and its own inner names", () => {
    expect(
      found([
        {
          rel: "Edits.cls",
          source: `public class Edits {
            @AuraEnabled(cacheable=false)
            public static void save(Id scheduleId, List<Edit> edits) {}
            public class Edit {
              @AuraEnabled
              public List<Run> runs { get; set; }
            }
            public class Run {
              @AuraEnabled
              public Date day;
            }
          }`
        }
      ])
    ).toEqual(["Edits.cls Edits.Run.day @10"]);
  });

  it("lets a field the server never reads say so", () => {
    expect(
      found([
        CONTROLLER,
        askWith(`      // apex-aura-inputs-ok: shown to the screen only; never read back.
      @AuraEnabled
      public Boolean isCustom;`)
      ])
    ).toEqual([]);
  });

  it("finds nothing in this repository", () => {
    expect(scan()).toEqual({});
  });
});

// CI-3 (docs/ci-setup.md): a screen's call sends exactly the Apex method's parameter names.
describe("CI-3: screen-to-Apex parameter names", () => {
  const APEX = {
    rel: "force-app/main/default/classes/ManualBuildController.cls",
    source: `public with sharing class ManualBuildController {
      @AuraEnabled
      public static Object getDraft(Id programId, final Id weekId) { return null; }
      @AuraEnabled(cacheable=true)
      public static List<String> getCamps() { return null; }
      @AuraEnabled
      public static void saveSlots(
        Id scheduleId,
        List<SlotEdits.Edit> edits
      ) {}
    }`
  };
  const screen = (body) => ({
    rel: "force-app/main/default/lwc/manualBuild/manualBuild.js",
    source: `import { LightningElement, wire } from "lwc";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import getCamps from "@salesforce/apex/ManualBuildController.getCamps";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
export default class X extends LightningElement {
${body}
}`
  });
  const check = (body) => scanCalls([APEX], [screen(body)]);
  const lines = (body) =>
    Object.values(check(body).mismatches)
      .flat()
      .map((m) => `${m.line} ${m.apex}: ${m.why}`);

  it("passes calls that send the parameter names, shorthand, renamed or quoted", () => {
    expect(
      lines(`  async load() {
    await getDraft({ programId, weekId: this.weekId });
    await getDraft({ "programId": a, 'weekId': b });
    await getCamps();
    await saveSlots({
      scheduleId: this.id, // a comment, { braces } and "strings" don't count
      edits: list.map((e) => ({ key: e.k, other: \`\${e.v}\` }))
    });
  }
  @wire(getCamps) camps;
  @wire(getDraft, { programId: "$programId", weekId: "$weekId" }) draft;`)
    ).toEqual([]);
  });

  it("fails a name the Apex method doesn't take: it would arrive empty", () => {
    expect(
      lines(`  load() {
    return getDraft({ programId, week: this.weekId });
  }`)
    ).toEqual([
      "7 ManualBuildController.getDraft: sends week, which ManualBuildController.getDraft doesn't take (its parameters: programId, weekId)"
    ]);
  });

  it("fails a name that differs only in case", () => {
    expect(
      lines(`  load() { return getDraft({ programID: 1, weekId: 2 }); }`)
    ).toHaveLength(1);
  });

  it("fails a parameter the call doesn't send, and a @wire's", () => {
    expect(
      lines(`  load() { return saveSlots({ scheduleId }); }
  @wire(getDraft, { programId: "$programId" }) draft;`)
    ).toEqual([
      "7 ManualBuildController.getDraft: doesn't send weekId: it arrives empty",
      "6 ManualBuildController.saveSlots: doesn't send edits: it arrives empty"
    ]);
  });

  it("fails a call to a method Apex doesn't have", () => {
    const r = scanCalls(
      [APEX],
      [
        {
          rel: "a.js",
          source: `import gone from "@salesforce/apex/ManualBuildController.gone";\ngone({});`
        }
      ]
    );
    expect(r.mismatches["a.js"][0].why).toBe(
      "no @AuraEnabled method of that name"
    );
  });

  it("lists, without failing, calls it can't read (handed on, given a variable, or with a ...spread), and checks the names beside a spread", () => {
    const r = check(`  adapter = { getDraft, save: saveSlots };
  run(request) { return getDraft(request); }
  more() { return saveSlots({ ...this.base, scheduleId: 1 }); }
  key = { getDraft: 1 };`);
    expect(r.mismatches).toEqual({});
    expect(r.unchecked.map((u) => `${u.line} ${u.apex} ${u.why}`)).toEqual([
      "6 ManualBuildController.getDraft handed on",
      "7 ManualBuildController.getDraft called with a variable",
      "6 ManualBuildController.saveSlots handed on",
      "8 ManualBuildController.saveSlots sends a ...spread"
    ]);
  });

  it("fails an unknown name beside a spread", () => {
    expect(
      lines(`  more() { return saveSlots({ ...this.base, schedule: 1 }); }`)
    ).toEqual([
      "6 ManualBuildController.saveSlots: sends schedule, which ManualBuildController.saveSlots doesn't take (its parameters: scheduleId, edits)"
    ]);
  });

  it("lets a call that is right as it is say so", () => {
    expect(
      lines(`  load() {
    // apex-aura-inputs-ok: weekId is read from the program on the server
    return getDraft({ programId });
  }`)
    ).toEqual([]);
  });

  it("finds no mismatch in this repository's screens", () => {
    expect(scanScreens().mismatches).toEqual({});
  });

  // A call it can't read is checked nowhere (2026-11-30 review: 16, Publish and Restore among
  // them): each is spelled out with its names where it is handed on, or says above it why not.
  it("leaves no call in this repository's screens unread", () => {
    expect(
      scanScreens().unchecked.map(
        (u) => `${u.rel}:${u.line} ${u.apex} (${u.why})`
      )
    ).toEqual([]);
  });
});

// CI-3 (docs/ci-setup.md), the step before an adapter's wrapper: what a screen sends it.
describe("CI-3: what a screen sends an adapter's wrapper", () => {
  const adapter = (dir, body) => ({
    rel: `force-app/main/default/lwc/${dir}/weekAdapter.js`,
    source: `import publish from "@salesforce/apex/X.publish";
export function weekAdapter(host) {
  return {
${body}
  };
}`
  });
  const caller = (body) => ({
    rel: "force-app/main/default/lwc/buildWeek/buildWeek.js",
    source: `export default class B {
  async run(adapter) {
${body}
  }
}`
  });
  const ADAPTERS = [
    adapter(
      "a",
      `    publish: ({ scheduleId, seenRevisions }) => publish({ scheduleId, seenRevisions }),
    restoreVersion: async ({ scheduleId, versionId, undo }) => ({ scheduleId, versionId, undo }),`
    ),
    adapter(
      "b",
      `    publish: ({ scheduleId, seenRevisions }) => publish({ scheduleId, seenRevisions }),
    restoreVersion: async ({ scheduleId, versionId }) => ({ scheduleId, versionId }),`
    )
  ];
  const said = (body) =>
    Object.values(scanAdapters([...ADAPTERS, caller(body)]))
      .flat()
      .map((m) => `${m.line} ${m.apex}: ${m.why}`);

  it("passes a call sending every name its wrappers take, renamed or not", () => {
    expect(
      said(`    await adapter.publish({ scheduleId, seenRevisions: seen });
    await this.adapter.restoreVersion({ scheduleId, versionId: id, undo });`)
    ).toEqual([]);
  });

  it("fails a name no wrapper takes, and one a wrapper takes that isn't sent", () => {
    expect(said(`    await adapter.publish({ scheduleId, seen });`)).toEqual([
      "3 adapter.publish: sends seen, which no adapter's publish takes",
      "3 adapter.publish: doesn't send seenRevisions, which force-app/main/default/lwc/a/weekAdapter.js's publish takes",
      "3 adapter.publish: doesn't send seenRevisions, which force-app/main/default/lwc/b/weekAdapter.js's publish takes"
    ]);
  });

  it("finds no mismatch between this repository's build screens and their adapters", () => {
    expect(scanScreens().adapterMismatches).toEqual({});
  });
});

describe("CI-7: no @AuraEnabled method takes an inner class", () => {
  const params = (files) =>
    Object.entries(scanInnerParams(files)).flatMap(([rel, hits]) =>
      hits.map((h) => `${rel} ${h.name} ${h.type} ${h.param} @${h.line}`)
    );
  // SetupTablesController.saveRow as it was on 2026-12-08: in the namespaced test org every row
  // save from Camp setup failed as "An internal server error has occurred", the org's log naming
  // the method `null`.
  const extras = {
    rel: "ScreenSaves.cls",
    source: `public with sharing class ScreenSaves {
    public class Extras {
      @AuraEnabled
      public List<Id> seenWho { get; set; }
    }
    public class Piece {
      @AuraEnabled
      public Id target { get; set; }
    }
  }`
  };

  it("finds a parameter typed as another class's inner class (saveRow, 2026-12-08)", () => {
    expect(
      params([
        extras,
        {
          rel: "SetupTablesController.cls",
          source: `public with sharing class SetupTablesController {
    @AuraEnabled
    public static RowSaves.Result saveRow(
      SObject record,
      SObject seen,
      ScreenSaves.Extras extras
    ) {
      return null;
    }
  }`
        }
      ])
    ).toEqual([
      "SetupTablesController.cls SetupTablesController.saveRow ScreenSaves.Extras extras @3"
    ]);
  });

  it("finds a parameter typed as the class's own inner class, written either way", () => {
    expect(
      params([
        {
          rel: "Probe.cls",
          source: `public with sharing class Probe {
    public class Ask {
      @AuraEnabled
      public String name { get; set; }
    }
    @AuraEnabled
    public static String one(Ask ask) { return null; }
    @AuraEnabled(cacheable=true)
    public static String two(Id x, final probe.ask ask) { return null; }
  }`
        }
      ])
    ).toEqual([
      "Probe.cls Probe.one Ask ask @7",
      "Probe.cls Probe.two probe.ask ask @9"
    ]);
  });

  it("finds a method with another annotation after @AuraEnabled, and the namespace written in", () => {
    expect(
      params([
        extras,
        {
          rel: "Probe.cls",
          source: `public with sharing class Probe {
    @AuraEnabled(cacheable=false)
    @SuppressWarnings('PMD.ExcessiveParameterList')
    public static void one(HereComesThe.ScreenSaves.Extras extras) {}
  }`
        }
      ])
    ).toEqual([
      "Probe.cls Probe.one HereComesThe.ScreenSaves.Extras extras @4"
    ]);
  });

  it("finds a map or a list of lists holding an inner class (measured failing 2026-12-08)", () => {
    expect(
      params([
        extras,
        {
          rel: "Probe.cls",
          source: `public with sharing class Probe {
    @AuraEnabled
    public static void one(Map<String, ScreenSaves.Piece> pieces) {}
    @AuraEnabled
    public static void two(List<List<ScreenSaves.Piece>> pieces) {}
    @AuraEnabled
    public static void three(Set<ScreenSaves.Piece> pieces) {}
  }`
        }
      ])
    ).toEqual([
      "Probe.cls Probe.one Map<String,ScreenSaves.Piece> pieces @3",
      "Probe.cls Probe.two List<List<ScreenSaves.Piece>> pieces @5",
      "Probe.cls Probe.three Set<ScreenSaves.Piece> pieces @7"
    ]);
  });

  it("passes top-level classes, lists of inner classes, records and what isn't ours", () => {
    expect(
      params([
        extras,
        {
          rel: "ScreenSaveExtras.cls",
          source: `public with sharing class ScreenSaveExtras {
    @AuraEnabled
    public List<ScreenSaves.Piece> around { get; set; }
  }`
        },
        {
          rel: "Fine.cls",
          source: `public with sharing class Fine {
    @AuraEnabled
    public static void a(ScreenSaveExtras extras, List<ScreenSaves.Piece> pieces) {}
    @AuraEnabled
    public static void b(SObject record, List<Location__c> seen, Schema.SObjectType t) {}
    @AuraEnabled
    public static void d(Map<String, Object> values, List< ScreenSaves.Piece > spaced) {}
    // Not called by a screen: only @AuraEnabled methods count.
    public static void c(ScreenSaves.Extras extras) {}
  }`
        }
      ])
    ).toEqual([]);
  });

  it("finds none in this repository", () => {
    expect(scanParams()).toEqual({});
  });
});
