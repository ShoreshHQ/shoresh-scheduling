/**
 * The app's Generated Schedule builds with the Rust core (app/core). It must be the week today's
 * JavaScript engine builds from the very same input: every rulebook week, and the made-up camps as
 * the app's own door and screens hand them over, on several options, and filling only open cells.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { generateRequest, weekIn } from "../app/core/engine-input.ts";
import { TERMS } from "../app/door/words.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { replyTo } from "./engine.ts";
import { withSalesforceIds } from "./sf-ids.ts";
import { appModules, type AppModules } from "./app-modules.ts";
import { weekCases, weekFiles, workCounts } from "./rulebook.ts";
import { todays, type Todays } from "./todays.ts";

const WORDS = TERMS.map(([term]) => term);
const work = workCounts();

describe("the app's weeks, built by the Rust core", () => {
  let js: Todays;
  let app: AppModules;
  const written = (reply: string): string =>
    js.canonical(weekIn(reply) as object);
  before(async () => {
    js = await todays();
    app = await appModules();
  });

  it("are the rulebook's, asked through today's engine's input", () => {
    let asked = 0;
    for (const { id, ask, reply } of weekFiles().flatMap((file) =>
      weekCases(file, work)
    )) {
      const { camp } = JSON.parse(ask) as { camp: { dayNaming?: object } };
      const again = JSON.parse(
        generateRequest(js.engineInput(camp) as Record<string, unknown>, WORDS)
      ) as { camp: object };
      // How days are said is the season's, set beside the engine's input, never in it.
      const { dayNaming } = camp;
      assert.equal(
        written(
          replyTo(
            JSON.stringify({
              call: "generate",
              camp: { ...again.camp, ...(dayNaming && { dayNaming }) }
            })
          )
        ),
        written(reply),
        id
      );
      asked += 1;
    }
    assert.ok(asked > 400, `only ${String(asked)} weeks`);
  });

  for (const { key, camp } of trialCamps()) {
    it(`say on the ${key} camp what today's says as it builds`, async () => {
      const input = await app.inputOf(withSalesforceIds(camp), 1);
      const { answer } = JSON.parse(
        replyTo(
          generateRequest(input, WORDS).replace('"generate"', '"progress"')
        )
      ) as { answer: unknown[] };
      assert.ok(answer.length > 20, String(answer.length));
      assert.deepEqual(answer, app.stepsOf(input));
    });

    for (const option of [1, 2, 3]) {
      it(`are today's on the ${key} camp, option ${String(option)}`, async () => {
        const input = await app.inputOf(withSalesforceIds(camp), option);
        const theirs = js.generateWeek(input) as { ok: boolean };
        const ours = replyTo(generateRequest(input, WORDS));
        assert.equal(theirs.ok, true);
        assert.equal(written(ours), js.canonical(theirs));
        // Then only the open cells, over that week.
        const { days } = weekIn(ours) as { days: object };
        const more = { ...input, days, mode: "fillOpen" };
        assert.equal(
          written(replyTo(generateRequest(more, WORDS))),
          js.canonical(js.generateWeek(more))
        );
      });
    }
  }
});
