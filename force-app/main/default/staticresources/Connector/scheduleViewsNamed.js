/**
 * DIV-1.4: the published group and activity schedules' rows, as the AI reads them, with two
 * groups of one name each named with its division, "Bunk 4 (Hilltop)", by the screens' own rule
 * (scheduleViews withDivisionsOf), on the published week as Shoresh's own view of it draws it
 * (/v1/week_view). Done here, in the connector, as one logic for its three doors (repo ADR 0024
 * choice 3); the rows themselves go out to a camp's other systems unchanged.
 *
 * The rows are read in the shape OutgoingGroupSchedule and OutgoingActivitySchedule send them
 * (fields, how groups are joined, OutgoingRows.csvOf's CSV). Any answer it can't read keeps its
 * rows as they came, never an error; the shared examples (staticresources/SameNameExamples.json),
 * which SameNameExamplesTest checks Shoresh still sends and scheduleViewsNamed.test.js checks
 * are still renamed, fail when that shape changes on either side.
 */

/** A cell OutgoingRows.csvOf kept as text with a leading ' (one a spreadsheet would run). */
const KEPT_AS_TEXT = /^'[=+\-@\t\r\n]/;

/** The reads whose rows are named as the screens name them. */
const NAMED_READS = ["group_schedule", "activity_schedule"];

/** Whether a read's rows are named as the screens name them (namedAsShown). */
const namesTwins = (api) => NAMED_READS.includes(api);

/**
 * A read's answer text (JSON or, asCsv, CSV) with its groups named as the screens name them, on
 * weekView (null when it couldn't be read); loadViews answers the screens' scheduleViews module.
 * Never throws: any shape it can't read, and any other read, is answered as it came (DIV-1.4).
 */
async function namedAsShown(api, text, weekView, { asCsv, loadViews }) {
  if (!namesTwins(api)) return text;
  const by = api === "group_schedule" ? twinsNamed : activityTwinsNamed;
  try {
    return await by(text, weekView, asCsv, loadViews);
  } catch {
    // Any shape it can't read: the rows as they came (DIV-1.4).
    return text;
  }
}

/**
 * DIV-1.4: a group schedule's rows, JSON or CSV, with two groups of one name each named with its
 * division, "Bunk 4 (Hilltop)", by the screens' own rule (scheduleViews withDivisionsOf),
 * on the published week's groups by id and their divisions (/v1/week_view, groupDivisions), program
 * by program as the week view counts them. The rows carry no group id, so a row is matched by its name
 * and division: groups the rule names alike share both. One in no division, and every group whose
 * name no other shares, keeps its name. Without the week view, or on any other answer, the rows
 * stay as they came, as they go out to a camp's other systems.
 */
async function twinsNamed(text, weekView, asCsv, loadViews) {
  const shown = await shownWeeks(weekView, loadViews);
  if (!shown) return text;
  const shownAs = new Map();
  for (const week of shown.weeks) {
    for (const day of week.days) {
      for (const grp of day?.groups || []) {
        if (grp.twin)
          shownAs.set(twinKey(grp.twin.name, grp.twin.division), grp.name);
      }
    }
  }
  if (!shownAs.size) return text;
  return asCsv ? csvTwinsNamed(text, shownAs) : jsonTwinsNamed(text, shownAs);
}

/**
 * The published week's programs as the screens show them, program by program as the week view
 * and the screens tell twins apart: each its days with two groups of one name named with their
 * divisions (grp.twin keeps the plain name), and its own days as published (regular), under any
 * special day. Null without the week view or the screens' rule.
 */
async function shownWeeks(weekView, loadViews) {
  if (!weekView || !Array.isArray(weekView.programs)) return null;
  let views;
  try {
    views = await loadViews();
  } catch {
    return null;
  }
  const divisionOf = new Map(Object.entries(weekView.groupDivisions || {}));
  const weeks = weekView.programs.map((program) => {
    const week = { days: views.withSpecials(program?.view || {})?.days || [] };
    return {
      days: views.withDivisionsOf(week, divisionOf).days,
      regular: program?.view?.days || []
    };
  });
  return { views, weeks };
}

/**
 * DIV-1.4: an activity schedule's rows, JSON or CSV, with its groups named as the screens name
 * them, "Cedar (Juniors), Oak". Each row's groups come from the week view, matched as
 * OutgoingActivitySchedule groups them (date, time block, times and activity), in program order
 * then the schedule's: never by splitting the text, as a name can hold a comma. A special day is
 * read as OutgoingSpecialDay sends it: its plan's lines for the program's own groups only, then
 * each of them with no line in it as a row named for the special day, with no times. A row is renamed
 * only when the view's plain names, joined, are its groups exactly; any other row, and every
 * row without the week view, stays as it came, as it goes out to a camp's other systems.
 */
async function activityTwinsNamed(text, weekView, asCsv, loadViews) {
  const shown = await shownWeeks(weekView, loadViews);
  if (!shown) return text;
  const byKey = new Map();
  let twins = false;
  const add = (key, grp) => {
    twins = twins || !!grp.twin;
    const at = byKey.get(key) || { plain: [], shown: [] };
    at.plain.push(grp.twin ? grp.twin.name : grp.name);
    at.shown.push(grp.name);
    byKey.set(key, at);
  };
  for (const week of shown.weeks) {
    // Each group as the screens name it, by id, for one a special day's plan has no line for.
    const named = new Map();
    for (const day of week.days) {
      for (const grp of day?.groups || []) {
        if (!named.has(grp.id)) named.set(grp.id, grp);
      }
    }
    week.days.forEach((day, d) => {
      if (day.problem) return;
      const own = day.special ? week.regular[d].groups : null;
      const ownIds = own && new Set(own.map((grp) => grp.id));
      const inPlan = new Set();
      day.groups.forEach((grp, g) => {
        if (ownIds && !ownIds.has(grp.id)) return;
        inPlan.add(grp.id);
        for (const c of shown.views.groupCells(day, g)) {
          const first = day.blocks[c.blockIndex];
          const last = day.blocks[c.blockIndex + c.length - 1];
          if (!c.item || !first || !last) continue;
          add(
            activityKey(
              day.dateValue,
              c.item.name,
              first.name,
              first.startTime,
              last.endTime
            ),
            grp
          );
        }
      });
      for (const grp of own || []) {
        if (inPlan.has(grp.id)) continue;
        const { name } = day.special;
        add(
          activityKey(day.dateValue, name, name, "", ""),
          named.get(grp.id) || grp
        );
      }
    });
  }
  if (!twins) return text;
  const shownOf = (row) => {
    const at = byKey.get(
      activityKey(
        row.date,
        row.activity,
        row.time_block,
        row.start_time,
        row.end_time
      )
    );
    return at && at.plain.join(", ") === row.groups
      ? at.shown.join(", ")
      : null;
  };
  return asCsv ? csvGroupsNamed(text, shownOf) : jsonGroupsNamed(text, shownOf);
}

/** One activity at one time, as OutgoingActivitySchedule groups its rows. */
const activityKey = (date, activity, block, start, end) =>
  [date, String(activity ?? "").toLowerCase(), block, start, end].join(
    "\u0000"
  );

function jsonGroupsNamed(text, shownOf) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(parsed?.records)) return text;
  return JSON.stringify({
    ...parsed,
    records: parsed.records.map((row) => {
      const shown = shownOf(row);
      return shown ? { ...row, groups: shown } : row;
    })
  });
}

/** The activity schedule's CSV file with its groups cells renamed; every other cell as it came. */
function csvGroupsNamed(text, shownOf) {
  const lines = csvLines(text);
  const header = (lines[0] || []).map(csvValue);
  const at = (f) => header.indexOf(f);
  const fields = [
    "date",
    "activity",
    "time_block",
    "start_time",
    "end_time",
    "groups"
  ];
  if (fields.some((f) => at(f) < 0)) return text;
  return lines
    .map((cells, i) => {
      if (i === 0 || cells.length < header.length) return cells.join(",");
      // A cell kept as text with a leading ' (one a spreadsheet would run) is read without it.
      const plain = (f) => {
        const v = csvValue(cells[at(f)]);
        return KEPT_AS_TEXT.test(v) ? v.slice(1) : v;
      };
      const row = Object.fromEntries(fields.map((f) => [f, plain(f)]));
      const shown = shownOf(row);
      if (!shown) return cells.join(",");
      const kept = csvValue(cells[at("groups")]) === row.groups ? "" : "'";
      const out = [...cells];
      out[at("groups")] = csvCell(kept + shown);
      return out.join(",");
    })
    .join("\n");
}

/** One group as its name and division. */
const twinKey = (name, division) => `${name}\u0000${division ?? ""}`;

function jsonTwinsNamed(text, shownAs) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(parsed?.records)) return text;
  return JSON.stringify({
    ...parsed,
    records: parsed.records.map((row) => {
      const shown =
        row.division && shownAs.get(twinKey(row.group, row.division));
      return shown ? { ...row, group: shown } : row;
    })
  });
}

/**
 * The CSV file Shoresh sends (OutgoingRows.csvOf) with its group cells renamed; every other cell
 * as it came. A cell kept as text with a leading ' (one a spreadsheet would run) keeps it.
 */
function csvTwinsNamed(text, shownAs) {
  const lines = csvLines(text);
  const header = (lines[0] || []).map(csvValue);
  const g = header.indexOf("group");
  const d = header.indexOf("division");
  if (g < 0 || d < 0) return text;
  return lines
    .map((cells, i) => {
      if (i === 0 || cells.length <= Math.max(g, d)) return cells.join(",");
      let name = csvValue(cells[g]);
      const kept = KEPT_AS_TEXT.test(name) ? "'" : "";
      if (kept) name = name.slice(1);
      const shown = shownAs.get(twinKey(name, csvValue(cells[d]) || null));
      if (!shown || !csvValue(cells[d])) return cells.join(",");
      const out = [...cells];
      out[g] = csvCell(kept + shown);
      return out.join(",");
    })
    .join("\n");
}

/** A CSV file's lines, each its cells as written (quotes kept), quoted line breaks inside. */
function csvLines(text) {
  const lines = [];
  let cells = [];
  let cell = "";
  let quoted = false;
  for (const ch of text) {
    if (quoted) {
      cell += ch;
      if (ch === '"') quoted = false;
    } else if (ch === '"') {
      cell += ch;
      quoted = true;
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n") {
      cells.push(cell);
      lines.push(cells);
      cells = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  lines.push(cells);
  return lines;
}

/** A cell as written, read as its text. */
function csvValue(cell) {
  return cell.startsWith('"') ? cell.slice(1, -1).replace(/""/g, '"') : cell;
}

/** A text written as a cell, as OutgoingRows.csvOf writes it. */
function csvCell(text) {
  return /[,"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

module.exports = { namesTwins, namedAsShown };
