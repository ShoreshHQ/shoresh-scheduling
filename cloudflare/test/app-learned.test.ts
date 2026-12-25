/**
 * What Shoresh learned, asked through the door as today's screens ask it (app/door/learned.ts), over
 * the medium made-up camp. The sentences and the order are the ones Salesforce gives
 * (LearnedController and the classes behind it, and their tests), stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  FAMILIES,
  fileOf,
  learned,
  tab
} from "./app-doors.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import {
  answerRow,
  keptAnswer,
  type Answer,
  type Event
} from "../app/door/learned-book.ts";

const MEDIUM = fileOf(campWithTimes("medium"));
let camp: CampInTab;
let storage: Storage;

/** What the clock says when a person changes something: 4 July, 9:30 in the morning. */
let now = new Date(2026, 6, 4, 9, 30);
const open = (): CampInTab => {
  camp = campInThisTab(MEDIUM, storage);
  answerWith(
    doorOver(camp, [FAMILIES.setup, (here) => learned(here, () => now)])
  );
  return camp;
};
beforeEach(() => {
  now = new Date(2026, 6, 4, 9, 30);
  storage = tab();
  open();
});

const CAMP = "camp";
/** An answer the camp learned from an import, saved at this minute of 3 July. */
const learnedAt = (
  minute: number,
  id: string,
  question: string,
  answer: string,
  more: Partial<Answer> = {}
): Answer =>
  answerRow({
    id,
    question,
    answer,
    savedAt: `2026-07-03T12:${String(minute).padStart(2, "0")}:00.000Z`,
    answeredOn: "2026-07-03",
    ...more
  });
const plant = (...rows: Answer[]): void => {
  camp.keep(rows.map(keptAnswer));
};
const getLearned = async (campId: string = CAMP): Promise<Answer[]> =>
  (await ask("LearnedController.getLearned", { campId })) as Answer[];
const says = (sentence: string | RegExp) => (error: unknown) => {
  const { body } = error as { body?: { message: string } };
  assert.ok(body, String(error));
  if (typeof sentence === "string") {
    assert.equal(body.message, sentence);
  } else {
    assert.match(body.message, sentence);
  }
  return true;
};
const events = async (): Promise<Event[]> =>
  (await ask("LearnedController.getLearnedHistory", {
    campId: CAMP
  })) as Event[];
const CANNOT = "That answer can't be given to this question.";
const change = (answerId: string, answer: string, campId = CAMP) =>
  ask("LearnedController.changeLearned", { campId, answerId, answer });
const forget = (answerId: string, campId = CAMP) =>
  ask("LearnedController.forgetLearned", { campId, answerId });
const restore = (answerId: string, campId = CAMP) =>
  ask("LearnedController.restoreLearned", { campId, answerId });
const undoChange = (newId: string, oldId: string, campId = CAMP) =>
  ask("LearnedController.undoChangeLearned", { campId, newId, oldId });
const forgetPattern = (template: string, antecedent: string) =>
  ask("LearnedController.forgetLearnedPattern", {
    campId: CAMP,
    template,
    antecedent
  });
const questions = async (): Promise<string[]> =>
  (await getLearned()).map(({ question }) => question).sort();

describe("what is learned, read", () => {
  it("is an empty list while nothing was learned, and no history", async () => {
    assert.deepEqual(await getLearned(), []);
    assert.deepEqual(
      await ask("LearnedController.getLearnedHistory", { campId: CAMP }),
      []
    );
  });

  it("lists the camp's answers newest first, as the screen reads them", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch", "fixed", {
        byYou: false,
        byName: "Dana"
      }),
      learnedAt(5, "a2", "kind|Swim", "activity", {
        shape: "numbered",
        fromSuggestion: true
      }),
      learnedAt(5, "a3", "kind|Arts", "activity")
    );
    assert.deepEqual(await getLearned(), [
      {
        id: "a3",
        question: "kind|Arts",
        answer: "activity",
        byYou: true,
        byName: null,
        answeredOn: "2026-07-03",
        savedAt: "2026-07-03T12:05:00.000Z",
        shape: null,
        fromSuggestion: false,
        fromLearned: false
      },
      {
        id: "a2",
        question: "kind|Swim",
        answer: "activity",
        byYou: true,
        byName: null,
        answeredOn: "2026-07-03",
        savedAt: "2026-07-03T12:05:00.000Z",
        shape: "numbered",
        fromSuggestion: true,
        fromLearned: false
      },
      {
        id: "a1",
        question: "kind|Lunch",
        answer: "fixed",
        byYou: false,
        byName: "Dana",
        answeredOn: "2026-07-03",
        savedAt: "2026-07-03T12:01:00.000Z",
        shape: null,
        fromSuggestion: false,
        fromLearned: false
      }
    ]);
  });

  it("lists no more than 5,000, the newest", async () => {
    const minute = (at: number): string =>
      new Date(Date.UTC(2026, 6, 3, 0, at)).toISOString();
    plant(
      ...Array.from({ length: 5002 }, (_, at) =>
        learnedAt(
          0,
          `a${String(at).padStart(5, "0")}`,
          `kind|Q ${String(at)}`,
          "fixed",
          {
            savedAt: minute(at)
          }
        )
      )
    );
    const rows = await getLearned();
    assert.equal(rows.length, 5000);
    assert.equal(rows[0]?.id, "a05001");
    assert.equal(rows[4999]?.id, "a00002");
  });

  it("is kept across a reload of the tab", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "fixed"));
    open();
    assert.equal((await getLearned()).length, 1);
  });

  it("reads nothing of another camp", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "fixed"));
    assert.deepEqual(await getLearned("some-other-camp"), []);
  });
});

describe("changing an answer", () => {
  it("saves a new answer of its own, by whoever changed it, today", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch", "activity", {
        shape: "numbered",
        fromSuggestion: true,
        byYou: false,
        byName: "Dana"
      })
    );
    const changed = await change("a1", "fixed");
    assert.equal(typeof changed, "string");
    assert.notEqual(changed, "a1");
    assert.deepEqual(await getLearned(), [
      {
        id: changed,
        question: "kind|Lunch",
        answer: "fixed",
        byYou: true,
        byName: null,
        answeredOn: "2026-07-04",
        savedAt: now.toISOString(),
        // The question's shape stays; picked here without a suggestion, and no import's.
        shape: "numbered",
        fromSuggestion: false,
        fromLearned: true
      }
    ]);
    assert.deepEqual(await events(), [
      {
        id: "event-00000001",
        what: "changed",
        question: "kind|Lunch",
        answer: "fixed",
        shape: "numbered",
        fromSuggestion: false,
        answerId: changed,
        byYou: true,
        byName: null,
        answeredOn: "2026-07-04",
        savedAt: now.toISOString()
      }
    ]);
  });

  it("refuses an answer that isn't one of the question's choices, and changes nothing", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    await assert.rejects(change("a1", "Main"), says(CANNOT));
    assert.deepEqual(
      (await getLearned()).map(({ id }) => id),
      ["a1"]
    );
    assert.deepEqual(await events(), []);
  });

  it("only forgets an answer that is a name or a value", async () => {
    plant(
      learnedAt(1, "a1", "program|Group A,Group B", "Main"),
      learnedAt(2, "a2", "change|block|Main|Period 1|9:00-9:45", "keep")
    );
    await assert.rejects(change("a1", "change"), says(CANNOT));
    await assert.rejects(change("a2", "change"), says(CANNOT));
  });

  it("offers a change from keep to change, and a time block's none", async () => {
    plant(learnedAt(1, "a1", "change|activity|Swim", "keep"));
    assert.equal(typeof (await change("a1", "change")), "string");
  });

  it("says nothing was changed when the answer is no longer there, or is another camp's", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    assert.equal(await change("a1", "fixed", "some-other-camp"), null);
    assert.equal(await change("nope", "fixed"), null);
    await change("a1", "fixed");
    assert.equal(await change("a1", "recurring"), null);
  });

  it("changes a pair of similar names for the season that is open, by what the camp calls its own", async () => {
    const [group] = (await camp.setup()).groups;
    assert.ok(group);
    plant(
      learnedAt(1, "a1", `similar|group|x|y|${group.name}|Zebra Unit`, "a"),
      learnedAt(2, "a2", "similar|group|x|y|Zeppo|Zebra", "a")
    );
    const { season } = await camp.setup();
    const changeIn = (answerId: string, answer: string, seasonId = season.id) =>
      ask("LearnedController.changeLearnedIn", { seasonId, answerId, answer });
    // One name is the camp's: the same it has now, and different; never the other spelling.
    await assert.rejects(changeIn("a1", "b"), says(CANNOT));
    assert.equal(typeof (await changeIn("a1", "different")), "string");
    // Neither is: every spelling.
    assert.equal(typeof (await changeIn("a2", "b")), "string");
  });

  it("refuses another camp's season", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    await assert.rejects(
      ask("LearnedController.changeLearnedIn", {
        seasonId: "not-a-season",
        answerId: "a1",
        answer: "fixed"
      }),
      says(CANNOT)
    );
  });

  it("changes without a season, with no name the camp's", async () => {
    plant(learnedAt(1, "a1", "similar|group|x|y|Zeppo|Zebra", "a"));
    assert.equal(typeof (await change("a1", "b")), "string");
  });
});

describe("forgetting an answer", () => {
  it("takes it from the list, saying so, and once only", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    assert.equal(await forget("a1"), true);
    assert.deepEqual(await getLearned(), []);
    assert.equal(await forget("a1"), false);
    const [kept] = await events();
    assert.ok(kept);
    assert.equal(kept.what, "forgotten");
    assert.equal(kept.answerId, "a1");
    assert.equal(kept.question, "kind|Lunch");
  });

  it("never forgets another camp's answer", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    assert.equal(await forget("a1", "some-other-camp"), false);
    assert.equal((await getLearned()).length, 1);
  });

  it("keeps a forgotten pattern's marker deleted as an undo, with no answer behind it", async () => {
    const [marker] = (await forgetPattern("numbered", "lunch")) as string[];
    assert.ok(marker);
    assert.equal(await forget(marker), true);
    const [newest] = await events();
    assert.ok(newest);
    assert.equal(newest.what, "undone");
    assert.equal(newest.answerId, null);
  });
});

describe("undoing a forget", () => {
  it("brings back the same answer with who answered it and when", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch", "activity", {
        byYou: false,
        byName: "Dana"
      })
    );
    await forget("a1");
    now = new Date(2026, 6, 5, 8, 0);
    assert.equal(await restore("a1"), true);
    assert.deepEqual(await getLearned(), [
      {
        id: "a1",
        question: "kind|Lunch",
        answer: "activity",
        byYou: false,
        byName: "Dana",
        answeredOn: "2026-07-03",
        savedAt: "2026-07-03T12:01:00.000Z",
        shape: null,
        fromSuggestion: false,
        fromLearned: false
      }
    ]);
    const [newest] = await events();
    assert.ok(newest);
    assert.equal(newest.what, "undone");
    assert.equal(newest.answerId, "a1");
    assert.equal(newest.answeredOn, "2026-07-05");
  });

  it("never lays it over a newer answer to the same question", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    await forget("a1");
    plant(learnedAt(9, "a2", "kind|Lunch", "recurring"));
    assert.equal(await restore("a1"), false);
    assert.deepEqual(
      (await getLearned()).map(({ id }) => id),
      ["a2"]
    );
    assert.equal((await events()).length, 1);
  });

  it("finds only this camp's forgotten answers", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    await forget("a1");
    assert.equal(await restore("a1", "some-other-camp"), false);
    assert.equal(await restore("never-was"), false);
    // One that was never forgotten has nothing to bring back.
    plant(learnedAt(2, "a2", "kind|Swim", "activity"));
    assert.equal(await restore("a2"), false);
  });
});

describe("undoing a change", () => {
  it("brings back the old answer with its own date, and takes the new one away", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    const changed = (await change("a1", "fixed")) as string;
    assert.equal(await undoChange(changed, "a1"), true);
    const [back] = await getLearned();
    assert.ok(back);
    assert.equal(back.id, "a1");
    assert.equal(back.answer, "activity");
    assert.equal(back.savedAt, "2026-07-03T12:01:00.000Z");
    assert.equal((await getLearned()).length, 1);
    const [newest] = await events();
    assert.ok(newest);
    assert.equal(newest.what, "undone");
    assert.equal(newest.answerId, "a1");
  });

  it("never overwrites a newer answer", async () => {
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    const changed = (await change("a1", "fixed")) as string;
    await forget(changed);
    plant(learnedAt(9, "a3", "kind|Lunch", "recurring"));
    assert.equal(await undoChange(changed, "a1"), false);
    assert.deepEqual(
      (await getLearned()).map(({ id, answer }) => [id, answer]),
      [["a3", "recurring"]]
    );
  });

  it("never takes the old answer's question from a newer one, whatever answer it names as new", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch", "activity"),
      learnedAt(2, "a2", "kind|Swim", "activity")
    );
    await forget("a1");
    plant(learnedAt(9, "a3", "kind|Lunch", "recurring"));
    assert.equal(await undoChange("a2", "a1"), false);
    assert.deepEqual((await getLearned()).map(({ id }) => id).sort(), [
      "a2",
      "a3"
    ]);
  });

  it("never gives a new answer the id of one that is in the bin", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch", "activity"),
      learnedAt(2, "a2", "kind|Swim", "activity")
    );
    const first = (await change("a1", "fixed")) as string;
    await forget(first);
    const second = (await change("a2", "fixed")) as string;
    assert.notEqual(second, first);
    assert.equal(await restore(first), true);
    assert.equal((await getLearned()).length, 2);
  });

  it("changes nothing when the old answer is not in the bin", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch", "activity"),
      learnedAt(2, "a2", "kind|Swim", "activity")
    );
    assert.equal(await undoChange("a2", "a1"), false);
    assert.equal((await getLearned()).length, 2);
    assert.equal(await undoChange("a2", "gone", "some-other-camp"), false);
  });
});

describe("forgetting a pattern", () => {
  it("saves a marker and keeps every answer, and a second replaces the first", async () => {
    plant(
      learnedAt(1, "a1", "kind|Lunch 1", "recurring"),
      learnedAt(2, "a2", "kind|Lunch 2", "recurring")
    );
    const first = (await forgetPattern("numbered", "lunch")) as string[];
    const second = (await forgetPattern("numbered", "lunch")) as string[];
    assert.equal(first.length, 1);
    assert.equal(second.length, 2);
    assert.equal(second[1], first[0]);
    assert.deepEqual(await questions(), [
      "kind|Lunch 1",
      "kind|Lunch 2",
      "pattern|numbered|lunch"
    ]);
    const marker = (await getLearned()).find(
      ({ question }) => question === "pattern|numbered|lunch"
    );
    assert.equal(marker?.id, second[0]);
    assert.equal(marker?.answer, "forgotten");
    // Undo brings the earlier marker back.
    const [newest, earlier] = second;
    assert.ok(newest && earlier);
    assert.equal(await undoChange(newest, earlier), true);
    assert.equal(
      (await getLearned()).find(({ question }) =>
        question.startsWith("pattern")
      )?.id,
      first[0]
    );
    assert.deepEqual(
      (await events())
        .filter(({ what }) => what === "forgotten")
        .map(({ answerId }) => answerId),
      [second[0], first[0]]
    );
  });

  it("writes the marker as the screen reads it back", async () => {
    await forgetPattern("numbered", "lunch|day\\|camp\\\\1");
    assert.deepEqual(await questions(), [
      "pattern|numbered|lunch\\|day\\\\\\|camp\\\\\\\\1"
    ]);
  });

  it("refuses what isn't a pattern Shoresh knows", async () => {
    const isNot = says("That isn't a pattern Shoresh knows.");
    await assert.rejects(forgetPattern("search", "lunch"), isNot);
    await assert.rejects(forgetPattern("numbered", "   "), isNot);
    await assert.rejects(forgetPattern("numbered", "x".repeat(1001)), isNot);
    assert.equal(
      typeof (
        (await forgetPattern("numbered", "x".repeat(1000))) as string[]
      )[0],
      "string"
    );
    for (const template of [
      "numbered",
      "meal",
      "spelling",
      "list",
      "together"
    ]) {
      assert.equal(
        ((await forgetPattern(template, "a")) as string[]).length > 0,
        true
      );
    }
  });
});

describe("a tab that keeps nothing", () => {
  it("says so, and what was answered is as it was", async () => {
    // Full as soon as an event is to be kept, which every change, forget and undo adds.
    storage = tab((_key, text) => text.includes('"kind":"learnedEvents"'));
    open();
    plant(learnedAt(1, "a1", "kind|Lunch", "activity"));
    const didntKeep = says(
      "This browser didn't keep it. A private window may keep nothing."
    );
    await assert.rejects(change("a1", "fixed"), didntKeep);
    await assert.rejects(forget("a1"), didntKeep);
    await assert.rejects(forgetPattern("numbered", "lunch"), didntKeep);
    assert.deepEqual(
      (await getLearned()).map(({ id, answer }) => [id, answer]),
      [["a1", "activity"]]
    );
    assert.deepEqual(await events(), []);
    // Nor was it kept for the next time the tab is opened.
    open();
    assert.equal((await getLearned()).length, 1);
  });
});

/** What an import guessed about a record: "<record id>|<field>", with the value it saved. */
const guessedAt = (
  minute: number,
  id: string,
  recordId: string,
  field: string,
  value: string,
  more: Partial<Answer> = {}
): Answer =>
  learnedAt(minute, id, `guessed|old name|${field}|${recordId}`, value, {
    guess: `${recordId}|${field}`,
    ...more
  });

describe("what an import guessed", () => {
  /** One record of each kind a guess can be about, as the camp's setup has them. */
  const records = async () => {
    const setup = await camp.setup();
    const [activity] = setup.activities;
    const [location] = setup.locations;
    const [group] = setup.groups;
    assert.ok(activity && location && group);
    const division = setup.divisions.find(({ id }) => id === group.division);
    const program = setup.programs.find(({ id }) => id === division?.program);
    assert.ok(division && program);
    return { setup, activity, location, group, division, program };
  };
  const guessesOf = async (): Promise<
    { recordId: string; field: string; value: string | null }[]
  > =>
    (
      (await ask("SeasonSetupController.getSeasonSetupInCamp", {
        campId: CAMP
      })) as {
        guesses: { recordId: string; field: string; value: string | null }[];
      }
    ).guesses;
  const looksRight = (recordId: unknown, field: unknown) =>
    ask("SetupGuessesController.confirmGuess", { recordId, field });

  it("is nothing marked, and nothing listed, while no import guessed", async () => {
    assert.deepEqual(await guessesOf(), []);
    assert.deepEqual(await getLearned(), []);
  });

  it("is marked on the records it is about until someone says it looks right", async () => {
    const { activity, location, group, division } = await records();
    plant(
      guessedAt(1, "g1", group.id, "division", division.name),
      guessedAt(
        2,
        "g2",
        location.id,
        "fits",
        String(location.groupsThatFit ?? "")
      ),
      guessedAt(3, "g3", activity.id, "often", "no value yet")
    );
    // The values the records hold now are what was guessed, so the marks stand; a division says it.
    const stood = await guessesOf();
    assert.deepEqual(
      stood.filter(({ field }) => field === "division"),
      [{ recordId: group.id, field: "division", value: division.name }]
    );
    assert.deepEqual(
      stood.filter(({ field }) => field === "fits"),
      [{ recordId: location.id, field: "fits", value: null }]
    );
  });

  it("stands for times a week and for who, as the values they were kept as", async () => {
    const { setup, activity } = await records();
    const withWho = setup.activities.find(({ id }) =>
      setup.eligibilities.some((one) => one.activity === id)
    );
    assert.ok(withWho);
    const targets = setup.eligibilities
      .filter((one) => one.activity === withWho.id)
      .map((one) => {
        const group = setup.groups.find(({ id }) => id === one.group);
        const division = setup.divisions.find(
          ({ id }) => id === (group?.division ?? one.division)
        );
        const program = setup.programs.find(
          ({ id }) => id === division?.program
        );
        return `${program?.name ?? ""}/${(group ?? division)?.name ?? ""}`.toLowerCase();
      })
      .sort();
    const everyone = setup.activities.find(
      ({ id }) => !setup.eligibilities.some((one) => one.activity === id)
    );
    plant(
      guessedAt(1, "g1", activity.id, "often", await oftenOf(activity.id)),
      guessedAt(2, "g2", withWho.id, "who", targets.join("|")),
      ...(everyone ? [guessedAt(3, "g3", everyone.id, "who", "everyone")] : []),
      // Not what the activity holds now: someone changed it, so it is not marked.
      guessedAt(4, "g4", withWho.id, "often", "99-98")
    );
    const standing = (await guessesOf()).map(
      ({ recordId, field }) => `${recordId}|${field}`
    );
    assert.deepEqual(
      standing.sort(),
      [
        `${activity.id}|often`,
        `${withWho.id}|who`,
        ...(everyone ? [`${everyone.id}|who`] : [])
      ].sort()
    );
  });

  it("says a group in a holding record is in no division", async () => {
    const { program } = await records();
    await camp.changeSetup(() => ({
      rows: [
        {
          do: "add",
          kind: "divisions",
          row: {
            id: "dHold",
            name: "Holder",
            noDivision: true,
            sortOrder: null,
            program: program.id
          }
        },
        {
          do: "add",
          kind: "groups",
          row: {
            id: "gHold",
            name: "Solo",
            division: "dHold",
            availability: "AllDay",
            sortOrder: null
          }
        }
      ]
    }));
    plant(guessedAt(1, "g1", "gHold", "division", ""));
    assert.deepEqual(await guessesOf(), [
      { recordId: "gHold", field: "division", value: "" }
    ]);
  });

  it("is forgotten for one field of a record and stands for its other", async () => {
    const { activity } = await records();
    plant(
      guessedAt(1, "g1", activity.id, "often", await oftenOf(activity.id)),
      guessedAt(2, "g2", activity.id, "who", "everyone")
    );
    const before = (await guessesOf()).map(({ field }) => field).sort();
    assert.deepEqual(before, ["often", "who"]);
    await looksRight(activity.id, "who");
    assert.deepEqual(
      (await guessesOf()).map(({ field }) => field),
      ["often"]
    );
    await restore("g2");
    await looksRight(activity.id, "often");
    assert.deepEqual(
      (await guessesOf()).map(({ field }) => field),
      ["who"]
    );
    await looksRight(activity.id, "who");
    assert.deepEqual(await guessesOf(), []);
  });

  it("lists a guess in the learned list, named as its record is called now", async () => {
    const { setup, group, division, program } = await records();
    plant(
      learnedAt(1, "a1", "kind|Lunch", "fixed"),
      guessedAt(2, "g1", group.id, "division", division.name)
    );
    const rows = await getLearned();
    assert.deepEqual(
      rows.map(({ id }) => id),
      ["g1", "a1"]
    );
    assert.equal(
      rows[0]?.question,
      `guessed|${setup.season.id}|Group|${program.name}|${group.name}|division|${group.id}`
    );
  });

  it("writes a name with a bar or a backslash whole in the guess's question", async () => {
    const { setup, group, division, program } = await records();
    await camp.changeSetup(() => ({
      rows: [
        { do: "change", kind: "groups", row: { ...group, name: "A|B\\C" } }
      ]
    }));
    plant(guessedAt(2, "g1", group.id, "division", division.name));
    assert.equal(
      (await getLearned())[0]?.question,
      `guessed|${setup.season.id}|Group|${program.name}|A\\|B\\\\C|division|${group.id}`
    );
  });

  it("never lists or marks a guess about a record that is gone, however many there are", async () => {
    plant(
      guessedAt(1, "g1", "no-such-record", "division", "Juniors"),
      learnedAt(2, "a1", "kind|Lunch", "fixed")
    );
    assert.deepEqual(
      (await getLearned()).map(({ id }) => id),
      ["a1"]
    );
    assert.deepEqual(await guessesOf(), []);
  });

  it("leaves out a guess kept before guesses named their record", async () => {
    plant(learnedAt(1, "a1", "guessed|season|Activity||Swim|often|x", "2-3"));
    assert.deepEqual(await getLearned(), []);
  });

  it("is forgotten, only that one, when someone says it looks right", async () => {
    const { activity, location } = await records();
    plant(
      guessedAt(
        1,
        "g1",
        location.id,
        "fits",
        String(location.groupsThatFit ?? "")
      ),
      guessedAt(2, "g2", activity.id, "often", await oftenOf(activity.id))
    );
    assert.equal((await guessesOf()).length, 2);
    assert.equal(await looksRight(activity.id, "often"), null);
    assert.deepEqual(
      (await guessesOf()).map(({ recordId, field }) => `${recordId}|${field}`),
      [`${location.id}|fits`]
    );
    assert.deepEqual(
      (await getLearned()).map(({ id }) => id),
      ["g1"]
    );
    const [newest] = await events();
    assert.ok(newest);
    assert.equal(newest.what, "forgotten");
    assert.equal(newest.answerId, "g2");
    // Said again, there is nothing more to forget.
    assert.equal(await looksRight(activity.id, "often"), null);
    assert.equal((await events()).length, 1);
  });

  it("can be brought back as it was by Undo on the learned screen", async () => {
    const { location } = await records();
    plant(
      guessedAt(
        1,
        "g1",
        location.id,
        "fits",
        String(location.groupsThatFit ?? "")
      )
    );
    await looksRight(location.id, "fits");
    assert.equal(await restore("g1"), true);
    assert.equal((await guessesOf()).length, 1);
  });

  it("refuses what can't be guessed, and what is gone", async () => {
    const { activity, location, setup } = await records();
    const cannot = says("That can't be marked as looked at.");
    await assert.rejects(looksRight(activity.id, "fits"), cannot);
    await assert.rejects(looksRight(location.id, "often"), cannot);
    const [block] = setup.timeBlocks;
    assert.ok(block);
    await assert.rejects(looksRight(block.id, "often"), cannot);
    await assert.rejects(looksRight(null, "often"), cannot);
    await assert.rejects(looksRight(activity.id, null), cannot);
    await assert.rejects(
      looksRight("deleted-or-never-there", "often"),
      says("That was not found. It may have been deleted.")
    );
  });

  it("is forgotten when the field is changed, and not marked again when set back", async () => {
    const { location } = await records();
    plant(
      guessedAt(
        1,
        "g1",
        location.id,
        "fits",
        String(location.groupsThatFit ?? "")
      )
    );
    assert.equal((await guessesOf()).length, 1);
    const fit = (groupsThatFit: number | null) =>
      camp.changeSetup(({ locations }) => {
        const row = locations.find(({ id }) => id === location.id);
        assert.ok(row);
        return {
          rows: [
            { do: "change", kind: "locations", row: { ...row, groupsThatFit } }
          ]
        };
      });
    await fit((location.groupsThatFit ?? 0) + 1);
    assert.deepEqual(await guessesOf(), []);
    assert.deepEqual(await getLearned(), []);
    assert.equal((await events())[0]?.what, "forgotten");
    await fit(location.groupsThatFit);
    assert.deepEqual(await guessesOf(), []);
  });
});

/** What an activity's times a week read as, "2-3": what the core says of its row now. */
async function oftenOf(activityId: string): Promise<string> {
  const row = (await camp.setup()).activities.find(
    ({ id }) => id === activityId
  );
  assert.ok(row);
  const whole = (n: number | null): string => (n === null ? "" : String(n));
  return `${whole(row.timesPerWeekMin)}-${row.noWeeklyMax ? "none" : whole(row.timesPerWeekMax)}`;
}
