/**
 * Camp Setup's setup-table saves, deletes and merges, written apart from the page so its own file
 * stays well under Salesforce's size limit for one JavaScript file (docs/ci-setup.md): a table
 * row or a form field saved in turn, an activity's details, the linked choices editor, the weeks
 * following a program's days (and their Undo), turning something off for a week it is placed in,
 * a row's delete, and "Same location?" with its merge.
 *
 * Each function takes the page (c/campSetup) first. Read: screen, mode, setup, seasonId,
 * campId, terms, template, weeksFollowed, deleting, merging, sameLocation, rowSaves, place.
 * Set: error, rowSaves, seededNote, weeksFollowed, activityDetailsFor, runs,
 * changedOnServer, deleting, merging, sameLocation, sameLocationError. Called: loadSeason(),
 * readSaved(from), seasonsChanged(from, lead), holdPickers(), run(work, what), askFirst(question),
 * notSaved(records, name), showError(e), showSaveError(e, notDone, whether, work, look), showDoneButUnshown(e),
 * tellUndone(work, said), workAgain(work), toast(text).
 *
 * Each save takes the place it was made from (page.place.now(), CORE-6.39) before it waits for
 * anything: it always goes, a failure is always said, and what else it does to the page (notes,
 * marks, the cursor) is only for that place.
 */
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
import { WEEKDAYS } from "c/importEngine";
import { turnOffQuestion } from "c/setupRules";
import { failed, saveFailed, saveRefusedBecause } from "c/errors";
import { sendSave } from "c/saveSender";
import { wholeRequest } from "c/savingNow";
import { seededLines } from "c/specialDetails";
import { FIELD, OBJECT } from "c/schema";

const LOCATION = FIELD.Location;
const ACTIVITY = FIELD.Activity;

/**
 * Where the cursor goes once a field's save, done but not shown, is read again: nowhere new. The
 * director has left the field, and the cursor is wherever they put it since (CORE-6.44).
 */
const CURSOR_STAYS = () => {};

/** A save refused because someone else changed it since it was shown (CORE-6.26). */
function changedSince(error) {
  const body = error && error.body;
  return /^Changed by someone else since you opened/.test(
    (body && body.message) || ""
  );
}

/**
 * A save's answer that saved nothing: someone else changed it since, so its table or the activity's
 * details ask (a row's fields or who; When it runs; Who leads it).
 */
function asksFirst(result) {
  return (
    !!result &&
    ((!!result.changed && result.changed.length > 0) ||
      !!result.theirWho ||
      !!result.theirOffTimes ||
      !!result.theirLeaders)
  );
}

/** That answer with no table left to ask in (another season was picked): said as not saved. */
function changedElsewhere() {
  return refusalOf("Changed by someone else since you opened it.");
}

/** A refusal in Shoresh's own words, said as any other (c/errors reads its body). */
function refusalOf(message) {
  return Object.assign(new Error(message), { body: { message } });
}

/** The element with focus, looking inside components (their shadow roots). */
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
  const from = page.place.now();
  const details = page.template.querySelector('[data-id="activity-details"]');
  if (details && (await details.open(recordId)) && from.isHere()) {
    page.activityDetailsFor = recordId;
  }
}

/** Closed: the cursor goes back to that row's Details button. */
export function closeActivityDetails(page, event) {
  const { activityId } = event.detail;
  page.activityDetailsFor = null;
  // The section the row is in now: its priority may have moved it while the panel was open.
  const table = [
    ...page.template.querySelectorAll('[data-id="activities"]')
  ].find((section) => section.showsRow(activityId));
  if (table) {
    table.focusDetailsOf(activityId);
  }
}

/** Which of an activity's details a save changes. */
function detailWorks({
  activityId,
  record,
  offTimes,
  leaders,
  rules,
  whoCanDoIt
}) {
  if (record) {
    return rowWorks({ record });
  }
  const parts = [
    ...(offTimes ? ["when it runs"] : []),
    ...(leaders ? ["who leads it"] : []),
    ...Object.keys(rules || {}),
    ...(whoCanDoIt ? ["who can do it"] : [])
  ];
  return parts.map((part) => `activity details ${activityId} ${part}`);
}

/** One gesture on a linked choice: what it asks, not what was on screen when it did. */
function gestureOf(edit, seasonId) {
  const asked = Object.entries(edit).filter(([key]) => !key.startsWith("seen"));
  return wholeRequest("linked choice", asked, seasonId);
}

/** "Same location?" for these places, in whatever order. */
const mergeOf = (ids) => `merge ${[...ids].sort().join(" ")}`;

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
    what: `${page.terms.sFirst("Activity")} details not saved.`,
    works: detailWorks(event.detail),
    changed: `the ${page.terms.sIn("Activity")}'s details`,
    onceShown: { say: () => page.toast("Saved."), focus: CURSOR_STAYS },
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
  const { edit, onSaved, onDoneUnshown, onFailure, onUnknown, onceShown } =
    event.detail;
  const from = page.place.now();
  return saveForm(page, {
    save: async () => {
      try {
        return await saveLinkedChoice({ edit: JSON.stringify(edit) });
      } catch (e) {
        if (changedSince(e)) {
          // Read again, so the editor shows it as it is now (CORE-6.26).
          await page.readSaved(from).catch(() => null);
        }
        throw e;
      }
    },
    what: `${page.terms.sFirst("LinkedChoice")} not saved.`,
    works: gestureOf(edit, page.seasonId),
    changed: `the ${page.terms.sIn("LinkedChoice")}`,
    onSaved,
    onDoneUnshown,
    onFailure,
    onUnknown,
    onceShown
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
  {
    save,
    what,
    works,
    changed,
    onSaved,
    onDoneUnshown,
    onFailure,
    onUnknown,
    onceShown,
    reloadSeasons,
    shown,
    sameRecord
  }
) {
  // Where the field is: by default the screen it was left on (the click that left it may
  // open another). A refusal the director can't see there is also said at the top.
  const from = page.place.now();
  const screen = page.screen;
  const onScreen =
    shown || (() => page.mode === "screens" && page.screen === screen);
  const stillShown = () =>
    from.isHere() && onScreen() && (!sameRecord || sameRecord());
  // changed: what the change was to, mid-sentence ("the season"), for "Shoresh can't tell
  // whether your change to the season was saved" (CORE-6.25).
  const whether = changed
    ? `your change to ${changed} was saved`
    : "your change was saved";
  // What failed, said where the director sees it.
  const sayFailed = (e, tell) => {
    if (tell) {
      // CORE-6.25: "not saved" only when that is known; with no answer, can't tell.
      tell(saveRefusedBecause(what, e, { whether }));
      if (!stillShown()) {
        // The row is gone, so the floating message names what failed.
        page.tellUndone(works, saveFailed(what, e, { whether }));
      }
    } else {
      page.showSaveError(e, what, whether, works);
    }
  };
  const readSaved = () => page.readSaved(from);
  page.rowSaves = page.rowSaves
    .then(async () => {
      if (from.isHere()) {
        page.error = null;
      }
      page.workAgain(works);
      await sendSave(
        {
          // Each save says what was seen (CORE-6.26): none writes a saved record blind.
          save: async () => {
            const result = await save();
            if (!from.isHere() && asksFirst(result)) {
              throw changedElsewhere();
            }
            return result;
          },
          answered: (result) => onSaved && onSaved(result),
          nothingSaved: asksFirst,
          onceShown,
          readAgain: () => {
            return reloadSeasons
              ? page.seasonsChanged(from, readSaved)
              : readSaved();
          },
          fallback: {
            notDone: what,
            show: (words) => page.tellUndone(works, words)
          }
        },
        {
          saved: () => {},
          // Done (CORE-6.44): the form holds nothing to send again; the Done line stays until a
          // read shows it.
          doneUnshown: async ({ error, read, result }) => {
            if (result === undefined) {
              const done = onDoneUnshown || onSaved;
              if (done) {
                done();
              }
            }
            if (!(await read).ok) {
              page.showDoneButUnshown(error);
            }
          },
          // A save that makes something new is never offered again (onUnknown); a change to what
          // is there may be, since it says what it saw.
          cantTell: ({ error }) => sayFailed(error, onUnknown || onFailure),
          refused: ({ error }) => sayFailed(error, onFailure)
        }
      );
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
  const from = page.place.now();
  return saveForm(page, {
    save: async () => {
      const result = await saveRow({ record, seen, extras: null });
      if (result && result.changed && result.changed.length) {
        await page.readSaved(from).catch(() => null);
        throw refusalOf(
          `Changed by someone else since you opened it: "${problem.name}" shows as it is now.`
        );
      }
      return result;
    },
    what: page.notSaved([record], problem.name),
    works: rowWorks({ record }),
    changed: `"${problem.name}"`,
    onSaved: () => page.toast("Saved."),
    onceShown: { say: () => page.toast("Saved."), focus: CURSOR_STAYS }
  });
}

/**
 * One table row. Rows from every table on the page wait their turn, so two tables never save
 * at once. The table hears what happened (saved, or what someone else changed), then the
 * season is read again, and only then may the next row go. A row save doesn't make the page
 * busy: buttons stay as they are, so a click that moved focus out of a row still lands.
 */
export function saveTableRow(page, event) {
  const { detail, target } = event;
  const now = page.place.now();
  // A row that waited its turn in a table since gone was left with that table's season.
  const from = target.isConnected
    ? now
    : { ...now, isHere: () => false, seasonId: null };
  // A step that fails in a way no one expected is shown, and the rows after it still go.
  page.rowSaves = page.rowSaves
    .then(() => saveOneRow(page, detail, from))
    .catch((e) => page.showError(e));
  return page.rowSaves;
}

/**
 * A program's days saved (Saturday added): the weeks followed them in the same save, as the
 * director means (SetupWrite rule 5), and Programs says so with Undo (repo ADR 0028; WEEK-2.7).
 * Nothing to say when no week moved. result: the row save's answer.
 */
function weeksFollowDays(page, record, result) {
  const days = WEEKDAYS.map((day) => FIELD.Program[day]);
  const isProgram =
    record && record.sobjectType === OBJECT.Program && !!record.Id;
  if (!isProgram || !days.some((field) => field in record)) {
    return;
  }
  const followed = result && result.weeksFollowed;
  page.weeksFollowed =
    followed && followed.said
      ? { said: followed.said, moved: followed.moved || [] }
      : null;
}

/** Undo: the weeks back on the dates they had. */
export async function weeksBack(page) {
  const moved = page.weeksFollowed ? page.weeksFollowed.moved : [];
  const from = page.place.now();
  page.weeksFollowed = null;
  await page.run(
    async (saved) => {
      await putWeeksBack({ moved: JSON.stringify(moved) });
      saved();
      await page.readSaved(from);
    },
    `The ${page.terms.pIn("Week")} weren't put back.`,
    `the ${page.terms.pIn("Week")} were put back`,
    `weeks back ${JSON.stringify(moved)}`
  );
}

/** A saved row's save as the changes it makes: each field, and each thing that goes with it. */
function rowWorks({ record, extras }) {
  const { sobjectType, Id, ...fields } = record;
  const { weeksOff = [], weeksBackOn = [], who, ...others } = extras || {};
  const parts = [
    ...Object.keys(fields),
    ...weeksOff.map(({ week }) => `off ${week}`),
    ...weeksBackOn.map((off) => `back on ${off}`),
    ...(who && who.length ? ["who"] : []),
    // Anything else sent, but what was on screen (seenWho).
    ...Object.entries(others)
      .filter(([key]) => !key.startsWith("seen"))
      .map((other) => JSON.stringify(other))
  ];
  return parts.length
    ? parts.map((part) => `${sobjectType} ${Id} ${part}`)
    : [`${sobjectType} ${Id}`];
}

/**
 * Which work a table row's save is, from the request itself. A new row whose table had gone has no
 * season to go by, so it has no name: what is said of it stays until Close.
 */
function requestWorks(request, seasonId) {
  if (request.record.Id) {
    return rowWorks(request);
  }
  return seasonId ? [wholeRequest("new row", request, seasonId)] : [];
}

/** Where to look first after a new row with no answer (CORE-6.25): the list is read again below. */
const NEW_ROW_LOOK = "Check the list before adding it again.";

async function saveOneRow(page, detail, from) {
  const {
    record,
    seen,
    name,
    sentBefore,
    onSaved,
    onDoneUnshown,
    onFailure,
    onUnknown,
    onRead,
    onDone
  } = detail;
  const request = {
    record,
    seen,
    extras: { ...detail.extras, seenWho: detail.seenWho }
  };
  // A place's row with the cursor in it may leave its section once saved (its type changed).
  const held = from.isHere() ? focusedLocation(page) : null;
  if (from.isHere()) {
    page.error = null;
  }
  const work = requestWorks(request, from.seasonId);
  // The blank row refused before and typed over is done again too.
  page.workAgain([...work, ...(sentBefore || [])]);
  // The rail's quiet Saved: gone while a row is on its way, back once it is saved.
  const screen = page.screen;
  const markSaved = (saved) => from.isHere() && railSaved(page, screen, saved);
  markSaved(false);
  // What didn't happen, then why, or, with no answer, that Shoresh can't tell (CORE-6.25).
  const sayNotSaved = (e) =>
    page.showSaveError(
      e,
      page.notSaved([record], name),
      page.changeSaved([record]),
      work,
      // A new row: its list is read again, and reloading would lose the words given back.
      record.Id ? undefined : NEW_ROW_LOOK
    );
  try {
    await sendSave(
      {
        save: async () => {
          const result = await saveRow({
            record: request.record,
            seen: request.seen,
            extras: request.extras
          });
          // Someone else changed the row: the table asks, and nothing is saved yet.
          if (asksFirst(result) && !from.isHere()) {
            throw changedElsewhere();
          }
          return result;
        },
        answered: (result) => {
          onSaved(result);
          if (result && result.seeded && from.isHere()) {
            page.seededNote = seededLines(
              result.seeded,
              record.Name,
              page.terms
            ).join(" ");
          }
          if (!asksFirst(result) && from.isHere()) {
            markSaved(true);
            weeksFollowDays(page, record, result);
          }
        },
        readAgain: () => page.readSaved(from),
        nothingSaved: asksFirst,
        // The table says it ("Cedar saved") and keeps the cursor on the row or its blank row when
        // told (onDoneUnshown); here the rail's quiet Saved comes back.
        onceShown: { say: () => markSaved(true), focus: CURSOR_STAYS },
        fallback: {
          notDone: page.notSaved([record], name),
          show: (words) => page.tellUndone(work, words)
        }
      },
      {
        saved: () => {},
        // Done (CORE-6.44): the table holds nothing to send again; the Done line stays until a read
        // shows it.
        doneUnshown: async ({ error, read, result }) => {
          if (result === undefined) {
            if (onDoneUnshown) {
              onDoneUnshown();
            } else {
              onSaved({});
            }
            markSaved(true);
          }
          if (!(await read).ok) {
            page.showDoneButUnshown(error);
          }
        },
        // It may have been made (CORE-6.25): never offered to send again, and what is there is
        // read. The table is told only once the list is read: it then gives the typed words back
        // unless the row is there now. A read that fails says why.
        cantTell: async ({ error, read }) => {
          sayNotSaved(error);
          onUnknown();
          const after = await read;
          if (!after.ok) {
            page.showError(after.error);
            return;
          }
          if (from.isHere() && onRead) {
            onRead();
          }
        },
        // The table's blank row keeps what this was called, to say so when it is sent again.
        refused: ({ error }) => {
          sayNotSaved(error);
          onFailure(work);
        }
      }
    );
  } finally {
    // Always: the table may only send its next row once this one is done.
    onDone();
    if (held) {
      // Once the table has redrawn without the row.
      Promise.resolve().then(
        () => from.isHere() && followMovedLocation(page, held)
      );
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
  const from = page.place.now();
  const works = asks.map(({ target, week }) => `turn off ${target} ${week}`);
  page.workAgain(works);
  let placed = [];
  page.runs += 1;
  try {
    placed = await placedInWeeks({ weeksOff: asks });
  } catch (e) {
    page.tellUndone(works, failed(failedWhat, e));
    return false;
  } finally {
    page.runs -= 1;
  }
  if (!from.isHere()) {
    // The question would be about the season left, and its row has gone: said, never lost.
    page.tellUndone(works, failedWhat);
    return false;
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
  const from = page.place.now();
  page.deleting = true;
  try {
    await askAndDelete(page, event.detail, from);
  } finally {
    if (from.isHere()) {
      page.deleting = false;
    }
  }
}

async function askAndDelete(page, { recordId, name, onDeleted }, from) {
  const notDeleted = `"${name}" not deleted.`;
  // The server's question (SetupDelete), as the AI asks it: what goes with the record, or why
  // it can't be deleted yet.
  const which = `delete ${recordId}`;
  page.workAgain(which);
  let preview;
  try {
    preview = await deletePreview({ recordId });
  } catch (e) {
    if (from.isHere()) {
      page.tellUndone(which, failed(notDeleted, e));
    }
    return;
  }
  // Another camp or season was picked meanwhile: nothing to ask about any more.
  if (!from.isHere()) {
    return;
  }
  if (preview.refusal) {
    page.tellUndone(which, failed(notDeleted, refusalOf(preview.refusal)));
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
      await page.readSaved(from);
      // The table says so in its live region and moves the cursor off the gone row.
      if (onDeleted && from.isHere()) {
        onDeleted();
      }
    },
    notDeleted,
    `"${name}" was deleted`,
    which
  );
}

/** "Same location?" for a place and the places whose names match it (ADR 0012). */
export function showSameLocation(page, event) {
  page.error = null;
  page.workAgain(mergeOf(event.detail.recordIds));
  page.sameLocationError = null;
  page.leftSaid = "";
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
        .length,
      // Its place in the Locations table (the season's order), which breaks a tie (API-1.178).
      order: locations.indexOf(location)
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
  const tables = [...page.template.querySelectorAll('[data-id="locations"]')];
  return (
    tables.find((table) => table.showsRow(recordId)) ||
    tables[0] || {
      focusRowOf: () => {}
    }
  );
}

/** The place whose row holds the cursor, and the section table it is in, if any. */
function focusedLocation(page) {
  const tables = page.template.querySelectorAll('[data-id="locations"]');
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
  const tables = [...page.template.querySelectorAll('[data-id="locations"]')];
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
  const from = page.place.now();
  const release = page.holdPickers();
  const which = mergeOf(asked);
  page.workAgain(which);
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
    release();
    if (from.isHere()) {
      page.sameLocation = null;
    }
    page.toast(`Merged into "${kept.name}".`);
    await page.readSaved(from);
    if (from.isHere()) {
      locationsTable(page, keepId).focusRowOf(keepId);
    }
  } catch (e) {
    if (merged) {
      // Done, but the screen couldn't read it back: said so (the page's usual words), never
      // shown as a refusal.
      page.showDoneButUnshown(e);
      return;
    }
    const notMerged = `Nothing was merged into "${kept.name}".`;
    const mergedInto = `the places were merged into "${kept.name}"`;
    release();
    // CORE-6.25: with no answer it may have merged; the season read again shows which.
    // The refusal says more than a failed reload would.
    await page.readSaved(from).catch(() => null);
    if (!from.isHere()) {
      page.tellUndone(which, saveFailed(notMerged, e, { whether: mergedInto }));
      return;
    }
    const places = placesFor(page, asked);
    if (places.length >= 2) {
      page.sameLocation = places;
      page.sameLocationError = saveRefusedBecause(notMerged, e, {
        whether: mergedInto
      });
    } else {
      page.sameLocation = null;
      page.tellUndone(which, saveFailed(notMerged, e, { whether: mergedInto }));
      locationsTable(page, keepId).focusRowOf(keepId);
    }
  } finally {
    release();
    if (from.isHere()) {
      page.merging = false;
    }
  }
}
