/*
 * Import a list's and the camp worksheet's review, start to save (slice 4c; API-1.80, API-1.81):
 * the file set against the setup, its questions (and a pattern's suggestion for each), what is
 * still waiting before Save, the Save button's words, the plan Save sends and what was saved, in
 * the camp's words. The screen (listImport.js) and the AI connector (connect/imports.js) both work
 * the review out only here, so the same file and answers give the same review, the same plan and
 * the same words after the save. Model: c/importScreen flow.js.
 *
 * input: { workbook, screenKey, file, sheet, setup, terms, savedRows, remembered }: savedRows is
 * the camp's remembered answers as read before this import (the patterns' source), remembered
 * those answers by key.
 */
import {
  listPlan,
  listProposal,
  questionCards,
  saveCounts,
  saveListLabel,
  savedLines,
  waitingFor,
  workbookCards,
  workbookPlan,
  workbookProposal,
  workbookWaiting
} from "./engine.lists.lists.mjs";
import { suggestionsFor, withLearning } from "./engine.patterns.patterns.mjs";
import { screenLabels } from "./engine.screens.screens.mjs";

/**
 * The review for these answers: { input, answers, proposal, proposals (the lists: a workbook's
 * sheets each one, its extra sheets rows only), cards, suggestions, waiting }.
 */
export function listReview(input, answers) {
  const { workbook, setup, terms } = input;
  const proposal = workbook
    ? workbookProposal({
        file: input.file,
        setup,
        terms,
        labels: (setup && setup.labels) || [],
        answers
      })
    : listProposal({
        screenKey: input.screenKey,
        file: input.file,
        sheet: input.sheet,
        setup,
        terms,
        answers
      });
  const proposals = workbook
    ? proposal.sections.map((s) => {
        return s.extra ? { rows: s.rows, term: s.term } : s.proposal;
      })
    : [proposal];
  const cards = workbook
    ? workbookCards(proposal, answers)
    : questionCards(proposal, terms, answers);
  // MEMO-6.5: a pattern's suggestion, from the answers as read before this import. A workbook's
  // sheets are not marked (its save does not say which answers were suggested).
  const suggestions = workbook
    ? {}
    : suggestionsFor(cards, input.savedRows || [], input.remembered || {});
  const waiting = workbook
    ? workbookWaiting(proposal, answers)
    : waitingFor(proposal, terms, answers);
  return { input, answers, proposal, proposals, cards, suggestions, waiting };
}

/** The exit says what it does, each count with its kind: "Add 2 Edot and 1 Track, change 2 Bunks". */
export function listSaveLabel(review) {
  if (!review || review.waiting.length || !review.proposals.length) {
    return "Save";
  }
  // Everything saving adds, the ticked extras with it. Weeks an added item runs are counted
  // with the item.
  const { added, changed } = saveCounts(review.proposals);
  return saveListLabel(added, changed, review.input.terms);
}

/** The plan Save sends: a list's with what this import teaches (MEMO-6.5), or the workbook's. */
export function listSavePlan(review, seasonId) {
  const { input, proposal, answers } = review;
  if (input.workbook) {
    return workbookPlan(proposal, answers, seasonId);
  }
  const plan = listPlan(
    proposal,
    answers,
    seasonId,
    `${input.file.name} (${screenLabels(input.terms)[input.screenKey]})`
  );
  plan.remember = withLearning(plan.remember, review.cards, review.suggestions);
  return plan;
}

/** What was saved, in the camp's words (c/lists savedLines), for this review and the save's answer. */
export function listSaved(review, result) {
  return savedLines({
    result,
    proposals: review.proposals,
    workbook: !!review.input.workbook,
    t: review.input.terms
  });
}
