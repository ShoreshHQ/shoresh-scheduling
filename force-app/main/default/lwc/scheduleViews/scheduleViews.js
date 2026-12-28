/**
 * The schedule page's three views of one opened schedule, worked out from its days as the server
 * sends them (SchedulesController.openSchedule): Daily View (all groups for one day), Group View
 * (one group's week), and Activity View (where one activity runs across the week). Each grid is
 * { columns, rows, cells } for c-schedule-grid, laid out the way Shoresh desktop lays
 * out its grids: time blocks down the side, one column per group or day, a cell that runs
 * several blocks spanning their rows.
 *
 * A day's rows are the stored format's: cells separated by commas, one per time block; a cell is
 * empty, an item number (from 1), or ^ (the item above carries on). Names are as saved.
 *
 * A day a special day replaces (ADR 0014 slice 5; withSpecials) is that special day's own schedule,
 * with its own time blocks, and says so (`special`): its pill and Group View column carry its name,
 * Group View lays it on its own time blocks (one with the same times as the week's shares its
 * row), and Activity View counts nothing there, as the desktop's activity drilldown ignores it.
 *
 * A cell a rainy-day switch moved to its rain plan (the day's `rain` marks, RainMarks: "group
 * Id|time block Id|activity Id|switched", sent only while the cell still holds that activity;
 * repo docs/adr/0019 choice 9, issue #129) carries `rain`: a quiet raindrop before its name. Only
 * on a view marked `raindrops` (withRaindrops: the Schedules page, the published week); Manual
 * Build and Generated Schedule show a switch as it happens instead.
 */

import { numberedDay } from "c/dayNames";
import { FIELD } from "c/schema";
import { readRow } from "c/savedRow";
const NOT_SET_UP = new Set(["E", "D", "S", "T"]);

/**
 * Whether an item points at something set up in Shoresh: an activity, a fixed or recurring
 * activity, a special event (or day) with its record (ADR 0014 slice 4), or an elective set with
 * its record (ADR 0018 slice E5). An elective, trip, special day or event noted from a file by
 * name only is "not set up yet".
 */
export function isSetUpItem(item) {
  return !NOT_SET_UP.has(item.kind) || Boolean(item.id);
}

/** A special event placed on the grid (with its record), not one noted from a file. */
export function isEventItem(item) {
  return !!item && item.kind === "S" && Boolean(item.id);
}

/** An elective set placed on the grid (with its record, ADR 0018 slice E5), not one noted from a file. */
export function isElectiveItem(item) {
  return !!item && item.kind === "E" && Boolean(item.id);
}

/**
 * "Monday", "Mon" and "Jun 29" for a date sent as "2026-06-29", whatever the browser's time zone;
 * "Day 1", "Day 1" and "Jun 29" in a numbered-days season (WEEK-1.7).
 */
export function dayLabel(dateValue) {
  const [y, m, d] = String(dateValue).split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const numbered = numberedDay(dateValue);
  return {
    label: numbered || date.toLocaleDateString("en-US", { weekday: "long" }),
    short: numbered || date.toLocaleDateString("en-US", { weekday: "short" }),
    sub: date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
  };
}

/** "09:00" -> "9:00 AM". */
export function clock(hhmm) {
  if (!hhmm) {
    return "";
  }
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** What a kind of item is called, in the camp's words. */
export function kindLabel(kind, t) {
  return {
    A: t.sFirst("Activity"),
    F: t.sFirst("FixedActivity"),
    R: t.sFirst("RecurringActivity"),
    E: t.sFirst("ElectiveSet"),
    D: t.sFirst("SpecialDay"),
    S: t.sFirst("SpecialEvent"),
    T: t.sFirst("Trip")
  }[kind];
}

/** The same item on every day: by record for things set up, by kind and name otherwise. */
export function itemKey(item) {
  return isSetUpItem(item)
    ? `${item.kind}:${item.id}`
    : `${item.kind}:${item.name}`;
}

function refKey(ref) {
  return ref.id || ref.name;
}

// What a screen reader hears, and the pointer shows, after a switched cell's name.
export const RAIN_PLAN = "rain plan";

/**
 * A saved cell's mark, per time block (ScheduleGridLocks): locked by the person, changed by hand, or
 * both. A build keeps a cell with any mark; only a lock refuses a change.
 */
export const LOCKED = "1";
export const BY_HAND = "2";
export const LOCKED_BY_HAND = "3";

/**
 * The marks of a week are one set of keys: a locked cell's own key ("date|groupId|blockId"), and for
 * a cell changed by hand this one beside it. So a set asked for a cell's key answers "is it locked".
 */
const HAND = "|hand";
export function handKey(key) {
  return `${key}${HAND}`;
}
export function isHandKey(key) {
  return key.endsWith(HAND);
}

/** The keys a mark puts in the set, for the cell of this key. */
export function keysOfMark(key, mark) {
  return [
    ...(mark === LOCKED || mark === LOCKED_BY_HAND ? [key] : []),
    ...(mark === BY_HAND || mark === LOCKED_BY_HAND ? [handKey(key)] : [])
  ];
}

/** A cell's mark in a set of them; "" for none. */
export function markAt(marks, key) {
  const byHand = marks.has(handKey(key));
  if (marks.has(key)) {
    return byHand ? LOCKED_BY_HAND : LOCKED;
  }
  return byHand ? BY_HAND : "";
}

/** An Id as the first 15 characters, so a mark matches whichever length it was written in. */
const shortId = (id) => String(id || "").slice(0, 15);

/** The view with a rainy-day switch's cells drawn with their raindrop (the Schedules page). */
export function withRaindrops(view) {
  return view ? { ...view, raindrops: true } : view;
}

/**
 * The cells a rainy day switched on a day: "group|block|activity" keys, Ids at 15 characters;
 * none unless the view draws raindrops.
 */
function switchedOn(view, day) {
  if (!view || !view.raindrops) {
    return new Set();
  }
  return new Set(
    ((day && day.rain) || [])
      .map((mark) => mark.split("|"))
      .filter((parts) => parts.length === 4 && parts[3] === "switched")
      .map((parts) => parts.slice(0, 3).map(shortId).join("|"))
  );
}

/** Whether the item starting at a group's block on a day is there from a rainy-day switch. */
function isSwitched(switched, day, groupIndex, blockIndex, item) {
  if (!switched.size || !item || item.kind !== "A") {
    return false;
  }
  const grp = day.groups[groupIndex];
  const block = day.blocks[blockIndex];
  return (
    !!grp &&
    !!block &&
    switched.has([grp.id, block.id, item.id].map(shortId).join("|"))
  );
}

/** A cell with its raindrop: said after the name, and under the pointer. */
function rainy(drawn) {
  return { ...drawn, rain: true, title: `${drawn.title}: ${RAIN_PLAN}` };
}

/**
 * One day's cells for one group: for each time block that starts something, the item (or null
 * for nothing placed) and how many blocks it runs. Blocks an item carries on into are left out.
 */
export function groupCells(day, groupIndex) {
  const cells = [];
  readRow(day.rows[groupIndex], day.items).forEach((read, blockIndex) => {
    if (read && read.carriesOn) {
      cells[cells.length - 1].length += 1;
      return;
    }
    cells.push({ blockIndex, length: 1, item: read ? read.item : null });
  });
  return cells;
}

function readable(view) {
  return ((view && view.days) || []).filter((day) => !day.problem);
}

const NO_PLAN = { blocks: [], groups: [], items: [], rows: [] };

/**
 * The opened schedule with each day a special day replaces swapped for that special day's own
 * schedule (view.specials.days, SchedulesController.openSchedule), marked `special` ({ id, name,
 * notes }); the schedule's own cells for that day are out of sight. The same view when nothing is
 * replaced.
 */
export function withSpecials(view) {
  const replaced = (view && view.specials && view.specials.days) || [];
  if (!replaced.length) {
    return view;
  }
  const byDate = new Map(replaced.map((day) => [day.dateValue, day]));
  return {
    ...view,
    days: view.days.map((day) => {
      const special = byDate.get(day.dateValue);
      if (!special) {
        return day;
      }
      return {
        ...NO_PLAN,
        ...(special.plan || {}),
        locks: [],
        rain: [],
        dateValue: day.dateValue,
        special: {
          id: special.specialDayId,
          name: special.name,
          notes: special.notes || null
        }
      };
    })
  };
}

/** A special event's own schedule as a schedule of one day, for dailyGrid ({ days: [plan] }). */
export function eventPlans(view) {
  return ((view && view.specials && view.specials.events) || []).filter(
    (event) =>
      event.plan && !event.plan.problem && (event.plan.blocks || []).length
  );
}

/** The week's days, for the day pills and Group and Activity View columns. */
export function days(view) {
  return ((view && view.days) || []).map((day, index) => ({
    key: String(index),
    index,
    problem: day.problem,
    special: day.special ? day.special.name : null,
    // A rainy day switched cells here (its pill carries the raindrop, as the mock-up's "Thu").
    rain: !day.problem && switchedOn(view, day).size > 0,
    ...dayLabel(day.dateValue)
  }));
}

/** The special events placed on a day (records only), in the order first placed. */
export function eventsOn(day) {
  if (!day || day.problem || day.special) {
    return [];
  }
  const seen = new Map();
  day.groups.forEach((grp, g) =>
    groupCells(day, g).forEach((c) => {
      if (isEventItem(c.item) && !seen.has(c.item.id)) {
        seen.set(c.item.id, c.item);
      }
    })
  );
  return [...seen.values()];
}

/**
 * Every group in the week, in order, for the group pills. A deleted one says so on its pill, as
 * its column does in Daily View, on every screen that shows the pills.
 */
export function groups(view, divisionOf) {
  const seen = new Map();
  const shown = shownNames(weekGroups(view), divisionOf);
  readable(view).forEach((day) => {
    day.groups.forEach((grp) => {
      if (!seen.has(refKey(grp))) {
        seen.set(refKey(grp), {
          key: refKey(grp),
          name: shownName(shown.get(refKey(grp))) || grp.name,
          gone: grp.gone,
          note: grp.gone ? "(removed)" : null
        });
      }
    });
  });
  return [...seen.values()];
}

/**
 * Every time block in the week, in the order of the day (a block may be on some days only), and
 * the row each day's block is in. A day a special day replaces is one block over the whole day,
 * so its own time blocks add no rows.
 */
function weekRows(view) {
  const seen = new Map();
  const regular = readable(view).filter((day) => !day.special);
  regular.forEach((day) =>
    day.blocks.forEach((block) => {
      if (!seen.has(refKey(block))) {
        seen.set(refKey(block), block);
      }
    })
  );
  const blocks = [...seen.entries()]
    .map(([rowKey, block]) => ({ ...block, rowKey }))
    .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  const index = new Map(blocks.map((block, i) => [block.rowKey, i]));
  return {
    blocks,
    rowOf: (day, blockIndex) => index.get(refKey(day.blocks[blockIndex]))
  };
}

/**
 * How wide a schedule grid (and Manual Build's drawer under it, on the same columns) must be for
 * every column: the time column, then each column at least 88 px and the gap after it.
 */
export function gridMinWidth(columns) {
  return `calc(var(--scheduler-head-w) + ${columns} * (88px + var(--scheduler-space-cell-gap)))`;
}

/** "09:00" -> "9:00", "13:15" -> "1:15": a time as the grid's time column shows it. */
export function shortClock(hhmm) {
  if (!hhmm) {
    return "";
  }
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")}`;
}

/** The block's name is just its time range, "9:00 AM – 9:45 AM" (TimeBlockTriggerHandler). */
function isTimeRange(block) {
  return block.name === `${clock(block.startTime)} – ${clock(block.endTime)}`;
}

function blockRows(blocks) {
  if (!blocks.length) {
    // No day could be read: one empty row, so each day's "Can't be shown" still shows.
    return [
      {
        key: "none",
        name: "",
        time: "",
        said: "",
        gone: false,
        style: "grid-row: 1 / span 1; grid-column: 1 / span 1;"
      }
    ];
  }
  return blocks.map((block, index) => {
    const range = block.startTime
      ? `${clock(block.startTime)} – ${clock(block.endTime)}`
      : null;
    return {
      key: block.rowKey || refKey(block),
      name: block.name,
      // The time column shows times only (wiki decision 36, docs/design round 13): "9:00–9:45".
      // A block saved without times shows its name instead.
      time: block.startTime
        ? `${shortClock(block.startTime)}–${shortClock(block.endTime)}`
        : block.name,
      // What a screen reader hears: the block's name and its times, once when the name already
      // is the time range (a block saved without a name, desktop blockLabelParts).
      said:
        range && !isTimeRange(block) ? `${block.name}, ${range}` : block.name,
      // Its times, for a sheet that names it as the whole week's file does.
      startTime: block.startTime,
      endTime: block.endTime,
      gone: block.gone,
      style: `grid-row: ${index + 1} / span 1; grid-column: 1 / span 1;`
    };
  });
}

function place(rowIndex, columnIndex, length) {
  return `grid-row: ${rowIndex + 1} / span ${length}; grid-column: ${columnIndex + 2} / span 1;`;
}

/**
 * What one cell shows. Every placed cell is the one raised look; what kind it is rides on flags
 * the grid draws as marks (wiki decisions 36 to 41): setTime (a fixed or recurring activity: the
 * lock), notSetUp (a dashed edge), gone (removed since: the name struck through). An Open cell
 * is recessed and shows no word; "Open" stays its name for screen readers. activityKey says
 * which activity a cell is, for the same-activity outlines. A special event placed on the grid
 * (decision 47.3) carries its quiet flag before the name (event), and eventKey says which event
 * it is: in Daily View the bunks next to each other holding it over the same blocks are drawn as
 * one cell (c-schedule-grid; mockup design-research/special-r1 placed.html). An elective
 * set placed on the grid (ADR 0018 slice E5, decision 53.2) is drawn the same way, one cell across
 * the bunks side by side, with its set mark before the name (elective; electiveKey says which).
 */
function cellView(item, t) {
  if (!item) {
    return {
      text: "Open",
      open: true,
      className: "cell cell_open",
      note: null,
      title: "Open"
    };
  }
  const kind = kindLabel(item.kind, t);
  if (isEventItem(item)) {
    return {
      text: item.name,
      event: true,
      eventKey: `S:${item.id}`,
      gone: !!item.gone,
      className: "cell cell_event",
      note: item.gone ? "(removed)" : null,
      title: `${item.name}: ${kind}`
    };
  }
  if (isElectiveItem(item)) {
    return {
      text: item.name,
      elective: true,
      electiveKey: `E:${item.id}`,
      gone: !!item.gone,
      className: "cell cell_event",
      note: item.gone ? "(removed)" : null,
      title: `${item.name}: ${kind}`
    };
  }
  if (!isSetUpItem(item)) {
    return {
      text: item.name,
      notSetUp: true,
      className: "cell cell_not-set-up",
      note: "not set up yet",
      title: `${item.name}: ${kind}, not set up in Shoresh yet`
    };
  }
  const setTime = item.kind === "F" || item.kind === "R";
  return {
    text: item.name,
    setTime,
    gone: !!item.gone,
    activityKey: item.kind === "A" ? `A:${item.id}` : null,
    className: setTime ? "cell cell_set-time" : "cell cell_activity",
    note: item.gone ? "(removed)" : null,
    title: item.kind === "A" ? item.name : `${item.name}: ${kind}`
  };
}

/** at.slot: the day, group, and time block (positions in the day) the cell starts at. */
function cell(key, at, item, t) {
  return {
    key,
    row: at.row,
    column: at.column,
    length: at.length,
    slot: at.slot,
    style: place(at.row, at.column, at.length),
    ...cellView(item, t)
  };
}

/**
 * A day that could not be read, in Group or Activity View: its whole column says so, in camp
 * words. Why (the day's problem: the server's reason, about how the day is stored) is no help
 * to a director and isn't shown.
 */
function problemCell(dayIndex, rowCount) {
  return {
    key: `${dayIndex}-problem`,
    row: 0,
    column: dayIndex,
    length: Math.max(rowCount, 1),
    style: place(0, dayIndex, Math.max(rowCount, 1)),
    text: "Can't be shown",
    className: "cell cell_problem",
    note: null,
    title: null
  };
}

/**
 * twin (DIV-1.4): { name, division } of a group shown with its division, which a narrow header
 * draws as two lines, the division under the name, so neither is cut to "Bunk 4 (...".
 */
function column(key, label, sub, gone, twin) {
  return {
    key,
    label,
    sub,
    note: gone ? "(removed)" : null,
    ...(twin ? { name: twin.name, division: twin.division } : {})
  };
}

/**
 * DIV-1.4: the groups to show with their divisions, "Bunk 1 (Seniors)", where two of them share a
 * name (each group counted once over the week, by its first name): Map(group key -> { name,
 * division }), shownName says it. Any other group is shown by its own name that day. divisionOf:
 * Map(group id -> division name); a group it does not know is not in the map.
 */
function shownNames(refs, divisionOf) {
  const nameOf = new Map();
  refs.forEach((grp) => {
    if (!nameOf.has(refKey(grp))) {
      nameOf.set(refKey(grp), grp.name);
    }
  });
  const count = new Map();
  nameOf.forEach((name) => count.set(name, (count.get(name) || 0) + 1));
  const shown = new Map();
  refs.forEach((grp) => {
    const division = divisionOf && divisionOf.get(grp.id);
    if (division && count.get(nameOf.get(refKey(grp))) > 1) {
      shown.set(refKey(grp), { name: nameOf.get(refKey(grp)), division });
    }
  });
  return shown;
}

/** DIV-1.4: a group shown with its division, as one line of text: "Bunk 1 (Seniors)". */
function shownName(twin) {
  return twin ? `${twin.name} (${twin.division})` : null;
}

/**
 * DIV-1.4: Map(group key -> "Bunk 1 (Seniors)") for the week's groups shown with their divisions,
 * for the lines that name a group (the checks, the Why list, its notes); any other group is
 * named by its own name.
 */
export function groupNamesShown(view, setup) {
  const out = new Map();
  // The groups of the readable days, as the headers count them.
  shownNames(weekGroups(view), divisionsOfGroups(setup)).forEach((twin, key) =>
    out.set(key, shownName(twin))
  );
  return out;
}

/**
 * DIV-1.4: a copy of the week to show (never to save) with each day's groups named as shown
 * beside the others: "Bunk 1 (Seniors)" where two share a name, with its own name and division
 * kept apart for a narrow header (twin: { name, division }). The week itself when no two share a
 * name.
 */
export function withDivisionNames(view, setup) {
  return withDivisionsOf(view, divisionsOfGroups(setup));
}

/**
 * DIV-1.4: the same copy from Map(group id -> division name), where the week comes with its
 * groups' divisions instead of the season's setup (the AI's week view, /v1/week_view).
 */
export function withDivisionsOf(view, divisionOf) {
  if (!view || !view.days) {
    return view;
  }
  // The groups of the readable days, as the headers count them.
  const shown = shownNames(weekGroups(view), divisionOf);
  if (!shown.size) {
    return view;
  }
  return {
    ...view,
    days: view.days.map((day) => {
      if (!day || !day.groups) {
        return day;
      }
      return {
        ...day,
        groups: day.groups.map((grp) => {
          const twin = shown.get(refKey(grp));
          return twin ? { ...grp, name: shownName(twin), twin } : grp;
        })
      };
    })
  };
}

/** Every group of the week's readable days, and of one more day (a special day's plan). */
function weekGroups(view, day) {
  const all = [...readable(view || { days: [] }), ...(day ? [day] : [])];
  return all.flatMap((d) => d.groups || []);
}

/**
 * DIV-1.4: Map(group id -> division name) from the season's setup. A group in no division
 * (DIV-1.1, its holding record) has none: it is shown by its name.
 */
export function divisionsOfGroups(setup) {
  const out = new Map();
  ((setup && setup.programs) || []).forEach((entry) =>
    (entry.divisions || [])
      .filter((d) => !d.division[FIELD.Division.NoDivision])
      .forEach((d) =>
        (d.groups || []).forEach((g) => out.set(g.Id, d.division.Name))
      )
  );
  return out;
}

/** Daily View: one day, a column per group. divisionOf: see shownNames (DIV-1.4). */
export function dailyGrid(view, dayIndex, t, divisionOf) {
  const day = view && view.days[dayIndex];
  if (!day || day.problem) {
    return null;
  }
  const cells = [];
  const switched = switchedOn(view, day);
  day.groups.forEach((grp, g) => {
    groupCells(day, g).forEach((c) => {
      let drawn = cell(
        `${g}-${c.blockIndex}`,
        {
          row: c.blockIndex,
          column: g,
          length: c.length,
          slot: { day: dayIndex, group: g, block: c.blockIndex }
        },
        c.item,
        t
      );
      if (isSwitched(switched, day, g, c.blockIndex, c.item)) {
        drawn = rainy(drawn);
      }
      // The same event or elective set over the same blocks in bunks side by side is one cell
      // (ADR 0014; ADR 0018 slice E5, decision 53.2).
      const mergeAs = drawn.eventKey || drawn.electiveKey;
      if (mergeAs) {
        drawn.mergeKey = `${mergeAs}|${c.blockIndex}|${c.length}`;
      }
      cells.push(drawn);
    });
  });
  const shown = shownNames(weekGroups(view, day), divisionOf);
  return {
    columns: day.groups.map((grp) => {
      // A week already named for showing (withDivisionNames) keeps its own name and division.
      const twin = shown.get(refKey(grp)) || grp.twin || null;
      return column(
        refKey(grp),
        shownName(twin) || grp.name,
        null,
        grp.gone,
        twin
      );
    }),
    rows: blockRows(day.blocks),
    cells
  };
}

/**
 * A day a special day replaces, in a week grid (Group View, Activity View): its whole column is
 * one cell named for it, which opens its own schedule (Greg 2026-10-29).
 */
function specialCell(dayIndex, rowCount, special, t) {
  const length = Math.max(rowCount, 1);
  return {
    key: `${dayIndex}-special`,
    row: 0,
    column: dayIndex,
    length,
    style: place(0, dayIndex, length),
    text: special.name,
    className: "cell cell_plan",
    note: null,
    title: t ? `${special.name}: ${t.sFirst("SpecialDay")}` : special.name,
    // Opens the special day's own schedule (Greg 2026-10-29).
    opens: special.id
  };
}

/** A day's column heading: a day a special day replaces carries its name ("Friday · Field Day"). */
function dayColumn(d) {
  return column(
    d.key,
    d.special ? `${d.label} · ${d.special}` : d.label,
    d.sub,
    false
  );
}

/** Group View: one group's week, a column per day. */
export function groupGrid(view, groupKey, t) {
  const { blocks, rowOf } = weekRows(view);
  const cells = [];
  const columns = days(view).map(dayColumn);
  (view.days || []).forEach((day, dayIndex) => {
    if (day.problem) {
      cells.push(problemCell(dayIndex, blocks.length));
      return;
    }
    if (day.special) {
      cells.push(specialCell(dayIndex, blocks.length, day.special, t));
      return;
    }
    const g = day.groups.findIndex((grp) => refKey(grp) === groupKey);
    if (g < 0) {
      return;
    }
    const switched = switchedOn(view, day);
    groupCells(day, g).forEach((c) => {
      const first = rowOf(day, c.blockIndex);
      const last = rowOf(day, c.blockIndex + c.length - 1);
      const drawn = cell(
        `${dayIndex}-${first}`,
        {
          row: first,
          column: dayIndex,
          length: last - first + 1,
          slot: { day: dayIndex, group: g, block: c.blockIndex }
        },
        c.item,
        t
      );
      cells.push(
        isSwitched(switched, day, g, c.blockIndex, c.item)
          ? rainy(drawn)
          : drawn
      );
    });
  });
  return { columns, rows: blockRows(blocks), cells };
}

/**
 * Activity View's cards: the camp's activities (the catalogue, in order), and any activity in
 * this schedule that is not in it any more. Only an activity that is deleted is marked so, the
 * same as its cells (one that is just in another season is listed, not marked). Each says how many groups do it and how often.
 */
export function activityCards(view, catalogue, t) {
  const counts = new Map();
  // A day a special day replaces counts nothing (desktop: the activity drilldown ignores it).
  readable(view)
    .filter((day) => !day.special)
    .forEach((day) =>
      day.groups.forEach((grp, g) =>
        groupCells(day, g).forEach((c) => {
          if (c.item && c.item.kind === "A") {
            const entry = counts.get(c.item.id) || {
              groups: new Set(),
              times: 0,
              name: c.item.name,
              gone: !!c.item.gone
            };
            entry.groups.add(refKey(grp));
            entry.times += 1;
            counts.set(c.item.id, entry);
          }
        })
      )
    );
  const cards = (catalogue || []).map((a) => ({ key: a.Id, name: a.Name }));
  const known = new Set(cards.map((card) => card.key));
  counts.forEach((entry, id) => {
    if (!known.has(id)) {
      cards.push({ key: id, name: entry.name, gone: entry.gone });
    }
  });
  return cards.map((card) => {
    const entry = counts.get(card.key);
    const groupCount = entry ? entry.groups.size : 0;
    const times = entry ? entry.times : 0;
    return {
      ...card,
      summary: `${groupCount} ${groupCount === 1 ? t.sIn("Group") : t.pIn("Group")} · ${times} ${times === 1 ? "time" : "times"} this ${t.sIn("Week")}`
    };
  });
}

/**
 * Activity View, opened on one activity: in each block of each day, the groups doing it. A day a
 * special day replaces is one cell named for it (nothing there is counted).
 */
export function activityGrid(view, activityId, t) {
  const { blocks, rowOf } = weekRows(view);
  const cells = [];
  (view.days || []).forEach((day, dayIndex) => {
    if (day.problem) {
      cells.push(problemCell(dayIndex, blocks.length));
      return;
    }
    if (day.special) {
      cells.push(specialCell(dayIndex, blocks.length, day.special, t));
      return;
    }
    const names = new Map();
    const switched = switchedOn(view, day);
    day.groups.forEach((grp, g) =>
      groupCells(day, g).forEach((c) => {
        if (c.item && c.item.kind === "A" && c.item.id === activityId) {
          // A group here from a rainy-day switch: its raindrop before its name.
          const rain = isSwitched(switched, day, g, c.blockIndex, c.item);
          for (let b = c.blockIndex; b < c.blockIndex + c.length; b++) {
            const row = rowOf(day, b);
            names.set(row, [
              ...(names.get(row) || []),
              { name: grp.name, rain }
            ]);
          }
        }
      })
    );
    blocks.forEach((block, row) => {
      const here = names.get(row) || [];
      cells.push({
        key: `${dayIndex}-${row}`,
        row,
        column: dayIndex,
        length: 1,
        style: place(row, dayIndex, 1),
        className: here.length
          ? "cell cell_activity-here"
          : "cell cell_activity-none",
        names: here.map((entry, i) => ({
          key: String(i),
          name: entry.name,
          rain: entry.rain,
          said: entry.rain ? `, ${RAIN_PLAN}` : null
        })),
        title: here.length
          ? here
              .map((entry) => {
                return entry.rain ? `${entry.name} (${RAIN_PLAN})` : entry.name;
              })
              .join(", ")
          : "Open"
      });
    });
  });
  return {
    columns: days(view).map(dayColumn),
    rows: blockRows(blocks),
    cells
  };
}

/**
 * A place's week (PUB-6.8), opened on one location: in each block of each day, what is there and
 * the groups doing it, "Swim (Cedar, Oak)". isHere(item): whether a placed item runs at the place.
 * A group there from a rainy-day switch puts its raindrop before its item. A day a special day
 * replaces is one cell named for it, as in Activity View. nameOf(item): what an item is called
 * there (a staff member's week, PUB-6.14, adds its location: "Swim · Lake (Cedar, Oak)").
 */
export function locationGrid(view, isHere, t, nameOf = (item) => item.name) {
  const { blocks, rowOf } = weekRows(view);
  const cells = [];
  (view.days || []).forEach((day, dayIndex) => {
    if (day.problem) {
      cells.push(problemCell(dayIndex, blocks.length));
      return;
    }
    if (day.special) {
      cells.push(specialCell(dayIndex, blocks.length, day.special, t));
      return;
    }
    // row -> item name -> { groups, rain }, in the order first met.
    const byRow = new Map();
    const switched = switchedOn(view, day);
    day.groups.forEach((grp, g) =>
      groupCells(day, g).forEach((c) => {
        if (!c.item || !isHere(c.item)) {
          return;
        }
        const rain = isSwitched(switched, day, g, c.blockIndex, c.item);
        for (let b = c.blockIndex; b < c.blockIndex + c.length; b++) {
          const row = rowOf(day, b);
          const items = byRow.get(row) || new Map();
          const name = nameOf(c.item);
          const entry = items.get(name) || { groups: [], rain: false };
          entry.groups.push(grp.name);
          entry.rain = entry.rain || rain;
          items.set(name, entry);
          byRow.set(row, items);
        }
      })
    );
    blocks.forEach((block, row) => {
      const here = [...(byRow.get(row) || new Map()).entries()].map(
        ([name, entry]) => ({
          name: `${name} (${entry.groups.join(", ")})`,
          rain: entry.rain
        })
      );
      cells.push({
        key: `${dayIndex}-${row}`,
        row,
        column: dayIndex,
        length: 1,
        style: place(row, dayIndex, 1),
        className: here.length
          ? "cell cell_activity-here"
          : "cell cell_activity-none",
        names: here.map((entry, i) => ({
          key: String(i),
          name: entry.name,
          rain: entry.rain,
          said: entry.rain ? `, ${RAIN_PLAN}` : null
        })),
        title: here.length ? here.map((entry) => entry.name).join(", ") : "Open"
      });
    });
  });
  return {
    columns: days(view).map(dayColumn),
    rows: blockRows(blocks),
    cells
  };
}
