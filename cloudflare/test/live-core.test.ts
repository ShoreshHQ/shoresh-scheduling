/**
 * The browser's own copy of the core (page/live-core.ts): every week in the rulebook comes out as the
 * rulebook's, to the byte, and what it says as it goes is what the core's `progress` call says it would.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { coreForPage, LIVE_CORE } from "../build/page.ts";
import { benchCamp } from "../local/made-up.ts";
import { liveCore } from "../page/live-core.ts";
import { generateRequest } from "../../screens/records/generate.ts";
import { answerTo } from "./engine.ts";
import { weekCases, weekFiles, workCounts } from "./rulebook.ts";

const module = new WebAssembly.Module(readFileSync(LIVE_CORE));

describe("the core as the browser runs it", () => {
  it("names no folder of whoever built it, and the build of a page refuses one that does", () => {
    assert.doesNotMatch(
      readFileSync(LIVE_CORE).toString("latin1"),
      /\/(?:Users|home)\//
    );
    assert.equal(coreForPage().length, readFileSync(LIVE_CORE).length);
  });

  it("has every case the rulebook counts", () => {
    const work = workCounts();
    const ids = weekFiles().flatMap((file) =>
      weekCases(file, work).map(({ id }) => id)
    );
    assert.ok(ids.length > 0);
    assert.deepEqual(new Set(ids), new Set(work.keys()));
    assert.equal(ids.length, work.size);
  });

  it("builds every rulebook week byte for byte, saying what it is doing", (t) => {
    // A core that breaks is asked again on a fresh one, so the weeks come out right either way; its
    // log tells.
    const failed = t.mock.method(console, "error", () => undefined);
    // A clock that jumps an hour each time it is read: everything is due, so all of it is heard.
    let time = 0;
    const core = liveCore(module, () => (time += 3_600_000));
    const work = workCounts();
    let points = 0;
    for (const file of weekFiles()) {
      for (const { id, ask, reply } of weekCases(file, work)) {
        const heard: [number, unknown][] = [];
        const got = core.ask(ask, (part, now) => {
          heard.push([part, now === null ? null : JSON.parse(now)]);
        });
        assert.equal(got, reply, id);
        const { camp } = JSON.parse(ask) as { camp: object };
        assert.deepEqual(
          heard,
          answerTo(JSON.stringify({ call: "progress", camp })),
          id
        );
        points += heard.length;
      }
    }
    assert.ok(points > 1000, String(points));
    assert.equal(failed.mock.callCount(), 0);
  });

  it("speaks no more often than a person can follow", () => {
    let time = 0;
    const core = liveCore(module, () => (time += 1));
    const ask = generateRequest(benchCamp("medium"), 1);
    const at: { now: number; line: boolean }[] = [];
    core.ask(ask, (_part, now) => at.push({ now: time, line: now !== null }));
    const gaps = (times: number[]): number[] =>
      times.slice(1).map((one, i) => one - (times[i] ?? 0));
    assert.ok(at.length > 5);
    assert.ok(gaps(at.map(({ now }) => now)).every((gap) => gap >= 50));
    const lines = at.filter(({ line }) => line).map(({ now }) => now);
    assert.ok(lines.length > 1);
    assert.ok(gaps(lines).every((gap) => gap >= 300));
  });

  it("answers with nobody listening", () => {
    const core = liveCore(module);
    const ask = generateRequest(benchCamp("small"), 1);
    assert.equal(
      core.ask(ask),
      core.ask(ask, () => undefined)
    );
  });
});
