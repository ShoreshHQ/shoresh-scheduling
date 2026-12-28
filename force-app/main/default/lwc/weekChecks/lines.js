/**
 * The counter's lines, as its dropdown lists them (wiki decisions 16, 38, 41 and 43; CORE-6.8):
 * Open, under, over, to look at and notes, each with its key and Accept, those accepted and no
 * worse since left out. Shared by the counter (c/weekChecks) and Shoresh's connector, which
 * reads a week's checks and accepts one for an agent with this same code (docs/protocol/api.md
 * API-1.30, API-1.31), so the two can never say or keep different things.
 */

// The unit of an under or over row when the camp's own word isn't given (the connector).
/** The first line to look at once setup changed since the week was built: the screen's and the AI's. */
export const SETUP_CHANGED_WORDS = "Changed since: setup";

const GROUP_WORDS = { one: "group", many: "groups" };

/**
 * The lines still shown: { open, under, over, look, notes }. measure: c/engine
 * measureWeek's answer with the Why list's rows; accepted: the lines accepted, as kept with the
 * week ({ key, same, size }).
 */
export function checkLines(m, accepted, groupWords = GROUP_WORDS) {
  const shown = (line) => !tucked(accepted, line);
  // An under or over row in its units, "3 short · 2 Bunks", "1 over · 1 Bunk": never "6 of 12"
  // beside "20 of 12" for one activity, which read as a contradiction (UX pass 2026-11-10). The
  // first number is what the heading adds up ("3 short"), and grows when the week gets worse.
  const unit = (row, how) => {
    const size =
      how === "short" ? row.goal - row.placed : row.placed - row.goal;
    const who = row.groups === 1 ? groupWords.one : groupWords.many;
    return `${size} ${how} · ${row.groups} ${who}`;
  };
  return {
    open: (m.open || [])
      .map((line) => ({ ...line, acceptLabel: `Accept: ${line.text}` }))
      .filter(shown),
    under: m.under.rows
      .map((row) => ({
        ...row,
        key: `under|${row.id}|${row.placed}|${row.goal}`,
        same: `under|${row.id}`,
        size: row.goal - row.placed,
        unit: unit(row, "short"),
        said: `${row.name}: ${unit(row, "short")}`,
        acceptLabel: `Accept: ${row.name}, ${unit(row, "short")}`
      }))
      .filter(shown),
    over: m.over.rows
      .map((row) => ({
        ...row,
        key: `over|${row.id}|${row.placed}|${row.goal}`,
        same: `over|${row.id}`,
        size: row.placed - row.goal,
        unit: unit(row, "over"),
        said: `${row.name}: ${unit(row, "over")}`,
        acceptLabel: `Accept: ${row.name}, ${unit(row, "over")}`
      }))
      .filter(shown),
    look: m.look
      .map((line) => ({
        ...line,
        // Desktop FindingsRail: an overlap has nothing to accept.
        acceptable: line.kind !== "overlapping",
        acceptLabel: `Accept: ${line.text}`
      }))
      .filter(shown),
    notes: (m.notes || [])
      .map((line) => ({ ...line, acceptLabel: `Accept: ${line.text}` }))
      .filter(shown)
  };
}

/** How many of these Open lines are cells to fill, not ones the person cleared. */
const toFill = (open) => open.filter((line) => !line.kept).length;

/**
 * How many cells are Open: every one not placed, listed with a reason or not, but for those
 * accepted. One cleared by hand is not to fill, so it is counted apart. open: the Open lines shown.
 */
export function openCountOf(m, open) {
  const accepted = toFill(m.open || []) - toFill(open);
  return m.total - m.placed - accepted;
}

/** How many of the Open lines shown are cells the person cleared. */
export function clearedCountOf(open) {
  return open.length - toFill(open);
}

/**
 * Whether the week needs a look, the screen's mark and the AI's needs_a_look alike: anything shown
 * does but cells the person cleared (LOCK-4.6), and on a week built by hand (byHand) only a real
 * problem, since it is Open and short until it is done. lines: those still shown (checkLines), a
 * changed setup among those to look at.
 */
export function needsALook(m, lines, byHand) {
  const unfinished = openCountOf(m, lines.open) > 0 || lines.under.length > 0;
  return (
    (unfinished && !byHand) ||
    lines.over.length + lines.look.length + lines.notes.length > 0
  );
}

/** Accepted and no worse since: the same line, its size no bigger (CORE-6.8). */
export function tucked(accepted, line) {
  return accepted.some((a) => {
    if (a.same === undefined || a.size === undefined) {
      return a.key === line.key;
    }
    return a.same === line.same && line.size <= a.size;
  });
}

/** What Accept says it hid: the line's words, or "<activity>, <placed> of <goal>". */
export function saidOf(line) {
  return (
    line.text ||
    (line.unit
      ? `${line.name}, ${line.unit}`
      : `${line.name}, ${line.placed} of ${line.goal}`)
  );
}

/** An accepted line as the week keeps it (Apex WeekAccepts): { k, s, n } as JSON. */
export function keptLine(line) {
  return JSON.stringify({
    k: line.key,
    s: line.same === undefined ? null : line.same,
    n: line.size === undefined ? null : line.size
  });
}

/** The lines kept with the week (WeekAccepts.accepted's JSON), as accepted lines. */
export function readKept(text) {
  return JSON.parse(text || "[]").map((line) => ({
    key: line.k,
    same: line.s === null ? undefined : line.s,
    size: line.n === null ? undefined : line.n
  }));
}

/**
 * Priorities met (CORE-6.4), counts only: "High priority minimums met · 9 of 10", then the rest:
 * "Every activity's minimum met · 39" when all are, else "Minimums met · 37 of 39" (coordinator's
 * wording for Greg, 2026-11-12: never "Low priority"). activity: the camp's word, as in a sentence.
 */
export function priorityRowsOf(m, activity = "activity") {
  return (m.priorities || []).map((row) => {
    const high = row.priority === "high";
    const all = !high && row.met === row.total;
    const label = high
      ? "High priority minimums met"
      : all
        ? `Every ${activity}'s minimum met`
        : "Minimums met";
    const ofTotal = all ? "" : `of ${row.total}`;
    return {
      ...row,
      key: `priority-${row.priority}`,
      label,
      ofTotal,
      words: `${label} ${row.met}${ofTotal ? ` ${ofTotal}` : ""}`
    };
  });
}

/** Spread across the week (CORE-6.4): sessions on a day of their own, of repeated sessions. */
export function spreadOf(m) {
  const spread = m.spread;
  return spread && spread.sessions > 0 ? spread : null;
}

/** An Accept the line offers: every line but an overlapping cell (desktop FindingsRail). */
export function acceptable(line) {
  return line.acceptable !== false;
}

/** The words a line is listed by: an under or over row's "<activity>: <placed> of <goal>", else its text. */
export function wordsOf(line) {
  return line.said || line.text;
}

/**
 * What the counter shows, in its own words, as one object an agent reads (API-1.30): the
 * counter's "29 of 35 placed", whether it needs a look, its dropdown's rows in order, and the
 * lines still shown, each with whether it has an Accept. Sections the dropdown leaves out are
 * left out. movement: the week's movement between areas of camp, noted apart from all of them
 * (CORE-6.21). activity: the camp's Activity word, as in a sentence, as the counter says it.
 * byHand: a week of Manual Build (needsALook).
 */
export function counterWords(
  m,
  accepted,
  groupWords,
  activity,
  setupChanged = false,
  byHand = false
) {
  const lines = checkLines(m, accepted, groupWords);
  const listed = (rows) =>
    rows.map((line) => ({ line: wordsOf(line), can_accept: acceptable(line) }));
  // The Build list's first line to look at while setup changed since the week was built, as the
  // screen draws it (weekChecks.js): the same words, counted with the others, nothing to Accept.
  const look = setupChanged
    ? [{ line: SETUP_CHANGED_WORDS, can_accept: false }, ...listed(lines.look)]
    : listed(lines.look);
  const out = {
    placed: `${m.placed} of ${m.total} placed`,
    needs_a_look: needsALook(m, { ...lines, look }, byHand),
    still_needed: m.stillNeeded,
    priorities: priorityRowsOf(m, activity).map((row) => row.words)
  };
  const spread = spreadOf(m);
  if (spread) {
    out.spread = `Spread across the week ${spread.days} of ${spread.sessions} on different days`;
  }
  if (lines.open.length) {
    // A cell the person cleared is explained, not a thing to look at: marked, to be told apart.
    out.open = listed(lines.open).map((row, i) => ({
      ...row,
      ...(lines.open[i].kept && { cleared_by_hand: true })
    }));
  }
  // As the counter: no section at 0 (CORE-6.13).
  if (m.under.count > 0) {
    out.under = { count: m.under.count, lines: listed(lines.under) };
  }
  if (m.over.count > 0) {
    out.over = { count: m.over.count, lines: listed(lines.over) };
  }
  if (look.length) {
    out.to_look_at = look;
  }
  if (lines.notes.length) {
    out.notes = listed(lines.notes);
  }
  // Movement between areas of camp is noted apart, with nothing to accept (CORE-6.21).
  if (m.movement?.length) {
    out.movement = m.movement.map((row) => row.text);
  }
  return out;
}
