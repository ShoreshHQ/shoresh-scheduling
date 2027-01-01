/**
 * undo_last_change (API-1.14; Apex AgentUndo): the last change the connector holds for a week, taken back as
 * the screen's Undo takes it back, its runs reversed through the same save. A cell or week changed since
 * is never put back over.
 */
import type { Change } from "./answer.ts";
import { saveEdit } from "./cells.ts";
import { textIn } from "./opened.ts";
import { changedSince, Refused } from "./refused.ts";
import { heldFor, leftForUndo, madeSaid } from "./undo-held.ts";
import {
  refuseUnlessAsSeen,
  ticketIn,
  WEEK_FIELDS,
  weekAsked
} from "./week.ts";

const isEdit = (held: ReturnType<typeof heldFor>): boolean =>
  held?.["kind"] === "edit";

export const undoLastChange: Change = {
  fields: [...WEEK_FIELDS, "held"],
  asks: async (on, body) => {
    const { draft, week, program, screen } = await weekAsked(on, body);
    const held = heldFor(body, draft);
    return held !== null && isEdit(held)
      ? {
          question: `This undoes "${textIn(held, "label")}" in ${week.name} (${program.name}, ${screen}), as the screen's Undo does: the cells it changed go back to what they held before it.${madeSaid(held)}`,
          state: textIn(held, "seen")
        }
      : null;
  },
  run: async (on, body) => {
    const asked = await weekAsked(on, body);
    const { draft, week, screen, isManual } = asked;
    const held = heldFor(body, draft);
    if (held === null) {
      throw new Refused(
        `Nothing to undo: no change to ${week.name} (${screen}) made through your AI is held. Undo here lasts until the AI app is closed, as the screen's lasts only while its page is open. Versions has the versions kept; restore_version brings one back.`
      );
    }
    const label = textIn(held, "label");
    if (!isEdit(held)) {
      throw new Refused(
        `The screen has no Undo for "${label}", so nothing was undone. It kept no version of ${week.name} before it; Versions has the versions there are, and restore_version brings one back.`
      );
    }
    const seen = isManual ? "" : ticketIn(held, "seen");
    if (!isManual) {
      await refuseUnlessAsSeen(on, asked, seen);
    }
    const saved = await saveEdit(on, asked, seen, { runs: held["runs"] });
    if (saved === null) {
      throw changedSince();
    }
    return {
      message: `Undone: ${label}.`,
      undo: leftForUndo("undone", { schedule: draft, label, seen: saved.seen })
    };
  }
};
