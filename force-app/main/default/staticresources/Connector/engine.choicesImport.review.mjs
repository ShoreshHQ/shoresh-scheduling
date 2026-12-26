/*
 * Bring in choices (electives slice E6): what the review's three cards show, worked out from the
 * reader's reading (c/choicesReader) and the camp's setup, and the request that saves what
 * the director confirmed. Pure functions, no server calls. Decisions: docs/adr/0017 (§ E6).
 *
 * The desktop's choices-sheet import is the spec for flow and words (ParseSummary.jsx: names
 * Shoresh doesn't know are settled once each, the same-name refusal names the rows and what tells
 * them apart, everything not read is listed); the cards are Greg's approved mock-ups
 * (design-research/electives-r1, import-read and import-names; decisions 48 and 53).
 */
import { SHORT_DAYS, buildTerms, listed } from "./engine.terms.terms.mjs";
import { foldName, holdsNoDivision } from "./engine.importEngine.importEngine.mjs";
import { CHOICE_KINDS, sheetLayout } from "./engine.choicesReader.choicesReader.mjs";
import { FIELD } from "./engine.schema.schema.mjs";
import { rememberedNote } from "./engine.remembered.remembered.mjs";
import { numberedWeekday } from "./engine.dayNames.dayNames.mjs";

const { RANKED, UNORDERED } = CHOICE_KINDS;

// Remembered answers about a choice name (ImportAnswers), keyed by the name, never an Id.
export const ANSWER_PREFIX = "choiceName|";

const ORDINALS = ["1st", "2nd", "3rd"];
const SPOKEN = [
  "First",
  "Second",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
  "Seventh",
  "Eighth",
  "Ninth",
  "Tenth"
];
/** "1st", "2nd", "3rd", "4th" ... "11th", "12th", "21st". */
export function ordinal(n) {
  if (n >= 1 && n <= 3) return ORDINALS[n - 1];
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th"}`;
}

function spokenRank(n) {
  return n >= 1 && n <= SPOKEN.length
    ? `${SPOKEN[n - 1]} choice`
    : `Choice ${n}`;
}

const shortDay = (day) =>
  numberedWeekday(day) || (day && SHORT_DAYS[day]) || day || "";

/** "Tue · Period 2", "Period 2", "Tuesday", or "" for a choice for the whole week. */
export function whenOf(choice) {
  return [shortDay(choice.day), choice.period].filter(Boolean).join(" · ");
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// ---------- card 1: how the sheet was read ----------

/** How the choices are laid out, as found: never asked (ADR 0017 §2). */
export function shapeOf(reading, t = buildTerms([])) {
  let perPeriod = false;
  let ranked = false;
  let unordered = false;
  for (const camper of reading.campers) {
    for (const c of camper.choices) {
      if (c.day || c.period) perPeriod = true;
      else if (c.kind === UNORDERED) unordered = true;
      else ranked = true;
    }
  }
  if (perPeriod && (ranked || unordered)) return "Both";
  if (perPeriod) return `One per ${t.sIn("TimeBlock")}`;
  if (ranked) return "One ranked list";
  if (unordered) return "One list, in no order";
  return "No choices";
}

/** A column's tag over the drawn sheet: what it was read as, in the camp's words. */
function tagOf(read, t) {
  if (!read) return { label: "Not read", kind: "not" };
  switch (read.use) {
    case "name":
      return { label: "Name", kind: "read" };
    case "firstName":
      return { label: "First name", kind: "read" };
    case "lastName":
      return { label: "Last name", kind: "read" };
    case "number":
      return { label: "Camper #", kind: "read" };
    case "division":
      return { label: t.sFirst("Division"), kind: "read" };
    case "bunk":
      return { label: t.sFirst("Group"), kind: "read" };
    case "comment":
      return { label: "Comment", kind: "comment" };
    case "choices":
      return { label: "Choices", kind: "read" };
    case "choiceValue":
      return { label: "Choice", kind: "read" };
    case "rankValue":
      return { label: "Rank", kind: "read" };
    case "dayValue":
      return { label: "Day", kind: "read" };
    case "periodValue":
      return { label: t.sFirst("TimeBlock"), kind: "read" };
    default: {
      const when = whenOf(read);
      const rank =
        read.kind === RANKED && read.rank ? ordinal(read.rank) : null;
      const label = [when, rank].filter(Boolean).join(" ") || "Choice";
      return { label, kind: "read" };
    }
  }
}

/**
 * The first sheet with a table, drawn as the director's own sheet with Shoresh's reading laid over
 * its columns: { sheet, columns: [{ key, letter, label, kind, heading }], rows: [{ key, number,
 * cells: [{ key, text, notRead }], mine }] }, or null (a planner, one camper's own sheet). A column
 * not read shows its heading only: what it holds is never needed, so it is not drawn (ADR 0017 §3).
 * `mine` marks the row of the camper read back first.
 */
export function sheetPreview(file, reading, t, { maxRows = 10 } = {}) {
  for (const sheet of file.sheets || []) {
    const layout = sheetLayout(sheet);
    if (!layout) continue;
    const columns = layout.columns
      .filter((col) => col.heading || col.read)
      .map((col) => ({
        key: col.letter,
        index: col.index,
        letter: col.letter,
        heading: col.heading,
        ...tagOf(col.read, t)
      }));
    const first = readBacks(reading)[0];
    const mineRow =
      first && first.rows[0] && first.rows[0].sheet === sheet.name
        ? first.rows[0].row
        : null;
    const rows = [];
    for (
      let r = layout.headingRow + 1;
      r < sheet.rows.length && rows.length < maxRows;
      r++
    ) {
      const row = sheet.rows[r] || [];
      if (
        row.every(
          (v) => String(v === null || v === undefined ? "" : v).trim() === ""
        )
      )
        continue;
      rows.push({
        key: `r${r + 1}`,
        number: r + 1,
        mine: r + 1 === mineRow,
        cells: columns.map((col) => {
          const notRead = col.kind === "not";
          const value = row[col.index];
          return {
            key: col.key,
            notRead,
            text: notRead
              ? ""
              : String(
                  value === null || value === undefined ? "" : value
                ).trim()
          };
        })
      });
    }
    return {
      sheet: sheet.name,
      headingNumber: layout.headingRow + 1,
      columns,
      rows
    };
  }
  return null;
}

/** A camper's choices in reading order: ranks first, then a day or period's, then unordered. */
function ordered(choices) {
  const weight = (c) => (c.kind === UNORDERED ? 2 : c.day || c.period ? 1 : 0);
  return [...choices].sort(
    (a, b) => weight(a) - weight(b) || (a.rank || 0) - (b.rank || 0) || 0
  );
}

/**
 * One or two campers read back in words (the mock-up's "Maya Cohen  Aspen  ① Archery ② Drama"):
 * the first with a ranked or per-period choice, and the first with choices in no order, so an
 * unordered cell is seen never to become a rank. [{ key, name, place, rows, choices: [{ key,
 * mark, unordered, when, label, spoken }] }].
 */
export function readBacks(reading) {
  const campers = reading.campers || [];
  const ranked = campers.find((c) =>
    c.choices.some((x) => x.kind !== UNORDERED)
  );
  const unordered = campers.find(
    (c) => c !== ranked && c.choices.some((x) => x.kind === UNORDERED)
  );
  const picked = [ranked, unordered].filter(Boolean);
  if (picked.length === 0 && campers.length) picked.push(campers[0]);
  return picked.map((camper) => ({
    key: camper.key,
    name: camper.name || camper.number,
    place: camper.bunk || camper.division || "",
    rows: camper.rows,
    choices: ordered(camper.choices).map((c, i) => ({
      key: `${camper.key}-${i}`,
      mark: c.kind === UNORDERED ? "" : String(c.rank),
      unordered: c.kind === UNORDERED,
      when: whenOf(c),
      label: c.name,
      spoken:
        c.kind === UNORDERED
          ? "One of their choices:"
          : `${whenOf(c) ? `${whenOf(c)}, ` : ""}${spokenRank(c.rank)}:`
    }))
  }));
}

// ---------- card 2: what needs a person ----------

/** The camp's activities by folded name: { id, name }. */
export function activitiesByFold(activities) {
  const result = new Map();
  for (const a of activities || []) {
    const key = foldName(a.Name);
    if (key && !result.has(key)) result.set(key, { id: a.Id, name: a.Name });
  }
  return result;
}

/**
 * The set's linked choices by folded name (slice E8): { id, name, activityId }. A sheet names a
 * linked choice by its name; two of one name keep the first (in the set's order), and the
 * Electives screen marks the two.
 */
export function linkedByFold(setup, setId) {
  const electives = (setup && setup.electives) || {};
  const activityOf = new Map(
    (electives.offerings || []).map((o) => [o.Id, o[FIELD.Offering.Activity]])
  );
  const result = new Map();
  for (const choice of electives.linkedChoices || []) {
    if (choice[FIELD.LinkedChoice.ElectiveSet] !== setId) continue;
    const key = foldName(choice.Name);
    if (key && !result.has(key)) {
      result.set(key, {
        id: choice.Id,
        name: choice.Name,
        activityId: activityOf.get(choice[FIELD.LinkedChoice.Offering]) || null
      });
    }
  }
  return result;
}

const words = (text) =>
  String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * The activity a name most likely means, offered first ("Same as Pottery" for "Pottery Wheel"):
 * one whose words begin the name's, or whose name begins with the name's words. The screen
 * starts the name at it, marked for a look until the director picks an answer (UX pass
 * 2026-11-10: every question has a pre-selected answer); it is never remembered as theirs.
 */
export function proposalFor(name, activities) {
  const mine = words(name);
  let best = null;
  for (const a of activities || []) {
    const theirs = words(a.Name);
    if (!theirs.length || theirs.join(" ") === mine.join(" ")) continue;
    const [short, long] =
      theirs.length <= mine.length ? [theirs, mine] : [mine, theirs];
    if (short.every((w, i) => long[i] === w)) {
      if (!best || theirs.length > best.words) {
        best = { id: a.Id, name: a.Name, words: theirs.length };
      }
    }
  }
  return best ? { id: best.id, name: best.name } : null;
}

/**
 * Answers the camp gave before for names on this sheet (ImportAnswers): "same|Pottery" or
 * "leave". Shown as already answered, marked with who gave it and when ("Remembered from your
 * answer on Jul 3"), and still changeable: never applied
 * without being seen.
 */
export function rememberedAnswers(newNames, answers, activities) {
  const byFold = activitiesByFold(activities);
  const byKey = new Map((answers || []).map((a) => [a.key, a]));
  const result = {};
  for (const item of newNames || []) {
    const key = foldName(item.name);
    const row = byKey.get(`${ANSWER_PREFIX}${key}`);
    const answer = (row && row.answer) || "";
    if (!answer) continue;
    const note = rememberedNote(row);
    if (answer === "leave") {
      result[key] = { kind: "leave", remembered: true, note };
    } else if (answer.startsWith("same|")) {
      const activity = byFold.get(foldName(answer.slice(5)));
      if (activity) {
        result[key] = {
          kind: "same",
          activityId: activity.id,
          remembered: true,
          note
        };
      }
    }
  }
  return result;
}

/**
 * The answer every name on the sheet starts at, by folded name, so Next is never held back (the
 * design guide: every question has a pre-selected answer; UX pass 2026-11-10): one remembered for
 * this camp, else the near name Shoresh proposes ("Same as Pottery"), else "Add as an activity",
 * what the sheet asks for. A start is marked started: it is never remembered as the director's.
 * The screen and an AI start from the same answers (API-1.117).
 */
export function startingAnswers(newNames, answers, activities) {
  const remembered = rememberedAnswers(newNames, answers, activities);
  return Object.fromEntries(
    (newNames || []).map((item) => {
      const key = foldName(item.name);
      const proposal = proposalFor(item.name, activities);
      const start = proposal
        ? { kind: "same", activityId: proposal.id, started: true }
        : { kind: "add", started: true };
      return [key, remembered[key] || start];
    })
  );
}

/**
 * The program's groups by folded name, each with its division ({ group, division }), and its
 * divisions by folded name, for the sheet's bunks. A name can be used in more than one division.
 */
export function groupsOfProgram(setup, programId) {
  const byName = new Map();
  const divisions = new Map();
  for (const entry of (setup && setup.programs) || []) {
    if (entry.program.Id !== programId) continue;
    for (const d of entry.divisions || []) {
      // DIV-1.1: a holding record is no division a sheet can name.
      const divisionKey = holdsNoDivision(d.division)
        ? ""
        : foldName(d.division && d.division.Name);
      if (divisionKey && !divisions.has(divisionKey)) {
        divisions.set(divisionKey, d.division);
      }
      for (const g of d.groups || []) {
        const key = foldName(g.Name);
        if (!key) continue;
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push({ group: g, division: d.division });
      }
    }
  }
  return { byName, divisions };
}

/**
 * The group the sheet names for a camper, and the sheet's division when the program has it; or
 * why there is no group ("none", "unknown", or "ambiguous": the name is in more than one division
 * and the sheet's division doesn't say which). Never guesses.
 */
export function bunkOf(camper, groups) {
  const division = camper.division
    ? groups.divisions.get(foldName(camper.division)) || null
    : null;
  const divisionId = division ? division.Id : null;
  if (!camper.bunk) return { groupId: null, divisionId, problem: "none" };
  let found = groups.byName.get(foldName(camper.bunk)) || [];
  if (found.length > 1) {
    found = division ? found.filter((f) => f.division.Id === division.Id) : [];
    if (found.length !== 1) {
      return { groupId: null, divisionId, problem: "ambiguous" };
    }
  }
  return found.length === 1
    ? { groupId: found[0].group.Id, divisionId, problem: null }
    : { groupId: null, divisionId, problem: "unknown" };
}

function rowsText(rows) {
  return rows.length === 1
    ? `Row ${rows[0].row}`
    : `Rows ${rows.map((r) => r.row).join(", ")}`;
}

/** "Willow and Oak" from what tells two rows apart: their bunks, else their divisions. */
function apartWords(rows) {
  const seen = [];
  for (const r of rows) {
    const place = r.bunk || r.division;
    if (place && !seen.includes(place)) seen.push(place);
  }
  return seen.length ? `${listed(seen)}.` : "";
}

/**
 * The one thing to do when the week has no current schedule (ELECT-2.5, Greg 2026-11-12): a saved
 * version, last year's imported one included, never takes choices, so with one there the line
 * says to restore it; else to build the week. openedOn: the schedule the screen was opened on, if
 * any: then only its program's versions count, so another program's never sends the director to
 * restore one this program doesn't have.
 */
export function noScheduleLine(setup, weekId, t, openedOn) {
  const S = FIELD.Schedule;
  const week = ((setup && setup.weeks) || []).find((w) => w.Id === weekId);
  const name = week ? week.Name : t.sIn("Week");
  const schedules = (setup && setup.schedules) || [];
  const opened = schedules.find((s) => s.Id === openedOn);
  const program = opened ? opened[S.Program] : null;
  const saved = schedules.some(
    (s) =>
      s[S.Week] === weekId &&
      s[S.Status] === "Version" &&
      (!program || s[S.Program] === program)
  );
  return saved
    ? `Restore a saved ${t.sIn("Version")} or build ${name} first.`
    : `Build ${name} first.`;
}

/**
 * Campers Shoresh can't tell apart: [{ key, name, where, why, canSplit, different }]. canSplit:
 * each row is a whole camper, so the director may say they are different campers (ELECT-2.7);
 * different: they said so (withApart). Until then the sheet is refused.
 */
export function cantTellApartRows(reading) {
  return (reading.cantTellApart || []).map((item, i) => ({
    key: `apart-${i}`,
    name: item.name,
    where: rowsText(item.rows),
    why: ["No camper number.", apartWords(item.rows)].filter(Boolean).join(" "),
    canSplit: !!item.split,
    different: !!item.different
  }));
}

/**
 * The reading with the director's "Different campers" answers (by cantTellApartRows key): each
 * such row comes in as its own camper, marked apart, with its own comments (ELECT-2.7).
 */
export function withApart(reading, apart) {
  if (!reading) return reading;
  const campers = [...reading.campers];
  const notKept = [...(reading.notKept || [])];
  const cantTellApart = (reading.cantTellApart || []).map((item, i) => {
    const different = !!(apart && apart[`apart-${i}`] && item.split);
    if (different) {
      for (const one of item.split) {
        campers.push({ ...one.camper, apart: true });
        notKept.push(...one.notes);
      }
    }
    return { ...item, different };
  });
  return { ...reading, campers, notKept, cantTellApart };
}

const NOT_READ_WORDS = {
  aboveTable: "Above the table",
  noName: "No name",
  noChoices: "No choices",
  notAChoice: "Not a choice",
  sheet: "No choices on this sheet",
  menu: "A list of what is offered",
  outsideTable: "Outside the table"
};

/**
 * Everything not read, by place (the reader's notRead), the campers whose bunk the sheet doesn't
 * give or Shoresh doesn't have, and comments whose camper is not brought in:
 * [{ key, name, where, why }]. Columns not read are named by their heading, never their contents.
 */
export function notReadRows(reading, groups, t) {
  const rows = [];
  (reading.notRead || []).forEach((item, i) => {
    const key = `not-${i}`;
    if (item.kind === "column") {
      rows.push({
        key,
        name: item.heading || `Column ${item.column}`,
        where: `Column ${item.column}`,
        why: "Not read"
      });
    } else if (item.kind === "sheet" || item.kind === "menu") {
      rows.push({
        key,
        name: item.sheet,
        where: "",
        why: NOT_READ_WORDS[item.kind]
      });
    } else if (item.kind === "notAChoice") {
      rows.push({
        key,
        name: `"${item.text}"`,
        where: `Row ${item.row}`,
        why: NOT_READ_WORDS.notAChoice
      });
    } else {
      rows.push({
        key,
        name: item.name || `Row ${item.row}`,
        where: item.name ? `Row ${item.row}` : "",
        why: NOT_READ_WORDS[item.kind] || "Not read"
      });
    }
  });
  (reading.campers || []).forEach((camper) => {
    const { problem } = bunkOf(camper, groups);
    if (!problem) return;
    rows.push({
      key: `bunk-${camper.key}`,
      name: camper.name || camper.number,
      where: rowsText(camper.rows.slice(0, 1)),
      why:
        problem === "none"
          ? `No ${t.sIn("Group")}`
          : problem === "ambiguous"
            ? `More than one ${t.sIn("Group")} "${camper.bunk}"`
            : `${camper.bunk} isn't one of your ${t.pIn("Group")}: not imported`
    });
  });
  const out = leftOut(reading, groups);
  (reading.notKept || [])
    .filter((note) => !note.camper || out.has(note.camper))
    .forEach((note, i) => {
      rows.push({
        key: `note-${i}`,
        name: note.name,
        where: `Row ${note.row}`,
        why: "Comment not kept: not imported"
      });
    });
  return rows;
}

/** What was read but deserves a look (the reader's toCheck), in words: [{ key, name, where, why }]. */
export function toCheckRows(reading, t) {
  return (reading.toCheck || []).map((item, i) => {
    const key = `check-${i}`;
    const where = item.row ? `Row ${item.row}` : "";
    switch (item.kind) {
      case "listInOneCell":
        return {
          key,
          name: `"${item.text}"`,
          where,
          why: "Read as choices in no order"
        };
      case "sameRankTwice":
        return item.columns
          ? {
              key,
              name: `Columns ${item.columns.join(", ")}`,
              where: "",
              why: `All say ${ordinal(item.rank)}: read as choices in no order`
            }
          : {
              key,
              name: item.number ? `#${item.number}` : where,
              where,
              why: "Another choice for a rank already given: the first row's is kept"
            };
      case "rankNotRead":
        return {
          key,
          name: `"${item.text}"`,
          where,
          why: "Rank not read: read in no order"
        };
      case "numberOnSomeRows":
        return {
          key,
          name: item.name,
          where,
          why: "A camper number on some rows, not others: kept apart"
        };
      case "oneNumberTwoNames":
        return {
          key,
          name: item.name,
          where,
          why: `Camper number ${item.number} is someone else's: this row is left out`
        };
      case "differs":
        return {
          key,
          name: item.name,
          where,
          why:
            item.field === "bunk"
              ? `Another ${t.sIn("Group")} on this row: the first is kept`
              : `Another ${t.sIn("Division")} on this row: the first is kept`
        };
      case "nameFromSheet":
        return {
          key,
          name: item.sheet,
          where: "",
          why: "Name taken from the sheet's tab"
        };
      case "nameFromFile":
        return {
          key,
          name: item.sheet,
          where: "",
          why: "Name taken from the file's name"
        };
      default:
        return {
          key,
          name: where || item.sheet || "",
          where: "",
          why: "Check this"
        };
    }
  });
}

/** Each camper's comments, joined, by camper key (saved with the camper: decision 48.3). */
export function commentsOf(reading) {
  const result = new Map();
  for (const note of reading.notKept || []) {
    if (!note.camper) continue;
    const had = result.get(note.camper);
    result.set(note.camper, had ? `${had}\n${note.text}` : note.text);
  }
  return result;
}

/** The campers not imported because the sheet names a bunk Shoresh doesn't have, by key. */
function leftOut(reading, groups) {
  return new Set(
    groups
      ? (reading.campers || [])
          .filter((camper) => bunkOf(camper, groups).problem === "unknown")
          .map((camper) => camper.key)
      : []
  );
}

/** Comments kept with their camper, to show: [{ key, name, text }]. */
export function keptCommentRows(reading, groups = null) {
  const out = leftOut(reading, groups);
  return (reading.notKept || [])
    .filter((note) => note.camper && !out.has(note.camper))
    .map((note, i) => ({ key: `kept-${i}`, name: note.name, text: note.text }));
}

// ---------- the choices, settled ----------

/**
 * A camper's choices with every name settled: { n, a, l, add, r, k, d, p } with blank keys left
 * out. A linked choice's name is that linked choice (l) and its offering's activity (a), before
 * an activity of the same name (desktop ADR 2026-09-29 D6: the linked choice's name is what a
 * sheet must match); a name the camp has is that activity; Same as is the chosen one; Add carries
 * the name to add; Leave out drops that one choice (decision 53). Returns null for a name not
 * answered yet.
 */
function settledChoice(c, known, answers, linked) {
  const key = foldName(c.name);
  const base = { n: c.name };
  const choice = linked && linked.get(key);
  const activity = known.get(key);
  if (choice && choice.activityId) {
    base.a = choice.activityId;
    base.l = choice.id;
  } else if (activity) {
    base.a = activity.id;
  } else {
    const answer = answers[key];
    if (!answer) return null;
    if (answer.kind === "leave") return undefined;
    if (answer.kind === "same") base.a = answer.activityId;
    else base.add = c.name;
  }
  if (c.rank !== null && c.rank !== undefined) base.r = c.rank;
  base.k = c.kind;
  if (c.day) base.d = c.day;
  if (c.period) base.p = c.period;
  return base;
}

/** "Which camper?"'s answer for a new camper (the others are a saved camper's Id). */
export const NEW_CAMPER = "new";

/** Whether every name Shoresh doesn't know has an answer. */
export function allSettled(newNames, answers) {
  return (newNames || []).every((item) => answers[foldName(item.name)]);
}

/**
 * The request that brings the sheet in (ChoicesImport.Request), or null while a name is not
 * settled. Choices are in the order the sheet gives them.
 */
export function buildRequest({
  reading,
  activities,
  linked,
  answers,
  groups,
  place,
  fileName,
  fingerprint,
  runRevision,
  which = {}
}) {
  const known = activitiesByFold(activities);
  const byId = new Map((activities || []).map((a) => [a.Id, a.Name]));
  const comments = commentsOf(reading);
  const campers = [];
  for (const camper of reading.campers) {
    // A camper whose bunk Shoresh doesn't have isn't imported, counted or seated (word walk
    // W6): the review lists them, "Bunk 9 isn't one of your bunks: not imported". Never guessed.
    const bunk = bunkOf(camper, groups);
    if (bunk.problem === "unknown") continue;
    const choices = [];
    for (const c of camper.choices) {
      const settled = settledChoice(c, known, answers, linked);
      if (settled === null) return null;
      if (settled) choices.push(settled);
    }
    const picked = which[camper.key];
    campers.push({
      // The camper's reading key: "Which camper?" answers are kept by it (whichRows). Shoresh
      // ignores it.
      key: camper.key,
      row: camper.rows[0] ? camper.rows[0].row : null,
      name: camper.name || camper.number,
      camperNumber: camper.number || null,
      comment: comments.get(camper.key) || null,
      groupId: bunk.groupId,
      divisionId: bunk.divisionId,
      choices,
      // ELECT-2.7: rows the director called different campers, and which camper a row is.
      ...(camper.apart ? { apart: true } : {}),
      ...(picked === NEW_CAMPER ? { newCamper: true } : {}),
      ...(picked && picked !== NEW_CAMPER ? { camperId: picked } : {})
    });
  }
  const addActivities = [];
  const remember = {};
  for (const [key, answer] of Object.entries(answers)) {
    const item = (reading.newNames || []).find((n) => foldName(n.name) === key);
    if (!item) continue;
    if (answer.kind === "add") addActivities.push(item.name);
    // An answer Shoresh started from, not one the director gave: nothing to remember.
    if (answer.started) continue;
    if (answer.kind === "leave") remember[`${ANSWER_PREFIX}${key}`] = "leave";
    if (answer.kind === "same" && byId.has(answer.activityId)) {
      remember[`${ANSWER_PREFIX}${key}`] =
        `same|${byId.get(answer.activityId)}`;
    }
  }
  return {
    seasonId: place.seasonId,
    electiveSetId: place.setId,
    weekId: place.weekId,
    scheduleId: place.scheduleId,
    fileName,
    fingerprint: fingerprint || null,
    runRevision: runRevision === undefined ? null : runRevision,
    addActivities,
    remember,
    campers
  };
}

// ---------- card 3: the count ----------

/**
 * The server's "which camper?" questions (ChoicesImport.Check.whichCamper; ELECT-2.7), answered
 * or not, each with
 * the season's campers of that name and "A new camper": [{ key, name, where, options, value }].
 * key is the camper's reading key, which the answers (which) are kept by.
 */
export function whichRows({ check, request, which, t = buildTerms([]) }) {
  return ((check && check.whichCamper) || []).map((question) => {
    const key = request.campers[question.index].key;
    return {
      key,
      name: request.campers[question.index].name,
      where: `Row ${question.row}`,
      options: [
        ...question.choices.map((c) => ({ label: c.label, value: c.id })),
        { label: `A new ${t.sIn("Camper")}`, value: NEW_CAMPER }
      ],
      value: (which && which[key]) || null
    };
  });
}

/**
 * What card 3 says before Bring in, from the request and the server's check: [{ key, text, look }].
 * look marks a line that needs a look (the corner mark). Nothing is resolved silently: hand
 * changes kept, a name Shoresh keeps, campers not on the sheet, choices the set doesn't offer and
 * campers left with no choices are all said.
 */
export function countLines({ request, check, set, t, activities }) {
  const lines = [];
  const camperWords = (n) =>
    `${n} ${n === 1 ? t.sIn("Camper") : t.pIn("Camper")}`;
  const { added, known } = check;
  // No "0 new" or "0 already here": a zero is left out (CORE-6.13).
  const parts = [
    added ? `${added} new` : "",
    known ? `${known} already here` : ""
  ].filter(Boolean);
  lines.push({
    key: "count",
    text: `${camperWords(request.campers.length)}: ${parts.join(", ")}`
  });
  if (check.runId) {
    lines.push({
      key: "run",
      text: `Imported into "${check.runName}" again`
    });
  }
  const nameAt = (i) => request.campers[i].name;
  if (check.handChanged.length) {
    lines.push({
      key: "hand",
      text: `${plural(check.handChanged.length, "camper's choices were", "campers' choices were")} changed by hand: kept`
    });
  }
  check.differs.forEach((i) => {
    lines.push({
      key: `differs-${i}`,
      text: `${nameAt(i)}: the sheet now says something else; the hand change is kept`,
      look: true
    });
  });
  check.renamed.forEach((r) => {
    lines.push({
      key: `renamed-${r.index}`,
      text: `Camper number ${request.campers[r.index].camperNumber} is "${r.savedName}" here; the sheet says "${nameAt(r.index)}". Kept "${r.savedName}".`,
      look: true
    });
  });
  if (check.notOnSheet) {
    lines.push({
      key: "notOnSheet",
      text: `${camperWords(check.notOnSheet)} in "${check.runName}" ${check.notOnSheet === 1 ? "isn't" : "aren't"} on this sheet: their choices stay`
    });
  }
  const offered = new Set((set && set.activityIds) || []);
  const notOffered = new Map();
  for (const camper of request.campers) {
    for (const c of camper.choices) {
      if (c.a && !offered.has(c.a)) {
        const had = notOffered.get(c.a) || { count: 0 };
        had.count += 1;
        notOffered.set(c.a, had);
      }
    }
  }
  const nameOf = new Map((activities || []).map((a) => [a.Id, a.Name]));
  for (const [id, item] of notOffered) {
    lines.push({
      key: `offered-${id}`,
      text: `${nameOf.get(id) || "An activity"} isn't offered in ${set ? set.name : "this set"}: ${plural(item.count, "choice", "choices")}`,
      look: true
    });
  }
  const empty = request.campers.filter((c) => c.choices.length === 0).length;
  if (empty) {
    lines.push({
      key: "empty",
      text: `${camperWords(empty)} with no choices left`,
      look: true
    });
  }
  if (request.addActivities.length) {
    lines.push({
      key: "added",
      text: `Added: ${request.addActivities.join(", ")} (to confirm in ${set ? set.name : "the set"})`
    });
  }
  return lines;
}

/**
 * What Import brought in, said once (the screen's done line and the AI's after import_choices):
 * { text: 'Imported 40 campers to "Chugim · Week 2".', lines: ["38 new", "2 changed by hand:
 * kept", "1 added as activity"] }. done is Import's answer ({ campers, runName, added,
 * handKept, activitiesAdded }); a hand change kept and an activity added are never left unsaid.
 */
export function importedSaid(done, t) {
  const n = done.campers;
  const lines = [{ key: "new", text: `${done.added} new` }];
  if (done.handKept) {
    lines.push({ key: "hand", text: `${done.handKept} changed by hand: kept` });
  }
  if (done.activitiesAdded) {
    lines.push({
      key: "added",
      text: `${done.activitiesAdded} added as ${done.activitiesAdded === 1 ? t.sIn("Activity") : t.pIn("Activity")}`
    });
  }
  return {
    text: `Imported ${n} ${n === 1 ? t.sIn("Camper") : t.pIn("Camper")} to "${done.runName}".`,
    lines
  };
}
