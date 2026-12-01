/*
 * From a read list to what the screen shows and what is saved (slice 4c): the similar-name
 * questions, what is still waiting for an answer, and the save request
 * (ImportController.saveList). Nothing is saved until every question and every difference has
 * an answer, and the save is all or none.
 */
import { FIELD } from "./engine.shoreshSchema.shoreshSchema.mjs";
import { newRow } from "./engine.shoreshNewRows.shoreshNewRows.mjs";
import { eventWords } from "./engine.shoreshLists.specialScreen.mjs";
import { LEAVE_OUT, WEEKDAYS, clock } from "./engine.shoreshImportEngine.shoreshImportEngine.mjs";
import { answeredTimes } from "./engine.shoreshLists.adds.mjs";
import { answeredDays } from "./engine.shoreshLists.scope.mjs";
import { NONE } from "./engine.shoreshLists.cells.mjs";
import { CHANGE, newValueOf } from "./engine.shoreshLists.proposal.mjs";
import { cellText, listScreen } from "./engine.shoreshLists.screens.mjs";
import { weekRecords } from "./engine.shoreshLists.weeks.mjs";
import { runsRecords } from "./engine.shoreshLists.whenItRuns.mjs";
import { buildTerms, countOf, listed } from "./engine.shoreshTerms.shoreshTerms.mjs";

function quoted(name) {
  return `“${name}”`;
}

function kindWord(kind, t) {
  return {
    activity: t.sIn("Activity"),
    location: t.sIn("Location"),
    locationType: t.sIn("LocationType"),
    program: t.sIn("Program"),
    division: t.sIn("Division"),
    group: t.sIn("Group"),
    timeBlock: t.sIn("TimeBlock"),
    electiveSet: t.sIn("ElectiveSet"),
    fixed: t.sIn("FixedActivity"),
    recurring: t.sIn("RecurringActivity"),
    specialDay: t.sIn("SpecialDay"),
    specialEvent: eventWords(t).sIn
  }[kind];
}

/** The similar-name questions, in a fixed order, with the answer given (if any). */
export function similarCards(proposal, t, answers) {
  return (proposal.pairs || []).map((pair) => {
    const word = kindWord(pair.kind, t);
    const card = {
      id: pair.id,
      title: `Are ${quoted(pair.a)} and ${quoted(pair.b)} the same ${word}?`,
      // INGEST-2.22: why two names that look nothing alike are asked about.
      ...(pair.reason === "renamed"
        ? {
            detail: `${quoted(pair.b)} was called ${quoted(pair.a)} before it was renamed.`
          }
        : {}),
      // Import last year asks this with both spellings; either "same" answer means the camp's.
      answer:
        pair.existing && answers[pair.id] === "a"
          ? "b"
          : answers[pair.id] || null,
      // For the pattern layer (c/shoreshPatterns, MEMO-3.3), as Import last year's cards.
      learn: {
        shape: pair.existing ? "camp" : "file",
        same: pair.existing || pair.bCount > pair.aCount ? "b" : "a"
      }
    };
    const leaveOut = {
      value: LEAVE_OUT,
      label: "Leave it out for now"
    };
    if (pair.existing) {
      return {
        ...card,
        options: [
          { value: "b", label: `Same: ${quoted(pair.b)}` },
          { value: "different", label: `Different: add ${quoted(pair.a)}` },
          leaveOut
        ]
      };
    }
    return {
      ...card,
      options: [
        { value: "a", label: `Same: ${quoted(pair.a)}` },
        { value: "b", label: `Same: ${quoted(pair.b)}` },
        { value: "different", label: "Different: keep both" },
        leaveOut
      ]
    };
  });
}

/**
 * Every question, in a fixed order: similar names, then names that aren't set up (who to add
 * them as, how long a new rain plan is). Each with the answer given, if any.
 */
export function questionCards(proposal, t, answers) {
  return [
    ...similarCards(proposal, t, answers),
    ...(proposal.cards || []).map((card) => ({
      ...card,
      answer: answers[card.id] || null
    }))
  ].map((card) => {
    // An answer the card doesn't offer (an older question's) counts as not answered.
    const offered =
      card.options.some((o) => o.value === card.answer) ||
      (card.daysQuestion && !!answeredDays(card.answer)) ||
      (card.timesQuestion && !!answeredTimes(card.answer));
    return offered ? card : { ...card, answer: null };
  });
}

/** A value as the screen shows it in a difference ("none" for a cleared one). */
export function shownValue(proposal, columnKey, value) {
  const column = proposal.screen.columns.find((c) => c.key === columnKey);
  const text = cellText(column, value, proposal.targets);
  return text === "" ? "none" : String(text);
}

/**
 * "Change all from this file": the differences not answered yet (a Keep or Change already chosen
 * is the director's and stays), how many there are, and how many of them clear a value.
 */
export function changeAllCounts(proposal) {
  const differences = (proposal.rows || [])
    .filter((r) => r.status === "changed")
    .flatMap((r) => r.differences);
  const open = differences.filter((d) => !d.answer);
  return {
    changes: open.length,
    clears: open.filter((d) => d.clears).length,
    answered: differences.length - open.length,
    ids: open.map((d) => d.id)
  };
}

/** What saving a list does, as its Save button says it: "Add 3, change 2", or "Save". */
export function saveListLabel(added, changed, t) {
  // Each count names its kind (word walk W1): "Add 2 Edot and 1 Track, change 2 Bunks".
  const words = t || buildTerms([]);
  const said = (counts) => {
    if (typeof counts !== "object" || !counts) {
      return counts;
    }
    const parts = Object.keys(counts)
      .filter((term) => counts[term])
      .map((term) => counted(words, counts[term], term));
    return listed(parts);
  };
  const parts = [];
  const adding = said(added);
  const changing = said(changed);
  if (adding) {
    parts.push(`Add ${adding}`);
  }
  if (changing) {
    parts.push(`${parts.length ? "change" : "Change"} ${changing}`);
  }
  return parts.join(", ") || "Save";
}

// What a workbook saves that has no camp word of its own, in the camp's words.
const OWN_WORDS = {
  CampLabel: () => ["camp word", "camp words"],
  WeekException: (t) => [`${t.sIn("Week")} off`, `${t.pIn("Week")} off`]
};

/** "2 Edot", "1 camp word": a count with its kind. */
function counted(t, n, term) {
  const own = OWN_WORDS[term] && OWN_WORDS[term](t);
  return own ? `${n} ${own[n === 1 ? 0 : 1]}` : countOf(t, n, term);
}

// What each kind of thing a list adds with it is, by the proposal's alsoAdd key.
const ALSO_ADD_TERMS = {
  locationType: () => "LocationType",
  location: () => "Location",
  program: () => "Program",
  division: () => "Division",
  timeBlock: () => "TimeBlock",
  who: (item) => item.kind,
  electiveSet: () => "ElectiveSet",
  offeredActivity: () => "Activity",
  activity: () => "Activity"
};

/**
 * What saving the lists adds and changes, kind by kind ({ term: count }), for saveListLabel: the
 * new rows of each list, the things added with them (a rain plan left off is not), and the rows
 * whose differences are changed. A program given more days counts as a change to it.
 */
export function saveCounts(proposals) {
  const added = {};
  const changed = {};
  const count = (into, term) => {
    if (term) into[term] = (into[term] || 0) + 1;
  };
  (proposals || []).forEach((p) => {
    const term = p.term || (p.screen && p.screen.term);
    (p.rows || []).forEach((r) => {
      if (r.status === "new" && !r.withItem) count(added, term);
      if (
        r.status === "changed" &&
        (r.differences || []).some((d) => d.answer === CHANGE)
      ) {
        count(changed, term);
      }
    });
    const add = p.alsoAdd || {};
    Object.keys(ALSO_ADD_TERMS).forEach((key) =>
      (add[key] || [])
        .filter((item) => !(key === "activity" && item.skipped))
        .forEach((item) => count(added, ALSO_ADD_TERMS[key](item)))
    );
    (add.programDays || []).forEach(() => count(changed, "Program"));
  });
  return { added, changed };
}

/** The button's words: "Change all from this file: 12 changes, 3 of them clear a value". */
export function changeAllLabel(counts) {
  const { changes, clears, answered } = counts;
  const what = answered
    ? `Use the file's for the other ${changes}`
    : `Use the file's for all: ${changes} ${changes === 1 ? "change" : "changes"}`;
  if (!clears) {
    return what;
  }
  const clearing = `${clears} ${clears === 1 ? "clears" : "clear"} a value`;
  return answered
    ? `${what}: ${clearing}`
    : `${what}, ${clears} of them ${clears === 1 ? "clears" : "clear"} a value`;
}

function finalValue(row, key) {
  const difference = row.differences.find((d) => d.column === key);
  if (difference && difference.answer === CHANGE) {
    return difference.to;
  }
  return null;
}

/** Changes that would leave an item Salesforce refuses: at most below at least. */
function conflicts(proposal) {
  const messages = [];
  (proposal.rows || [])
    .filter(
      (r) => r.status === "changed" && proposal.screen.kind === "Activity"
    )
    .forEach((row) => {
      const record = (proposal.setupActivities || []).find(
        (a) => a.Id === row.id
      );
      if (!record) {
        return;
      }
      const activity = FIELD.Activity;
      const min = finalValue(row, "min") ?? record[activity.TimesPerWeekMin];
      const maxChanged = finalValue(row, "max");
      const max =
        maxChanged ??
        (record[activity.NoWeeklyMax]
          ? NONE
          : record[activity.TimesPerWeekMax]);
      if (max !== NONE && max !== null && min !== null && max < min) {
        messages.push(
          `${row.existingName}: at most ${max} would be below at least ${min}`
        );
      }
    });
  // A time block: Keep one time and Change the other, and the end may come first.
  (proposal.rows || [])
    .filter(
      (r) => r.status === "changed" && proposal.screen.kind === "TimeBlock"
    )
    .forEach((row) => {
      const minutes = (ms) => Math.round(ms / 60000);
      const block = FIELD.TimeBlock;
      const start =
        finalValue(row, "start") ?? minutes(row.record[block.StartTime]);
      const end = finalValue(row, "end") ?? minutes(row.record[block.EndTime]);
      if (end <= start) {
        messages.push(`${row.existingName}: End would be before Start`);
      }
    });
  return messages;
}

/**
 * The last guard before saving: every link in the save request names a record set up or one
 * the same request adds. One that doesn't is shown to be looked at, never sent to fail.
 */
function danglingLinks(proposal, answers) {
  if (!proposal.rows) {
    return [];
  }
  const plan = listPlan(proposal, answers, null, "");
  // Records this request adds, and (a camp workbook) those the sheets before it add.
  const keys = new Set([
    ...plan.records.map((r) => r.key).filter((k) => k),
    ...(proposal.knownKeys || [])
  ]);
  const isKey = (value) => typeof value === "string" && value.includes(":");
  const broken = [];
  plan.records.forEach((record) => {
    const links = [...Object.values(record.refs || {}), ...(record.who || [])];
    if (links.some((link) => isKey(link) && !keys.has(link))) {
      broken.push(record.fields.Name || record.key || record.id);
    }
  });
  return broken.map((name) => `Needs a look: ${name}`);
}

/** What still needs an answer (or a fix in the file) before the list can be saved. */
export function waitingFor(proposal, t, answers) {
  if (proposal.empty) {
    return ["The file is empty"];
  }
  const waiting = [];
  const mapping = proposal.mapping;
  const heading = (key) =>
    proposal.screen.columns.find((c) => c.key === key).heading;
  if (mapping.missing.length) {
    waiting.push(
      `Which column is ${mapping.missing.map((k) => quoted(heading(k))).join(" or ")}?`
    );
  }
  mapping.doubled.forEach((key) => {
    waiting.push(`Two columns are ${quoted(heading(key))}`);
  });
  if (proposal.blocked) {
    return waiting;
  }
  const open = questionCards(proposal, t, answers).filter((c) => !c.answer);
  if (open.length) {
    waiting.push(
      `${open.length} ${open.length === 1 ? "question" : "questions"} to answer`
    );
  }
  const undecided = proposal.rows
    .filter((r) => r.status === "changed")
    .flatMap((r) => r.differences)
    .filter((d) => !d.answer).length;
  if (undecided) {
    waiting.push(
      `${undecided} ${undecided === 1 ? "difference" : "differences"} to answer`
    );
  }
  waiting.push(...conflicts(proposal));
  waiting.push(...danglingLinks(proposal, answers));
  const count = proposal.rows.filter(
    (r) =>
      r.status === "new" ||
      (r.status === "changed" && r.differences.some((d) => d.answer === CHANGE))
  ).length;
  if (!waiting.length && !count) {
    waiting.push("Nothing to change");
  }
  return waiting;
}

/**
 * The save request: records to add (by key) and change (by Id), in the order they depend on
 * each other, and the answers to remember or forget. Only fields of columns the file has are
 * changed on existing records, and only where the director chose Change.
 */
export function listPlan(proposal, answers, seasonId, fileName) {
  const screen = proposal.screen;
  const records = [];
  const addKind = { location: "Location", locationType: "LocationType" };
  ["locationType", "location"].forEach((ref) => {
    ((proposal.alsoAdd || {})[ref] || []).forEach((name) => {
      // A location as one added by hand starts.
      const fields =
        ref === "location"
          ? { Name: name, ...newRow("Location") }
          : { Name: name };
      records.push({
        kind: addKind[ref],
        key: `${addKind[ref]}:${name}`,
        fields
      });
    });
  });
  programRecords(proposal).forEach((record) => records.push(record));
  ((proposal.alsoAdd || {}).division || []).forEach((add) => {
    records.push({
      kind: "Division",
      key: `Division:${add.programId}:${add.name}`,
      fields: { Name: add.name },
      refs: { [FIELD.Division.Program]: add.programId }
    });
  });
  ((proposal.alsoAdd || {}).timeBlock || []).forEach((add) => {
    records.push({
      kind: "TimeBlock",
      key: `TimeBlock:${add.programId}:${add.name}`,
      fields: {
        Name: add.name,
        [FIELD.TimeBlock.StartTime]: clock(add.start),
        [FIELD.TimeBlock.EndTime]: clock(add.end),
        [FIELD.TimeBlock.PartOfDay]:
          add.start >= 12 * 60 ? "Afternoon" : "Morning"
      },
      refs: { [FIELD.TimeBlock.Program]: add.programId }
    });
  });
  ((proposal.alsoAdd || {}).who || []).forEach((add) => {
    records.push({
      kind: add.kind,
      key: add.key,
      fields:
        add.kind === "Group"
          ? { Name: add.name, [FIELD.Group.Availability]: "AllDay" }
          : { Name: add.name },
      refs:
        add.kind === "Group"
          ? { [FIELD.Group.Division]: add.parentId }
          : { [FIELD.Division.Program]: add.parentId }
    });
  });
  ((proposal.alsoAdd || {}).electiveSet || []).forEach((add) => {
    records.push({
      kind: "ElectiveSet",
      key: `ElectiveSet:${add.name}`,
      fields: { Name: add.name }
    });
  });
  // Activities the Electives list's new offerings name: as an activity added by hand starts.
  const activities = listScreen("activities", buildTerms([]));
  ((proposal.alsoAdd || {}).offeredActivity || []).forEach((name) => {
    const values = { name };
    activities.columns.forEach((column) => {
      if (!(column.key in values)) {
        values[column.key] = newValueOf(column, { values });
      }
    });
    records.push(
      recordFor(
        activities,
        { name, values },
        activities.columns.map((c) => c.key)
      )
    );
  });
  ((proposal.alsoAdd || {}).activity || [])
    .filter((add) => !add.skipped)
    .forEach((add) => {
      // A rain plan added with the list, as an activity added by hand starts.
      const values = { name: add.name };
      screen.columns.forEach((column) => {
        if (!(column.key in values)) {
          values[column.key] = newValueOf(column, { values });
        }
      });
      records.push(
        recordFor(
          screen,
          { name: add.name, values },
          screen.columns.map((c) => c.key)
        )
      );
    });
  const weeksOff = [];
  proposal.rows.forEach((row) => {
    if (row.status === "new") {
      const record = recordFor(
        screen,
        row,
        screen.columns.map((c) => c.key)
      );
      if (screen.kind === "Group" && row.noDivision) {
        // DIV-1.1: a new group in no division is held in its own flagged record.
        const holder = `NoDivision:${row.programId}:${row.name}`;
        records.push({
          kind: "Division",
          key: holder,
          fields: { Name: row.name, [FIELD.Division.NoDivision]: true },
          refs: { [FIELD.Division.Program]: row.programId }
        });
        record.refs[FIELD.Group.Division] = holder;
      }
      records.push(record);
      weeksOff.push(...newWeeksOff(screen, row, record.key, proposal.setup));
      weeksOff.push(...newRunsOff(screen, row, record.key, proposal.setup));
    } else if (row.status === "changed") {
      const chosen = row.differences
        .filter((d) => d.answer === CHANGE)
        .map((d) => d.column);
      // INGEST-1.8: the weeks are its weeks off, saved after the items.
      const weeks = chosen.includes("weeks");
      // ADR 0031 A7: so is when an activity runs, its boxes off.
      const runs = chosen.includes("runs");
      const fields = chosen.filter((key) => key !== "weeks" && key !== "runs");
      if (fields.length) {
        records.push(recordFor(screen, row, fields));
      }
      if (weeks) {
        const to = row.differences.find((d) => d.column === "weeks").to;
        weeksOff.push(...weekRecords(proposal.setup, screen.kind, row.id, to));
      }
      if (runs) {
        const to = row.differences.find((d) => d.column === "runs").to;
        weeksOff.push(...runsRecords(proposal.setup, row.id, to));
      }
    }
  });
  records.push(...weeksOff);
  const remember = [];
  const forget = [];
  proposal.mapping.headings
    .filter((h) => h.how === "chosen")
    .forEach((h) => remember.push({ key: h.key, answer: answers[h.key] }));
  // Similar names and what a new who name is: remembered. A new rain plan's length, which of
  // two items of one name (an Id), and which row of several that differ (a row number), are not.
  const once = new Set(
    (proposal.cards || []).filter((card) => card.noMemory).map((c) => c.id)
  );
  [
    ...(proposal.pairs || []).map((pair) => pair.id),
    ...(proposal.cards || []).map((card) => card.id)
  ].forEach((id) => {
    const answer = answers[id];
    if (answer === LEAVE_OUT) {
      forget.push(id);
    } else if (
      answer &&
      !once.has(id) &&
      !id.startsWith("rainAdd|") &&
      !id.startsWith("which|")
    ) {
      remember.push({ key: id, answer });
    }
  });
  // A deleted item brought back: the camp no longer remembers it as deleted.
  forget.push(...(proposal.broughtBack || []));
  return {
    seasonId,
    screen: screen.key,
    files: fileName,
    records,
    remember,
    forget
  };
}

/** A new item's weeks off, when its row says some (INGEST-1.8); a new item is on every week else. */
function newWeeksOff(screen, row, key, setup) {
  const column = screen.columns.find((c) => c.type === "weeks");
  return column ? weekRecords(setup, screen.kind, key, row.values.weeks) : [];
}

/** A new activity's boxes off, when its row says some (ADR 0031 A7); it runs whenever else. */
function newRunsOff(screen, row, key, setup) {
  const column = screen.columns.find((c) => c.type === "runs");
  return column ? runsRecords(setup, key, row.values.runs) : [];
}

const PROGRAM_KIND = { division: "Division", timeBlock: "TimeBlock" };

const ADDED_KIND = {
  location: "Location",
  locationType: "LocationType",
  activity: "Activity",
  offeredActivity: "Activity"
};

/** Where a resolved name points (refs.js): an item set up, a row saved, or one added with it. */
function linkOf(column, target, programId) {
  if (!target) {
    return null;
  }
  if (target.id) {
    return target.id;
  }
  if (target.key) {
    return target.key;
  }
  // A division or time block added with the list is its program's.
  return PROGRAM_KIND[column.ref]
    ? `${PROGRAM_KIND[column.ref]}:${programId}:${target.add}`
    : `${ADDED_KIND[column.ref]}:${target.add}`;
}

/**
 * Programs this list adds (asked days), and days added to programs for recurring activities
 * (answered "Add Friday to Main"): one record per program.
 */
function programRecords(proposal) {
  const add = proposal.alsoAdd || {};
  const byId = new Map();
  (add.program || []).forEach((p) => {
    byId.set(`Program:${p.name}`, {
      record: {
        kind: "Program",
        key: `Program:${p.name}`,
        fields: { Name: p.name }
      },
      days: new Set(p.days)
    });
  });
  (add.programDays || []).forEach(({ programId, days }) => {
    if (!byId.has(programId)) {
      const entry = ((proposal.setup || {}).programs || []).find(
        (e) => e.program.Id === programId
      );
      if (!entry) {
        return;
      }
      // Its days as the review showed them (CORE-6.29).
      const seen = Object.fromEntries(
        WEEKDAYS.map((d) => [
          FIELD.Program[d],
          !!entry.program[FIELD.Program[d]]
        ])
      );
      byId.set(programId, {
        record: {
          kind: "Program",
          id: programId,
          fields: {},
          seen: { fields: seen, refs: {} }
        },
        days: new Set(WEEKDAYS.filter((d) => entry.program[FIELD.Program[d]]))
      });
    }
    days.forEach((d) => byId.get(programId).days.add(d));
  });
  return [...byId.values()].map(({ record, days }) => {
    WEEKDAYS.forEach((d) => {
      record.fields[FIELD.Program[d]] = days.has(d);
    });
    return record;
  });
}

/** A new record's key: its kind and name, and its program (or set) for a scoped list. */
export function newKey(screen, row) {
  if (screen.kind === "Group") {
    // Two new groups of one name in two divisions are two groups.
    return `Group:${row.programId}:${row.values.division}:${row.name}`;
  }
  return screen.scope
    ? `${screen.kind}:${row.programId}:${row.name}`
    : `${screen.kind}:${row.name}`;
}

function recordFor(screen, row, columnKeys) {
  // On the Special events list, each row is the kind its Type says (SPECIAL-2.3).
  const kind = screen.scope === "kind" ? row.programId : screen.kind;
  const record = row.id
    ? // What the review showed of each field it changes (CORE-6.29): saved only while it holds.
      { kind, id: row.id, fields: {}, refs: {}, seen: { fields: {}, refs: {} } }
    : {
        kind,
        key: newKey(screen, row),
        fields: {},
        refs: {}
      };
  if (
    !row.id &&
    screen.scope &&
    screen.scope !== "kind" &&
    screen.kind !== "Group"
  ) {
    // A group is in its division; everything else of a program's list is in the program, and
    // an offering in its elective set. Each kind's own link to it (FIELD keys objects by their
    // kind's name).
    const parent = screen.scope === "set" ? "ElectiveSet" : "Program";
    record.refs[FIELD[screen.kind][parent]] = row.programId;
  }
  columnKeys.forEach((key) => {
    const column = screen.columns.find((c) => c.key === key);
    const value = row.id
      ? row.differences.find((d) => d.column === key).to
      : row.values[key];
    // A column only one kind has (an event's place): not written for the other. The weeks are
    // the item's weeks off, and when an activity runs its boxes off: records of their own
    // (listPlan).
    if (
      column.scope ||
      column.type === "weeks" ||
      column.type === "runs" ||
      (column.onlyKind && column.onlyKind !== kind)
    ) {
      return;
    }
    if (column.refField) {
      // A cleared value has no target; a value kept has the target refs.js resolved.
      record.refs[column.refField] = value
        ? linkOf(column, (row.targets || {})[key], row.programId)
        : null;
      if (record.seen) {
        record.seen.refs[column.refField] =
          (row.record || {})[column.refField] ?? null;
      }
    } else if (column.type === "list") {
      record.who = value || [];
    } else if (column.write) {
      const written = column.write(value, kind);
      Object.assign(record.fields, written);
      if (record.seen) {
        // Each field written, as the record holds it (never the screen's reading of it: "No
        // limit" over a kept number, a blank priority, a count with no day).
        Object.keys(written).forEach((field) => {
          record.seen.fields[field] = (row.record || {})[field] ?? null;
        });
      }
    }
  });
  return record;
}
