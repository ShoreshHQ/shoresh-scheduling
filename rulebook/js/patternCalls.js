/**
 * The rulebook's pattern calls, as today's c/patterns answers each (cases/patterns/cases.json;
 * made by harvest/makePatterns.js, checked by __tests__/patterns.test.js). ask: a case's ask.
 */
import {
  templatesOf,
  patternsOf,
  suggestionsFor,
  builtInSuggestion,
  autoAnswersFor,
  withLearning,
  whose,
  fromAnswers,
  staleAuto,
  autoAppliedIn
} from "c/patterns";

export function answerOf(ask) {
  switch (ask.call) {
    case "patternTemplates":
      return templatesOf(ask.question, ask.answer);
    case "patterns":
      return patternsOf(ask.rows);
    case "patternSuggestions":
      return suggestionsFor(ask.cards, ask.rows, ask.remembered ?? undefined);
    case "builtInSuggestion":
      return builtInSuggestion(ask.card);
    case "autoAnswers":
      return autoAnswersFor(
        ask.cards,
        ask.rows,
        ask.remembered ?? undefined,
        ask.undone ?? undefined
      );
    case "withLearning":
      return withLearning(
        ask.remember,
        ask.cards,
        ask.suggestions,
        ask.auto ?? undefined
      );
    case "whose":
      return whose(ask.row);
    case "fromAnswers":
      return fromAnswers(ask.supporters);
    case "staleAuto":
      return staleAuto(ask.auto ?? undefined, ask.cards ?? undefined);
    case "autoAppliedIn":
      return autoAppliedIn(ask.remember ?? undefined, ask.auto ?? undefined);
    default:
      throw new Error(`No pattern call ${ask.call}`);
  }
}
