/**
 * What the connector's modules share (connect/common.js): a refusal with nothing done, and what a
 * screen reads as the screen gets it.
 */
const {
  refused,
  changedSince,
  asTheScreenReads,
  foldName,
  foundByName,
  sameNameSaid,
  namesSaid,
  noneSaid,
  oneNamed
} = require("../common");

// The name rule Apex (RuleExamplesTest) and the import (ruleExamples.test.js) pass too.
const {
  foldedNames,
  foundByName: foundExamples,
  sameNameSaid: sameNameExamples
} = JSON.parse(
  require("fs").readFileSync(
    require("path").join(
      __dirname,
      "../../force-app/main/default/staticresources/RuleExamples.json"
    ),
    "utf8"
  )
);

describe("What the connector's modules share", () => {
  // API-1.25, INGEST-2.2
  it.each(foldedNames.map((e) => [e.name, e.fold]))(
    "namesFoldAsTheImportAndApexFoldThem: %j reads as %j",
    (name, fold) => {
      expect(foldName(name)).toBe(fold);
    }
  );

  // API-1.25: the one way a name finds a record, Apex's FoundByName passing the same examples
  // (RuleExamplesTest aNameFindsAsTheConnectorFindsIt).
  it.each(foundExamples.map((e) => [e.about, e]))(
    "aNameFindsAsApexFindsIt: %s",
    (about, e) => {
      const items = e.names.map((name, at) => ({ name, at }));
      expect(
        foundByName(items, e.asked, (x) => x.name).map((x) => x.at)
      ).toEqual(e.found);
    }
  );

  // API-1.25, API-1.182: Apex's FoundByName.sameNameSaid passes the same examples
  // (RuleExamplesTest twoFoundAreAskedAboutAsTheConnectorAsks).
  it.each(sameNameExamples.map((e) => [e.about, e]))(
    "twoFoundAreAskedAboutNamingEach: in the server's words, %s",
    (about, e) => {
      expect(sameNameSaid(e.names, e.things)).toBe(e.said);
    }
  );

  // API-1.182
  describe("a name finds exactly one, or is refused naming what there is", () => {
    const bunks = { one: "bunk", many: "bunks", where: " on that day" };
    const groups = [{ name: "Bunk 1" }, { name: "Bunk 2" }, { name: "bunk-2" }];
    const names = (g) => g.name;

    it("oneFoundIsTheOne: spelled exactly so, else the one that reads the same, with where it is", () => {
      expect(oneNamed(groups, "Bunk 2", { names, ...bunks })).toEqual({
        item: groups[1],
        at: 1
      });
      expect(oneNamed(groups, "BUNK 1", { names, ...bunks })).toEqual({
        item: groups[0],
        at: 0
      });
    });

    it("anItemAnswersToEachOfItsNames: found once, and said by its own name (the first)", () => {
      const blocks = [
        { name: "Period 1", start: "09:00" },
        { name: "Period 2", start: "10:00" },
        { name: "Swim", start: "10:00" }
      ];
      const either = (b) => [b.name, b.start];
      expect(
        oneNamed(blocks, "09:00", {
          names: either,
          one: "time block",
          many: "time blocks"
        })
      ).toEqual({ item: blocks[0], at: 0 });
      expect(
        oneNamed(blocks, "10:00", {
          names: either,
          one: "time block",
          many: "time blocks"
        }).problem
      ).toBe(
        '"Period 2" and "Swim" are both time blocks with that name, so Shoresh can\'t tell which you mean. Nothing was changed.'
      );
    });

    it("twoFoundAreAskedAbout: each named in the server's words, never one picked", () => {
      expect(oneNamed(groups, "bunk 2!", { names, ...bunks })).toEqual({
        problem: sameNameSaid(["Bunk 2", "bunk-2"], "bunks")
      });
    });

    it("noneFoundNamesWhatThereIs: no such, where it was looked for, and the names there are", () => {
      expect(oneNamed(groups, "Bunk 9", { names, ...bunks }).problem).toBe(
        'There is no bunk called "Bunk 9" on that day. The bunks: Bunk 1, Bunk 2, bunk-2.'
      );
      expect(oneNamed([], "Bunk 9", { names, ...bunks }).problem).toBe(
        'There is no bunk called "Bunk 9" on that day. There are no bunks yet.'
      );
      // A long name is said up to 80 characters.
      expect(
        oneNamed(groups, "x".repeat(200), { names, ...bunks }).problem
      ).toContain(`called "${"x".repeat(80)}" on`);
    });

    it("aBlankNameIsAskedFor: which one, by the field that names it, with the names there are", () => {
      expect(
        oneNamed(groups, "  ", { names, ...bunks, input: "group" }).problem
      ).toBe("Say which bunk (group). The bunks: Bunk 1, Bunk 2, bunk-2.");
      expect(noneSaid(undefined, bunks, [])).toBe(
        "Say which bunk. There are no bunks yet."
      );
    });

    it("namesHoldingACommaAreSetApart: semicolons between them, so each reads as one", () => {
      expect(namesSaid("days", ["Monday", "Tuesday"])).toBe(
        "The days: Monday, Tuesday."
      );
      expect(namesSaid("choices", ["Monday, Jun 29", "Tuesday, Jun 30"])).toBe(
        "The choices: Monday, Jun 29; Tuesday, Jun 30."
      );
    });
  });

  it("refusalsSayNothingWasDone: a refusal is the screen's words with 400, a change since it was read 409", () => {
    expect(refused("Say which week.")).toEqual({
      ok: false,
      status: 400,
      text: "Say which week."
    });
    expect(changedSince()).toMatchObject({ ok: false, status: 409 });
    expect(changedSince().text).toMatch(/nothing was saved/);
    expect(changedSince("Someone changed it.")).toEqual({
      ok: false,
      status: 409,
      text: "Someone changed it."
    });
  });

  // API-1.99
  it("timesAsTheScreenReadsThem: a time block's times from the web address become the screen's milliseconds, at any depth; nothing else changes", () => {
    const read = {
      timeBlocks: [
        {
          Name: "Period 1",
          StartTime__c: "09:00:00.000Z",
          herecomesthe__EndTime__c: "09:45:30.250Z",
          Notes__c: "09:00:00.000Z"
        }
      ],
      week: "Week 1"
    };
    expect(asTheScreenReads(read)).toEqual({
      timeBlocks: [
        {
          Name: "Period 1",
          StartTime__c: 32400000,
          herecomesthe__EndTime__c: 35130250,
          Notes__c: "09:00:00.000Z"
        }
      ],
      week: "Week 1"
    });
  });
});
