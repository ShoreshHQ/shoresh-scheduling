/*
 * What each name becomes: a fixed activity, recurring activities, an activity, or something
 * noted but not set up (an elective, special day, special event, or trip). Names the camp
 * already has keep the kind they have (fixed, recurring, and activity are mutually exclusive);
 * where the file disagrees with them, the director is asked whether to change them.
 */
import { classifyName, notedKindByWords, specialDayNames } from "./engine.shoreshImportEngine.classify.mjs";
import { atCampIn } from "./engine.shoreshImportEngine.availability.mjs";
import { deletedActivity } from "./engine.shoreshImportEngine.deleted.mjs";
import { LEAVE_OUT } from "./engine.shoreshImportEngine.reading.mjs";
import { blocksOf } from "./engine.shoreshImportEngine.reading-constants.mjs";
import { looseKey, WEEKDAYS } from "./engine.shoreshImportEngine.text.mjs";
import { compareNames, compareNumbered } from "./engine.shoreshImportEngine.order.mjs";

// ---------- usable placements ----------

function blockIndexes(timetables) {
  const result = new Map();
  for (const t of timetables) {
    t.blocks.forEach((b, i) => result.set(`${t.index}|${b.fileKey}`, i));
  }
  return result;
}

/**
 * INGEST-4.10: the timetable's blocks a run covers, by the rows it spans on its own page. A
 * timetable holds a week's own day's blocks among its regular ones (INGEST-4.3), so a doubled
 * cell on another day never runs onto them, as counting on from its first block would.
 */
function coveredIndexes(p, t, indexes) {
  const ownDay = (t.ownDays || []).some(
    (o) => o.week === (p.week || "") && o.day === p.day
  );
  const found = (p.blockKeys || [])
    .map((key) => indexes.get(`${t.index}|${key}`))
    .filter((i) => i !== undefined && (ownDay || !t.blocks[i].ownDay));
  return found.length ? found : [indexes.get(`${t.index}|${p.blockKey}`)];
}

/** Placements that can be set up: their timetable, group, and time block are all kept. */
export function usablePlacements(reading, timetables, groups) {
  const keptGroups = new Set(
    groups.filter((g) => !g.leftOut).map((g) => g.name)
  );
  const indexes = blockIndexes(timetables);
  const usable = [];
  const leftOut = [];
  for (const p of reading.placements) {
    const t = timetables[p.timetable];
    const blockIndex = indexes.get(`${p.timetable}|${p.blockKey}`);
    const block = t && blockIndex !== undefined ? t.blocks[blockIndex] : null;
    const ok =
      t &&
      !t.leftOut &&
      keptGroups.has(p.group) &&
      block &&
      !block.leftOut &&
      !block.untimed;
    if (ok && t.days.includes(p.day)) {
      const blocks = coveredIndexes(p, t, indexes);
      // Its length is the blocks it covers, not the rows (another day's own rows between).
      usable.push({ ...p, blockIndex, blocks, span: blocks.length });
    } else {
      leftOut.push(p);
    }
  }
  return { usable, leftOut };
}

// ---------- noted, not set up ----------

/**
 * Names noted but not set up, with their kind, and the special days to leave out of "every day".
 * Electives (electives.js) are "E" here too, so nothing else decides them; an elective word that is
 * not one after all (the camp has it, or "Not electives") goes the usual way.
 */
function notedNames(usable, timetables, terms, electiveTexts, asSpecial) {
  const kinds = new Map();
  const specialDays = new Map();
  // "timetable index|name": answered a special day in that program only (INGEST-3.11).
  const answered = new Set();
  for (const p of usable) {
    const word = notedKindByWords(p.text, terms);
    const kind = electiveTexts.has(p.text) ? "E" : word === "E" ? null : word;
    if (kind) {
      kinds.set(p.text, kind);
    }
  }
  for (const t of timetables) {
    const cells = usable.filter(
      (p) => p.timetable === t.index && !kinds.has(p.text)
    );
    const special = specialDayNames(cells, t.groups.length, t.blocks.length);
    // INGEST-3.11: a name answered "special day" (clashes.js specialByAnswer, "Program|Name") is
    // one in its own program, on the days the file has it there.
    const byAnswer = new Set(
      cells
        .filter((p) => asSpecial && asSpecial.has(`${t.name}|${p.text}`))
        .map((p) => p.text)
    );
    for (const name of new Set([...special, ...byAnswer])) {
      if (special.has(name)) {
        kinds.set(name, "D");
      } else {
        answered.add(`${t.index}|${name}`);
      }
      cells
        .filter((p) => p.text === name)
        .forEach((p) => specialDays.set(`${t.index}|${p.week}|${p.day}`, true));
    }
  }
  return { kinds, specialDays, answered };
}

/** What a name noted but not set up is in one timetable ("D", "E", "S", "T"), or undefined. */
function notedKind(noted, timetableIndex, text) {
  return (
    noted.kinds.get(text) ||
    (noted.answered.has(`${timetableIndex}|${text}`) ? "D" : undefined)
  );
}

/**
 * INGEST-3.18 (Greg 2026-12-05): where the file shows a group on a trip, "week|group|day|block",
 * so nothing set up is widened onto it.
 */
function tripCells(usable, noted) {
  return new Set(
    usable
      .filter((p) => notedKind(noted, p.timetable, p.text) === "T")
      .flatMap((p) =>
        blocksOf(p).map((b) => `${p.week}|${p.group}|${p.day}|${b}`)
      )
  );
}

/** "Off" and "away" cells: nothing scheduled for that group then. */
const OFF = /^(off|away|day off|absent|no camp|closed)$/;

/**
 * What is scheduled where: Map("week|group|day|block" -> name), leaving out noted names (trips,
 * special events) and off cells, which never break a fixed activity (rule 1).
 */
function busyMap(here, noted) {
  const busy = new Map();
  for (const p of here) {
    if (notedKind(noted, p.timetable, p.text) || OFF.test(looseKey(p.text))) {
      continue;
    }
    for (const b of blocksOf(p)) {
      busy.set(`${p.week}|${p.group}|${p.day}|${b}`, p.text);
    }
  }
  return busy;
}

function timetableFacts(t, usable, ctx) {
  const { specialDays, divisionOf } = ctx;
  const here = usable.filter((p) => p.timetable === t.index);
  const weeks = [...new Set(here.map((p) => p.week))].sort(compareNumbered);
  const daysByWeek = new Map(
    weeks.map((w) => [
      w,
      t.days.filter(
        (d) =>
          here.some((p) => p.week === w && p.day === d) &&
          !specialDays.has(`${t.index}|${w}|${d}`)
      )
    ])
  );
  const groups = [...new Set(here.map((p) => p.group))];
  const groupsByWeek = new Map(
    weeks.map((w) => [
      w,
      [...new Set(here.filter((p) => p.week === w).map((p) => p.group))]
    ])
  );
  const busy = busyMap(here, ctx.noted);
  // INGEST-3.13: where an event written in the file has a group away. Never a trip: INGEST-3.18
  // (Greg 2026-12-05), no Lunch is added on a trip.
  const away = new Set(
    here
      .filter((p) => {
        const kind = notedKind(ctx.noted, p.timetable, p.text);
        return kind && kind !== "T";
      })
      .flatMap((p) =>
        blocksOf(p).map((b) => `${p.week}|${p.group}|${p.day}|${b}`)
      )
  );
  const present = new Set(
    [...busy.keys()].map((k) => k.split("|").slice(0, 3).join("|"))
  );
  // INGEST-3.18: where the file shows a group on a trip.
  const trips = tripCells(here, ctx.noted);
  return {
    groups,
    groupsByWeek,
    divisionOf,
    daysByWeek,
    weeks,
    busy,
    away,
    trips,
    present,
    // INGEST-2.9: a group here for part of the day is away the other part, not a gap.
    atCamp: (group, block) => atCampIn(ctx.availability, t, group, block),
    similar: ctx.similar || new Map()
  };
}

// ---------- what the camp already has ----------

function campItems(existing) {
  const activities = new Map(
    ((existing && existing.activities) || []).map((a) => [a.Name, a])
  );
  const fixed = new Map();
  const recurring = new Map();
  for (const entry of (existing && existing.programs) || []) {
    (entry.fixedActivities || []).forEach((f) =>
      fixed.set(`${entry.program.Id}|${f.Name}`, f)
    );
    (entry.recurringActivities || []).forEach((r) =>
      recurring.set(`${entry.program.Id}|${r.Name}`, r)
    );
  }
  return { activities, fixed, recurring };
}

function existingKind(name, t, camp) {
  if (camp.activities.has(name)) {
    return "activity";
  }
  if (t.program && camp.fixed.has(`${t.program.id}|${name}`)) {
    return "fixed";
  }
  if (t.program && camp.recurring.has(`${t.program.id}|${name}`)) {
    return "recurring";
  }
  return null;
}

// ---------- one name ----------

/**
 * The kinds a name read without asking may be changed to (review.md INGEST-5.1): fixed only
 * when everyone holds it at one time, recurring only when it has a set-time pattern; an
 * activity always.
 */
export function kindsThatFit(decided) {
  const kinds = [];
  if (
    decided.verdict === "fixed" ||
    (decided.fixedShaped && decided.patterns.length)
  ) {
    kinds.push("fixed");
  }
  if (decided.patterns.length) {
    kinds.push("recurring");
  }
  kinds.push("activity");
  return kinds;
}

function verdictFor(name, t, facts, decided, ctx) {
  const known = existingKind(name, t, ctx.camp);
  if (known) {
    return { ...decided, kind: known, existing: true };
  }
  // Deleted on a setup screen before: left out, not asked about, until brought back.
  const gone = deletedActivity(ctx.deletions, t.name, name);
  if (gone) {
    return {
      ...decided,
      kind: decided.verdict === "ask" ? "activity" : decided.verdict,
      leftOut: true,
      deleted: gone
    };
  }
  // INGEST-4.3, 4.14: a special day's own blocks are never the program's, so nothing is fixed or
  // recurring at them; a name only there is an activity of that day, as the special-schedule
  // import makes them (SpecialScheduleImport).
  const patterns = decided.patterns || [];
  const regular = patterns.filter((p) => !t.blocks[p.block]?.ownDay);
  if (patterns.length && !regular.length) {
    return { ...decided, patterns: [], kind: "activity" };
  }
  decided = { ...decided, patterns: regular };
  const several = ctx.timetables.filter((x) => !x.leftOut).length > 1;
  const id = `kind|${name}${several ? `|${t.name}` : ""}`;
  const given = kindAnswer(
    ctx.answers,
    id,
    name,
    several ? t.name : null,
    t.name
  );
  if (decided.verdict !== "ask") {
    // review.md INGEST-5.1: read without asking, and listed under "Read as" with a one-click
    // change; a change that fits the name's pattern is the director's.
    const changed = given;
    const kind =
      changed && kindsThatFit(decided).includes(changed)
        ? changed
        : decided.verdict;
    return { ...decided, kind, readAs: id, several };
  }
  ctx.asks.push({
    id,
    type: "kind",
    name,
    program: t.name,
    several,
    facts: decided,
    timetable: t,
    timetableFacts: facts,
    ...(given && !ctx.answers[id] ? { carried: given } : {})
  });
  const answer = given;
  return {
    ...decided,
    kind: answer || "activity",
    asked: id,
    leftOut: answer === LEAVE_OUT
  };
}

/**
 * INGEST-5.14: a kind answer given before the programs changed. The key names the program only
 * when there are several ("kind|Lunch|Main"); leaving one program out made it "kind|Lunch" and the
 * answer was dropped without a word. With one program left, the answer given for that same
 * program is kept; with several, a one-program answer can't tell which program it was for and is
 * asked again. The desktop keeps every other answer when one changes (ImportScreen.jsx).
 */
function kindAnswer(answers, id, name, program, only) {
  if (answers[id]) {
    return answers[id];
  }
  return program ? undefined : answers[`kind|${name}|${only}`];
}

/** The cells of each name in one timetable, names in order: [[name, cells]]. */
function cellsByName(usable, t, noted) {
  const byName = new Map();
  for (const p of usable.filter(
    (x) => x.timetable === t.index && !notedKind(noted, t.index, x.text)
  )) {
    if (!byName.has(p.text)) {
      byName.set(p.text, []);
    }
    byName.get(p.text).push(p);
  }
  return [...byName].sort((a, b) => compareNames(a[0], b[0]));
}

function oneDay(facts) {
  return new Set([...facts.daysByWeek.values()].flat()).size <= 1;
}

function sameSlot(a, b) {
  const at = (r, p) => `${r.timetable.blocks[p.block].start}|${p.length}`;
  const theirs = new Set(b.patterns.map((p) => at(b, p)));
  return a.patterns.every((p) => theirs.has(at(a, p)));
}

/**
 * Rule 4's two days of evidence may come from the same groups' other timetable: everyone at one
 * time on a one-day timetable is fixed when the name is fixed at that time in another timetable
 * that has those groups (a Friday read as a program of its own). baseOf: Map(group -> the group it
 * is in every program).
 */
function withOtherDays(results, baseOf) {
  const base = (g) => (baseOf && baseOf.get(g)) || g;
  return results.map((r) => {
    if (
      r.kind !== "recurring" ||
      r.existing ||
      !r.fixedShaped ||
      !oneDay(r.facts)
    ) {
      return r;
    }
    const fixedElsewhere = results.some(
      (o) =>
        o.timetable !== r.timetable &&
        o.name === r.name &&
        o.kind === "fixed" &&
        r.facts.groups.every((g) =>
          o.facts.groups.map(base).includes(base(g))
        ) &&
        sameSlot(r, o)
    );
    return fixedElsewhere ? { ...r, kind: "fixed", verdict: "fixed" } : r;
  });
}

/** Each name in each timetable: { name, timetable, kind, patterns, strays, existing, leftOut }. */
export function decideKinds(usable, ctx) {
  const results = [];
  for (const t of ctx.timetables.filter((x) => !x.leftOut)) {
    const facts = timetableFacts(t, usable, ctx);
    const named = cellsByName(usable, t, ctx.noted);
    const decided = named.map(([name, cells]) => [
      name,
      classifyName(cells, facts)
    ]);
    decided.forEach(([name, d], i) => {
      results.push({
        name,
        timetable: t,
        facts,
        cells: named[i][1],
        ...verdictFor(name, t, facts, d, ctx)
      });
    });
  }
  return withOtherDays(results, ctx.baseOf);
}

// ---------- records ----------

function mostCommon(values) {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

/**
 * Where an item is: its one place, or none (INGEST-2.33: written at two places or more, the
 * places as first written, for the review to ask which is its usual one).
 */
function placesOf(cells) {
  const places = [...new Set(cells.map((c) => c.place).filter(Boolean))];
  return places.length > 1
    ? { place: null, placesWritten: places }
    : { place: places[0] || null };
}

export function blockRecordKey(t, index) {
  const block = t.blocks[index];
  return block.id || `B|${t.key}|${block.fileKey}`;
}

/**
 * Who a pattern covers: everyone ([]), whole divisions, or the groups by name. Also who a new
 * elective set's time is for (electives.js, ELECT-7.4).
 */
export function whoOf(groups, facts, keyOf, programKey) {
  if (
    groups.length === facts.groups.length &&
    keyOf.coveredBy(programKey, groups)
  ) {
    return { keys: [], names: [] };
  }
  const divisions = [...new Set(groups.map((g) => facts.divisionOf.get(g)))];
  const whole =
    divisions.every(
      (d) =>
        // DIV-1.1: groups in no division are no division together.
        d &&
        facts.groups
          .filter((g) => facts.divisionOf.get(g) === d)
          .every((g) => groups.includes(g))
    ) && groups.every((g) => keyOf.coveredBy(keyOf.divisionOf(g), groups));
  if (whole) {
    return {
      keys: [...new Set(groups.map((g) => keyOf.divisionOf(g)))],
      names: divisions
    };
  }
  return {
    keys: groups.map((g) => keyOf.group(g)),
    names: groups,
    byGroup: true
  };
}

/**
 * A new fixed activity's key: by name, and by its time block when the name is fixed at several
 * (Carpool in the morning and the afternoon).
 */
export function fixedKey(t, name, block) {
  return block === null ? `F|${t.key}|${name}` : `F|${t.key}|${name}|${block}`;
}

/**
 * CORE-3.7 from INGEST-4.13: the day a fixed activity at `block` starts earlier (a day ending
 * early) and by how many time blocks, or nothing.
 */
export function earlyOf(cells, block) {
  const early = cells.find((c) => c.early && c.blockIndex + c.early === block);
  return early ? { earlyDay: early.day, earlyBlocks: early.early } : {};
}

export function setTimeRecords(decision, keyOf) {
  const t = decision.timetable;
  const where = placesOf(decision.cells);
  if (decision.kind === "fixed") {
    const several = decision.patterns.length > 1;
    return decision.patterns.map((p) => ({
      kind: "fixed",
      key: fixedKey(t, decision.name, several ? p.block : null),
      name: decision.name,
      timetable: t,
      programKey: t.key,
      block: p.block,
      blockKey: blockRecordKey(t, p.block),
      length: p.length,
      ...earlyOf(decision.cells, p.block),
      ...where
    }));
  }
  return recurringPatterns(decision).map((p) =>
    recurringRecord(decision, keyOf, t, where, p)
  );
}

/**
 * A recurring activity's patterns as the import sets them up: its Lunch filled in (INGEST-3.13),
 * then never on a group's day the file shows it on a trip in its blocks (INGEST-3.18, Greg
 * 2026-12-05). A pattern read as everyone every day (rule 9's question answered "recurring")
 * loses each group's trip days; the groups left with the same days are one pattern.
 */
export function recurringPatterns(decision) {
  const patterns = withLunchFilled(decision);
  const trips = decision.facts && decision.facts.trips;
  if (!trips || trips.size === 0) {
    return patterns;
  }
  const week = decision.week;
  const result = [];
  for (const p of patterns) {
    const blocks = Array.from({ length: p.length }, (_, k) => p.block + k);
    const byDays = new Map();
    for (const g of p.groups) {
      const days = p.days.filter(
        (d) => !blocks.some((b) => trips.has(`${week}|${g}|${d}|${b}`))
      );
      if (days.length === 0) {
        continue;
      }
      const key = [...days].sort().join();
      if (!byDays.has(key)) {
        byDays.set(key, { days, groups: [] });
      }
      byDays.get(key).groups.push(g);
    }
    for (const { days, groups } of byDays.values()) {
      const lunchFor = (p.lunchFor || []).filter((g) => groups.includes(g));
      result.push({
        ...p,
        days,
        groups,
        lunchFor: lunchFor.length ? lunchFor : undefined
      });
    }
  }
  return result;
}

/**
 * INGEST-3.13 (coordinator's call 2026-11-27, Greg can change): groups at camp on a day the
 * file shows no Lunch for them, an event written over their Lunch's time block, have Lunch
 * that day there (never over a trip, INGEST-3.18, Greg 2026-12-05): in their division's Lunch there, or with their own Lunch's days widened. Only when
 * each is at camp in that block with nothing else there that day; no record is added. The
 * patterns, the one now having Lunch for them with lunchFor, said on the review. As they are for
 * anything not named Lunch.
 */
export function withLunchFilled(decision) {
  const facts = decision.facts;
  if (!/\blunch\b/i.test(decision.name) || !facts.present) {
    return decision.patterns;
  }
  const patterns = decision.patterns.map((p) => ({
    ...p,
    days: [...p.days],
    groups: [...p.groups]
  }));
  const week = decision.week;
  // Only a day some group has Lunch: a short Friday or a cookout day has none to fill.
  const days = [
    ...new Set([
      ...patterns.flatMap((p) => p.days),
      ...decision.cells.filter((c) => c.week === week).map((c) => c.day)
    ])
  ];
  const hasLunch = (g, d) =>
    patterns.some((p) => p.groups.includes(g) && p.days.includes(d));
  // The Lunch a group has most days first: its usual time, not a Friday's own.
  const byDays = [...patterns].sort((a, b) => b.days.length - a.days.length);
  for (const mine of byDays) {
    const blocks = Array.from(
      { length: mine.length },
      (_, k) => mine.block + k
    );
    // Each of its groups is at camp that day with no Lunch read or written, and at camp in its
    // block with nothing else there.
    const free = (d) =>
      mine.groups.every(
        (g) =>
          !hasLunch(g, d) &&
          facts.present.has(`${week}|${g}|${d}`) &&
          !decision.cells.some(
            (c) => c.group === g && c.day === d && c.week === week
          ) &&
          blocks.every(
            (b) =>
              facts.atCamp(g, b) &&
              !facts.busy.has(`${week}|${g}|${d}|${b}`) &&
              // An event written over it (a trip never, INGEST-3.18): a blank block is a group
              // gone home.
              !!facts.away &&
              facts.away.has(`${week}|${g}|${d}|${b}`)
          )
      );
    const missing = days.filter(free);
    if (missing.length === 0) {
      continue;
    }
    const widened = [...mine.days, ...missing].sort();
    const divisions = new Set(mine.groups.map((g) => facts.divisionOf.get(g)));
    const same = (p) =>
      p !== mine && p.block === mine.block && p.length === mine.length;
    // Its division's Lunch at the same time block on those days, else its own widened; one
    // record, never two alike.
    // Only a Lunch on exactly those days: one on more would give its groups a second Lunch
    // on a day they have one elsewhere.
    // Compared as sets of days: a pattern keeps its days in the order the files were read.
    const alike = patterns.filter(
      (p) => same(p) && [...p.days].sort().join() === widened.join()
    );
    const into =
      alike.find((p) =>
        p.groups.some((x) => divisions.has(facts.divisionOf.get(x)))
      ) || alike[0];
    if (into) {
      into.groups.push(...mine.groups);
      patterns.splice(patterns.indexOf(mine), 1);
    } else {
      mine.days = widened;
    }
    const target = into || mine;
    target.lunchFor = [...(target.lunchFor || []), ...mine.groups];
  }
  return patterns;
}

/**
 * INGEST-3.16: each set-time record once by its key. A run left after going around another item
 * (INGEST-3.11, 3.16) can be keyed as another record of its name is (the key names its block,
 * length and days, not its groups): the same groups twice is one record; other groups add their
 * names to its key, so the save is never sent a key twice (INGEST-1.12).
 */
export function withDistinctKeys(records) {
  const byKey = new Map();
  for (const r of records) {
    byKey.set(r.key, [...(byKey.get(r.key) || []), r]);
  }
  const groupsOf = (r) => [...(r.groups || [])].sort().join(",");
  const result = [];
  for (const same of byKey.values()) {
    const once = same.filter(
      (r, i) => same.findIndex((x) => groupsOf(x) === groupsOf(r)) === i
    );
    result.push(
      ...(once.length === 1
        ? once
        : once.map((r) => ({ ...r, key: `${r.key}|${groupsOf(r)}` })))
    );
  }
  return result;
}

function recurringRecord(decision, keyOf, t, where, p) {
  return {
    kind: "recurring",
    key: `R|${t.key}|${decision.name}|${p.block}|${p.length}|${p.days.join(",")}`,
    groups: p.groups,
    name: decision.name,
    timetable: t,
    programKey: t.key,
    block: p.block,
    blockKey: blockRecordKey(t, p.block),
    length: p.length,
    days: WEEKDAYS.filter((d) => p.days.includes(d)),
    who: whoOf(p.groups, decision.facts, keyOf, t.key),
    ...where,
    lunchFor: p.lunchFor
  };
}

/**
 * One activity from every placement of its name: how long it runs (the length it has most
 * often), how many times a week each group had it (fewest and most, counting none for a group
 * that could do it and did not), how many groups at once, whether only one division's groups ever
 * shared it, who can do it (whole divisions, only when no other group did it), and its place when
 * the file names one place for it.
 */
/**
 * Who can do an activity, written out whenever it is not everyone in the season: whole divisions
 * where the groups cover them, the groups by name otherwise.
 */
function whoOfPool(pool, divisionOf, keyOf) {
  const keys = [];
  const names = [];
  // By division record, not name: two programs may each have a "Juniors".
  for (const key of [...new Set(pool.map((g) => keyOf.divisionOf(g)))]) {
    const here = pool.filter((g) => keyOf.divisionOf(g) === key);
    // DIV-1.1: a group in no division is named itself, never its holding record.
    if (divisionOf.get(here[0]) && keyOf.coveredBy(key, pool)) {
      keys.push(key);
      names.push(divisionOf.get(here[0]));
    } else {
      here.forEach((g) => {
        keys.push(keyOf.group(g));
        names.push(g);
      });
    }
  }
  return { keys, names };
}

export function activityRecord(name, cells, allGroups, divisionOf, keyOf) {
  const doers = [...new Set(cells.map((c) => c.group))];
  // Divisions by record (two programs may each have a "Juniors").
  const divisionKeys = [...new Set(doers.map((g) => keyOf.divisionOf(g)))];
  const divisions = divisionKeys.map((key) =>
    divisionOf.get(doers.find((g) => keyOf.divisionOf(g) === key))
  );
  const inDivisions = allGroups.filter((g) =>
    divisionKeys.includes(keyOf.divisionOf(g))
  );
  // DIV-1.1: a group in no division is no division the activity could be for.
  const whole =
    divisions.every(Boolean) &&
    inDivisions.length === doers.length &&
    inDivisions.length < allGroups.length &&
    doers.every((g) => keyOf.coveredBy(keyOf.divisionOf(g), doers));
  const eligible = whole ? inDivisions : allGroups;
  const weeks = [...new Set(cells.map((c) => c.week))];
  const perGroupWeek = eligible.flatMap((g) =>
    weeks.map((w) => cells.filter((c) => c.group === g && c.week === w).length)
  );
  const atOnce = new Map();
  cells.forEach((c) => {
    const key = `${c.week}|${c.day}|${c.timetable}|${c.blockIndex}`;
    atOnce.set(key, [...(atOnce.get(key) || []), c.group]);
  });
  // INGEST-3.19 (Greg 2026-12-05): shared only ever within one division, it is "Same division
  // only". Never shared, or shared once by two divisions or a group in none, it stays off.
  const shared = [...atOnce.values()].filter((groups) => groups.length > 1);
  const oneDivision = (groups) =>
    groups.every(
      (g) =>
        // DIV-1.1: a group in no division shares a division with nobody.
        !!divisionOf.get(g) &&
        keyOf.divisionOf(g) === keyOf.divisionOf(groups[0])
    );
  const sameDivision = shared.length > 0 && shared.every(oneDivision);
  const lengths = new Set(cells.map((c) => c.span));
  // "Everyone" only when the files cover every group in the season (review, 2026-10-16):
  // otherwise the groups of other programs, or ones the files do not show, would be included.
  let who = { keys: [], names: [] };
  if (whole) {
    who = {
      keys: [...new Set(doers.map((g) => keyOf.divisionOf(g)))],
      names: divisions
    };
  } else if (!keyOf.isWholeSeason(eligible)) {
    who = whoOfPool(eligible, divisionOf, keyOf);
  }
  return {
    kind: "activity",
    name,
    length: mostCommon(cells.map((c) => c.span)),
    lengthsVary: lengths.size > 1,
    min: Math.min(...perGroupWeek),
    max: Math.max(...perGroupWeek),
    groupsAtOnce: Math.max(...[...atOnce.values()].map((g) => g.length)),
    ...(sameDivision ? { sameDivision: true } : {}),
    who,
    ...placesOf(cells)
  };
}

export { notedNames, notedKind, campItems, tripCells };
