import * as rules from "c/setupRules";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";

const terms = buildTerms([
  { term: "Division", singular: "Unit", plural: "Units", isCustom: true },
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "TimeBlock", singular: "Period", plural: "Periods", isCustom: true }
]);

// The desktop's required areas (readiness.js), its menu marks (Sidebar.jsx), and its rain plan
// picker (ActivitiesScreen.jsx), in Salesforce's shape. Fixtures use bare names (nsRecord).
const stillNeeded = (setup, programId) =>
  rules.stillNeeded(nsRecord(setup), terms, programId);
const menuMarks = (setup) => rules.menuMarks(nsRecord(setup));
const rainPlanChoices = (activities, held) =>
  rules.rainPlanChoices(nsRecord(activities), held);

const main = {
  program: { Id: "p1", Name: "Main", Monday__c: true },
  divisions: [{ division: { Id: "d1" }, groups: [{ Id: "g1" }] }],
  timeBlocks: [{ Id: "t1" }]
};
const ready = {
  season: { Id: "s1" },
  weeks: [{ Id: "w1" }],
  programs: [main],
  activities: [{ Id: "a1" }],
  locations: []
};
const screens = (needed) => needed.map((n) => `${n.screen}:${n.label}`);
const text = (parts) => parts.map((p) => p.text).join("");

describe("stillNeeded", () => {
  it("is empty when building can start", () => {
    expect(stillNeeded(ready)).toEqual([]);
  });

  it("lists everything missing, in the desktop's order, in the camp's words", () => {
    const bare = {
      ...ready,
      weeks: [],
      programs: [{ program: { Id: "p1", Name: "Main" } }],
      activities: []
    };
    expect(screens(stillNeeded(bare))).toEqual([
      "weeks:Weeks",
      "divisions:Units",
      "groups:Bunks",
      "programs:Days",
      "timeBlocks:Periods",
      "activities:Activities"
    ]);
  });

  it("asks for bunks once units exist but none has any", () => {
    const noBunks = {
      ...ready,
      programs: [
        { ...main, divisions: [{ division: { Id: "d1" }, groups: [] }] }
      ]
    };
    expect(screens(stillNeeded(noBunks))).toEqual(["groups:Bunks"]);
  });

  it("checks the chosen program, not the first", () => {
    const second = {
      program: { Id: "p2", Name: "Teens", Monday__c: true },
      divisions: main.divisions,
      timeBlocks: []
    };
    const setup = { ...ready, programs: [main, second] };
    expect(stillNeeded(setup, "p1")).toEqual([]);
    expect(screens(stillNeeded(setup, "p2"))).toEqual(["timeBlocks:Periods"]);
  });

  it("with no programs asks for programs (their units, days and periods come after)", () => {
    expect(screens(stillNeeded({ ...ready, programs: [] }))).toEqual([
      "programs:Programs"
    ]);
  });
});

describe("stillNeededSentence", () => {
  it("is the desktop's sentence: One thing, or N things joined with and", () => {
    expect(rules.stillNeededSentence([])).toEqual([]);
    expect(
      text(rules.stillNeededSentence([{ screen: "groups", label: "Bunks" }]))
    ).toBe("One thing still needed before you can build the schedule: Bunks.");
    const three = rules.stillNeededSentence([
      { screen: "divisions", label: "Units" },
      { screen: "groups", label: "Bunks" },
      { screen: "timeBlocks", label: "Periods" }
    ]);
    expect(text(three)).toBe(
      "3 things still needed before you can build the schedule: Units, Bunks and Periods."
    );
    expect(three.filter((p) => p.link).map((p) => p.screen)).toEqual([
      "divisions",
      "groups",
      "timeBlocks"
    ]);
  });
});

describe("menuMarks", () => {
  it("! on each empty area building needs, ✓ on every area with rows", () => {
    expect(
      menuMarks({
        season: { Id: "s1" },
        weeks: [],
        programs: [],
        activities: [],
        locations: []
      })
    ).toEqual({
      // Word walk W6: what a program owns waits for a program, as Roots' hand says it.
      weeks: "needed",
      programs: "needed",
      activities: "needed"
    });
    expect(
      menuMarks({
        ...ready,
        locations: [{ Id: "l1" }],
        programs: [{ ...main, fixedActivities: [{ Id: "f1" }] }]
      })
    ).toEqual({
      weeks: "done",
      programs: "done",
      divisions: "done",
      groups: "done",
      timeBlocks: "done",
      activities: "done",
      locations: "done",
      fixedActivities: "done"
    });
  });

  it("with two programs, an area is done only when both have it, as Manual Build lists it", () => {
    const teens = {
      program: { Id: "p2", Name: "Teens", Monday__c: true },
      divisions: [
        { division: { Id: "d2" }, groups: [] },
        { division: { Id: "d3" }, groups: [{ Id: "g9" }] }
      ],
      timeBlocks: []
    };
    const setup = { ...ready, programs: [main, teens] };
    const marks = menuMarks(setup);
    expect(marks.timeBlocks).toBe("needed");
    expect(marks.divisions).toBe("done");
    // One unit without bunks is fine: the program has bunks.
    expect(marks.groups).toBe("done");
    expect(screens(stillNeeded(setup, "p2"))).toEqual(["timeBlocks:Periods"]);
  });

  it("a program that runs on no day still needs its days", () => {
    const noDays = {
      ...ready,
      programs: [{ ...main, program: { Id: "p1", Name: "Main" } }]
    };
    expect(menuMarks(noDays).programs).toBe("needed");
  });

  it("Electives, Special events and Staff are done when they have rows, never needed", () => {
    const bare = menuMarks(ready);
    expect(bare.electives).toBeUndefined();
    expect(bare.specialEvents).toBeUndefined();
    expect(bare.staff).toBeUndefined();
    expect(
      menuMarks({ ...ready, electives: { sets: [{ Id: "e1" }] } }).electives
    ).toBe("done");
    expect(
      menuMarks({ ...ready, special: { specialDays: [{ Id: "d1" }] } })
        .specialEvents
    ).toBe("done");
    expect(
      menuMarks({ ...ready, special: { specialEvents: [{ Id: "v1" }] } })
        .specialEvents
    ).toBe("done");
    expect(menuMarks({ ...ready, staff: [{ Id: "m1" }] }).staff).toBe("done");
    // Sets with no offerings still count as rows; empty lists and a season with nothing: no mark.
    expect(
      menuMarks({ ...ready, electives: { sets: [] }, special: {}, staff: [] })
        .electives
    ).toBeUndefined();
    const nothing = menuMarks({
      season: { Id: "s1" },
      weeks: [],
      programs: [],
      activities: []
    });
    expect(nothing.electives).toBeUndefined();
    expect(nothing.staff).toBeUndefined();
  });

  it("with more than one program the camp-wide areas are marked the same", () => {
    const teens = {
      ...main,
      program: { Id: "p2", Name: "Teens", Monday__c: true }
    };
    const marks = menuMarks({
      ...ready,
      programs: [main, teens],
      electives: { sets: [{ Id: "e1" }] },
      special: { specialDays: [{ Id: "d1" }] },
      staff: [{ Id: "m1" }]
    });
    expect(marks.electives).toBe("done");
    expect(marks.specialEvents).toBe("done");
    expect(marks.staff).toBe("done");
  });

  it("before a season, nothing is marked", () => {
    expect(rules.menuMarks(null)).toEqual({});
  });
});

describe("rainPlanOptions", () => {
  const activities = [
    { Id: "a1", Name: "Swim", Outdoor__c: false },
    { Id: "a2", Name: "Soccer", Outdoor__c: true, RainPlan__c: "a3" },
    { Id: "a3", Name: "Hiking", Outdoor__c: true },
    { Id: "a4", Name: "Canoe", Outdoor__c: true }
  ];

  it("offers indoor activities; only the row holding an outdoor one shows it", () => {
    expect(rainPlanChoices(activities, "a3")).toEqual([
      { label: "Swim", value: "a1" },
      { label: "Hiking (outdoor, choose another)", value: "a3" }
    ]);
    // Any other row: indoor only.
    expect(rainPlanChoices(activities, undefined)).toEqual([
      { label: "Swim", value: "a1" }
    ]);
  });

  it("names every activity, so a value is always shown by its name", () => {
    expect(
      rules.rainPlanOptions(nsRecord(activities)).map((o) => o.label)
    ).toEqual([
      "Swim",
      "Soccer (outdoor, choose another)",
      "Hiking (outdoor, choose another)",
      "Canoe (outdoor, choose another)"
    ]);
  });
});
