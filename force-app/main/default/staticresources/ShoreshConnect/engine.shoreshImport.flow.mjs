/*
 * Import last year's review, step by step (slice 4b; API-1.84): the files read
 * set against the setup, the answers Shoresh fills in on its own from steady patterns (MEMO-5.1),
 * the questions that can wait (INGEST-5.5), and the plan Add saves. The screen (shoreshImport.js)
 * and the AI connector (connect/lastYear.js) both hold the review these work out and change it
 * only through reviewStarted and reviewChanged, so the same files and answers give the same
 * review, the same plan or the same reason there is none, and the same save.
 *
 * input: { files, setup, terms, layouts, imported, inUse, versionUses }.
 */
import {
  LEAVE_OUT,
  buildProposal,
  planFor,
  whyAddWaits,
  questionCards
} from "./engine.shoreshImportEngine.shoreshImportEngine.mjs";
import {
  autoAnswersFor,
  autoAppliedIn,
  staleAuto,
  suggestionsFor,
  withLearning
} from "./engine.shoreshPatterns.shoreshPatterns.mjs";
import { failed } from "./engine.shoreshErrors.shoreshErrors.mjs";

/** Each layout in the camp's words. */
export function layoutWords(t) {
  return {
    allCamp: `All camp: a page per day, ${t.pIn("Group")} across`,
    byGroup: `By ${t.sIn("Group")}: a page per ${t.sIn("Group")}, days across`,
    byActivity: `By ${t.sIn("Activity")}: the ${t.pIn("Group")} doing each ${t.sIn("Activity")} listed in its cell`
  };
}

/** A question that can wait: one with "Leave it out for now" (INGEST-5.5). */
export function leaveable(card) {
  return !card.mustAnswer && card.options.some((o) => o.value === LEAVE_OUT);
}

/**
 * What the main button says (INGEST-5.5): "Add" (the tiles beside it count each kind; one bare
 * number over several kinds says nothing, word walk W1); with questions open, how many wait for
 * later ("Add, 3 questions for later"); while one must be answered first, how many are left.
 */
export function saveLabel(open, mustAnswer, adding) {
  const questions = `${open} ${open === 1 ? "question" : "questions"}`;
  if (mustAnswer > 0) {
    return `${questions} left`;
  }
  const base = adding > 0 ? "Add" : "Use this setup";
  return open > 0 ? `${base}, ${questions} for later` : base;
}

export function proposalWith(input, answers) {
  return buildProposal({
    files: input.files,
    existing: input.setup,
    terms: input.terms,
    answers,
    layouts: input.layouts,
    imported: input.imported,
    inUse: input.inUse,
    versionUses: input.versionUses
  });
}

/**
 * The proposal for these answers. An auto-applied answer whose question went away with another
 * goes too: none stays hidden. Answers { proposal, answers, autoApplied }.
 */
export function recomputed(input, answers, autoApplied) {
  let proposal = proposalWith(input, answers);
  for (let depth = 0; depth < 5; depth++) {
    const stale = staleAuto(
      autoApplied,
      questionCards(proposal, input.terms, answers)
    );
    if (stale.length === 0) {
      break;
    }
    const fewer = { ...answers };
    const rest = { ...autoApplied };
    stale.forEach((id) => {
      delete fewer[id];
      delete rest[id];
    });
    answers = fewer;
    autoApplied = rest;
    proposal = proposalWith(input, answers);
  }
  return { proposal, answers, autoApplied };
}

/**
 * MEMO-5.1: a steady pattern fills in a question on its own. An answer can open another question,
 * so this follows a few deep. state: { proposal, answers, autoApplied }; memory: { savedRows,
 * remembered, autoUndone }. Answers the new state.
 */
export function appliedOnItsOwn(input, state, memory) {
  let next = state;
  for (let depth = 0; depth < 5 && next.proposal; depth++) {
    const cards = questionCards(next.proposal, input.terms, next.answers);
    const auto = autoAnswersFor(
      cards,
      memory.savedRows,
      memory.remembered,
      memory.autoUndone
    );
    const ids = Object.keys(auto);
    if (ids.length === 0) {
      break;
    }
    const answers = { ...next.answers };
    ids.forEach((id) => {
      answers[id] = auto[id].value;
    });
    next = recomputed(input, answers, { ...next.autoApplied, ...auto });
  }
  return next;
}

/**
 * INGEST-5.5: what Add saves while questions are open. Each open question that can be left out
 * is left out, so nothing that depends on it is guessed (a question that opens another is
 * followed, a few deep); { proposal, open: [card] }.
 */
export function settled(input, proposal, answers) {
  const left = { ...answers };
  const open = new Map();
  let now = proposal;
  for (let depth = 0; depth < 5; depth++) {
    const more = questionCards(now, input.terms, left).filter(
      (c) => !c.answer && !open.has(c.id) && leaveable(c)
    );
    if (more.length === 0) {
      break;
    }
    more.forEach((c) => {
      open.set(c.id, c);
      left[c.id] = LEAVE_OUT;
    });
    now = proposalWith(input, left);
  }
  return { proposal: now, open: [...open.values()] };
}

/**
 * INGEST-5.5: the proposal as Add would save it, the open questions that can wait left out, so
 * what the review promises (its notes, the weeks added, last year's schedule kept as a version)
 * is what the save does; the proposal itself when that can't be worked out.
 */
export function keptNow(input, proposal, answers) {
  if (!proposal) {
    return null;
  }
  try {
    return settled(input, proposal, answers).proposal;
  } catch {
    return proposal;
  }
}

/** Whether nothing was found to import (a single-day file waiting for its day is something). */
export function foundNothing(proposal, answers) {
  return (
    !proposal ||
    (proposal.reading.placements.length === 0 &&
      !proposal.reading.timeAsks.some(
        (a) => a.type === "oneDay" && answers[a.id] !== LEAVE_OUT
      ))
  );
}

/**
 * The plan Add would save; null if there is nothing to add yet. A failure working it out is
 * thrown, so the screen can say why Add is off.
 */
export function planOrFail(input, proposal, answers, fileData) {
  if (!proposal || foundNothing(proposal, answers)) {
    return null;
  }
  const { proposal: kept, open } = settled(input, proposal, answers);
  const seasonId =
    input.setup && input.setup.season ? input.setup.season.Id : null;
  return planFor(kept, input.setup, seasonId, {
    answers,
    fileNames: input.files.map((f) => f.name),
    open: open.map((c) => ({ key: c.id, title: c.title })),
    fileData
  });
}

/** The plan Add would save; null if it cannot be made yet. */
export function planNow(input, proposal, answers, fileData) {
  try {
    return planOrFail(input, proposal, answers, fileData);
  } catch {
    return null;
  }
}

/**
 * The plan Add sends to ImportController.saveSetup: the files as read go with open questions, so
 * they can be answered later; what was filled in on its own and the answers to learn from go
 * with it. memory: { autoApplied, savedRows, remembered }. null if it cannot be made.
 */
export function savePlan(input, proposal, answers, memory) {
  const plan = planNow(input, proposal, answers, JSON.stringify(input.files));
  if (!plan) {
    return null;
  }
  if (plan.open.length === 0) {
    delete plan.fileData;
  }
  const cards = questionCards(proposal, input.terms, answers);
  plan.autoApplied = autoAppliedIn(plan.remember, memory.autoApplied);
  plan.remember = withLearning(
    plan.remember,
    cards,
    suggestionsFor(cards, memory.savedRows, memory.remembered),
    memory.autoApplied
  );
  return plan;
}

// ---------- the review: its state and how it changes ----------
//
// The screen and the connector both hold a review and change it only through these, so the same
// files and answers give the same review, the same plan or the same reason there is none, and the
// same save. review: { input, memory: { savedRows, remembered }, proposal, answers, autoApplied
// (what was filled in on its own, by question id), autoUndone (asked again, never filled in again
// in this import), plan (what Add would save; null until it can be made), planError (why it can't
// be made, in the screen's words with a support code; null when nothing failed), kept (the
// proposal as Add saves it, INGEST-5.5) }.

/** The plan and what Add keeps, for the review as it now stands. */
function withPlan(review) {
  let plan = null;
  let planError = null;
  // INGEST-1.12: what the save would refuse holds Add, said in its words (no support code: nothing
  // failed).
  const waits = whyAddWaits(review.proposal);
  if (waits) {
    return {
      ...review,
      plan,
      planError: waits,
      kept: keptNow(review.input, review.proposal, review.answers)
    };
  }
  try {
    plan = planOrFail(review.input, review.proposal, review.answers);
  } catch (e) {
    // Worked out again on every answer: one failure keeps one message and one support code.
    planError = review.planError || failed("This file can't be added yet.", e);
  }
  return {
    ...review,
    plan,
    planError,
    kept: keptNow(review.input, review.proposal, review.answers)
  };
}

/**
 * The review as the files are first read: what the camp answered before, then what steady
 * patterns fill in on their own (MEMO-5.1). memory: { savedRows, remembered }.
 */
export function reviewStarted(input, memory) {
  const first = recomputed(input, { ...memory.remembered }, {});
  const next = appliedOnItsOwn(input, first, {
    savedRows: memory.savedRows,
    remembered: memory.remembered,
    autoUndone: []
  });
  return withPlan({
    input,
    memory,
    ...next,
    autoUndone: [],
    planError: null
  });
}

/**
 * The review after a change, worked out once: change { layouts: { file: layout } (every page of
 * that file), askAgain: [id] (an answer filled in on its own, undone: asked again and never filled
 * in again in this import; nothing is forgotten), answers: { id: value } (the person's own, theirs
 * from then on, not filled in on their own; null or "" takes one back), marks: { id: value } (a
 * place ticked or not, Bring back, Keep or Remove: set, and what was filled in on its own is left
 * as it is) }.
 */
export function reviewChanged(review, change) {
  let input = review.input;
  const files = Object.entries(change.layouts || {});
  if (files.length) {
    const layouts = { ...input.layouts };
    files.forEach(([file, layout]) => {
      review.proposal.reading.pages
        .filter((p) => p.file === file)
        .forEach((p) => {
          layouts[p.key] = layout;
        });
    });
    input = { ...input, layouts };
  }
  const answers = { ...review.answers };
  const autoApplied = { ...review.autoApplied };
  const undone = (change.askAgain || []).filter((id) => autoApplied[id]);
  undone.forEach((id) => {
    delete answers[id];
    delete autoApplied[id];
  });
  Object.entries(change.marks || {}).forEach(([id, value]) => {
    answers[id] = value;
  });
  Object.entries(change.answers || {}).forEach(([id, value]) => {
    delete autoApplied[id];
    if (value === "" || value === null || value === undefined) {
      delete answers[id];
    } else {
      answers[id] = value;
    }
  });
  return withPlan({
    ...review,
    input,
    ...recomputed(input, answers, autoApplied),
    autoUndone: undone.length
      ? [...new Set([...review.autoUndone, ...undone])].sort()
      : review.autoUndone
  });
}

/** The plan Add sends (savePlan); null if it cannot be made. */
export function reviewSavePlan(review) {
  return savePlan(review.input, review.proposal, review.answers, {
    autoApplied: review.autoApplied,
    savedRows: review.memory.savedRows,
    remembered: review.memory.remembered
  });
}
