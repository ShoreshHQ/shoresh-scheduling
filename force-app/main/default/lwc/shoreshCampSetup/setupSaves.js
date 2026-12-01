/**
 * Camp Setup's setup-table saves, deletes and merges, written apart from the page so its own file
 * stays well under Salesforce's size limit for one JavaScript file (docs/ci-setup.md): a table
 * row or a form field saved in turn, an activity's details, the linked choices editor, the weeks
 * following a program's days (and their Undo), turning something off for a week it is placed in,
 * a row's delete, and "Same location?" with its merge.
 *
 * Each function takes the page (c/shoreshCampSetup) first. Read: screen, mode, setup, seasonId,
 * campId, terms, template, weeksFollowed, deleting, merging, sameLocation, rowSaves.
 * Set: error, rowSaves, seasons, seededNote, weeksFollowed, activityDetailsFor, busy,
 * changedOnServer, deleting, merging, sameLocation, sameLocationError. Called: loadSeason(),
 * run(work, what), askFirst(question), notSaved(records), showError(e, what),
 * showSaveError(e, notDone, whether), showDoneButUnshown(e), toast(text).
 */
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import followProgramDays from "@salesforce/apex/SeasonSetupController.followProgramDays";
import putWeeksBack from "@salesforce/apex/SeasonSetupController.putWeeksBack";
import deleteRecord from "@salesforce/apex/SeasonSetupController.deleteRecord";
import deletePreview from "@salesforce/apex/SeasonSetupController.deletePreview";
import saveRow from "@salesforce/apex/SetupTablesController.saveRow";
import mergeLocations from "@salesforce/apex/SetupTablesController.mergeLocations";
import placedInWeeks from "@salesforce/apex/RunsInController.placedInWeeks";
import saveActivityDetails from "@salesforce/apex/ActivitiesController.saveActivityDetails";
import saveWhenItRuns from "@salesforce/apex/ActivitiesController.saveWhenItRuns";
import saveWhoLeadsIt from "@salesforce/apex/ActivitiesController.saveWhoLeadsIt";
import saveLinkedChoice from "@salesforce/apex/LinkedChoicesController.saveLinkedChoice";
import { WEEKDAYS } from "c/shoreshImportEngine";
import { turnOffQuestion } from "c/shoreshSetupRules";
import { saveFailed, saveRefusedBecause } from "c/shoreshErrors";
import { seededLines } from "c/shoreshSpecialDetails";
import { FIELD, OBJECT } from "c/shoreshSchema";

const LOCATION = FIELD.Location;
const ACTIVITY = FIELD.Activity;

/** The element with focus, looking inside components (their shadow roots). */
/** A save refused because someone else changed it since it was shown (CORE-6.26). */
function changedSince(error) {
  const body = error && error.body;
  return /^Changed by someone else since you opened/.test(
    (body && body.message) || ""
  );
}

/** A refusal in Shoresh's own words, said as any other (c/shoreshErrors reads its body). */
function refusalOf(message) {
  return Object.assign(new Error(message), { body: { message } });
}

export function focusedElement() {
  let element = document.activeElement;
  while (element && element.shadowRoot && element.shadowRoot.activeElement) {
    element = element.shadowRoot.activeElement;
  }
  return element;
}

/** An activity row's Details: its details open below the table (desktop's row Edit). */
export async function openActivityDetails(page, event) {
  const { recordId } = event.detail;
  const details = page.template.querySelector("c-shoresh-activity-details");
  if (details && (await details.open(recordId))) {
    page.activityDetailsFor = recordId;
  }
}

/** Closed: the cursor goes back to that row's Details button. */
export function closeActivityDetails(page, event) {
  const { activityId } = event.detail;
  page.activityDetailsFor = null;
  // The section the row is in now: its priority may have moved it while the panel was open.
  const table = [
    ...page.template.querySelectorAll(
      'c-shoresh-editable-table[data-id="activities"]'
    )
  ].find((section) => section.showsRow(activityId));
  if (table) {
    table.focusDetailsOf(activityId);
  }
}

/**
 * A field of an activity's details, saved as the director leaves it: a rule or who can do it
 * (ActivityDetails), When it runs (ActivityOffTimes), Who leads it (ActivityLeaders), or one of
 * the activity's own fields as a
 * table row. Either is compared and
 * set (ADR 0011 choice 5): seen() is read when its turn comes, and the panel hears what someone
 * else changed.
 */
export function saveActivityField(page, event) {
  const {
    rules,
    whoCanDoIt,
    activityId,
    offTimes,
    leaders,
    record,
    seen,
    onSaved,
    onFailure,
    shown
  } = event.detail;
  // The details closed with this save still to go (the activity deleted, the season changed):
  // what was seen is gone with them, so the page says the activity is no longer there.
  const gone = () =>
    refusalOf(`That ${page.terms.sIn("Activity")} is no longer there.`);
  let save;
  if (record) {
    save = () => {
      const was = seen();
      if (!was) {
        throw gone();
      }
      return saveRow({ record, seen: was, extras: null });
    };
  } else if (offTimes) {
    save = () => saveWhenItRuns({ activityId, offTimes, seen: seen() });
  } else if (leaders) {
    save = () => saveWhoLeadsIt({ activityId, leaders, seen: seen() });
  } else {
    save = () => {
      const ticket = seen();
      if (!ticket || !ticket.seen) {
        throw gone();
      }
      return saveActivityDetails({
        rules,
        whoCanDoIt: whoCanDoIt || null,
        ticket
      });
    };
  }
  return saveForm(page, {
    save,
    what: `${page.terms.s("Activity")} details not saved.`,
    changed: `the ${page.terms.sIn("Activity")}'s details`,
    onSaved,
    onFailure,
    sameRecord: shown
  });
}

/**
 * One gesture of the linked choices editor beside the Electives list (slice E8, repo ADR 0018
 * choice 40): saved in turn with the rows, then the season is read again.
 */
export function saveLinkedChoiceEdit(page, event) {
  const { edit, onSaved, onFailure } = event.detail;
  return saveForm(page, {
    save: async () => {
      try {
        return await saveLinkedChoice({ edit: JSON.stringify(edit) });
      } catch (e) {
        if (changedSince(e)) {
          // Read again, so the editor shows it as it is now (CORE-6.26).
          await page.loadSeason().catch(() => null);
        }
        throw e;
      }
    },
    what: `${page.terms.s("LinkedChoice")} not saved.`,
    changed: `the ${page.terms.sIn("LinkedChoice")}`,
    onSaved,
    onFailure
  });
}

/**
 * One field of a setup form (season, program, activity details), saved as the director leaves
 * it. It waits its turn with the table rows, so saves never pass each other, and like a row it
 * doesn't make the page busy. The form hears it saved (and shows "Saved") before the season is
 * read again; a refusal goes back to the form, to show next to the field in camp words, and is
 * said at the top as well when that field is no longer on screen (shown(): whether it is), or
 * the form now shows another record (sameRecord(): whether it still shows the one sent).
 * Done but not read back is said at the top, as the tables do.
 */
export function saveForm(
  page,
  { save, what, changed, onSaved, onFailure, reloadSeasons, shown, sameRecord }
) {
  // Where the field is: by default the screen it was left on (the click that left it may
  // open another). A refusal the director can't see there is also said at the top.
  const screen = page.screen;
  const onScreen =
    shown || (() => page.mode === "screens" && page.screen === screen);
  const stillShown = () => onScreen() && (!sameRecord || sameRecord());
  // changed: what the change was to, mid-sentence ("the season"), for "Shoresh can't tell
  // whether your change to the season was saved" (CORE-6.25).
  const whether = changed
    ? `your change to ${changed} was saved`
    : "your change was saved";
  page.rowSaves = page.rowSaves
    .then(async () => {
      let saved = false;
      page.error = null;
      try {
        // Each save says what was seen (CORE-6.26): none writes a saved record blind.
        const result = await save();
        saved = true;
        if (onSaved) {
          onSaved(result);
        }
        await page.loadSeason();
        if (reloadSeasons) {
          page.seasons = await getSeasons({ campId: page.campId });
        }
      } catch (e) {
        if (saved) {
          page.showDoneButUnshown(e);
        } else if (onFailure) {
          // CORE-6.25: "not saved" only when that is known; with no answer, can't tell.
          onFailure(saveRefusedBecause(what, e, { whether }));
          if (!stillShown()) {
            // The row is gone, so the floating message names what failed.
            page.error = saveFailed(what, e, { whether });
          }
        } else {
          page.showSaveError(e, what, whether);
        }
      }
    })
    .catch((e) => page.showError(e));
  return page.rowSaves;
}

/**
 * A fix offered on a needs-a-look item (Keep, Stretch, Shorter): saved as its row is, waiting its
 * turn with the rows (so it never races a row save of the same item), with what the item showed
 * (chosen.seen; CORE-6.26, CORE-6.31). Changed by someone else since, nothing is saved, the
 * season is read again so the item shows as it is now, and the page says so.
 */
export function saveProblemFix(page, problem, chosen) {
  const { record, seen } = chosen;
  return saveForm(page, {
    save: async () => {
      const result = await saveRow({ record, seen, extras: null });
      if (result && result.changed && result.changed.length) {
        await page.loadSeason().catch(() => null);
        throw refusalOf(
          `Changed by someone else since you opened it: "${problem.name}" shows as it is now.`
        );
      }
      return result;
    },
    what: page.notSaved([record]),
    changed: `"${problem.name}"`,
    onSaved: () => page.toast("Saved.")
  });
}

/**
 * One table row. Rows from every table on the page wait their turn, so two tables never save
 * at once. The table hears what happened (saved, or what someone else changed), then the
 * season is read again, and only then may the next row go. A row save doesn't make the page
 * busy: buttons stay as they are, so a click that moved focus out of a row still lands.
 */
export function saveTableRow(page, detail) {
  // A step that fails in a way no one expected is shown, and the rows after it still go.
  page.rowSaves = page.rowSaves
    .then(() => saveOneRow(page, detail))
    .catch((e) => page.showError(e));
  return page.rowSaves;
}

/**
 * A program's days saved (Saturday added): the weeks follow them, as the director means, and
 * Programs says so with Undo (repo ADR 0028; WEEK-2.7). Nothing to say when no week moved.
 */
async function weeksFollowDays(page, record) {
  const days = WEEKDAYS.map((day) => FIELD.Program[day]);
  const isProgram =
    record && record.sobjectType === OBJECT.Program && !!record.Id;
  if (!isProgram || !days.some((field) => field in record)) {
    return;
  }
  // The program is saved by now: trouble here is said on its own, and the season still reads.
  try {
    const followed = await followProgramDays({ seasonId: page.seasonId });
    page.weeksFollowed =
      followed && followed.said
        ? { said: followed.said, moved: followed.moved || [] }
        : null;
  } catch (e) {
    page.weeksFollowed = null;
    page.showSaveError(
      e,
      `The ${page.terms.pIn("Week")} didn't follow the new days.`,
      `the ${page.terms.pIn("Week")} followed the new days`
    );
  }
}

/** Undo: the weeks back on the dates they had. */
export async function weeksBack(page) {
  const moved = page.weeksFollowed ? page.weeksFollowed.moved : [];
  page.weeksFollowed = null;
  await page.run(
    async (saved) => {
      await putWeeksBack({ moved: JSON.stringify(moved) });
      saved();
      await page.loadSeason();
    },
    `The ${page.terms.pIn("Week")} weren't put back.`,
    `the ${page.terms.pIn("Week")} were put back`
  );
}

async function saveOneRow(page, detail) {
  const { record, seen, extras, seenWho, onSaved, onFailure, onDone } = detail;
  // A place's row with the cursor in it may leave its section once saved (its type changed).
  const held = focusedLocation(page);
  let answered = false;
  page.error = null;
  // The rail's quiet Saved: gone while a row is on its way, back once it is saved.
  const screen = page.screen;
  railSaved(page, screen, false);
  try {
    const result = await saveRow({
      record,
      seen,
      extras: { ...extras, seenWho }
    });
    answered = true;
    onSaved(result);
    if (result && result.seeded) {
      page.seededNote = seededLines(
        result.seeded,
        record.Name,
        page.terms
      ).join(" ");
    }
    // Someone else changed the row: the table asks, and nothing is saved yet.
    const asked =
      !!result &&
      ((result.changed && result.changed.length > 0) || !!result.theirWho);
    if (!asked) {
      railSaved(page, screen, true);
      await weeksFollowDays(page, record);
    }
    await page.loadSeason();
  } catch (e) {
    // What didn't happen, then why (or, with no answer, that Shoresh can't tell: CORE-6.25); a
    // row saved whose screen didn't refresh says so.
    if (answered) {
      page.showDoneButUnshown(e);
    } else {
      page.showSaveError(
        e,
        page.notSaved([record]),
        page.changeSaved([record])
      );
    }
  }
  try {
    if (!answered) {
      onFailure();
    }
  } finally {
    // Always: the table may only send its next row once this one is done.
    onDone();
    if (held) {
      // Once the table has redrawn without the row.
      Promise.resolve().then(() => followMovedLocation(page, held));
    }
  }
}

/**
 * The quiet "✓ Saved" on a setup screen's rail (decision 26 (4), ADR 0015 choice 11): shown
 * once a row of that screen is saved, gone while the next is on its way. The table says each
 * save to screen readers ("Cedar saved"), so the mark itself is silent.
 */
function railSaved(page, screen, saved) {
  const mark = page.template.querySelector(
    `[data-screen="${screen}"] [data-id="rail-saved"]`
  );
  if (mark) {
    if (saved) {
      mark.saved();
    } else {
      mark.clear();
    }
  }
}

/**
 * Turning a bunk, activity, or location off for a week it is already placed in asks first
 * (Shoresh desktop ExclusionConfirmDialog.jsx, its words in the camp's). With nothing placed it
 * just switches off. True to go ahead.
 */
export async function turnOffAnyway(
  page,
  weeksOff,
  failedWhat = page.notSaved()
) {
  const asks = (weeksOff || [])
    .filter((off) => off.target)
    .map(({ target, week }) => ({ target, week }));
  if (!asks.length) {
    return true;
  }
  let placed = [];
  page.busy = true;
  try {
    placed = await placedInWeeks({ weeksOff: asks });
  } catch (e) {
    page.showError(e, failedWhat);
    return false;
  } finally {
    page.busy = false;
  }
  if (!placed.length) {
    return true;
  }
  return page.askFirst(turnOffQuestion(placed, page.setup, page.terms));
}

export async function deleteAsked(page, event) {
  // A second click while the question is open (or the delete is under way) does nothing.
  if (page.deleting) {
    return;
  }
  page.deleting = true;
  try {
    await askAndDelete(page, event.detail);
  } finally {
    page.deleting = false;
  }
}

async function askAndDelete(page, { recordId, name, onDeleted }) {
  const notDeleted = `"${name}" not deleted.`;
  // The server's question (SetupDelete), as the AI asks it: what goes with the record, or why
  // it can't be deleted yet.
  let preview;
  try {
    preview = await deletePreview({ recordId });
  } catch (e) {
    page.showError(e, notDeleted);
    return;
  }
  if (preview.refusal) {
    page.showError({ body: { message: preview.refusal } }, notDeleted);
    return;
  }
  // Asked without making the page busy: the row's delete button keeps the focus, so Cancel
  // gives it back there. The question names the action ("Delete Bunk 2 (Juniors)") and says
  // what really happens (word walk W4).
  const ok = await page.askFirst({
    heading: preview.label,
    lines: preview.lines || [preview.message],
    confirmLabel: preview.confirmLabel || `Delete ${name}`,
    tone: "danger"
  });
  if (!ok) {
    return;
  }
  await page.run(
    async (saved) => {
      await deleteRecord({ recordId });
      saved();
      page.toast(`Deleted "${name}".`);
      await page.loadSeason();
      // The table says so in its live region and moves the cursor off the gone row.
      if (onDeleted) {
        onDeleted();
      }
    },
    notDeleted,
    `"${name}" was deleted`
  );
}

/** "Same location?" for a place and the places whose names match it (ADR 0012). */
export function showSameLocation(page, event) {
  page.error = null;
  page.sameLocationError = null;
  page.sameLocation = placesFor(page, event.detail.recordIds);
}

/** The places still set up, each with what fits and how many activities happen there. */
function placesFor(page, recordIds) {
  const locations = (page.setup && page.setup.locations) || [];
  const activities = (page.setup && page.setup.activities) || [];
  const types = (page.setup && page.setup.locationTypes) || [];
  return recordIds
    .map((id) => locations.find((l) => l.Id === id))
    .filter((location) => location)
    .map((location) => ({
      id: location.Id,
      name: location.Name,
      // Its kind, so two places of one name read apart (word walk W6).
      kind: (
        types.find((type) => type.Id === location[LOCATION.LocationType]) || {}
      ).Name,
      typeId: location[LOCATION.LocationType] || null,
      fits: location[LOCATION.GroupsThatFit],
      activities: activities.filter((a) => a[ACTIVITY.Location] === location.Id)
        .length
    }));
}

export function closeSameLocation(page) {
  const from = page.sameLocation[0].id;
  page.sameLocation = null;
  page.sameLocationError = null;
  locationsTable(page, from).focusRowOf(from);
}

/**
 * The section showing this place (each type is its own table), else the first section, whose
 * blank row takes the cursor when the place is gone.
 */
function locationsTable(page, recordId) {
  const tables = [
    ...page.template.querySelectorAll(
      'c-shoresh-editable-table[data-id="locations"]'
    )
  ];
  return (
    tables.find((table) => table.showsRow(recordId)) ||
    tables[0] || {
      focusRowOf: () => {}
    }
  );
}

/** The place whose row holds the cursor, and the section table it is in, if any. */
function focusedLocation(page) {
  const tables = page.template.querySelectorAll(
    'c-shoresh-editable-table[data-id="locations"]'
  );
  for (const table of tables) {
    const row = table.focusedRow();
    if (row) {
      return { ...row, table };
    }
  }
  return null;
}

/**
 * After a row is saved, a place that held the cursor and is no longer in its section (its
 * type changed, ADR 0015 choice 11) takes the cursor along to its new section: the same field,
 * its details open again if that is where the cursor was. If the rail shows only the old
 * type, the cursor goes to that section's blank row. Either way the move is said aloud, so the
 * cursor never drops to the top of the page (WCAG 2.4.3).
 */
function followMovedLocation(page, held) {
  if (!held || !page.setup) {
    return;
  }
  // Only when the cursor was lost with the row: never taken from where the director went.
  const now = focusedElement();
  if (now && now !== document.body) {
    return;
  }
  const { table, recordId, field, inDetails } = held;
  if (table.isConnected && table.showsRow(recordId)) {
    return;
  }
  const place = (page.setup.locations || []).find((l) => l.Id === recordId);
  if (!place) {
    return;
  }
  const type = place[LOCATION.LocationType] || "";
  const named = (page.setup.locationTypes || []).find((t) => t.Id === type);
  const typeName = named ? named.Name : `No ${page.terms.sIn("LocationType")}`;
  const tables = [
    ...page.template.querySelectorAll(
      'c-shoresh-editable-table[data-id="locations"]'
    )
  ];
  const target =
    tables.find((t) => t.showsRow(recordId)) ||
    (table.isConnected ? table : tables[0]);
  if (target) {
    target.takeFocus(
      recordId,
      field,
      inDetails,
      `${place.Name} moved to ${typeName}`
    );
  }
}

/**
 * Merge. Refused: the season is read again and the question shows the places as they are now
 * (desktop: it reloads after a failed merge), so trying again can work; if fewer than two of
 * them are left, the question closes and the page says why.
 */
export async function mergeAsked(page, event) {
  if (page.merging) {
    return;
  }
  // The others are every other place the question shows (seen).
  const { keepId, groupsThatFit } = event.detail;
  const kept = page.sameLocation.find((place) => place.id === keepId);
  const asked = page.sameLocation.map((place) => place.id);
  page.merging = true;
  page.sameLocationError = null;
  let merged = false;
  try {
    // Each place as the question shows it (CORE-6.32): the kept one and the others merged into
    // it. Changed by someone else since, nothing is merged and the question shows them as they
    // are now.
    const seen = page.sameLocation.map((place) => ({
      sobjectType: OBJECT.Location,
      Id: place.id,
      Name: place.name,
      [LOCATION.LocationType]: place.typeId || null,
      [LOCATION.GroupsThatFit]: place.fits ?? null
    }));
    await mergeLocations({ keepId, groupsThatFit, seen });
    merged = true;
    page.sameLocation = null;
    page.toast(`Merged into "${kept.name}".`);
    await page.loadSeason();
    locationsTable(page, keepId).focusRowOf(keepId);
  } catch (e) {
    if (merged) {
      // Done, but the screen couldn't read it back: said so (the page's usual words), never
      // shown as a refusal.
      page.showDoneButUnshown(e);
      return;
    }
    const notMerged = `Nothing was merged into "${kept.name}".`;
    const mergedInto = `the places were merged into "${kept.name}"`;
    // CORE-6.25: with no answer it may have merged; the season read again shows which.
    // The refusal says more than a failed reload would.
    await page.loadSeason().catch(() => null);
    const places = placesFor(page, asked);
    if (places.length >= 2) {
      page.sameLocation = places;
      page.sameLocationError = saveRefusedBecause(notMerged, e, {
        whether: mergedInto
      });
    } else {
      page.sameLocation = null;
      page.error = saveFailed(notMerged, e, { whether: mergedInto });
      locationsTable(page, keepId).focusRowOf(keepId);
    }
  } finally {
    page.merging = false;
  }
}
