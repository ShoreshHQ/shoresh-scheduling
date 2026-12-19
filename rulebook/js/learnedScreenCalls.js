/**
 * The rulebook's "What Shoresh has learned" calls, as today's c/learned answers each
 * (cases/learnedScreen/cases.json; made by harvest/makeLearnedScreen.js, checked by
 * __tests__/learnedScreen.test.js). ask: a case's ask. `terms` is the camp's words as the server
 * lists them (c/terms buildTerms), `setup` the open season's setup as the page has it
 * (view.js speller), or null.
 */
import { buildTerms } from "c/terms";
import { patternsOf } from "c/patterns";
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

export function answerOf(ask) {
  const t = buildTerms(ask.terms || []);
  const spell = speller(ask.setup ?? null);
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
