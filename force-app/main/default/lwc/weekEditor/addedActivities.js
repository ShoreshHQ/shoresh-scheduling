/**
 * The week editor's "Add <name> to activities" and what follows from it, written apart from its
 * page so the page's own file stays well under Salesforce's size limit for one JavaScript file
 * (docs/ci-setup.md): a choice picked in the slot box, the activity added on the host's draft,
 * taken off again after an Undo when unused (LOCK-5.5), and added again for a Redo.
 *
 * Each function takes the page (c/weekEditor) first. Read: editor, schedule, draft,
 * addActivityWith, removeActivityWith, stepSeq, history, t. Set: draft, addedPending,
 * historyVersion. Called: cellByKey, closeEditor, clearRange, change, send, sayOnce,
 * reportError, trying, dispatchEvent; placeEvent, placeElective (./placeAndSetUp); and during
 * (./stayPut), for a wait on the server.
 */
import addToManualBuild from "@salesforce/apex/ManualBuildController.addActivity";
import { outcomeKnown, saveFailed } from "c/errors";
import { placeElective, placeEvent } from "./placeAndSetUp";
import { during } from "./stayPut";

export async function pick(page, option) {
  const cell = page.cellByKey(page.editor.key);
  page.closeEditor(true);
  if (!cell) {
    return;
  }
  if (option.kind === "open") {
    page.clearRange(cell);
    return;
  }
  if (option.kind === "event") {
    placeEvent(page, option.event.id, cell);
    return;
  }
  if (option.kind === "elective") {
    placeElective(page, option.elective.id, cell);
    return;
  }
  if (option.kind === "add") {
    await during(page, (place) => addAndPlace(page, option.name, cell, place));
    return;
  }
  const { activity } = option;
  page.change(cell.slot, cell.key, `A:${activity.id}`, activity.length, null);
}

/** "Add <name>": added on the host's draft, then placed on the cell it was typed into. */
async function addAndPlace(page, name, cell, place) {
  page.trying("add");
  let activity;
  try {
    activity = await addActivity(page, name, place);
  } catch (e) {
    page.reportError(
      place.named(
        saveFailed(`"${name}" not added.`, e, {
          whether: `"${name}" was added`
        })
      ),
      "add"
    );
    return;
  }
  if (place.left()) {
    place.notDone(
      `"${activity.name}" is on ${page.t.pFirst("Activity")} but wasn't placed`
    );
    return;
  }
  // Only one this add made (not the season's own, found by its name) is ever taken off: its
  // step carries it, so its Undo takes the activity off again (LOCK-5.5).
  const added = activity.created
    ? { id: activity.id, name: activity.name }
    : null;
  const stepBefore = page.stepSeq;
  page.change(cell.slot, cell.key, `A:${activity.id}`, activity.length, added);
  if (added && page.stepSeq === stepBefore) {
    // Never placed (the cell refused it): it isn't left behind.
    await takeOffAdded(page, activity, place);
  }
}

/**
 * "Add <name> to activities" on the host's draft: the activity, its record joined to the
 * draft's so the checks know it before the week is read again, and the other screens told
 * (LOCK-6.3).
 */
async function addActivity(page, name, place) {
  const scheduleId = place.id;
  const activity = page.addActivityWith
    ? await page.addActivityWith({ scheduleId, name })
    : await addToManualBuild({ scheduleId, name });
  const records = (!place.left() && page.draft.activityRecords) || [];
  if (
    !place.left() &&
    !page.draft.activities.some((a) => a.id === activity.id)
  ) {
    page.draft = {
      ...page.draft,
      activities: [...page.draft.activities, activity],
      activityRecords:
        activity.record && !records.some((r) => r.Id === activity.id)
          ? [...records, activity.record]
          : records
    };
  }
  page.dispatchEvent(new CustomEvent("activitieschanged"));
  return activity;
}

/**
 * LOCK-5.5: the activity a step added, taken off the season while nothing else uses it (the
 * host's removeActivityWith; none, nothing is taken off). Resolves to whether it was.
 */
async function takeOffAdded(page, added, place) {
  if (!page.removeActivityWith) {
    return false;
  }
  let removed = false;
  try {
    removed = await page.removeActivityWith({
      scheduleId: place.id,
      activityId: added.id
    });
  } catch (e) {
    // Left on Activities, where it can still be deleted: the cell's Undo was made, and this is
    // said, never left silent; with no answer it may have gone (CORE-6.25).
    const words = outcomeKnown(e)
      ? `"${added.name}" is still on ${page.t.pFirst("Activity")}.`
      : saveFailed("", e, {
          whether: `"${added.name}" was taken off ${page.t.pFirst("Activity")}`,
          look: `Look at ${page.t.pFirst("Activity")} to see whether it is still there.`
        });
    if (page.leaving) {
      page.reportError(words);
    } else {
      page.sayOnce(place.named(words));
    }
    return false;
  }
  if (removed) {
    if (!place.left()) {
      page.draft = {
        ...page.draft,
        activities: page.draft.activities.filter((a) => a.id !== added.id),
        activityRecords: (page.draft.activityRecords || []).filter(
          (r) => r.Id !== added.id
        )
      };
    }
    page.dispatchEvent(new CustomEvent("activitieschanged"));
  }
  return removed;
}

/** After an Undo of a step that added an activity is saved: it goes too, when unused, and is said. */
export async function undoAdded(page, entry) {
  const { added, stepId } = entry;
  if (!added || added.removed) {
    return;
  }
  // Undo and Redo wait until it is known whether the activity went (addedBusy).
  await during(page, async (place) => {
    page.addedPending = true;
    try {
      if (await takeOffAdded(page, added, place)) {
        page.history.setAdded(stepId, { ...added, removed: true });
        page.sayOnce(
          place.named(`"${added.name}" taken off ${page.t.pFirst("Activity")}.`)
        );
      }
    } finally {
      page.addedPending = false;
    }
  });
}

/**
 * Redo of a step whose activity its Undo took off: the activity is added again by its name
 * first, and every step naming it (Undo and Redo alike) names the new one.
 */
export function redoAdded(page, step, added) {
  return during(page, (place) => addAgain(page, step, added, place));
}

async function addAgain(page, step, added, place) {
  let activity;
  page.addedPending = true;
  try {
    activity = await addActivity(page, added.name, place);
  } catch (e) {
    page.history.forget(step.id);
    page.historyVersion += 1;
    page.reportError(
      place.named(
        saveFailed(`Can't redo ${step.label}.`, e, {
          whether: `"${added.name}" was added again`
        })
      )
    );
    return;
  } finally {
    page.addedPending = false;
  }
  if (place.left()) {
    place.notDone(`"${added.name}" was added again but not placed`);
    return;
  }
  // Found by its name (made meanwhile): never this step's to take off again.
  page.history.setAdded(
    step.id,
    activity.created ? { id: activity.id, name: activity.name } : null
  );
  page.history.renameActivity(added.id, activity.id);
  const again = page.history.find(step.id);
  if (!again) {
    // Undo and Redo started over (a version restored, say) while it was being added.
    return;
  }
  page.send(
    again.runs,
    `Redone: ${step.label}`,
    null,
    step.id,
    null,
    "redo",
    step.label
  );
}
