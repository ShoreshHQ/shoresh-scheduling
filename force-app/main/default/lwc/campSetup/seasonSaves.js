/**
 * The season box's saves and the season's delete, written apart from Camp Setup's page so its own
 * file stays well under Salesforce's size limit for one JavaScript file (docs/ci-setup.md): a
 * season field saved as the director leaves it, a season choice saved as it is picked, Delete
 * season (or Archive, when it can't be deleted) and Bring back.
 *
 * Each function takes the page (c/campSetup) first. Read: seasonForm, seasonDirty,
 * seasonSending, seasonSeen, seasonErrors, seasonId, setup, seasonName, showSeasonForm, deleting,
 * terms, labels, template, place. Set: seasonForm, seasonErrors, seasonSeen, deleting,
 * changedOnServer. Called: loadCamp(seasonId), seasonGone(from), seasonsChanged(from, lead),
 * run(work, what), askFirst(question), tellUndone(work, said), workAgain(work), toast(text); and
 * saveForm (./setupSaves).
 */
import deleteRecord from "@salesforce/apex/SeasonSetupController.deleteRecord";
import saveRow from "@salesforce/apex/SetupTablesController.saveRow";
import deletePreview from "@salesforce/apex/SeasonSetupController.deletePreview";
import archiveSeason from "@salesforce/apex/SeasonArchive.archive";
import bringBackSeason from "@salesforce/apex/SeasonArchive.bringBack";
import { failed } from "c/errors";
import { FIELD, OBJECT } from "c/schema";
import { saveForm } from "./setupSaves";

const SEASON = FIELD.Season;
// The season forms' inputs (their data-field) and the season fields they hold. A season's Status
// stays in the data but is not shown: it changed nothing a director could see (decision 26 (5)).
/** A refusal in Shoresh's own words, said as any other (c/errors reads its body). */
function refusalOf(message) {
  return Object.assign(new Error(message), { body: { message } });
}

export const SEASON_INPUTS = {
  name: "Name",
  start: SEASON.StartDate,
  end: SEASON.EndDate
};
// The two dates, saved together (see saveSeasonField).
const SEASON_DATES = ["start", "end"];

/** "Sat, Jul 3, 2027", as a camp director reads a date. */
function dateWords(value) {
  const [y, m, d] = String(value || "")
    .split("-")
    .map(Number);
  return y
    ? new Date(y, m - 1, d).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric"
      })
    : "blank";
}

/** What a season field holds now, as the season box shows it. */
function heldNow(page, field, value) {
  if (field === "Name") {
    return `the name is now "${value || ""}"`;
  }
  if (field === SEASON.StartDate) {
    return `the first day is now ${dateWords(value)}`;
  }
  if (field === SEASON.EndDate) {
    return `the last day is now ${dateWords(value)}`;
  }
  if (field === SEASON.ShrinkShortWeek) {
    return `a short week now ${value ? "lowers each minimum to match the days" : `keeps each ${page.terms.sIn("Activity")}'s minimum`}`;
  }
  return `days are now said ${value ? "by number" : "by name"}`;
}

/**
 * The season box's save (CORE-6.26, CORE-6.30): a row save with what each field showed when the
 * director saw it (seen). Changed by someone else since, nothing is saved, and the refusal says
 * what it holds now; what was seen becomes that, so leaving the field again saves the typing.
 */
function seasonSave(page, record, seen, isHere) {
  return async () => {
    const result = await saveRow({ record, seen, extras: null });
    const changed = (result && result.changed) || [];
    if (!changed.length) {
      return result;
    }
    const theirs = result.theirs || {};
    if (isHere()) {
      // Said, so what was seen is theirs now; never for a season no longer shown.
      changed.forEach((field) => page.seasonSeen.set(field, theirs[field]));
    }
    const now = changed.map((field) => heldNow(page, field, theirs[field]));
    throw refusalOf(
      `Changed by someone else since you opened it: ${now.join("; ")}.`
    );
  };
}

/** What a season field showed when the director saw it: before it was first changed. */
function seenOf(page, field) {
  // A field read blank is sent as blank, so the save knows it was seen.
  return (
    (page.seasonSeen.has(field)
      ? page.seasonSeen.get(field)
      : page.seasonForm[field]) ?? null
  );
}

/**
 * Saves the season field left (input), if it changed. The name is sent alone; the two dates
 * always go together, since the last day may not come before the first (a season moved later
 * would be refused with only its first day sent). A blank or impossible value is not sent; the
 * field says why, as any field does.
 */
export function saveSeasonField(page, input) {
  const name = input.dataset.field;
  if (!SEASON_INPUTS[name]) {
    return;
  }
  const names = SEASON_DATES.includes(name) ? SEASON_DATES : [name];
  const fields = names.map((n) => SEASON_INPUTS[n]);
  const changed = fields.filter((f) => page.seasonDirty.has(f));
  if (!changed.length) {
    return;
  }
  const inputs = names.map((n) => {
    if (n === name) {
      return input;
    }
    return page.template.querySelector(
      `[data-form="season"][data-field="${n}"]`
    );
  });
  if (inputs.some((i) => i && !i.reportValidity())) {
    return;
  }
  const record = { sobjectType: OBJECT.Season, Id: page.seasonForm.Id };
  const seen = { sobjectType: OBJECT.Season, Id: page.seasonForm.Id };
  fields.forEach((f) => {
    seen[f] = seenOf(page, f);
    page.seasonSeen.delete(f);
    page.seasonDirty.delete(f);
    page.seasonSending.set(f, (page.seasonSending.get(f) || 0) + 1);
    record[f] = page.seasonForm[f];
  });
  const done = () => {
    fields.forEach((f) => {
      const left = (page.seasonSending.get(f) || 0) - 1;
      if (left > 0) {
        page.seasonSending.set(f, left);
      } else {
        page.seasonSending.delete(f);
      }
    });
  };
  // Sent together, so answered together: an old refusal under either is replaced.
  const showErrors = (message) => {
    const errors = { ...page.seasonErrors };
    names.forEach((n) => {
      errors[n] = n === name ? message : null;
    });
    page.seasonErrors = errors;
  };
  // Another season picked since, or this one again: the box no longer holds what was sent.
  const { isHere: current } = page.place.now();
  saveForm(page, {
    save: seasonSave(page, record, seen, current),
    what: `${page.terms.sFirst("Season")} not saved.`,
    // Said with the quiet "✓ Saved" beside the season; the cursor stays where the director put it.
    onceShown: {
      say: () => {
        const mark = page.template.querySelector('[data-id="season-saved"]');
        if (mark) {
          mark.saved();
        }
      },
      focus: () => {}
    },
    changed: `the ${page.terms.sIn("Season")}`,
    onSaved: () => {
      if (!current()) {
        return;
      }
      done();
      showErrors(null);
      const mark = page.template.querySelector('[data-id="season-saved"]');
      if (mark) {
        mark.saved();
      }
    },
    onFailure: (message) => {
      if (!current()) {
        return;
      }
      done();
      if (page.seasonSending.has(fields[0])) {
        // A newer save of the same fields is on its way, with what the form shows now.
        return;
      }
      changed.forEach((f) => page.seasonDirty.add(f));
      showErrors(message);
    },
    // A new name shows in the season picker.
    reloadSeasons: true,
    works: fields.map((f) => `season ${record.Id} ${f}`),
    // The season box is beside the picker, on every screen, until its pencil closes it.
    shown: () => page.showSeasonForm,
    sameRecord: current
  });
}

export function saveSeasonChoice(page, field, value, errorKey) {
  const seasonId = page.seasonForm.Id;
  const seen = {
    sobjectType: OBJECT.Season,
    Id: seasonId,
    [field]: seenOf(page, field)
  };
  page.seasonSeen.delete(field);
  page.seasonForm = { ...page.seasonForm, [field]: value };
  // Another season picked since, or this one again: the box no longer holds what was sent.
  const { isHere: current } = page.place.now();
  const showError = (message) => {
    page.seasonErrors = { ...page.seasonErrors, [errorKey]: message };
  };
  saveForm(page, {
    save: seasonSave(
      page,
      { sobjectType: OBJECT.Season, Id: seasonId, [field]: value },
      seen,
      current
    ),
    what: `${page.terms.sFirst("Season")} not saved.`,
    // Said with the quiet "✓ Saved" beside the season; the cursor stays where the director put it.
    onceShown: {
      say: () => {
        const mark = page.template.querySelector('[data-id="season-saved"]');
        if (mark) {
          mark.saved();
        }
      },
      focus: () => {}
    },
    changed: `the ${page.terms.sIn("Season")}`,
    onSaved: () => {
      if (current()) {
        showError(null);
        const mark = page.template.querySelector('[data-id="season-saved"]');
        if (mark) {
          mark.saved();
        }
      }
    },
    onFailure: (message) => {
      if (current()) {
        showError(message);
      }
    },
    works: `season ${seasonId} ${field}`,
    shown: () => page.showSeasonForm,
    sameRecord: current
  });
}

/**
 * Delete season asks first, as every question does (c-ask): what goes with it is shown
 * as counts, one line each, rather than told in a sentence. Cancel puts the cursor back on
 * the button.
 */
/**
 * The season shown when Delete season was pressed is the one asked about and the one deleted,
 * whatever is picked while the server answers; a second press while it does is ignored.
 */
export async function deleteSeasonAsked(page) {
  if (page.deleting) {
    return;
  }
  const from = page.place.now();
  page.deleting = true;
  try {
    await askAndDeleteSeason(page, page.seasonId, page.setup.season.Name, from);
  } finally {
    if (from.isHere()) {
      page.deleting = false;
    }
  }
}

async function askAndDeleteSeason(page, seasonId, name, from) {
  const notDeleted = `"${name}" not deleted.`;
  // The server's question (SetupDelete), as the AI asks it: what goes with the season, or why
  // it can't be deleted.
  const which = `delete ${seasonId}`;
  page.workAgain(which);
  let preview;
  try {
    preview = await deletePreview({ recordId: seasonId });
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
  if (preview.refusal && preview.archivable) {
    await offerArchive(page, seasonId, name, preview.refusal, from);
    return;
  }
  if (preview.refusal) {
    page.tellUndone(which, failed(notDeleted, refusalOf(preview.refusal)));
    return;
  }
  const ok = await page.askFirst({
    heading: preview.label,
    lines: preview.lines,
    confirmLabel: page.labels.deleteSeason,
    tone: "danger"
  });
  if (!ok) {
    return;
  }
  await page.run(
    async (saved) => {
      await deleteRecord({ recordId: seasonId });
      saved();
      page.toast(`Deleted "${name}".`);
      await page.seasonGone(from);
    },
    notDeleted,
    `"${name}" was deleted`,
    which
  );
}

/**
 * WEEK-1.9: a season with published history isn't deleted; the refusal is the question, and
 * its button archives the season instead. Archived, the camp opens on another season.
 */
async function offerArchive(page, seasonId, name, refusal, from) {
  const ok = await page.askFirst({
    heading: refusal,
    lines: [],
    confirmLabel: `Archive ${name}`
  });
  if (!ok) {
    return;
  }
  await page.run(
    async (saved) => {
      await archiveSeason({ seasonId });
      saved();
      page.toast(`Archived "${name}".`);
      await page.seasonGone(from);
    },
    `"${name}" not archived.`,
    `"${name}" was archived`,
    `archive ${seasonId}`
  );
}

/** WEEK-1.12: the archived season shown comes back, and stays open. */
export async function bringBack(page) {
  const name = page.seasonName;
  const seasonId = page.seasonId;
  const from = page.place.now();
  await page.run(
    async (saved) => {
      await bringBackSeason({ seasonId });
      saved();
      page.toast(`Brought back "${name}".`);
      await page.seasonsChanged(
        from,
        () => from.isSeason() && page.loadCamp(seasonId)
      );
    },
    `"${name}" not brought back.`,
    `"${name}" was brought back`,
    `bring back ${seasonId}`
  );
}
