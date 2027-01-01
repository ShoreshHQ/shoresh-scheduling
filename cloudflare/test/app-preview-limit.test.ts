/**
 * The preview holds up to 10 weeks in a season, whichever way weeks are added. It is this copy's own
 * setting (app/door/shared/camp.ts): the camp's records and the real site have no limit.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  ownCampInThisTab,
  tab,
  OPEN_SEASON
} from "./app-doors.ts";

const CAMP = campWithTimes("medium");
const MEDIUM = fileOf(CAMP);
const SEASON = CAMP.season.id;
const SAID = "The preview holds up to 10 weeks.";
let camp: CampInTab;
let storage: Storage;

const says = (error: unknown): boolean => {
  const { body } = error as { body?: { message: string } };
  assert.equal(body?.message, SAID);
  return true;
};
const week = (n: number, season = SEASON): object => ({
  sobjectType: "Week__c",
  Season__c: season,
  Name: `Week ${String(n)}`,
  StartDate__c: day(n),
  EndDate__c: day(n, 4)
});
/** The Monday of the n-th week from 2030-01-07, and a later day of it. */
const day = (n: number, later = 0): string =>
  new Date(Date.UTC(2030, 0, 7 + 7 * n + later)).toISOString().slice(0, 10);
const saveRow = (record: object): Promise<unknown> =>
  ask("SetupTablesController.saveRow", { record });
const countOf = async (season: unknown = OPEN_SEASON): Promise<number> =>
  (await camp.setup(season)).weeks.length;
/** Fills the first season to this many weeks, one at a time. */
const fillTo = async (total: number): Promise<void> => {
  for (let n = await countOf(); n < total; n++) {
    await saveRow(week(n + 1));
  }
};

beforeEach(() => {
  storage = tab();
  camp = campInThisTab(MEDIUM, storage);
  answerWith(doorOver(camp));
});

/** What an import of last year's file does with weeks: a season with none gets them from its dates. */
describe("the preview's ten weeks, in an import", () => {
  /** A season that starts on a Monday and runs this many weeks, with none made yet, in the medium camp. */
  const withNoWeeks = (weeks: number): void => {
    const file = JSON.parse(
      decodeURIComponent(MEDIUM.slice(MEDIUM.indexOf(",") + 1))
    ) as {
      camp: {
        seasons: {
          setup: {
            season: { startDate: string; endDate: string };
            weeks: object[];
            weekExceptions: object[];
          };
        }[];
        schedules: object[];
      };
    };
    const [one] = file.camp.seasons;
    assert.ok(one);
    one.setup.season.startDate = day(0);
    one.setup.season.endDate = day(weeks - 1, 4);
    one.setup.weeks = [];
    one.setup.weekExceptions = [];
    file.camp.schedules = [];
    camp = campInThisTab(
      `data:application/json,${encodeURIComponent(JSON.stringify(file))}`,
      tab()
    );
    answerWith(doorOver(camp));
  };
  const importWeeks = async (weeks: number): Promise<unknown> => {
    const { seen } = (await ask("ImportController.getLastYearToReview", {
      seasonId: SEASON,
      campId: "camp"
    })) as { seen: string };
    return ask("ImportController.saveSetup", {
      plan: JSON.stringify({
        seasonId: SEASON,
        seen,
        files: "last year.xlsx",
        fillWeeks: Array.from({ length: weeks }, (_, n) => ({
          start: day(n),
          name: `Week ${String(n + 1)}`,
          days: ""
        }))
      })
    });
  };

  it("refuses an import that would fill in eleven weeks, and saves nothing of it", async () => {
    withNoWeeks(11);
    const before = await camp.seasons();
    await assert.rejects(importWeeks(11), says);
    assert.deepEqual(await camp.seasons(), before);
    assert.equal(await countOf(), 0);
  });

  it("takes an import that fills in ten", async () => {
    withNoWeeks(10);
    await importWeeks(10);
    assert.equal(await countOf(), 10);
  });
});

describe("the preview's ten weeks", () => {
  it("takes weeks one by one up to ten, and refuses the eleventh with nothing made", async () => {
    await fillTo(10);
    assert.equal(await countOf(), 10);
    const before = await camp.seasons();
    await assert.rejects(saveRow(week(11)), says);
    assert.equal(await countOf(), 10);
    assert.deepEqual(await camp.seasons(), before);
  });

  it("takes a change to a week of a full season", async () => {
    await fillTo(10);
    const [first] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.ok(first);
    await ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "Week__c",
        Id: first.id,
        EndDate__c: "2026-07-09"
      },
      seen: { EndDate__c: first.endDate }
    });
    assert.equal(await countOf(), 10);
  });

  it("takes a new week once another is deleted", async () => {
    await fillTo(10);
    const [first] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.ok(first);
    await ask("SeasonSetupController.deleteRecord", { recordId: first.id });
    assert.equal(await countOf(), 9);
    await saveRow(week(11));
    assert.equal(await countOf(), 10);
    await assert.rejects(saveRow(week(12)), says);
  });

  it("refuses eleven weeks saved together, and makes none of them", async () => {
    await fillTo(1);
    const before = await camp.seasons();
    const records = Array.from({ length: 10 }, (_, n) => week(n + 20));
    await assert.rejects(
      ask("SeasonSetupController.saveRecords", { records }),
      says
    );
    assert.deepEqual(await camp.seasons(), before);
  });

  it("refuses weeks filled in together that would be more than ten, and makes none of them", async () => {
    const id = (await ask("SeasonSetupController.saveRecords", {
      records: [
        {
          sobjectType: "Season__c",
          Camp__c: "camp",
          Status__c: "Planning",
          Name: "Long summer",
          StartDate__c: "2031-06-02",
          EndDate__c: "2031-09-26"
        }
      ]
    })) as string[];
    const [season] = id;
    assert.ok(season);
    const before = await camp.seasons();
    await assert.rejects(
      ask("SeasonSetupController.addWeeksFromSeasonDates", {
        seasonId: season
      }),
      says
    );
    assert.deepEqual(await camp.seasons(), before);
    assert.equal(await countOf(season), 0);
  });

  it("makes weeks filled in together when they are ten or fewer", async () => {
    const [season] = (await ask("SeasonSetupController.saveRecords", {
      records: [
        {
          sobjectType: "Season__c",
          Camp__c: "camp",
          Status__c: "Planning",
          Name: "Short summer",
          StartDate__c: "2031-06-23",
          EndDate__c: "2031-08-22"
        }
      ]
    })) as string[];
    assert.ok(season);
    await ask("SeasonSetupController.addWeeksFromSeasonDates", {
      seasonId: season
    });
    assert.ok((await countOf(season)) > 0);
    assert.ok((await countOf(season)) <= 10);
  });

  it("copies a season of ten weeks, which has ten", async () => {
    await fillTo(10);
    await ask("SeasonSetupController.copySeason", {
      seasonId: SEASON,
      newName: "Next summer",
      newStartDate: "2031-06-23"
    });
    const copies = (await camp.seasons()).filter(
      ({ season }) => season.name === "Next summer"
    );
    assert.equal(copies[0]?.weeks.length, 10);
  });
});

describe("a camp of its own", () => {
  it("has no limit on its weeks, filled in together or one by one, and has them all after a reload", async () => {
    camp = ownCampInThisTab(storage);
    answerWith(doorOver(camp));
    const [season] = (await ask("SeasonSetupController.saveRecords", {
      records: [
        {
          sobjectType: "Season__c",
          Camp__c: "camp",
          Status__c: "Planning",
          Name: "Long summer",
          StartDate__c: "2031-06-02",
          EndDate__c: "2031-09-26"
        }
      ]
    })) as string[];
    assert.ok(season);
    await ask("SeasonSetupController.addWeeksFromSeasonDates", {
      seasonId: season
    });
    const filled = await countOf(season);
    assert.ok(filled > 10);
    await saveRow(week(1, season));
    assert.equal(await countOf(season), filled + 1);
    camp = ownCampInThisTab(storage);
    assert.equal(await countOf(season), filled + 1);
  });
});
