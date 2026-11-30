/**
 * The shared rule examples (staticresources/ShoreshRuleExamples.json), which the Apex must also
 * pass (RuleExamplesTest), so the two can't drift apart.
 */
import { atCamp } from "c/shoreshSetupRules";
import { buildTerms } from "c/shoreshTerms";
import { describe as describeQuestion } from "../../shoreshLearned/kinds";
import { linkedChoiceName } from "../electives";
import { foldName } from "../names";
import { setTimeClashes } from "../setTimeClashes";

const {
  foldedNames,
  deletedLinkedChoices,
  learnedChoices,
  atCamp: atCampCases,
  setTimeClashes: clashCases
} = JSON.parse(
  require("fs").readFileSync(
    require("path").join(
      __dirname,
      "../../../staticresources/ShoreshRuleExamples.json"
    ),
    "utf8"
  )
);

describe("the shared rule examples", () => {
  // INGEST-2.2
  it.each(foldedNames.map((e) => [e.name, e.fold]))(
    "folds %j to %j",
    (name, fold) => {
      expect(foldName(name)).toBe(fold);
    }
  );

  // MEMO-4.2
  it.each(deletedLinkedChoices.map((e) => [e.name, e]))(
    "remembers a deleted linked choice as %s",
    (name, e) => {
      expect(linkedChoiceName(e.activity, e.days, e.blocks)).toBe(name);
    }
  );

  // MEMO-4.4
  it.each(learnedChoices.map((e) => [e.question, e.answers]))(
    "offers %s only what the server takes",
    (question, answers) => {
      const { choices } = describeQuestion(question, "", buildTerms([]));
      expect(choices.map((c) => c.value).sort()).toEqual([...answers].sort());
    }
  );

  // GEN-2.6
  it.each(atCampCases.map((e) => [e.availability, e.partOfDay, e.atCamp]))(
    "availability %s, part of day %s: at camp %s",
    (availability, partOfDay, there) => {
      expect(atCamp(availability, partOfDay)).toBe(there);
    }
  );

  // INGEST-3.16
  it.each(clashCases.map((e) => [e.about, e]))(
    "finds the clash the server refuses first: %s",
    (about, e) => {
      const [first] = setTimeClashes(examplePlan(e));
      expect(first ? clashSaid(first) : null).toEqual(e.first);
    }
  );
});

const minutes = (clock) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};

/** An example as the plan setTimeClashes reads (as RuleExamplesTest builds SetTimePlan). */
function examplePlan(e) {
  const p = e.program;
  const program = {
    days: p.days,
    blocks: p.blocks.map(([name, start, end, partOfDay]) => ({
      name,
      start: minutes(start),
      end: minutes(end),
      partOfDay
    })),
    groups: p.groups.map(([name, availability]) => ({
      id: name,
      name,
      availability
    }))
  };
  const index = (name) => program.blocks.findIndex((b) => b.name === name);
  return {
    weeks: e.weeks.map((name) => ({ id: name, name })),
    off: e.off,
    locations: Object.fromEntries(
      Object.entries(e.locations).map(([name, fits]) => [name, { name, fits }])
    ),
    items: e.items.map((i) => ({
      name: i.name,
      term: i.kind === "fixed" ? "FixedActivity" : "RecurringActivity",
      program,
      start: index(i.block),
      length: i.length,
      days: i.kind === "fixed" ? p.days : i.days,
      groupIds: new Set(
        i.kind === "fixed" || !i.groups.length
          ? program.groups.map((g) => g.id)
          : i.groups
      ),
      weekIds: i.weeksOff
        ? new Set(e.weeks.filter((w) => !i.weeksOff.includes(w)))
        : null,
      locationId: i.location || null,
      earlyDay: i.earlyDay || null,
      early: i.early || 0
    }))
  };
}

/** A clash in the examples' words. */
function clashSaid(c) {
  const said = { kind: c.kind, item: c.item.name };
  if (c.kind === "CLOSED_DAY") said.day = c.day;
  if (c.kind === "SAME_GROUP") {
    Object.assign(said, {
      other: c.other.name,
      group: c.group.name,
      block: c.blockName,
      day: c.day,
      week: c.weekName
    });
  }
  if (c.kind === "OVER_LOCATION") {
    Object.assign(said, {
      location: c.location.name,
      count: c.count,
      block: c.blockName,
      day: c.day,
      week: c.weekName
    });
  }
  return said;
}
