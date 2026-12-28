/**
 * The week editor's special events and elective sets put on cells, "Set it up" and "Take off
 * <day>", written apart from its page so the page's own file stays well under Salesforce's size
 * limit for one JavaScript file (docs/ci-setup.md).
 *
 * Each function takes the page (c/weekEditor) first. Read: events, electives, editCtx,
 * editGrid, chosen, template, replacedShown, takeOffWith, takingOff, dayIndex, shownDayName,
 * setUpOffer, setUpWith, settingUp, focusKey. Set: takingOff, focusPillAfterRender, settingUp,
 * focusAfterSetUp. Called: refuse, announce, commit, sayOnce, reportError, trying; and during
 * (./stayPut), for a wait on the server.
 */
import { saveFailed } from "c/errors";
import { mergedWith } from "./specials";
import { placeOver } from "./commands";
import { during } from "./stayPut";
import { sayReplaced } from "./toolFlows";

/**
 * "Take off <day>" (ADR 0014 slice 6; desktop "Remove from this day"): the host takes the
 * special day off and reads the week again, so the day's own cells, kept all along, are back.
 * What it says is said here; the cursor goes to that day's pill, which stays chosen.
 */
export async function handleTakeOffSpecial(page) {
  const shown = page.replacedShown;
  if (!shown || !page.takeOffWith || page.takingOff) {
    return;
  }
  const index = page.dayIndex;
  const day = page.shownDayName;
  await during(page, async (place) => {
    page.takingOff = true;
    page.trying("take-off");
    try {
      const said = await page.takeOffWith({
        specialDayId: shown.specialDayId,
        day: shown.day
      });
      page.sayOnce(place.named(said || `${shown.name} is off ${day}.`));
      if (!place.left()) {
        page.focusPillAfterRender = { index };
      }
    } catch (e) {
      place.wrong(
        saveFailed(`${shown.name} wasn't taken off ${day}.`, e),
        "take-off"
      );
    } finally {
      page.takingOff = false;
    }
  });
}

/**
 * Puts an elective set over a cell, or the cells it covers (rangeFor), as one Undo step. Each
 * time block is its own elective time (desktop: a placed elective never spans; plan §2: one per
 * day, time block and division), so each block holds the set on its own, and bunks side by
 * side are one cell per block (decision 53.2). Refused as an event is: a fixed or recurring
 * activity, a bunk not at camp or a locked cell.
 */
export function placeElective(page, setId, cell) {
  const found = page.electives.find((e) => e.id === setId);
  if (!found || !cell || !cell.slot) {
    return;
  }
  const result = placeOver(
    page.editCtx,
    rangeFor(page, cell),
    `E:${setId}`,
    found.name,
    true
  );
  commitPlaced(page, result, cell);
}

/**
 * The cells an event put down on a cell (or typed into it) covers: the cells chosen together
 * when the cell is one of them, else the cells drawn as one with it (an event side by side),
 * else the cell itself.
 */
function rangeFor(page, cell) {
  const grid = page.editGrid;
  const cells = ((grid && grid.cells) || []).filter((c) => c.slot);
  if (page.chosen && page.chosen.keys.has(cell.key)) {
    return cells.filter((c) => page.chosen.keys.has(c.key));
  }
  return mergedWith(cells, cell);
}

/** Puts a special event over a cell, or the cells it covers (rangeFor), as one Undo step. */
export function placeEvent(page, eventId, cell) {
  const found = page.events.find((e) => e.id === eventId);
  if (!found || !cell || !cell.slot) {
    return;
  }
  const result = placeOver(
    page.editCtx,
    rangeFor(page, cell),
    `S:${eventId}`,
    found.name
  );
  commitPlaced(page, result, cell);
}

/**
 * An event's or elective set's runs (placeOverStep) made as one Undo step, the hand edits it
 * replaced named, or why not, said. The cell keeps focus, or the cell it is now drawn as one with.
 */
function commitPlaced(page, result, cell) {
  if (result.refused) {
    page.refuse(result.refused);
    return;
  }
  if (!result.runs.length) {
    page.announce("Put back.");
    return;
  }
  if (page.commit(result.runs, result.label, cell.key)) {
    sayReplaced(page, result.label, result.said);
    // The cell keeps focus, or the cell it is now drawn as one with (its own may be gone).
    const grid = page.template.querySelector('[data-id="edit-grid"]');
    if (grid) {
      grid.focusCell(cell.key, { still: true });
    }
  }
}

export async function handleSetUp(page) {
  const offer = page.setUpOffer;
  if (!offer || page.settingUp) {
    return;
  }
  const key = page.focusKey;
  await during(page, async (place) => {
    page.settingUp = true;
    page.trying("set-up");
    try {
      const said = await page.setUpWith({
        kind: offer.kind,
        name: offer.name
      });
      page.sayOnce(place.named(said || `${offer.name} is set up.`));
      // The button goes with the offer: keyboard focus goes back where the director was.
      if (!place.left()) {
        page.focusAfterSetUp = { key };
      }
    } catch (e) {
      place.wrong(saveFailed(`${offer.name} wasn't set up.`, e), "set-up");
    } finally {
      page.settingUp = false;
    }
  });
}
