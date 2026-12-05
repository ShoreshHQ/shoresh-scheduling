/*
 * From a proposal to (1) the save the server makes, all or none, and (2) the lists the screens
 * show: what was found, what is new, what changes, what is left out and why, and what is noted
 * but not set up.
 */
import { article, listed } from "./engine.shoreshTerms.shoreshTerms.mjs";
import { spokenWeekday } from "./engine.shoreshDayNames.shoreshDayNames.mjs";
import { FIELD } from "./engine.shoreshSchema.shoreshSchema.mjs";
import { availabilityKey } from "./engine.shoreshImportEngine.availability.mjs";
import { broughtBack } from "./engine.shoreshImportEngine.deleted.mjs";
import { clock, hasClockTime, shortClock } from "./engine.shoreshImportEngine.text.mjs";
import { programDays } from "./engine.shoreshImportEngine.weeks.mjs";
import { dayList, nameList } from "./engine.shoreshImportEngine.questions.mjs";
import { compareNames, compareText } from "./engine.shoreshImportEngine.order.mjs";
import { partOfDay } from "./engine.shoreshNewRows.shoreshNewRows.mjs";

/** The highest place in order among records, by the records' own sort-order field. */
function maxSort(records, sortOrder) {
  return Math.max(0, ...(records || []).map((r) => r[sortOrder] || 0));
}

// A block ending at midnight ends at 24:00 (minutes after midnight).
const MIDNIGHT = 24 * 60;

/** INGEST-1.12: a program's blocks this import would save ending at midnight (24:00). */
function endingAtMidnight(t) {
  return t.blocks.filter(
    (b) =>
      !b.leftOut &&
      !b.untimed &&
      ((b.isNew && b.end >= MIDNIGHT) || (b.change && b.change.end >= MIDNIGHT))
  );
}

function midnightText(b) {
  return `“${b.name}” ends at midnight, and a time block ends by 11:59 PM. Nothing can be imported until it ends earlier in the file.`;
}

/**
 * INGEST-1.12: why Add stays off for this proposal though nothing failed, in the review's words,
 * or null: a block ending at midnight, which the save would refuse.
 */
export function whyAddWaits(proposal) {
  for (const t of usedTimetables(proposal)) {
    const [b] = endingAtMidnight(t);
    if (b) {
      return midnightText(b);
    }
  }
  return null;
}

function usedTimetables(proposal) {
  return proposal.timetables.filter((t) => !t.leftOut);
}

function programRecords(proposal, existing) {
  const base = ((existing && existing.programs) || []).length;
  let n = 0;
  return usedTimetables(proposal)
    .filter((t) => !t.program || t.addDays.length > 0)
    .map((t) => ({
      key: t.key,
      id: t.program ? t.program.id : null,
      name: t.name,
      // INGEST-4.17: a program only a single-day file's special day makes runs the season's
      // own days, never just that day.
      days: !t.program && t.oneDay ? programDays(existing) : t.days,
      sortOrder: t.program ? null : base + ++n
    }));
}

function blockRecords(proposal) {
  const result = [];
  for (const t of usedTimetables(proposal)) {
    const existingMax = t.program
      ? Math.max(0, ...t.program.blocks.map((b) => b.sortOrder))
      : 0;
    let n = 0;
    t.blocks.forEach((b) => {
      if (b.isNew) {
        result.push({
          key: `B|${t.key}|${b.fileKey}`,
          id: null,
          programKey: t.key,
          name: b.name,
          start: clock(b.start),
          end: clock(b.end),
          // INGEST-2.30: a new block a morning group is still here for is a morning block.
          partOfDay: b.partOfDay || partOfDay(b.start),
          sortOrder: existingMax + ++n
        });
      } else if (b.change) {
        // Only the times change: the block's name and part of day stay as the camp set them.
        result.push({
          key: b.id,
          id: b.id,
          start: clock(b.change.start),
          end: clock(b.change.end)
        });
      }
    });
  }
  return result;
}

function groupRecords(proposal, existing) {
  const programs = (existing && existing.programs) || [];
  const allGroups = programs.flatMap((p) =>
    (p.divisions || []).flatMap((d) => d.groups || [])
  );
  const base = maxSort(allGroups, FIELD.Group.SortOrder);
  const kept = proposal.groups.filter((g) => !g.leftOut);
  const added = kept
    .filter((g) => g.isNew)
    .sort((a, b) => a.order - b.order)
    .map((g, i) => ({
      key: g.key,
      id: null,
      divisionKey: g.divisionKey,
      name: g.recordName || g.name,
      // INGEST-2.9: here for part of the day (else the save's default, All day).
      ...(proposal.availability && proposal.availability.has(g.name)
        ? { availability: proposal.availability.get(g.name).availability }
        : {}),
      sortOrder: base + i + 1
    }));
  // A group the director chose to move to another division.
  const moved = kept
    .filter((g) => g.moveTo)
    .map((g) => ({ key: g.id, id: g.id, divisionKey: g.moveTo }));
  return [...added, ...moved];
}

function divisionRecords(proposal, existing) {
  const programs = (existing && existing.programs) || [];
  const used = new Set(
    proposal.groups.filter((g) => !g.leftOut).map((g) => g.divisionKey)
  );
  const count = new Map();
  return proposal.divisions
    .filter((d) => d.isNew && used.has(d.key))
    .map((d) => {
      const entry = programs.find((p) => p.program.Id === d.programKey);
      const base = entry
        ? maxSort(
            (entry.divisions || []).map((x) => x.division),
            FIELD.Division.SortOrder
          )
        : 0;
      count.set(d.programKey, (count.get(d.programKey) || 0) + 1);
      return {
        key: d.key,
        id: null,
        programKey: d.programKey,
        name: d.name,
        sortOrder: base + count.get(d.programKey),
        // DIV-1.1: the record that holds a group in no division (Division__c.NoDivision__c).
        ...(d.noDivision ? { noDivision: true } : {})
      };
    });
}

function activityRecords(proposal, existing) {
  const base = maxSort(
    existing && existing.activities,
    FIELD.Activity.SortOrder
  );
  const added = proposal.activities.map((a, i) => ({
    key: `A|${a.name}`,
    id: null,
    name: a.name,
    length: a.length,
    min: a.min,
    max: a.max,
    groupsAtOnce: a.groupsAtOnce,
    // INGEST-3.19: shared only within one division in the file.
    ...(a.sameDivision ? { sameDivision: true } : {}),
    locationKey: a.locationKey,
    who: a.who.keys,
    sortOrder: base + i + 1,
    // INGEST-2.34: the season's weeks it is off (Ids, or keys of weeks this import adds).
    ...(a.offWeeks ? { offWeeks: a.offWeeks } : {})
  }));
  const changed = proposal.updates.activities.map((u) => ({
    key: u.id,
    id: u.id,
    length: u.length,
    ...(u.auto ? { auto: true, name: u.name } : {})
  }));
  return [...added, ...changed];
}

function setTimeRecords(records, updates, withDays) {
  const added = records.map((r) => ({
    key: r.key,
    id: null,
    programKey: r.programKey,
    name: r.name,
    blockKey: r.blockKey,
    length: r.length,
    locationKey: r.locationKey,
    ...(withDays ? { days: r.days, who: r.who.keys } : {}),
    ...(r.earlyDay ? { earlyDay: r.earlyDay, earlyBlocks: r.earlyBlocks } : {})
  }));
  const changed = updates.map((u) => ({
    id: u.id,
    blockKey: u.blockKey,
    length: u.length,
    ...(withDays ? { days: u.days } : {}),
    ...(u.earlyDay ? { earlyDay: u.earlyDay, earlyBlocks: u.earlyBlocks } : {}),
    // review.md INGEST-5.7: made without asking, so the server checks it is still the import's.
    ...(u.auto ? { auto: true, name: u.name } : {})
  }));
  return [...added, ...changed];
}

/** The keys a "Read as" line answers with its one-click change. */
function readAsIds(proposal) {
  return [
    ...(proposal.decisions || []).map((d) => d.readAs),
    ...proposal.notes.map((n) => n.id),
    // INGEST-5.9: a group's part of the day.
    ...[...(proposal.availability || new Map()).keys()].map(availabilityKey)
  ].filter(Boolean);
}

/**
 * The answers to remember for this camp (Greg: exact answers, so a similar file does not ask
 * again), and those to forget: "Leave it out for now" means the next import asks again.
 */
function answersToKeep(proposal, answers) {
  const ids = new Set([
    ...proposal.reading.pairs.map((x) => x.id),
    // INGEST-2.31: one answer for three spellings or more.
    ...(proposal.reading.spellings || []).map((x) => x.id),
    ...proposal.reading.disagreements.map((x) => x.id),
    ...proposal.reading.groupAsks.map((x) => x.id),
    ...(proposal.reading.splitAsks || []).map((x) => x.id),
    ...proposal.reading.timeAsks.map((x) => x.id),
    ...proposal.asks.map((x) => x.id),
    ...proposal.offeredPlaces.map((x) => x.id),
    // A change made under "Read as" (review.md INGEST-5.1 to 5.4) is remembered like an answer.
    ...readAsIds(proposal)
  ]);
  const remember = [];
  const forget = [];
  // INGEST-5.14: an answer carried from another program key is remembered under today's.
  const carried = new Map(
    proposal.asks.filter((a) => a.carried).map((a) => [a.id, a.carried])
  );
  for (const id of [...ids].sort()) {
    const answer = answers[id] || carried.get(id);
    if (answer === "leaveOut") {
      forget.push(id);
    } else if (answer) {
      remember.push({ key: id, answer: String(answer) });
    }
  }
  // Brought back: the camp no longer remembers it as deleted.
  forget.push(...broughtBack(answers));
  return { remember, forget };
}

/**
 * What this import guessed rather than read outright, marked for a look on the setup screens
 * until the director says it looks right or changes it (Greg, decision 45; ADR 0006 §21). As on
 * the desktop (ruleProvenance.js, LocationsScreen.jsx, GroupsScreen.jsx): a new activity's times
 * a week and who can do it, a new place's groups that fit, and a new group's division when only
 * its file's name gave it. The server stores each with the value it saved (SetupGuesses).
 */
function guessedRecords(proposal) {
  return [
    // Who is a guess only when it names someone: "everyone" is every activity's starting point,
    // not something read into the file (coordinator, UX pass 2026-11-10), so an import marks one
    // field per activity, as the desktop's one dot per activity row.
    ...proposal.activities.map((a) => ({
      kind: "Activity",
      key: `A|${a.name}`,
      fields:
        a.who && a.who.keys && a.who.keys.length ? ["often", "who"] : ["often"]
    })),
    ...proposal.locations
      .filter((l) => l.isNew)
      .map((l) => ({ kind: "Location", key: l.key, fields: ["fits"] })),
    ...proposal.groups
      .filter((g) => !g.leftOut && g.isNew && g.divisionGuessed)
      .map((g) => ({ kind: "Group", key: g.key, fields: ["division"] })),
    // A double period read as a linked choice (slice E9): its periods are the guess.
    ...linkedChoices(proposal).map((c) => ({
      kind: "LinkedChoice",
      key: c.key,
      fields: ["periods"]
    }))
  ];
}

function linkedChoices(proposal) {
  return proposal.electives.sets.flatMap((s) => s.linked);
}

/**
 * The electives the file printed (slice E9): new sets, the offerings this import adds (proposed,
 * seats not filled in), and the linked choices its double periods make.
 */
function electiveLists(proposal) {
  const sets = proposal.electives.sets;
  return {
    // A new set with its time, when the file shows one (ADR 0027): its days, time block, last
    // block for a run of blocks (ELECT-7.5), and who it is for (ELECT-7.4; none: everyone).
    electiveSets: sets
      .filter((x) => x.isNew)
      .map((x) => ({
        key: x.key,
        id: null,
        name: x.name,
        ...(x.time
          ? {
              days: x.time.days,
              blockKey: x.time.blockKey,
              ...(x.time.lastBlockKey
                ? { lastBlockKey: x.time.lastBlockKey }
                : {}),
              who: x.time.who
            }
          : {})
      })),
    offerings: sets.flatMap((x) =>
      x.offerings.map((o) => ({
        key: o.key,
        id: null,
        name: o.activityName,
        setKey: o.setKey,
        activityKey: o.activityKey
      }))
    ),
    linkedChoices: linkedChoices(proposal).map((c) => ({
      key: c.key,
      id: null,
      name: c.name,
      setKey: c.setKey,
      offeringKey: c.offeringKey,
      sortOrder: c.sortOrder,
      times: c.times
    }))
  };
}

/**
 * The save, for ImportController.saveSetup: every record to add or change, in the order they
 * depend on each other. New records point at each other by key; existing ones by Id.
 */
export function planFor(proposal, existing, seasonId, extra = {}) {
  return {
    seasonId,
    files: (extra.fileNames || []).join(", ").slice(0, 255),
    // review.md INGEST-5.5: questions kept for later, and the files as read to answer them.
    open: extra.open || [],
    ...(extra.fileData ? { fileData: extra.fileData } : {}),
    ...answersToKeep(proposal, extra.answers || {}),
    // WEEK-2.6: a file saying its days by number makes a season with nothing in it say them so.
    numberDays: Boolean(proposal.numberDays),
    // The season's weeks filled from its dates first (it had none), as "Fill in weeks" makes them.
    fillWeeks: (proposal.fillWeeks || []).map((w) => ({
      start: w[FIELD.Week.StartDate],
      name: w.Name,
      days: w.days.join("+")
    })),
    versions: proposal.versions.map((v) => ({
      programKey: v.programKey,
      weekId: v.weekId,
      weekKey: v.weekKey,
      name: v.name,
      days: v.days
    })),
    // A week's day with its own blocks, as a special day on it (weeks.md INGEST-4.3).
    specialDays: (proposal.specialDays || []).map((d) => ({
      key: d.key,
      name: d.name,
      weekId: d.weekId,
      weekKey: d.weekKey,
      day: d.day,
      // INGEST-4.12: the same special day on that day of these weeks too.
      also: (d.also || []).map((w) => ({
        weekId: w.weekId,
        weekKey: w.weekKey
      })),
      grid: d.grid
    })),
    // review.md INGEST-5.8: what an earlier import brought in, removed as the director chose.
    removals: (proposal.missing || [])
      .filter((m) => m.answer === "remove")
      .map((m) => ({ id: m.id, name: m.name })),
    programs: programRecords(proposal, existing),
    timeBlocks: blockRecords(proposal),
    divisions: divisionRecords(proposal, existing),
    groups: groupRecords(proposal, existing),
    locations: proposal.locations
      .filter((l) => l.isNew)
      .map((l) => ({
        key: l.key,
        id: null,
        name: l.name,
        groupsThatFit: l.groupsThatFit
      })),
    activities: activityRecords(proposal, existing),
    fixedActivities: setTimeRecords(
      proposal.fixed,
      proposal.updates.fixed,
      false
    ),
    recurringActivities: setTimeRecords(
      proposal.recurring,
      proposal.updates.recurring,
      true
    ),
    ...electiveLists(proposal),
    guessed: guessedRecords(proposal)
  };
}

// ---------- what the screens list ----------

function blockText(b) {
  return b.start === null
    ? b.name
    : `${b.name} (${shortClock(b.start)}–${shortClock(b.end)})`;
}

function timesAWeek(a, t) {
  const range = a.min === a.max ? `${a.max}` : `${a.min}–${a.max}`;
  const parts = [`${range} ${article(t.sIn("Week"))}`];
  if (a.length > 1) {
    parts.push(`${a.length} ${t.pIn("TimeBlock")} long`);
  }
  if (a.groupsAtOnce > 1) {
    // INGEST-3.19: shared only within one division, said as the Activities screen's column says it.
    parts.push(
      `${a.groupsAtOnce} ${t.pIn("Group")} at once${a.sameDivision ? `, same ${t.sIn("Division")} only` : ""}`
    );
  }
  parts.push(a.who.names.length ? `${nameList(a.who.names)} only` : "everyone");
  // INGEST-2.33: only a place that comes in (the camp's, or ticked) is said.
  if (a.locationKey) {
    parts.push(a.place);
  }
  return parts.join(" · ");
}

function fixedText(r) {
  const block = r.timetable.blocks[r.block];
  const span =
    r.length > 1
      ? ` to ${r.timetable.blocks[r.block + r.length - 1].name}`
      : "";
  return `${block.name}${span}, every day`;
}

/** Names in the file the camp already has as this kind (each once): "already set up". */
function matched(proposal, kind) {
  const names = proposal.decisions
    .filter((d) => d.existing && d.kind === kind && !d.leftOut)
    .map((d) => d.name);
  return [...new Set(names)].map((name) => ({
    key: `matched|${name}`,
    name,
    detail: "",
    tag: "already set up"
  }));
}

const NOTED_KINDS = {
  E: "Elective",
  D: "SpecialDay",
  S: "SpecialEvent",
  T: "Trip"
};

/**
 * What the preview shows, kind by kind: [{ key, title, items: [{ key, name, detail, tag }] }],
 * each item tagged "new", "already set up", "changes", or "left out".
 */
export function foundLists(proposal, t) {
  const tag = (isNew) => (isNew ? "new" : "already set up");
  const timetables = usedTimetables(proposal);
  const lists = [
    {
      key: "programs",
      title: t.p("Program"),
      items: timetables.map((x) => ({
        key: x.key,
        name: x.name,
        detail: dayList(x.days),
        tag: tag(!x.program)
      }))
    },
    {
      key: "timeBlocks",
      title: t.p("TimeBlock"),
      items: timetables.flatMap((x) =>
        x.blocks.map((b) => ({
          key: `${x.key}|${b.fileKey}`,
          name: blockText(b),
          detail: timetables.length > 1 ? x.name : "",
          tag: b.deleted
            ? "deleted before"
            : b.leftOut || b.untimed
              ? "left out"
              : b.change
                ? "changes"
                : tag(b.isNew)
        }))
      )
    },
    {
      key: "groups",
      title: t.p("Group"),
      items: proposal.groups.map((g) => ({
        key: g.name,
        name: g.name,
        detail: g.division || "",
        tag: g.deleted
          ? "deleted before"
          : g.leftOut
            ? "left out"
            : tag(g.isNew)
      }))
    },
    {
      key: "fixedActivities",
      title: t.p("FixedActivity"),
      items: [
        ...proposal.fixed.map((r) => ({
          key: `${r.programKey}|${r.name}`,
          name: r.name,
          detail: fixedText(r),
          tag: "new"
        })),
        ...matched(proposal, "fixed")
      ]
    },
    {
      key: "recurringActivities",
      title: t.p("RecurringActivity"),
      items: [
        ...proposal.recurring.map((r, i) => ({
          key: `${r.programKey}|${r.name}|${i}`,
          name: r.name,
          detail: `${r.timetable.blocks[r.block].name} on ${dayList(r.days)}, ${r.who.names.length ? nameList(r.who.names) : "everyone"}`,
          tag: "new"
        })),
        ...matched(proposal, "recurring")
      ]
    },
    {
      key: "activities",
      title: t.p("Activity"),
      items: [
        ...proposal.activities.map((a) => ({
          key: a.name,
          name: a.name,
          detail: timesAWeek(a, t),
          tag: "new"
        })),
        ...matched(proposal, "activity")
      ]
    },
    {
      key: "noted",
      title: "Not set up yet",
      items: proposal.noted.map((n) => ({
        key: n.name,
        name: n.name,
        detail: `${t.s(NOTED_KINDS[n.kind])}, ${dayList(n.days)}, ${n.groups} ${n.groups === 1 ? t.sIn("Group") : t.pIn("Group")}`,
        tag: "noted"
      }))
    }
  ];
  return lists.filter((list) => list.items.length > 0);
}

const UNPLACED_WHY = {
  leftOut: () => "left out for now",
  deleted: () => "deleted before; not brought back",
  groupDeleted: (t) =>
    `its ${t.sIn("Group")} was deleted before; not brought back`,
  blockDeleted: (t) =>
    `its ${t.sIn("TimeBlock")} was deleted before; not brought back`,
  programDeleted: (t) =>
    `its ${t.sIn("Program")} was deleted before; not brought back`,
  programLeftOut: (t) => `its ${t.sIn("Program")} is left out`,
  groupLeftOut: (t) => `its ${t.sIn("Group")} is left out`,
  blockLeftOut: (t) => `its ${t.sIn("TimeBlock")} is left out or has no times`,
  dayNotRun: (t) => `its ${t.sIn("Program")} does not run that day`,
  dayNotInWeek: (t) => `that ${t.sIn("Week")} has no such day`,
  specialDayClash: (t) =>
    `another ${t.sIn("Program")} has its own times that day too, and a day holds one ${t.sIn("SpecialDay")}`,
  ownDayLeftOut: () => "that day's own times were left out for now",
  differsByWeek: (t) =>
    `it differs from ${t.sIn("Week")} to ${t.sIn("Week")}, and one ${t.sIn("SpecialDay")} has the same schedule every ${t.sIn("Week")}`,
  specialDayTaken: (t) =>
    `that day already has ${article(t.sIn("SpecialDay"))}, which is kept`,
  weekLeftOut: (t) => `no ${t.sIn("Week")} was chosen for it`,
  noWeeks: (t) => `the ${t.sIn("Season")} has no ${t.pIn("Week")} yet`,
  twoAtOnce: () => "something else is already in that cell",
  sameWeek: (t) =>
    `another ${t.sIn("Week")} of the files went to the same ${t.sIn("Week")}`
};

/**
 * Placements not in last year's version, by name and reason: [{ key, name, count, where, why }],
 * "where" naming up to three of them ("Bunk 3, Tuesday, Period 2").
 */
export function unplacedLines(proposal, t) {
  const groups = new Map();
  for (const p of proposal.unmatched) {
    const key = `${p.text}|${p.why}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        name: p.text,
        count: 0,
        where: [],
        why: UNPLACED_WHY[p.why](t)
      });
    }
    const entry = groups.get(key);
    entry.count++;
    if (entry.where.length < 3) {
      entry.where.push(`${p.group}, ${spokenWeekday(p.day)}, ${p.block}`);
    }
  }
  return [...groups.values()]
    .map((entry) => ({ ...entry, whereText: entry.where.join("; ") }))
    .sort((a, b) => compareNames(a.name, b.name) || compareText(a.why, b.why));
}

/** Things the director should know that are not questions: [{ key, text }]. */
/** Why an always-together division stays as its bunks (rule 8), as the note says it. */
const KEPT = {
  existing: "but the camp already has them, so they stay as they are",
  name: "but another group in the files has their division's name, so they stay as they are",
  remembered: "but an answer about them is remembered, so they stay as they are"
};

/** INGEST-2.34: "Water Slide runs in Weeks 2, 4 and 5." and its other notes. */
function weeksText(n, t) {
  const weeks = `${n.weeks && n.weeks.length === 1 ? t.s("Week") : t.p("Week")} ${listed((n.weeks || []).map(String))}`;
  if (n.type === "weeksRunsIn") {
    return `${n.name} runs in ${weeks}.`;
  }
  if (n.type === "weeksUnknown") {
    return `${n.name}: the files name ${weeks}, which the ${t.sIn("Season")} doesn't have.`;
  }
  if (n.type === "weeksSetTime") {
    return `${n.name} is at a set time, so it runs every ${t.sIn("Week")}.`;
  }
  if (n.type === "weeksAsIs") {
    return `${n.name}: the files name ${weeks}; its ${t.pIn("Week")} stay as they are.`;
  }
  return `${n.name} runs every ${t.sIn("Week")}: the files have it in other ${t.pIn("Week")} too.`;
}

// INGEST-2.29: how many cells with their own times the note names.
const TIMED_SHOWN = 3;

export function importNotes(proposal, t) {
  const notes = [];
  const r = proposal.reading;
  r.unread.forEach((u) =>
    notes.push({
      key: `unread|${u.file}|${u.sheet}`,
      text: `${u.file}, ${u.sheet}: no schedule found on this sheet, so nothing was read from it.`
    })
  );
  // INGEST-2.7: a line read as no page's name or schedule ("DRAFT v3"), once.
  (r.skipped || []).forEach((line) =>
    notes.push({ key: `skipped|${line}`, text: `“${line}” was left out.` })
  );
  // INGEST-2.29: the times written in cells, which are read in their rows' blocks.
  const timed = r.timedCells || [];
  if (timed.length > 0) {
    const shown = timed.slice(0, TIMED_SHOWN).map((cell) => `“${cell}”`);
    const more = timed.length - shown.length;
    notes.push({
      key: "timedCells",
      text: `Times written in cells are not kept; each is in its row's ${t.sIn("TimeBlock")}: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`
    });
  }
  (r.oneName || []).forEach((x) =>
    notes.push({
      key: `oneName|${x.file}|${x.text}|${x.blocks}`,
      text: `${x.file}: “${x.text}” is over ${x.blocks} ${t.pIn("TimeBlock")} without a line for each, so it is one ${t.sIn("Activity")} over ${x.blocks === 2 ? "both" : "them all"}.`
    })
  );
  r.pages
    .filter((p) => p.noDay)
    .forEach((p) =>
      notes.push({
        key: `noday|${p.key}`,
        text: `${p.file}, ${p.sheet}: it does not say which day it is, so nothing was read from it. Put the day in the sheet's name or title.`
      })
    );
  for (const x of usedTimetables(proposal)) {
    x.blocks
      .filter((b) => b.untimed)
      .forEach((b) =>
        notes.push({
          key: `untimed|${x.key}|${b.fileKey}`,
          text: `${b.name} has no times in the file, so it is left out with what is in it. Add it on the ${t.p("TimeBlock")} screen.`
        })
      );
    // INGEST-1.12: a block ending at midnight can't be saved; said before Add, as the save says it.
    endingAtMidnight(x).forEach((b) =>
      notes.push({
        key: `midnight|${x.key}|${b.fileKey}`,
        text: midnightText(b)
      })
    );
    x.blocks
      .filter((b) => b.isNew && b.readAsMorning)
      .forEach((b) =>
        notes.push({
          key: `morning|${x.key}|${b.fileKey}`,
          text: `${b.name} has no AM or PM in the file and comes before the rest of the day, so it is read as ${shortClock(b.start)}\u2013${shortClock(b.end)} in the morning.`
        })
      );
    x.blocks
      .filter((b) => b.isNew && b.guessedEnd)
      .forEach((b) =>
        notes.push({
          key: `end|${x.key}|${b.fileKey}`,
          text: `${b.name}: the file gives no end time, so it ends at ${shortClock(b.end)}, as long as the other ${t.pIn("TimeBlock")}. Change it on the ${t.p("TimeBlock")} screen if that is wrong.`
        })
      );
  }
  // INGEST-2.30: an afternoon block read as morning, as the groups here mornings are here for it.
  const lateFor = new Map();
  for (const [group, a] of proposal.availability || []) {
    if (a.availability === "MorningOnly") {
      (a.late || []).forEach((x) =>
        lateFor.set(x.block, [...(lateFor.get(x.block) || []), group])
      );
    }
  }
  for (const [block, groups] of lateFor) {
    const who = [...new Set(groups)].sort(compareText);
    // A block named by its times says them once.
    const named = hasClockTime(block.name)
      ? block.name
      : `${block.name} (${shortClock(block.start)}\u2013${shortClock(block.end)})`;
    notes.push({
      key: `lateMorning|${block.fileKey}|${block.name}`,
      text: `${named} is read as morning: ${who.join(", ")} ${who.length === 1 ? "is" : "are"} here for it and then go${who.length === 1 ? "es" : ""} home.`
    });
  }
  // INGEST-3.13: a group with no Lunch in the file on a day has its division's, or its own.
  const lunchFor = new Map();
  proposal.recurring.forEach((item) =>
    (item.lunchFor || []).forEach((g) =>
      lunchFor.set(item.name, new Set([...(lunchFor.get(item.name) || []), g]))
    )
  );
  for (const [name, groups] of lunchFor) {
    const who = [...groups].sort(compareText);
    notes.push({
      key: `lunchFor|${name}`,
      text: `${who.join(", ")} ${who.length === 1 ? "has" : "have"} no ${name} in the file, so ${who.length === 1 ? "it has" : "they have"} ${who.length === 1 ? "its" : "their"} ${t.sIn("Division")}'s ${name} then, or ${who.length === 1 ? "its" : "their"} own of another day.`
    });
  }
  proposal.activities
    .filter((a) => a.lengthsVary)
    .forEach((a) =>
      notes.push({
        key: `length|${a.name}`,
        text: `${a.name} runs for different lengths in the file; it is set up as ${a.length} ${a.length === 1 ? t.sIn("TimeBlock") : t.pIn("TimeBlock")}, the length it has most often.`
      })
    );
  // INGEST-4.14: a single-day file comes in as a special day on its day.
  proposal.notes
    .filter((n) => n.type === "oneDay")
    .forEach((n) =>
      notes.push({
        key: `oneDay|${n.files.join("|")}`,
        text: `${n.files.join(", ")} looks like a single-day schedule, so it comes in as ${article(t.sIn("SpecialDay"))} on ${n.day}, with its own times.`
      })
    );
  // INGEST-3.17: a set time on the blocks the file shows, around the camp's own block between.
  proposal.notes
    .filter((n) => n.type === "aroundCampBlock")
    .forEach((n) =>
      notes.push({
        key: `aroundCamp|${n.program}|${n.name}`,
        text: `${n.name} is set up at ${nameList(n.at)} in ${n.program}, around ${nameList(n.camp)}, which the file doesn't show.`
      })
    );
  proposal.notes
    .filter((n) => n.type === "changeOverCampBlock")
    .forEach((n) =>
      notes.push({
        key: `changeOverCamp|${n.program}|${n.name}`,
        text: `${n.name}'s time in the file runs over a ${t.sIn("TimeBlock")} of ${n.program} the file doesn't show, so it stays as it is.`
      })
    );
  proposal.notes
    .filter((n) => n.type === "kindDiffers")
    .forEach((n) =>
      notes.push({
        key: `kind|${n.name}`,
        text: `${n.name} is already set up as ${n.kind === "fixed" ? t.sIn("FixedActivity") : t.sIn("RecurringActivity")} in ${n.program}, but the file has it at other times. It stays as it is.`
      })
    );
  // INGEST-2.34: the weeks an activity's cells name, said in camp words.
  proposal.notes
    .filter((n) => String(n.type || "").startsWith("weeks"))
    .forEach((n) =>
      notes.push({
        key: `${n.type}|${n.name}`,
        text: weeksText(n, t)
      })
    );
  // INGEST-2.20: a name written with emoji is read without them, the emoji kept here.
  proposal.notes
    .filter((n) => n.type === "emoji")
    .forEach((n) =>
      notes.push({
        key: `emoji|${n.emoji}|${n.name}`,
        text: `${n.emoji} ${n.name} is read as ${n.name}.`
      })
    );
  // names-and-divisions.md rules 1-3 are listed under "Read as" (review.md INGEST-5.2, 5.3).
  proposal.notes
    .filter((n) => n.type === "oneGroup")
    .forEach((n) =>
      notes.push({
        key: `oneGroup|${n.group}`,
        text: `${n.bunks.join(", ")} always do the same thing at the same time, ${KEPT[n.kept] || `so ${n.group} is set up as one ${t.sIn("Group")}`}.`
      })
    );
  // weeks.md INGEST-4.3: listed under "Read as" (review.md INGEST-5.4).
  // weeks.md INGEST-4.6: the camp's own special day on that day wins.
  // INGEST-4.16: a single-day file's special day over the week file's own day.
  proposal.notes
    .filter((n) => n.type === "underneath")
    .forEach((n) =>
      notes.push({
        key: `underneath|${n.name}`,
        text: `${n.name} is ${article(t.sIn("SpecialDay"))}; the week file's ${n.day} stays underneath.`
      })
    );
  proposal.notes
    .filter((n) => n.type === "specialDayTaken")
    .forEach((n) =>
      notes.push({
        key: `specialDayTaken|${n.week}|${n.day}`,
        text: `${n.week}'s ${n.day} already has ${n.name}, so the file's ${n.day} was left out.`
      })
    );
  // weeks.md INGEST-4.7: a date of numbers only, read the one way that lands in a week.
  proposal.notes
    .filter((n) => n.type === "dateOrder")
    .forEach((n) =>
      notes.push({
        key: `dateOrder|${n.label}`,
        text: `${n.label} is read as ${n.date}, in ${n.week}: read the other way round, it is in none of the ${t.pIn("Week")}.`
      })
    );
  // weeks.md INGEST-4.5: "Session 2" read as the season's second week.
  proposal.notes
    .filter((n) => n.type === "sessionWeek")
    .forEach((n) =>
      notes.push({
        key: `sessionWeek|${n.label}`,
        text: `${n.label} is read as ${n.week}: the ${t.pIn("Week")} are numbered.`
      })
    );
  proposal.notes
    .filter((n) => n.type === "otherProgram")
    .forEach((n) =>
      notes.push({
        key: `program|${n.group}`,
        text: `${n.group} is in ${n.program}, not ${n.to}, so its schedule from these files is left out. Import its file on its own to add it to ${n.program}.`
      })
    );
  const kindWords = {
    activity: t.sIn("Activity"),
    fixed: t.sIn("FixedActivity"),
    recurring: t.sIn("RecurringActivity")
  };
  proposal.notes
    .filter((n) => n.type === "mixedKinds")
    .forEach((n) =>
      notes.push({
        key: `mixed|${n.name}`,
        text: `${n.name} is ${n.places.map((x) => `${article(kindWords[x.kind])} in ${x.program}`).join(" and ")}. Each is set up where it is.`
      })
    );
  for (const set of proposal.electives.sets) {
    set.unlinked.forEach((u) =>
      notes.push({
        key: `unlinked|${set.name}|${u.program}|${u.day}`,
        text: `${set.name} on ${u.day}: different ${t.pIn("Group")} hold it across different ${t.pIn("TimeBlock")}, so Shoresh can't link them. Each ${t.sIn("TimeBlock")} is chosen separately.`
      })
    );
    // INGEST-3.18: a group on a trip during the set is left out of who its time is for; every
    // group, and the set keeps no time.
    const onTrip = (set.time && set.time.leftOnTrip) || set.allOnTrip || [];
    if (onTrip.length) {
      const who = [...onTrip].sort(compareText);
      const one = who.length === 1;
      const trip = article(t.sIn("Trip"));
      notes.push({
        key: `setTrip|${set.name}`,
        text: set.time
          ? `${who.join(", ")} ${one ? "is" : "are"} on ${trip} during ${set.name} in the file, so ${set.name}'s time leaves ${one ? "it" : "them"} out.`
          : `${who.join(", ")} ${one ? "is" : "are"} on ${trip} during ${set.name} in the file, so ${set.name} has no time; put it in by hand.`
      });
    }
  }
  // Word walk W4: no explainers ("…added from its dates"): the weeks show on the tiles. What
  // isn't kept or imported is still said, in one factual line each, with what keeps it.
  if (
    !(proposal.fillWeeks || []).length &&
    proposal.noWeeks &&
    proposal.usable.length
  ) {
    notes.push({
      key: "noWeeks",
      text: `Last year's schedule is not kept as ${article(t.sIn("Version"))}: the ${t.sIn("Season")} has no ${t.pIn("Week")} yet. Add ${t.pIn("Week")} on the ${t.p("Week")} screen first to keep it.`
    });
  }
  if (proposal.activities.length) {
    notes.push({
      key: "rules",
      text: "Outdoors, rain plans and priority aren't imported: a schedule file doesn't have them."
    });
  }
  return notes;
}

/**
 * Undo an import, asked first (word walk W4): its button names the action, never "OK", and its
 * line says what really happens. files: the import's file names, or a count ("7 files").
 */
export function undoImportQuestion(files, lines) {
  return {
    heading: `Undo import of ${files || "the last file"}?`,
    lines: lines || [
      "What it added is removed, and what it changed goes back. What you edited since stays."
    ],
    confirmLabel: "Undo import"
  };
}

/**
 * What Undo last import did, in one message (desktop wording, LastImportUndo.jsx). added: what
 * the import added, each count with its kind ("2 Edot", "1 Track"), when the screen knows it;
 * without it no bare count is said (word walk W1: never "Removed 31 things").
 */
export function undoMessage(result, added) {
  const named = (added || []).filter(Boolean);
  const parts = [
    named.length
      ? `Import undone. Removed ${listed(named)} it added`
      : "Import undone. Removed what it added"
  ];
  if (result.restored) {
    parts[0] += ` and put back ${result.restored} it changed`;
  }
  parts[0] += ".";
  if (result.keptEdited && result.keptEdited.length) {
    parts.push(
      `Kept, because they were changed since: ${nameList(result.keptEdited, 6)}.`
    );
  }
  if (result.keptInUse && result.keptInUse.length) {
    parts.push(
      `Kept, because something else still uses them: ${nameList(result.keptInUse, 6)}.`
    );
  }
  if (result.gone && result.gone.length) {
    parts.push(
      `Not put back, because they were deleted since: ${nameList(result.gone, 6)}.`
    );
  }
  return parts.join(" ");
}
