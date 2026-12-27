import { choicesOf, rankAt, readChoices } from "./choiceTimes";
import { linkedOf } from "./linked";

/**
 * What the campers chose in a run (reading.js readRun), read once, and what the seat engine is asked of
 * it. In a file of its own, as the seating is (place.js), so that a page with the engine somewhere else
 * can put its own here. Ids and reasons; chosenWords.js says them.
 *
 * - known: false when the engine gave no answer, so nothing below is known.
 * - of(camperId): { outcome (CHOICES_READ), choices: [{ choice, timeKey, away }] }: each choice as it
 *   was saved, the time it is for (null: the whole week) and why its day and period didn't match (AWAY).
 * - rankAt(camperId, timeKey, activityId): how a camper ranked an activity at a time they take,
 *   { rank, kind }, or null (not chosen).
 * - uncovered: [{ camperId, linkedChoiceId }], who asked for a linked choice not for them.
 * - linked: the linked choices that can be used, Id -> { choice, offering, timeKeys }.
 * - gaps: [{ id, divisionId, weekday, blockId, why }], the periods they can't give.
 * - asked: what the engine's input holds of all this.
 */
export function chosenOf(run) {
  const linked = linkedOf(run);
  let all = null;
  // Worked out when first asked for: a camper's panel needs one camper's.
  const everyone = () => {
    if (!all) all = choicesOf(run, linked);
    return all;
  };
  return {
    known: true,
    of(camperId) {
      if (all) return all.read.get(camperId);
      return readChoices(run, run.camperById.get(camperId));
    },
    rankAt: (camperId, timeKey, activityId) =>
      rankAt(everyone().choices, camperId, timeKey, activityId),
    get uncovered() {
      return everyone().uncovered;
    },
    linked: linked.usable,
    gaps: linked.gaps,
    get asked() {
      return {
        choices: everyone().choices,
        linkedChoices: linked.linkedChoices,
        linkedChoiceTimes: linked.linkedChoiceTimes
      };
    }
  };
}
