/**
 * The rulebook's "What Shoresh has learned" calls, as today's c/learned answers each
 * (cases/learnedScreen/cases.json; made by harvest/makeLearnedScreen.js, checked by
 * __tests__/learnedScreen.test.js). ask: a case's ask. `terms` is the camp's words as the server
 * lists them (c/terms buildTerms), `setup` the open season's setup in Shoresh's terms, or null:
 * the page's setup shape with each record `{ id, name }`, a time block also `startTime` and
 * `endTime` in minutes after midnight (or null), a division also `noDivision`. screenSetup maps
 * it to the records the page has (view.js speller), as adapter.js maps a week case's camp.
 */
import { buildTerms } from "c/terms";
import { patternsOf } from "c/patterns";
import { FIELD } from "c/schema";
import { describe } from "../../force-app/main/default/lwc/learned/kinds";
import {
  isAnswer,
  learnedRow,
  matches,
  patternRow,
  speller
} from "../../force-app/main/default/lwc/learned/view";
import { historyLines } from "../../force-app/main/default/lwc/learned/history";
import { builtInRows } from "../../force-app/main/default/lwc/learned/builtIn";

const MINUTE = 60000;

function record(r, extra = {}) {
  if (!r) {
    return r;
  }
  const out = { Id: r.id, Name: r.name };
  for (const [from, to] of Object.entries(extra)) {
    if (from in r) {
      out[FIELD_OF[to]] =
        to === "start" || to === "end"
          ? r[from] == null
            ? r[from]
            : r[from] * MINUTE
          : r[from];
    }
  }
  return out;
}

const FIELD_OF = {
  start: FIELD.TimeBlock.StartTime,
  end: FIELD.TimeBlock.EndTime,
  noDivision: FIELD.Division.NoDivision
};
const TIMES = { startTime: "start", endTime: "end" };
const records = (list) => (list || []).map((r) => record(r));

/** The open season's setup in Shoresh's terms as the page has it (Salesforce's records). */
export function screenSetup(setup) {
  if (!setup) {
    return setup;
  }
  const out = {};
  if (setup.programs) {
    out.programs = setup.programs.map((p) => ({
      program: record(p.program),
      timeBlocks: (p.timeBlocks || []).map((b) => record(b, TIMES)),
      fixedActivities: records(p.fixedActivities),
      recurringActivities: records(p.recurringActivities),
      divisions: (p.divisions || []).map((d) => ({
        division: record(d.division, { noDivision: "noDivision" }),
        groups: records(d.groups)
      }))
    }));
  }
  for (const key of ["locationTypes", "locations", "activities", "weeks"]) {
    if (setup[key]) {
      out[key] = records(setup[key]);
    }
  }
  return out;
}

export function answerOf(ask) {
  const t = buildTerms(ask.terms || []);
  const spell = speller(screenSetup(ask.setup ?? null));
  switch (ask.call) {
    case "learnedDescribe":
      return describe(ask.question, ask.answer, t, spell);
    case "learnedRow":
      return learnedRow(ask.row, t, spell);
    case "learnedPatternRows":
      return patternsOf(ask.rows || []).map((p) => patternRow(p, t));
    case "learnedBuiltIn":
      return builtInRows(t);
    case "learnedMatches":
      return matches(ask.row, ask.query);
    case "learnedIsAnswer":
      return isAnswer(ask.row);
    case "learnedHistory":
      return historyLines(ask.events, ask.answers, t, spell);
    default:
      throw new Error(`No learned screen call ${ask.call}`);
  }
}
