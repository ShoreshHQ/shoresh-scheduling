/**
 * Every rulebook week that camp records can hold, kept as the preview keeps them: put in, read back,
 * built by the core, saved, opened again and explained again, each the rulebook's own.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateRequest,
  whyOfBuilt,
  whyOfKept,
  saveOf,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import type { CampWeek, Notes } from "../../screens/records/records.ts";
import { campOf } from "../local/made-up.ts";
import { otherProgramsOf } from "../local/other-programs.ts";
import { answerTo } from "./engine.ts";
import { openedIn, put } from "./kept-in-tab.ts";
import { plain, weekCases, weekFiles, workCounts } from "./rulebook.ts";

describe("every rulebook week camp records can hold", () => {
  /**
   * Why each other case isn't here, by id. A case that stops fitting, or stops for another reason,
   * or a new one that doesn't fit, fails until someone looks at it and writes it here. A case that
   * fits needs no edit anywhere.
   */
  const DONT_FIT: Record<string, string[]> = {
    // Not in this piece: special days and imports.
    "special days": [
      "core-012",
      "oddCamps-020",
      "rules-072",
      "specials-002",
      "specials-003"
    ],
    "an imported week": [
      "floor-002",
      "floor-003",
      "floor-004",
      "floor-005",
      "floor-006",
      "floor-007",
      "floor-008",
      "floor-009",
      "swap-001",
      "swap-002",
      "swap-003",
      "swap-004",
      "synthetic-007",
      "trade-005"
    ],
    "an activity another program's published week does": [
      "oddCamps-019",
      "ported-015",
      "rules-023",
      "rules-061",
      "rules-065",
      "search-004",
      "search-011",
      "search-027",
      "search-045"
    ],
    // An activity is always at its own place, so no camp's other programs do this.
    "another program's activity somewhere other than its own place": [
      "rules-064",
      "search-009",
      "search-015",
      "search-029",
      "search-042"
    ],
    // Setup no camp can have: Salesforce's own rules refuse it too.
    "not a value setup takes: activities.length": ["core-026"],
    "not a value setup takes: activities.timesPerWeekMin": [
      "protocolPlace-011"
    ],
    "an eligibility with no division field, not even null": ["synthetic-006"],
    "a first day of the week that isn't a whole number 1 to 7": [
      "rules-086",
      "rules-088",
      "rules-090",
      "rules-091"
    ],
    "a first day of the week given as text": ["rules-087", "rules-089"],
    "numbered days that name the first day as text": ["synthetic-003"],
    "numbered days that name no first day": ["synthetic-004"],
    "a group in two divisions": ["synthetic-005"],
    // An offering of an activity, or a location, the case never made.
    "a link to nothing: offerings.activity": [
      "electives-002",
      "electives-003",
      "electives-004",
      "electives-005",
      "electives-006",
      "electives-007",
      "electives-009",
      "electives-010"
    ],
    "a link to nothing: activities.location": ["rules-055"],
    // A group deleted after the week was started: setup-store.test.ts has one.
    "a deleted group's row": ["steps-002"]
  };
  /** Cases a fit camp is refused on when its week is built: setup stops them, so there is no week to save. */
  const STOPPED_BY_SETUP = ["core-001", "rules-037", "rules-038", "steps-001"];
  /**
   * Cases that ask for an option in a way records can't hold, so they are compared with a fresh
   * full build. Every case that isn't a full build (Fill Open cells, which isn't kept yet) is too,
   * and that is read from the case itself.
   */
  const ODD_OPTION = ["rules-079", "rules-080"];

  // The week files give every case; work.json, which the core's own runner reads, lists them again.
  const work = workCounts();
  const all = weekFiles().flatMap((file) => weekCases(file, work));
  const dontFit: Record<string, string[]> = {};
  const fit: { id: string; ask: string; reply: string; camp: CampWeek }[] = [];
  for (const { id, ask, reply } of all) {
    const { camp } = JSON.parse(ask) as { camp: Record<string, unknown> };
    const made = campOf(camp);
    if ("why" in made) {
      (dontFit[made.why] ??= []).push(id);
      continue;
    }
    const others = otherProgramsOf(made.camp);
    if (others === null) {
      (dontFit[
        "another program's activity somewhere other than its own place"
      ] ??= []).push(id);
    } else if (others.published.length > 0) {
      (dontFit["an activity another program's published week does"] ??=
        []).push(id);
    } else {
      fit.push({ id, ask, reply, camp: made.camp });
    }
  }
  const sorted = (ids: Iterable<string>): string[] => [...ids].toSorted();

  /** Weeks that setup stopped, those saved and opened again, and those of them that are the rulebook's own week. */
  const stopped: string[] = [];
  const kept: string[] = [];
  const own: string[] = [];

  /**
   * Week files the rulebook has, and may not lose. A floor, never a count: adding a file or cases
   * needs no edit here, and nothing is lowered, so a loss is seen.
   */
  const WEEK_FILES = [
    "across.json",
    "areas.json",
    "closures.json",
    "core.json",
    "desktopDifferential.json",
    "determinism.json",
    "electives.json",
    "floor.json",
    "oddCamps.json",
    "otherWeeks.json",
    "ported.json",
    "progress.json",
    "properties.json",
    "protocolChoice.json",
    "protocolPlace.json",
    "rules.json",
    "search.json",
    "shortWeek.json",
    "specials.json",
    "steps.json",
    "swap.json",
    "synthetic.json",
    "trade.json",
    "whenItRuns.json",
    "whoLeadsIt.json"
  ];
  /**
   * A floor on the number of week cases (443 on 2026-12-25): it fails only on a loss, so adding
   * cases never means editing it. Never lower it.
   */
  const MIN_CASES = 443;

  it("every rulebook case is read, once", () => {
    const ids = all.map(({ id }) => id);
    assert.deepEqual(
      WEEK_FILES.filter((name) => !weekFiles().includes(name)),
      [],
      "a rulebook week file is gone"
    );
    assert.ok(
      ids.length >= MIN_CASES,
      `the rulebook has ${String(ids.length)} week cases, and had ${String(MIN_CASES)}: some were lost`
    );
    assert.equal(new Set(ids).size, ids.length, "a case id is used twice");
    assert.deepEqual(
      sorted(ids),
      sorted([...work.keys()].map(String)),
      "the week files and work.json list different cases"
    );
  });

  it("leaves out only these", () => {
    const left = Object.entries(dontFit).map(([why, ids]) => [
      why,
      sorted(ids)
    ]);
    const listed = Object.entries(DONT_FIT).map(([why, ids]) => [
      why,
      sorted(ids)
    ]);
    assert.deepEqual(
      Object.fromEntries(left),
      Object.fromEntries(listed),
      "a case that doesn't fit isn't listed, or is listed for another reason"
    );
    assert.ok(fit.length > 0, "no case fits");
    assert.equal(
      fit.length + left.flatMap(([, ids]) => ids).length,
      all.length
    );
  });

  for (const { id, ask, reply, camp } of fit) {
    it(id, async () => {
      const { records, opened: first } = await put(camp);
      const { seen, ...week } = first;
      assert.notEqual(seen, "");
      assert.deepEqual(week, camp, "reads back the camp that was put in");

      // What Generate is given gives the rulebook's own week.
      const asked = JSON.parse(ask) as {
        camp: { mode: string; option?: unknown };
      };
      const option = Number(asked.camp.option) || 1;
      const isBuild =
        asked.camp.mode === "full" && (asked.camp.option ?? 1) === option;
      const want = isBuild
        ? reply
        : // Fill Open cells isn't kept yet: the same camp, built.
          JSON.stringify({
            answer: answerTo(
              JSON.stringify({
                call: "generate",
                camp: { ...asked.camp, mode: "full", option }
              })
            )
          });
      const built = answerTo(generateRequest(first, option)) as BuiltWeek & {
        ok: boolean;
      };
      assert.deepEqual(
        plain(JSON.stringify({ answer: built })),
        plain(want),
        "the core builds the rulebook's week from it"
      );
      if (!built.ok) {
        stopped.push(id); // Setup stops this one, so there is no week to save.
        return;
      }

      const why = answerTo(whyOfBuilt(first, option, built)) as {
        notes: Notes;
      };
      const change = saveOf(first, option, built, why.notes);
      const saved = await records.save(change);
      assert.ok("answer" in saved, JSON.stringify(saved));
      const again = await openedIn(records, camp);
      assert.deepEqual(again, {
        ...first,
        seen: saved.answer.seen,
        schedule: {
          option,
          notes: why.notes,
          days: first.schedule.days.map((day, d) => ({
            ...day,
            items: change.days[d]?.items.map((one) => ({
              ...one,
              // By the name setup has: one case's week has another.
              name:
                camp.activities.find(
                  ({ id }) => one.kind === "A" && id === one.id
                )?.name ?? one.name
            })),
            rows: built.days[d]?.rows
          }))
        }
      });
      // And reloaded, Shoresh says the same of it.
      assert.deepEqual(answerTo(whyOfKept(again)), why);
      kept.push(id);
      if (isBuild) {
        own.push(id);
      }
    });
  }

  // As docs/conversion/cloudflare.md says; the others are compared with a fresh full build.
  it("setup stops only these from being built; the rest are saved, and these are the rulebook's own week", () => {
    assert.deepEqual(sorted(stopped), sorted(STOPPED_BY_SETUP));
    assert.deepEqual(
      sorted(kept),
      sorted(fit.map(({ id }) => id).filter((id) => !stopped.includes(id)))
    );
    // Not the rulebook's own week: not a full build (read from the case), or an odd option.
    const fresh = new Set(ODD_OPTION);
    for (const { id, ask } of fit) {
      const { camp } = JSON.parse(ask) as { camp: { mode: string } };
      if (camp.mode !== "full") {
        fresh.add(id);
      }
    }
    assert.deepEqual(
      sorted(own),
      sorted(kept.filter((id) => !fresh.has(id))),
      "a case is compared with a fresh build when it should be the rulebook's own week, or the other way round"
    );
    for (const id of ODD_OPTION) {
      assert.ok(
        kept.includes(id) && !own.includes(id),
        `${id} is built as its own week`
      );
    }
  });
});
