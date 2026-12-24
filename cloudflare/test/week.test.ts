/**
 * Every week case in the shared rulebook, through the Worker itself in workerd: a camp goes in
 * over HTTP and the week that comes back must be the rulebook's, byte for byte.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { startLocal, type LocalServer } from "../local/server.ts";
import { weekCases, weekFiles, workCounts } from "./rulebook.ts";

const work = workCounts();
const files = weekFiles().map((file) => ({
  file,
  cases: weekCases(file, work)
}));

describe("the shared rulebook's week cases, through the Worker", () => {
  let server: LocalServer;
  before(async () => {
    server = await startLocal({ minutes: 15 });
  });
  after(() => server.stop());

  it("has every case the rulebook counts", () => {
    const ids = files.flatMap(({ cases }) => cases.map(({ id }) => id));
    assert.ok(ids.length > 0);
    assert.deepEqual(new Set(ids), new Set(work.keys()));
    assert.equal(ids.length, work.size);
  });

  for (const { file, cases } of files) {
    it(`${file}: ${String(cases.length)} cases`, async () => {
      for (const { id, ask, reply } of cases) {
        const response = await fetch(`${server.url}/week`, {
          method: "POST",
          headers: server.headers,
          body: ask
        });
        const got = Buffer.from(await response.arrayBuffer());
        assert.equal(response.status, 200, id);
        assert.ok(
          got.equals(Buffer.from(reply)),
          `${id}: the week differs\n  want ${reply}\n  got  ${got.toString()}`
        );
      }
    });
  }

  // A core that breaks is asked again on a fresh one, so the weeks above come out right either
  // way; the Worker's log tells. Last, so it covers them all.
  it("one core answered every case, with no second try", async () => {
    // The log can trail the last answer.
    await wait(1000);
    const lines = server.log();
    assert.equal(lines.split("The core started.").length - 1, 1);
    assert.doesNotMatch(lines, /The core failed/);
  });
});
