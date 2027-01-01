/**
 * The week screens' own working, run in the connector: building a week as Generated Schedule does
 * (API-1.19, API-1.127), its counter's checks (API-1.30, API-1.31, API-1.44), the week as its
 * screen opens it (API-1.123), the Lock menu's save (API-1.37) and the Versions panel's list
 * (API-1.32). Each answer is said with the `answer` the caller hands in (client.js).
 */
const { wanted } = require("./camp");
const { Refused, lockedCells, draftOf, lockKeysOf } = require("./cells");
const { oneNamed, refused } = require("./common");
const undoHeld = require("./undo");

/**
 * lock_cells and unlock_cells (API-1.37), the Lock menu's own save. While the connector holds
 * an Undo, the week is read first, as the screen's menu has it, so the cells the choice reaches
 * are known (lockKeysOf): an Undo of an earlier step leaves them as chosen, and goes on past the
 * Lock, as the screen's does (API-1.14).
 */
async function lockCells(request, input, { extra, asked, org, load, answer }) {
  if (undoHeld.nothingHeld(org)) return answer(await asked(request));
  const fields = {};
  for (const field of ["season", "week", "program", "schedule"]) {
    if (input[field] !== undefined) fields[field] = input[field];
  }
  // Unread, no Undo is risked past the Lock; the Lock below says for itself why it failed.
  const before = await extra(null, async ({ read }) => {
    const got = await read("week_checks", fields);
    return got.status === 200 ? JSON.parse(got.body) : null;
  });
  const done = await asked(request);
  if (done.undo && done.undo.kind === "lock") {
    let keys = null;
    if (
      before &&
      before.inputs &&
      before.inputs.scheduleId === done.undo.schedule
    ) {
      try {
        keys = lockKeysOf(await load(), before, done.undo);
      } catch {
        keys = null;
      }
    }
    undoHeld.hold(
      org,
      done.undo,
      keys ? { keys, locks: done.undo.action === "Lock" } : null
    );
  }
  return answer(done);
}

/**
 * build_week (API-1.19): reads what Generate reads (GET /v1/build_week), builds the week here with
 * Generated Schedule's own engine module (shipped beside this file, API-1.20), and saves it through
 * the screen's own save (POST /v1/build_week). The engine's refusal comes back in its own words.
 * An action of the screen's Build menu (API-1.127 to API-1.130) goes the same way, worked out by
 * the screen's buildMenu.js, and ends with the count the screen says.
 */
async function build(capability, input, at, engine, checks) {
  const { fields } = wanted(capability, input);
  const query = {};
  for (const field of ["season", "week", "program"]) {
    if (fields[field] !== undefined) query[field] = fields[field];
  }
  const got = await at.read(capability.api, query);
  if (got.status !== 200) return at.answer(got);
  const inputs = JSON.parse(got.body);
  const built = capability.buildAction
    ? (await checks()).menuForAgent(inputs, {
        action: capability.buildAction,
        week: input.week,
        option: input.option
      })
    : (await engine()).buildForAgent(inputs);
  if (!built.ok) return { ok: false, status: 400, text: built.error };
  if (built.unchanged) {
    return { ok: true, status: 200, text: built.unchanged };
  }
  const saved = at.answer(
    await at.send(capability.api, { ...fields, ...built.save })
  );
  if (!saved.ok) return saved;
  if (built.said) {
    // A Build menu action already ends with its own count (API-1.127 to API-1.130).
    return { ...saved, text: `${saved.text} ${built.said}` };
  }
  return {
    ...saved,
    text: `${saved.text}${await counterAfter(fields, at, checks)}`
  };
}

/**
 * What the counter shows of a week just built, as the screen shows it beside the grid (UX pass
 * 2026-11-10: build_week said only "Built Week 2.", so an AI had nothing to pass on): its
 * "N of M placed", then every line to look at in the counter's words, then its notes. A counter
 * that can't be read adds nothing; the build itself is saved and said.
 */
async function counterAfter(fields, at, checks) {
  const query = {};
  for (const field of ["season", "week", "program"]) {
    if (fields[field] !== undefined) query[field] = fields[field];
  }
  // The week is saved by now: nothing here may make it look as if the build failed (an AI would
  // build it again), so trouble reading the counter only says the checks weren't read: a bare
  // "Built" could be taken for "no problems".
  return at.extra(CHECKS_UNREAD, async ({ read }) => {
    const got = await read("week_checks", query);
    if (!got || got.status !== 200) return CHECKS_UNREAD;
    const m = await checks();
    const { measure, accepted, groupWords, activity, setupChanged, byHand } =
      counterOf(m, JSON.parse(got.body));
    const words = m.counterWords(
      measure,
      accepted,
      groupWords,
      activity,
      setupChanged,
      byHand
    );
    // A line's own full stop goes, so the list ends with one ("…kept as it was..").
    const said = (rows) => rows.map((l) => l.line.replace(/\.$/, ""));
    const look = said([
      // A cell the person cleared is explained by read_week_checks, not a thing to look at.
      ...(words.open || []).filter((l) => !l.cleared_by_hand),
      ...((words.under && words.under.lines) || []),
      ...((words.over && words.over.lines) || []),
      ...(words.to_look_at || [])
    ]);
    // Notes are the counter's own heading, not something to look at.
    const notes = said(words.notes || []);
    return (
      ` ${words.placed}.` +
      (look.length ? ` To look at: ${look.join("; ")}.` : "") +
      (notes.length ? ` Notes: ${notes.join("; ")}.` : "")
    );
  });
}

const CHECKS_UNREAD =
  " The week's checks couldn't be read this time: read_week_checks reads them.";

/**
 * read_week_checks and accept_line (API-1.30, API-1.31, API-1.44): reads what Generated
 * Schedule or Manual Build reads to show its counter (GET /v1/week_checks), works the counter out here with the screen's own
 * modules (shipped beside this file), and answers it in the counter's words (on Generated
 * Schedule with its locked cells and the week as read, seen, which its cell edits, lock_cells and
 * unlock_cells hand back); to accept, finds
 * the line named among those shown and keeps it through the counter's own save
 * (POST /v1/accept_line).
 */
async function weekChecks(capability, input, at, checks, edits) {
  const fields = {};
  for (const field of ["season", "week", "program", "schedule"]) {
    if (input[field] !== undefined) fields[field] = input[field];
  }
  const got = await at.read("week_checks", fields);
  if (got.status !== 200) return at.answer(got);
  const body = JSON.parse(got.body);
  const m = await checks();
  const { measure, accepted, groupWords, activity, setupChanged, byHand } =
    counterOf(m, body);
  if (capability.name === "read_week_checks") {
    const words = m.counterWords(
      measure,
      accepted,
      groupWords,
      activity,
      setupChanged,
      byHand
    );
    // A Generated Schedule week as read (its revision): its edits, locks and unlocks hand it
    // back. Its locked cells, as the screen shows each with its lock.
    const seen = body.inputs && body.inputs.revision;
    const read = seen
      ? { ...words, locked: lockedCells(await edits(), body), seen }
      : words;
    return {
      ok: true,
      status: 200,
      about: capability.about,
      text: JSON.stringify(read, null, 2)
    };
  }
  const lines = m.checkLines(measure, accepted, groupWords);
  const shown = [
    ...lines.open,
    ...lines.under,
    ...lines.over,
    ...lines.look,
    ...lines.notes
  ].filter(m.acceptable);
  // Lines said word for word alike are one line to the AI, so the first is accepted; then found
  // and refused as every name is (oneNamed, API-1.182): two found that read differently are
  // asked about.
  const firsts = new Map();
  for (const l of shown) {
    if (!firsts.has(m.wordsOf(l))) firsts.set(m.wordsOf(l), l);
  }
  const found = oneNamed([...firsts.values()], input.line, {
    names: m.wordsOf,
    one: "line",
    many: "lines that can be accepted",
    where: " in this week's checks",
    input: "line"
  });
  if (found.problem) return refused(found.problem);
  const line = found.item;
  const kept = at.answer(
    await at.send(capability.api, {
      ...fields,
      line: JSON.parse(m.keptLine(line))
    })
  );
  return kept.ok ? { ...kept, text: `Accepted: ${m.saidOf(line)}.` } : kept;
}

/**
 * read_week_draft (API-1.123): reads the week as its screen opens it (GET /v1/read_week_draft,
 * what the counter reads), lays out its cells as the published read's rows with the cell edits'
 * own reading of it (cells.js draftOf), and adds the counter in its words and, on Generated
 * Schedule, the week as read (seen) that its cell edits, lock_cells and unlock_cells hand back.
 */
async function readDraft(capability, input, at, checks, edits) {
  const fields = {};
  for (const field of ["season", "week", "program", "schedule"]) {
    if (input[field] !== undefined) fields[field] = input[field];
  }
  const got = await at.read(capability.api, fields);
  if (got.status !== 200) return at.answer(got);
  const body = JSON.parse(got.body);
  const m = { ...(await checks()), ...(await edits()) };
  const { measure, accepted, groupWords, activity, setupChanged, byHand } =
    counterOf(m, body);
  const seen = body.inputs && body.inputs.revision;
  let draft;
  try {
    draft = draftOf(m, body, input);
  } catch (e) {
    if (e instanceof Refused) {
      return { ok: false, status: e.status, text: e.message };
    }
    throw e;
  }
  // What matters most comes first and the rows are compact: a client that cuts a long answer
  // loses cells, never the problems or seen.
  const read = {
    ...(body.season ? { season: body.season } : {}),
    week: input.week,
    schedule: body.draft ? "Manual Build" : "Generated Schedule",
    checks: m.counterWords(
      measure,
      accepted,
      groupWords,
      activity,
      setupChanged,
      byHand
    ),
    ...(seen ? { seen } : {}),
    ...draft
  };
  return {
    ok: true,
    status: 200,
    about: capability.about,
    text: JSON.stringify(read)
  };
}

/**
 * The counter's measure and the lines accepted with the week, as Generated Schedule hands them
 * on: the page checks the week (counter.js), the week editor measures it (measure.js) and the
 * counter reads the week's accepts (lines.js).
 */
function counterOf(m, body) {
  m.nameDaysFor(body.setup);
  const terms = m.buildTerms(body.labels);
  // An under or over row's unit in the camp's word, as the counter says it ("2 Bunks short").
  const named = terms && typeof terms.sIn === "function";
  const groupWords = named
    ? { one: terms.sIn("Group"), many: terms.pIn("Group") }
    : undefined;
  // The priorities rows in the camp's Activity word, as the counter says them.
  const activity = named ? terms.sIn("Activity") : undefined;
  const dots = (body.setup_changes && body.setup_changes.dots) || [];
  const setupDots = new Map(dots.map((dot) => [dot.key, dot.words]));
  // The Build list's first line, on the screen's own condition (buildScreen.js setupRowShown): a
  // change to make and nothing that stops the comparing.
  const preview = body.setup_changes || {};
  const setupChanged =
    Array.isArray(preview.changes) &&
    preview.changes.length > 0 &&
    !preview.problem;
  if (body.draft) {
    // Manual Build (API-1.44): its draft checked as its week editor checks it (manualChecks.js).
    return {
      measure: m.manualMeasure(body.draft, {
        t: terms,
        setup: body.setup,
        setupDots
      }),
      accepted: m.readKept(body.accepted),
      groupWords,
      activity,
      setupChanged,
      byHand: true
    };
  }
  const loaded = m.loadedOf(body.inputs || {});
  const { draft, checked } = m.counterWeek(loaded, {
    terms,
    setup: body.setup
  });
  const measure = m.weekMeasure({
    checked,
    draft,
    weekDays: draft.schedule.days,
    setupDots,
    planName: null
  });
  return {
    measure,
    accepted: m.readKept(body.accepted),
    groupWords,
    activity,
    setupChanged,
    byHand: false
  };
}

/**
 * list_versions (API-1.32): the Versions panel's own list (GET /v1/versions), each version said
 * in the panel's words (its own module, shipped beside this file) and when it was saved as the
 * panel shows it ("Oct 31, 3:40 PM", on the camp's clock), with saved as Shoresh keeps it, to
 * name one of two that share a name.
 */
async function listVersions(capability, got, versionWords, answer) {
  if (got.status !== 200) return answer(got);
  const body = JSON.parse(got.body);
  const { metaOf, canDelete } = await versionWords();
  // On the camp's clock (CORE-6.11), as the panel says it; this computer's when the camp has none.
  const when = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: body.time_zone || undefined
  });
  const versions = body.versions.map((version) => {
    const { meta, showSaved } = metaOf(version);
    return {
      name: version.name,
      says: showSaved
        ? `${meta} · ${when.format(new Date(version.savedAt))}`
        : meta,
      saved: version.savedAt,
      can_delete: body.built && canDelete(version)
    };
  });
  return {
    ok: true,
    status: 200,
    about: capability.about,
    text: JSON.stringify(
      {
        week: body.week,
        program: body.program,
        versions: versions.length ? versions : "None yet"
      },
      null,
      2
    )
  };
}

module.exports = { build, weekChecks, readDraft, lockCells, listVersions };
