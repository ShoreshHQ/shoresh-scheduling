/**
 * What a list import or the camp worksheet saved, in the camp's words, said once: the lines
 * Import a list shows under "Saved" (c/listImport), the AI hears after import_list and
 * import_worksheet (connect/imports.js), and what the Save button and Undo count. Each count names
 * its kind (word walk W1); a kind with no camp word of its own has its own words here.
 */
import { countOf } from "./engine.terms.terms.mjs";
import { seededLines } from "./engine.lists.seeded.mjs";

// What a workbook saves that has no camp word of its own (part D), in the camp's words.
const OWN_WORDS = {
  CampLabel: () => ["camp word", "camp words"],
  WeekException: (t) => [`${t.sIn("Week")} off`, `${t.pIn("Week")} off`]
};

/** "2 Edot", "1 camp word", "3 weeks off": a count with its kind, in the camp's words. */
export function counted(t, n, term) {
  const own = OWN_WORDS[term] && OWN_WORDS[term](t);
  return own ? `${n} ${own[n === 1 ? 0 : 1]}` : countOf(t, n, term);
}

/** Each kind counted, in a steady order (kinds with none left out): ["2 activities", ...]. */
export function countedKinds(counts, t) {
  return Object.keys(counts || {})
    .sort()
    .filter((term) => counts[term])
    .map((term) => counted(t, counts[term], term));
}

/**
 * What was saved, as lines { key, kind, text }, in the order the screen lists them:
 * - count: "Added 3 activities", "Changed 1 location", kind by kind;
 * - weeks: how the weeks followed a program's new days (WEEK-2.7);
 * - seeded: what new special days left out of the regular day (SPECIAL-2.6);
 * - unread: the rows that couldn't be read, "Not imported: Drama, Row 4" (word walk W6: said,
 *   never dropped without a word). A camp worksheet's review shows its own, so none for it;
 * - dropped: a row saved without the rain plan the file gave it, or without a place (or kind of
 *   place) the camp deleted before, "Hiking · no rain plan".
 *
 * result: the save's answer ({ added, changed, weeksFollowed, seeded }); proposals: the lists
 * reviewed (a workbook's sheets each one); workbook: the camp worksheet; t: the camp's words.
 */
export function savedLines({ result, proposals, workbook, t }) {
  const lines = [];
  const add = (counts, verb) => {
    Object.keys(counts || {})
      .sort()
      .forEach((term) => {
        lines.push({
          key: `${verb}-${term}`,
          kind: "count",
          text: `${verb} ${counted(t, counts[term], term)}`
        });
      });
  };
  const saved = result || {};
  add(saved.added, "Added");
  add(saved.changed, "Changed");
  if (saved.weeksFollowed) {
    lines.push({
      key: "weeks-followed",
      kind: "weeks",
      text: saved.weeksFollowed
    });
  }
  const seed = saved.seeded;
  if (seed && seed.program) {
    seededLines(seed, "", t).forEach((text, i) =>
      lines.push({ key: `seeded-${i}`, kind: "seeded", text })
    );
  }
  const rows = (proposals || []).flatMap((p) => p.rows || []);
  const unread = (workbook ? [] : rows)
    .filter((row) => row.status === "unreadable")
    .map((row) => row.name || `Row ${row.rowNumber}`);
  if (unread.length) {
    lines.push({
      key: "unread",
      kind: "unread",
      text: `Not imported: ${unread.join(", ")}`
    });
  }
  const kept = rows.filter((r) =>
    ["new", "changed", "unchanged"].includes(r.status)
  );
  // Keyed by place in the list, not row number: two sheets of one workbook can share a row number.
  const dropped = (r, i, what, kind) => ({
    key: `dropped-${what}-${i}`,
    kind: "dropped",
    text: `${r.name} · ${r.status === "new" ? "no" : "unchanged"} ${t.sIn(kind)}`
  });
  kept.forEach((r, i) => {
    if (r.droppedPlan) {
      lines.push(dropped(r, i, "plan", "RainPlan"));
    }
  });
  kept.forEach((r, i) => {
    if (r.droppedPlace) {
      lines.push(dropped(r, i, "place", r.droppedPlace.kind));
    }
  });
  return lines;
}

/** "Remove 1 special day and 1 special event · put back 2 activities": what Undo does. */
export function undoCounts(result, t) {
  const said = (counts) => countedKinds(counts, t).join(" and ");
  const parts = [];
  const added = said(result && result.added);
  const changed = said(result && result.changed);
  if (added) {
    parts.push(`Remove ${added}`);
  }
  if (changed) {
    parts.push(`${parts.length ? "put back" : "Put back"} ${changed}`);
  }
  return parts.join(" · ");
}
