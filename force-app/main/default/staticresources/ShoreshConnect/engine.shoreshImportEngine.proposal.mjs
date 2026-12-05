/*
 * The whole proposal: what would be added, what would change (only where the director said so),
 * what is left out and why, what is noted but not set up, and every question still to answer.
 * Pure: the same files and answers always give the same proposal.
 */
import { weekdayNumbered } from "./engine.shoreshDayNames.shoreshDayNames.mjs";
import { FIELD } from "./engine.shoreshSchema.shoreshSchema.mjs";
import {
  activityRecord,
  blockRecordKey,
  campItems,
  decideKinds,
  earlyOf,
  notedKind,
  notedNames,
  setTimeRecords,
  tripCells,
  usablePlacements,
  withDistinctKeys,
  withLunchFilled
} from "./engine.shoreshImportEngine.items.mjs";
import { readAvailability } from "./engine.shoreshImportEngine.availability.mjs";
import { deletedAs, deletionsIn } from "./engine.shoreshImportEngine.deleted.mjs";
import { electiveRecords, readElectives } from "./engine.shoreshImportEngine.electives.mjs";
import { missingItems } from "./engine.shoreshImportEngine.missing.mjs";
import { foldName } from "./engine.shoreshImportEngine.names.mjs";
import { identityDivision } from "./engine.shoreshImportEngine.noDivision.mjs";
import { mapGroups } from "./engine.shoreshImportEngine.people.mjs";
import { mapPrograms } from "./engine.shoreshImportEngine.programs.mjs";
import { LEAVE_OUT, readImport } from "./engine.shoreshImportEngine.reading.mjs";
import { COLOUR_ADD } from "./engine.shoreshImportEngine.reading-constants.mjs";
import { WEEKDAYS, looseKey } from "./engine.shoreshImportEngine.text.mjs";
import { versionsFor } from "./engine.shoreshImportEngine.version.mjs";
import { weeksWritten } from "./engine.shoreshImportEngine.weeksWritten.mjs";
import { settleClashes, specialByAnswer } from "./engine.shoreshImportEngine.clashes.mjs";
import { asTheSaveCounts, settleRefused, spansAsSaved } from "./engine.shoreshImportEngine.refusedClashes.mjs";
import { compareNames, compareText } from "./engine.shoreshImportEngine.order.mjs";

const MS_PER_MINUTE = 60000;

/** The camp's groups (as identities, identity.js) in each of its divisions and programs, by Id. */
function campMembers(existing, rules) {
  const members = new Map();
  const season = [];
  for (const entry of (existing && existing.programs) || []) {
    const all = [];
    for (const d of entry.divisions || []) {
      const names = (d.groups || []).map((g) =>
        rules.identityOf(g.Name, identityDivision(d.division))
      );
      members.set(d.division.Id, names);
      all.push(...names);
    }
    members.set(entry.program.Id, all);
    season.push(...all);
  }
  return { members, season };
}

/**
 * Keys of the records a "who" names, and whether a division, a program, or the whole season
 * means only the groups given: the camp may have groups the files do not show, and "Juniors
 * only" or "everyone" would then reach them too.
 */
function keysFor(groups, existing, rules) {
  const kept = groups.filter((g) => !g.leftOut);
  const byName = new Map(kept.map((g) => [g.name, g]));
  const camp = campMembers(existing, rules);
  // The camp knows its groups without a schedule number: compare those.
  const bases = (names) => names.map((n) => (byName.get(n) || {}).base || n);
  const coveredBy = (recordKey, names) => {
    const given = bases(names);
    return (camp.members.get(recordKey) || []).every((n) => given.includes(n));
  };
  const season = [
    ...new Set([...camp.season, ...kept.map((g) => g.base || g.name)])
  ];
  return {
    group: (name) => (byName.get(name) || {}).key,
    divisionOf: (name) => (byName.get(name) || {}).divisionKey,
    coveredBy,
    isWholeSeason: (names) => {
      const given = bases(names);
      return season.every((n) => given.includes(n));
    }
  };
}

// ---------- names the camp already has: asked only where the file disagrees ----------

/**
 * review.md INGEST-5.7: an item an earlier import brought in and no one has changed since is
 * updated from the new file without asking, and listed under "Read as" with "Keep as it is".
 * Anything else the camp has is asked, as before. Returns whether to change it.
 */
function changeOrAsk(id, record, ask, ctx) {
  if (!ctx.imported.has(record.Id)) {
    ctx.asks.push(ask);
    return ctx.answers[id] === "change";
  }
  const answer = ctx.answers[id] === "keep" ? "keep" : "change";
  ctx.notes.push({ ...ask, type: "updated", kind: ask.type, answer });
  return answer === "change";
}

function compareFixed(decision, record, ctx) {
  const t = decision.timetable;
  const p =
    decision.fixedShaped && decision.patterns.length === 1
      ? decision.patterns[0]
      : null;
  if (!p) {
    ctx.notes.push({
      type: "kindDiffers",
      name: decision.name,
      kind: "fixed",
      program: t.name
    });
    return;
  }
  const fixed = FIELD.FixedActivity;
  // INGEST-4.13: a day ending early in the file is its early day (CORE-3.7); a file without one
  // leaves the director's own as it is.
  const early = earlyOf(decision.cells, p.block);
  const sameEarly =
    !early.earlyDay ||
    (early.earlyDay === record[fixed.EarlyDay] &&
      early.earlyBlocks === record[fixed.EarlyBlocks]);
  const same = sameSpan(t, p, record, "FixedActivity", null, decision, ctx);
  if (same === "many" || (same && sameEarly)) {
    return;
  }
  const earlyWords = early.earlyDay
    ? `|${early.earlyDay}|${early.earlyBlocks}`
    : "";
  const id = `change|fixed|${t.name}|${decision.name}|${t.blocks[p.block].name}|${p.length}${earlyWords}`;
  const ask = {
    id,
    type: "fixed",
    name: decision.name,
    program: t.name,
    record,
    block: t.blocks[p.block],
    length: p.length,
    ...early,
    timetable: t
  };
  if (changeOrAsk(id, record, ask, ctx)) {
    ctx.updates.fixed.push({
      id: record.Id,
      auto: ctx.imported.has(record.Id),
      blockKey: blockRecordKey(t, p.block),
      length: p.length,
      ...early,
      name: decision.name
    });
  }
}

/**
 * INGEST-3.17: whether the file's run of blocks is the camp item's, as the save counts them (a
 * camp block the file doesn't show counts). When the file's run can't be one record (a camp block
 * sits inside it): "many", and nothing changes; the review says so only when the camp's records of
 * that name don't already hold exactly the file's blocks on its days (as one an earlier import of
 * the same file set up, a record per run). days: the file's (a recurring activity), else null.
 */
function sameSpan(t, p, record, kind, days, decision, ctx) {
  const f = FIELD[kind];
  const file = ctx.spans.file(t, p.block, p.length);
  if (ctx.spans.many(file)) {
    const list =
      kind === "FixedActivity" ? "fixedActivities" : "recurringActivities";
    const mine = ((t.program.entry || {})[list] || []).filter(
      (r) => r.Name === record.Name
    );
    const held = new Set(
      mine.flatMap((r) => ctx.spans.camp(t, r[f.TimeBlock], r[f.Length]) || [])
    );
    const asTheFile =
      held.size === file.length &&
      file.every((b) => held.has(b)) &&
      (!days || mine.every((r) => sameDays(r, days)));
    if (!asTheFile) {
      ctx.notes.push({
        type: "changeOverCampBlock",
        name: decision.name,
        program: t.name
      });
    }
    return "many";
  }
  const camp = ctx.spans.camp(t, record[f.TimeBlock], record[f.Length]);
  return file && camp
    ? file.join() === camp.join()
    : t.blocks[p.block].id === record[f.TimeBlock] &&
        p.length === record[f.Length];
}

function sameDays(record, days) {
  return WEEKDAYS.every(
    (d) => !!record[FIELD.RecurringActivity[d]] === days.includes(d)
  );
}

function compareRecurring(decision, record, ctx) {
  const t = decision.timetable;
  // INGEST-3.13: the file's set time, Lunch filled under an event. Compared before trip days are
  // taken out (INGEST-3.18): the camp's own record is never changed by a trip, so a trip alone is
  // no difference to say.
  const patterns = withLunchFilled(decision);
  if (patterns.length !== 1 || decision.strays.length > 0) {
    ctx.notes.push({
      type: "kindDiffers",
      name: decision.name,
      kind: "recurring",
      program: t.name
    });
    return;
  }
  const p = patterns[0];
  const same = sameSpan(
    t,
    p,
    record,
    "RecurringActivity",
    p.days,
    decision,
    ctx
  );
  if (same === "many" || (same && sameDays(record, p.days))) {
    return;
  }
  const days = WEEKDAYS.filter((d) => p.days.includes(d));
  const id = `change|recurring|${t.name}|${decision.name}|${t.blocks[p.block].name}|${p.length}|${days.join(",")}`;
  const ask = {
    id,
    type: "recurring",
    name: decision.name,
    program: t.name,
    record,
    block: t.blocks[p.block],
    length: p.length,
    days,
    timetable: t
  };
  if (changeOrAsk(id, record, ask, ctx)) {
    ctx.updates.recurring.push({
      id: record.Id,
      auto: ctx.imported.has(record.Id),
      blockKey: blockRecordKey(t, p.block),
      length: p.length,
      days,
      name: decision.name
    });
  }
}

function compareActivity(name, cells, record, ctx) {
  const lengths = cells.map((c) => c.span);
  const length = lengths.sort(
    (a, b) =>
      lengths.filter((x) => x === b).length -
        lengths.filter((x) => x === a).length || a - b
  )[0];
  if (length === record[FIELD.Activity.Length]) {
    return;
  }
  const id = `change|activity|${name}|${length}`;
  if (
    changeOrAsk(id, record, { id, type: "activity", name, record, length }, ctx)
  ) {
    ctx.updates.activities.push({
      id: record.Id,
      length,
      name,
      auto: ctx.imported.has(record.Id)
    });
  }
}

// ---------- building the records ----------

function setTimeFrom(decisions, ctx, keyOf) {
  const added = [];
  for (const d of decisions) {
    if (d.leftOut || d.kind === "activity") {
      continue;
    }
    if (d.existing) {
      const key = `${d.timetable.program.id}|${d.name}`;
      if (d.kind === "fixed") {
        compareFixed(d, ctx.camp.fixed.get(key), ctx);
      } else {
        compareRecurring(d, ctx.camp.recurring.get(key), ctx);
      }
      continue;
    }
    added.push(...setTimeRecords(d, keyOf));
  }
  return added;
}

/** Where a name is something other than an activity in another program, say so. */
function noteMixedKinds(name, decisions, ctx) {
  const kinds = decisions.filter((d) => d.name === name && !d.leftOut);
  if (new Set(kinds.map((d) => d.kind)).size > 1) {
    ctx.notes.push({
      type: "mixedKinds",
      name,
      places: kinds.map((d) => ({ kind: d.kind, program: d.timetable.name }))
    });
  }
}

/**
 * Activities, each from its placements in the programs where it is an activity (not where it
 * is fixed, recurring, or left out), counting the groups of those programs.
 */
function activitiesFrom(decisions, usable, groups, ctx, keyOf) {
  const asActivity = decisions.filter(
    (d) => d.kind === "activity" && !d.leftOut
  );
  const names = [...new Set(asActivity.map((d) => d.name))].sort();
  const divisionOf = new Map(groups.map((g) => [g.name, g.division]));
  const added = [];
  for (const name of names) {
    const where = new Set(
      asActivity.filter((d) => d.name === name).map((d) => d.timetable.index)
    );
    const cells = usable.filter(
      (p) => p.text === name && where.has(p.timetable)
    );
    const pool = groups
      .filter((g) => !g.leftOut && where.has(g.timetable))
      .map((g) => g.name);
    noteMixedKinds(name, decisions, ctx);
    const existing = ctx.camp.activities.get(name);
    if (existing) {
      compareActivity(name, cells, existing, ctx);
    } else {
      added.push(activityRecord(name, cells, pool, divisionOf, keyOf));
    }
  }
  return added;
}

/**
 * INGEST-2.19: an activity a file showed only by colour ("Blue = Swim" under the grid, its cells
 * blank on export) is asked, never read as free time without a word. "Add" brings it in as an
 * activity with no times yet (its cells stay empty, to place on the schedule); "Leave it out",
 * or no answer yet, adds nothing. A name the files also write in cells, or the camp has, is not
 * asked. Returns the activities added.
 */
function colourOnly(reading, usable, ctx) {
  const written = new Set(usable.map((p) => looseKey(p.text)));
  const added = [];
  const seen = new Set();
  for (const key of reading.colours || []) {
    const id = `colour|${key.name}`;
    if (
      seen.has(id) ||
      written.has(looseKey(key.name)) ||
      ctx.camp.activities.has(key.name)
    ) {
      continue;
    }
    seen.add(id);
    ctx.asks.push({ id, type: "colour", ...key });
    if (ctx.answers[id] === COLOUR_ADD) {
      added.push({
        kind: "activity",
        name: key.name,
        length: 1,
        lengthsVary: false,
        min: 0,
        max: 1,
        groupsAtOnce: 1,
        who: { keys: [], names: [] },
        place: null
      });
    }
  }
  return added;
}

/** Places named in the file: the camp's (matched by name), or new ones only if ticked. */
/** The most groups the file has at a place at once: how many must fit there. */
function groupsAtOncePer(usable) {
  const counts = new Map();
  for (const p of usable) {
    const places = p.partPlaces
      ? p.partPlaces.map((x) => x.place)
      : [p.place].filter(Boolean);
    for (const place of new Set(places)) {
      const key = `${place}|${p.week}|${p.day}|${p.timetable}|${p.blockIndex}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const most = new Map();
  for (const [key, n] of counts) {
    const place = key.split("|")[0];
    most.set(place, Math.max(most.get(place) || 1, n));
  }
  return most;
}

/** The places an item's cells name: its one place, or each one written (INGEST-2.33). */
function placesNamed(record) {
  return record.placesWritten || (record.place ? [record.place] : []);
}

function placesFor(records, existing, answers, usable) {
  const fits = groupsAtOncePer(usable);
  const deletions = deletionsIn(answers);
  const deleted = [];
  const camp = new Map(
    ((existing && existing.locations) || []).map((l) => [l.Name, l.Id])
  );
  const offered = [];
  const locations = [];
  // INGEST-2.18: each part of a split cell at its own room (electives.js splitPlaces).
  const parts = usable.flatMap((p) => p.partPlaces || []);
  // INGEST-2.33: a split cell's room counts for its activity as any cell's room does, in the
  // program the cell is in (a set time is one per program).
  for (const part of parts) {
    records
      .filter(
        (r) =>
          foldName(r.name) === foldName(part.name) &&
          (!r.timetable || r.timetable.index === part.timetable)
      )
      .forEach((r) => {
        const written = placesNamed(r);
        if (written.length === 0) {
          r.place = part.place;
        } else if (!written.includes(part.place)) {
          r.place = null;
          r.placesWritten = [...written, part.place];
        }
      });
  }
  const names = [...records.flatMap(placesNamed), ...parts.map((x) => x.place)];
  for (const name of [...new Set(names)].sort()) {
    if (camp.has(name)) {
      locations.push({
        name,
        key: camp.get(name),
        id: camp.get(name),
        isNew: false
      });
      continue;
    }
    const id = `place|${name}`;
    // Deleted on a setup screen before: not offered until brought back (Bring back ticks it).
    const gone = deletedAs(deletions, "Location", "", name);
    if (gone) {
      deleted.push({ key: gone, kind: "Location", name, program: "" });
      continue;
    }
    // INGEST-2.33: a place comes in only when the director ticks it, a room as any other.
    const ticked = answers[id] === "add";
    offered.push({
      id,
      name,
      ticked,
      // Each activity once, though it is a set time in several programs or blocks.
      usedBy: [
        ...new Set([
          ...records
            .filter((r) => placesNamed(r).includes(name))
            .map((r) => r.name),
          ...parts.filter((x) => x.place === name).map((x) => x.name)
        ])
      ]
    });
    if (ticked) {
      locations.push({
        name,
        key: `L|${name}`,
        id: null,
        isNew: true,
        groupsThatFit: fits.get(name) || 1
      });
    }
  }
  const keyOfPlace = new Map(locations.map((l) => [l.name, l.key]));
  // INGEST-2.33: an item written at two places, one or more of which come in, is asked which is
  // its usual one, in its program (a set time is one per program); none until the director
  // picks one of them.
  const programs = new Set(
    records.filter((r) => r.timetable).map((r) => r.timetable.name)
  );
  const asks = new Map();
  records.forEach((r) => {
    if (r.placesWritten) {
      const program = r.timetable && programs.size > 1 ? r.timetable.name : "";
      const id = `usualPlace|${r.name}${program ? `|${program}` : ""}`;
      const options = r.placesWritten.filter((p) => keyOfPlace.has(p));
      r.place = options.includes(answers[id]) ? answers[id] : null;
      if (options.length > 0) {
        asks.set(id, {
          type: "usualPlace",
          id,
          name: r.name,
          program,
          options
        });
      }
    }
    r.locationKey = keyOfPlace.get(r.place) || null;
  });
  return { offered, locations, deleted, asks: [...asks.values()] };
}

function leftOutNames(decisions) {
  return [
    ...new Set(
      decisions.filter((d) => d.leftOut && !d.deleted).map((d) => d.name)
    )
  ].sort();
}

/**
 * What the camp deleted before and this import leaves out (Greg, decision 45), each once:
 * [{ key (the remembered question, answered BRING_BACK to bring it back), kind, name, program }].
 */
function deletedItems(decisions, groups, timetables, places) {
  const all = [
    ...decisions
      .filter((d) => d.deleted)
      .map((d) => ({
        key: d.deleted.key,
        kind: d.deleted.kind,
        name: d.name,
        program: d.deleted.kind === "Activity" ? "" : d.timetable.name
      })),
    ...groups
      .filter((g) => g.deleted)
      .map((g) => ({
        key: g.deleted,
        kind: "Group",
        name: g.recordName,
        program: (timetables[g.timetable] || {}).name || ""
      })),
    ...timetables
      .filter((t) => t.deleted)
      .map((t) => ({
        key: t.deleted,
        kind: "Program",
        name: t.name,
        program: ""
      })),
    ...timetables.flatMap((t) =>
      t.blocks
        .filter((b) => b.deleted)
        .map((b) => ({
          key: b.deleted,
          kind: "TimeBlock",
          name: b.name,
          program: t.name
        }))
    ),
    ...places
  ];
  const byKey = new Map();
  all.forEach((item) => byKey.set(item.key, byKey.get(item.key) || item));
  return [...byKey.values()].sort(
    (a, b) => compareNames(a.name, b.name) || compareText(a.key, b.key)
  );
}

function notedList(usable, noted) {
  const result = new Map();
  for (const p of usable) {
    const kind = notedKind(noted, p.timetable, p.text);
    // Electives are set up (electives.js), not noted.
    if (kind && kind !== "E") {
      const entry = result.get(p.text) || {
        name: p.text,
        kind,
        days: new Set(),
        groups: new Set()
      };
      entry.days.add(p.day);
      entry.groups.add(p.group);
      result.set(p.text, entry);
    }
  }
  return [...result.values()]
    .map((e) => ({
      name: e.name,
      kind: e.kind,
      days: WEEKDAYS.filter((d) => e.days.has(d)),
      groups: e.groups.size
    }))
    .sort((a, b) => compareNames(a.name, b.name));
}

/**
 * Everything about one import, with the answers given so far.
 * input: { files, existing, terms, answers, layouts }.
 */
/**
 * Activity names still asked as similar ("Swim Return" / "Swim Returning"): Map(name -> Set of
 * the names it may be). Until answered they stay apart, but one may complete a division (rule 6).
 */
function unansweredSimilar(pairs, answers) {
  const similar = new Map();
  const add = (a, b) => similar.set(a, (similar.get(a) || new Set()).add(b));
  for (const pair of pairs) {
    if (pair.kind === "activity" && !pair.existing && !answers[pair.id]) {
      add(pair.a, pair.b);
      add(pair.b, pair.a);
    }
  }
  return similar;
}

/**
 * The days set times leave out of "every day": the noted special days, and each week's day with
 * its own time blocks (INGEST-4.3), which comes in as a special day.
 */
function withOwnDays(specialDays, timetables) {
  const result = new Map(specialDays);
  timetables.forEach((t) =>
    (t.ownDays || []).forEach((o) =>
      result.set(`${t.index}|${o.week}|${o.day}`, true)
    )
  );
  return result;
}

/**
 * WEEK-2.6: what each number a file said its days by became ({ number, day }), and whether the
 * save makes the season say its days by number: a season with no weeks and no programs yet,
 * named so far. A season with either keeps its own way of saying days.
 */
function dayNumbersFor(reading, existing) {
  const season = (existing && existing.season) || {};
  const numbered = Boolean(season[FIELD.Season.NumberedDays]);
  const empty =
    !((existing && existing.weeks) || []).length &&
    !((existing && existing.programs) || []).length;
  const dayNumbers = reading.dayNumbers.map((number) => ({
    number,
    day: weekdayNumbered(number)
  }));
  return {
    dayNumbers,
    numberDays: dayNumbers.length > 0 && !numbered && empty,
    numberedSeason: numbered
  };
}

export function buildProposal(input) {
  const answers = input.answers || {};
  const reading = readImport(input);
  const programs = mapPrograms(reading, input.existing, answers);
  const people = mapGroups(
    reading,
    programs.timetables,
    input.existing,
    answers
  );
  const { usable, leftOut } = usablePlacements(
    reading,
    programs.timetables,
    people.groups
  );
  // INGEST-2.9: a new group here only for the morning (or the afternoon).
  const availability = readAvailability(
    usable,
    programs.timetables,
    people.groups,
    answers
  );
  const camp = campItems(input.existing);
  const deletions = deletionsIn(answers);
  // Electives first (slice E9): an elective set is not a fixed, recurring or activity name.
  const electives = readElectives(usable, {
    who: people.groups.flatMap((g) => [g.name, g.division].filter(Boolean)),
    timetables: programs.timetables,
    terms: input.terms,
    answers,
    existing: input.existing,
    deletions,
    camp
  });
  const asSpecial = specialByAnswer(answers);
  const noted = notedNames(
    usable,
    programs.timetables,
    input.terms,
    electives.texts,
    asSpecial
  );
  const ctx = {
    camp,
    // Items an earlier import brought in, untouched since (ImportController.getImported).
    imported: new Set(input.imported || []),
    // Why an untouched item is still in use (ImportController.getImported): never removed.
    inUse: input.inUse || {},
    timetables: programs.timetables,
    answers,
    deletions,
    asks: [],
    notes: [...reading.notes, ...people.notes],
    updates: { fixed: [], recurring: [], activities: [] },
    specialDays: withOwnDays(noted.specialDays, programs.timetables),
    divisionOf: people.divisionOf,
    availability,
    baseOf: new Map(people.groups.map((g) => [g.name, g.base || g.name])),
    noted,
    similar: unansweredSimilar(reading.pairs, {
      ...reading.pairAnswers,
      ...answers
    })
  };
  // INGEST-3.17: spans as the save counts them, for comparing the file with the camp's own.
  ctx.spans = spansAsSaved({
    existing: input.existing,
    timetables: programs.timetables,
    groups: people.groups,
    availability
  });
  const decisions = decideKinds(usable, ctx);
  const keyOf = keysFor(people.groups, input.existing, reading.identities);
  // INGEST-3.11: a new recurring activity in a fixed activity's time block is asked about.
  let setTime = settleClashes(
    setTimeFrom(decisions, ctx, keyOf),
    decisions,
    usable,
    ctx,
    asSpecial
  );
  const activities = activitiesFrom(
    decisions,
    usable,
    people.groups,
    ctx,
    keyOf
  );
  // The offerings the sets read need, their activities, and the double periods linked.
  const electiveAdds = electiveRecords(electives, {
    timetables: programs.timetables,
    groups: people.groups,
    deletions,
    existing: input.existing,
    keyOf,
    divisionOf: new Map(people.groups.map((g) => [g.name, g.division])),
    activities,
    activityRecord,
    // INGEST-3.18: a set's time never covers a group on a trip.
    trips: tripCells(usable, noted)
  });
  activities.push(...electiveAdds.activities);
  activities.push(...colourOnly(reading, usable, ctx));
  const places = placesFor(
    [...setTime, ...activities],
    input.existing,
    answers,
    usable
  );
  // INGEST-3.17: each set time on exactly the blocks the file shows, as the save counts them.
  setTime = asTheSaveCounts(setTime, {
    existing: input.existing,
    timetables: programs.timetables,
    groups: people.groups,
    availability,
    updates: ctx.updates,
    notes: ctx.notes
  });
  // INGEST-3.16: every other clash the save would refuse is asked too, its answer applied.
  const refused = settleRefused(setTime, {
    existing: input.existing,
    timetables: programs.timetables,
    groups: people.groups,
    availability,
    updates: ctx.updates,
    locations: places.locations,
    decisions,
    answers,
    asked: new Set(ctx.asks.map((a) => a.id))
  });
  setTime = withDistinctKeys(refused.records);
  const proposal = {
    reading,
    usable,
    camp: ctx.camp,
    notedOf: noted,
    timetables: programs.timetables,
    groups: people.groups,
    availability,
    divisions: people.divisions,
    fixed: setTime.filter((r) => r.kind === "fixed"),
    recurring: setTime.filter((r) => r.kind === "recurring"),
    activities,
    locations: places.locations,
    offeredPlaces: places.offered,
    updates: ctx.updates,
    noted: notedList(usable, noted),
    electives,
    leftOutNames: leftOutNames(decisions),
    deleted: deletedItems(decisions, people.groups, programs.timetables, [
      ...places.deleted,
      ...electives.deleted,
      ...electiveAdds.deleted
    ]),
    leftOutCells: leftOut,
    notes: ctx.notes,
    asks: [
      ...programs.asks,
      ...people.asks,
      ...electives.asks,
      ...ctx.asks,
      ...refused.asks,
      ...places.asks
    ],
    decisions,
    ...dayNumbersFor(reading, input.existing)
  };
  const last = versionsFor(proposal, input);
  // INGEST-2.34: an activity whose cells name its weeks runs only in them.
  const written = weeksWritten(
    activities,
    setTime,
    usable,
    last.seasonWeeks.map((w) => ({
      Id: w.Id,
      Name: w.Name,
      filled: !!w.filled
    })),
    proposal.leftOutNames
  );
  // review.md INGEST-5.8: what an earlier import brought in that these files lack.
  proposal.missing = missingItems({
    existing: input.existing,
    imported: ctx.imported,
    inUse: ctx.inUse,
    answers,
    usable,
    decisions,
    electives,
    timetables: programs.timetables,
    versionUses: input.versionUses || {},
    versions: last.versions
  });
  return {
    ...proposal,
    versions: last.versions,
    unmatched: last.unmatched,
    noWeeks: last.noWeeks,
    // The weeks the import fills in are added when an activity's weeks name them too.
    fillWeeks:
      last.fillWeeks.length || !written.usesFilled
        ? last.fillWeeks
        : last.filledWeeks,
    specialDays: last.specialDays,
    notes: [...proposal.notes, ...last.notes, ...written.notes],
    asks: [...proposal.asks, ...last.asks]
  };
}

export { MS_PER_MINUTE, LEAVE_OUT };
