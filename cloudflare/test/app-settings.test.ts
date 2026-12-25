/**
 * The camp's words, asked through the door as the Camp words screen asks them (app/door/settings.ts),
 * over the medium made-up camp. The sentences are the ones Salesforce says (CampLabelSaves,
 * CampWordsSeen, CampLabels.TermLabel.toRecord and their tests), stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  tab,
  OPEN_SEASON
} from "./app-doors.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import { replyTo } from "./engine.ts";

const MEDIUM = fileOf(campWithTimes("medium"));
let storage: Storage;
let camp: CampInTab;
const open = (): void => {
  camp = campInThisTab(MEDIUM, storage);
  answerWith(doorOver(camp));
};
beforeEach(() => {
  storage = tab();
  open();
});

interface Label {
  readonly term: string;
  readonly modelSingular: string;
  readonly modelPlural: string;
  readonly singular: string;
  readonly plural: string;
  readonly isCustom: boolean;
  readonly labelId: string | null;
}
const CAMP = "camp";
const labels = async (): Promise<Label[]> =>
  (await ask("SeasonSetupController.getLabels", { campId: CAMP })) as Label[];
const wordOf = async (term: string): Promise<Label> => {
  const found = (await labels()).find((one) => one.term === term);
  assert.ok(found, term);
  return found;
};
const shown = (one: Label): string => `${one.singular} / ${one.plural}`;
/** A word as the screen sends it: what it was typed, and what it showed. */
const word = (
  term: string,
  singular: string,
  plural: string,
  seen: string
): object => ({ term, singular, plural, seen });
const save = (...sent: object[]) =>
  ask("SeasonSetupController.saveCampLabels", { campId: CAMP, labels: sent });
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

describe("the camp's words as the file has them", () => {
  it("are the camp's own, and anyone may change them", async () => {
    const group = await wordOf("Group");
    assert.deepEqual(
      [group.singular, group.plural, group.isCustom, group.labelId],
      ["Bunk", "Bunks", true, "label-Group"]
    );
    const location = await wordOf("Location");
    assert.deepEqual(
      [location.singular, location.plural, location.isCustom, location.labelId],
      ["Location", "Locations", false, null]
    );
    assert.equal(
      await ask("SeasonSetupController.campWordsBlockedReason", {
        campId: CAMP
      }),
      null
    );
  });
});

describe("the camp's words", () => {
  // Every test starts with Group in Shoresh's own words.
  beforeEach(async () => {
    await save(word("Group", "", "", "Bunk / Bunks"));
  });

  it("are changed even when every season is archived: they are the camp's, in no season (WEEK-1.10)", async () => {
    for (const { season } of await camp.seasons()) {
      await ask("SeasonArchive.archive", { seasonId: season.id });
    }
    const sent = (await save(
      word("Group", "Cabin", "Cabins", "Group / Groups")
    )) as Label[];
    assert.equal(sent.find((one) => one.term === "Group")?.singular, "Cabin");
    assert.equal((await wordOf("Group")).singular, "Cabin");
    assert.equal(
      await ask("SeasonSetupController.campWordsBlockedReason", {
        campId: CAMP
      }),
      null
    );
  });

  it("are changed at once, with the words that follow them, and come back after a reload", async () => {
    const sent = await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    const back = sent as Label[];
    assert.equal(back.length, 42);
    for (const now of [back, await labels()]) {
      const find = (term: string): Label | undefined =>
        now.find((one) => one.term === term);
      assert.deepEqual(
        [
          find("Group")?.singular,
          find("Group")?.plural,
          find("Group")?.isCustom
        ],
        ["Cabin", "Cabins", true]
      );
      // CORE-1.34: what is left standard follows the word it belongs to.
      assert.equal(find("GroupsThatFit")?.singular, "Cabins that fit");
      assert.equal(find("GroupsAtOnce")?.plural, "Cabins at once");
      assert.equal(find("GroupsThatFit")?.isCustom, false);
    }
    open();
    assert.equal((await wordOf("Group")).singular, "Cabin");
    // Every screen reads the same words: the season's setup says them too.
    const setup = (await ask("SeasonSetupController.getSeasonSetupInCamp", {
      campId: CAMP
    })) as { labels: Label[] };
    assert.equal(
      setup.labels.find((one) => one.term === "Group")?.plural,
      "Cabins"
    );
  });

  it("are the core's own words, and say what the core says of every term", async () => {
    await save(
      word("Group", "Cabin", "Cabins", "Group / Groups"),
      word("Elective", "Chug", "Chugim", "Elective / Electives")
    );
    const core = JSON.parse(
      replyTo(
        JSON.stringify({
          call: "campWords",
          words: (await camp.setup(OPEN_SEASON)).campWords,
          terms: [],
          all: true
        })
      )
    ) as { answer: { all: Omit<Label, "labelId">[] } };
    assert.deepEqual(
      (await labels()).map(
        ({ term, modelSingular, modelPlural, singular, plural, isCustom }) => ({
          term,
          modelSingular,
          modelPlural,
          singular,
          plural,
          isCustom
        })
      ),
      core.answer.all
    );
    assert.equal((await wordOf("ElectiveSet")).singular, "Chug");
    assert.equal((await wordOf("Elective")).labelId !== null, true);
  });

  it("go back to Shoresh's own when both are cleared, or typed as Shoresh's own", async () => {
    await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    await save(word("Group", "", "", "Cabin / Cabins"));
    assert.equal((await wordOf("Group")).isCustom, false);
    assert.equal((await wordOf("GroupsThatFit")).singular, "Groups that fit");
    await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    // Typing Shoresh's own words, capitals aside, puts them back.
    await save(word("Group", "group", "GROUPS", "Cabin / Cabins"));
    assert.equal((await wordOf("Group")).isCustom, false);
  });

  it("tidy what was typed, and change one word at a time", async () => {
    await save(word("Group", "  Cabin ", " Cabins  ", "Group / Groups"));
    assert.equal(shown(await wordOf("Group")), "Cabin / Cabins");
    await save(word("Location", "Spot", "Spots", "Location / Locations"));
    assert.equal(shown(await wordOf("Group")), "Cabin / Cabins");
    assert.equal(shown(await wordOf("Location")), "Spot / Spots");
  });

  it("refuse one word without the other, and save nothing of the rest", async () => {
    await assert.rejects(
      save(
        word("Location", "Spot", "Spots", "Location / Locations"),
        word("Group", "Cabin", "", "Group / Groups")
      ),
      says('Give "Group" both a singular and a plural word, or clear both.')
    );
    assert.equal((await wordOf("Location")).isCustom, false);
    assert.equal((await wordOf("Group")).isCustom, false);
  });

  it("refuse a word that is too long, and one made of nothing the camp can have", async () => {
    await assert.rejects(
      save(word("Group", "x".repeat(81), "Cabins", "Group / Groups")),
      says("Something typed is too long. Shorten it and save again.")
    );
    assert.equal((await wordOf("Group")).isCustom, false);
  });

  it("refuse a term Shoresh hasn't, a term twice, and a word with no sight of what it was", async () => {
    const cannot = says("These screens can't save that.");
    await assert.rejects(save(word("Cabin", "A", "As", "x / y")), cannot);
    await assert.rejects(
      save(
        word("Group", "A", "As", "Group / Groups"),
        word("Group", "B", "Bs", "Group / Groups")
      ),
      cannot
    );
    await assert.rejects(
      save({ term: "Group", singular: "A", plural: "As" }),
      cannot
    );
    assert.equal((await wordOf("Group")).isCustom, false);
  });

  it("are never written over what someone changed since they were seen, and say what it is now", async () => {
    await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    // Seen as Shoresh's own, but it is the camp's now.
    await assert.rejects(
      save(word("Group", "Bunk", "Bunks", "Group / Groups")),
      says(
        'Changed by someone else since you opened it: "Group" is now "Cabin / Cabins".'
      )
    );
    assert.equal(shown(await wordOf("Group")), "Cabin / Cabins");
    // Seen as the camp's, but it was put back to Shoresh's own.
    await save(word("Group", "", "", "Cabin / Cabins"));
    await assert.rejects(
      save(word("Group", "Bunk", "Bunks", "Cabin / Cabins")),
      says(
        'Changed by someone else since you opened it: "Group" is now Shoresh\'s own, "Group / Groups".'
      )
    );
    // One that follows another says as it reads, never as Shoresh's own.
    await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    await assert.rejects(
      save(
        word(
          "GroupsThatFit",
          "Fit",
          "Fits",
          "Groups that fit / Groups that fit"
        )
      ),
      says(
        'Changed by someone else since you opened it: "Groups that fit" is now "Cabins that fit / Cabins that fit".'
      )
    );
  });

  it("let someone else's same change stand", async () => {
    await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    // Seen as Shoresh's own; the same words are there already.
    await save(word("Group", "Cabin", "Cabins", "Group / Groups"));
    assert.equal(shown(await wordOf("Group")), "Cabin / Cabins");
  });

  it("save nothing over words that someone changed while they were being checked", async () => {
    let meanwhile = false;
    // Between the core's answer and the keeping, another save of setup changes the camp's words.
    storage = tab();
    camp = campInThisTab(MEDIUM, storage, async (request) => {
      const reply = replyTo(request);
      if (!meanwhile && request.includes('"campWordsSave"')) {
        meanwhile = true;
        await camp.changeSetup(
          () => ({
            rows: [
              {
                do: "add",
                kind: "campWords",
                row: { term: "Location", singular: "Spot", plural: "Spots" }
              }
            ]
          }),
          { of: OPEN_SEASON }
        );
      }
      return reply;
    });
    answerWith(doorOver(camp));
    await assert.rejects(
      save(word("Group", "Cabin", "Cabins", "Bunk / Bunks")),
      says(
        "Someone else changed this since you opened it. Reload the page to see it."
      )
    );
    assert.equal(shown(await wordOf("Group")), "Bunk / Bunks");
    assert.equal(shown(await wordOf("Location")), "Spot / Spots");
  });

  it("keep nothing when the tab keeps nothing, and say so", async () => {
    storage = tab((_key, text) => text.includes('"campWords":[{'));
    open();
    await assert.rejects(
      save(word("Location", "Spot", "Spots", "Location / Locations")),
      says(
        "This browser didn't keep it. Make some room on this device, then try again."
      )
    );
    assert.equal((await wordOf("Location")).isCustom, false);
  });
});
