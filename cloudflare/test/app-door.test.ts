/**
 * The door that answers today's screens' Apex calls (app/door/), asked as a screen asks it.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { appModules } from "./app-modules.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
const LWC = path.join(REPO, "force-app/main/default/lwc");
const SCHEMA = pathToFileURL(path.join(LWC, "schema/schema.js")).href;

// The names come from the app's own c/schema, given Salesforce's names as app/build.ts gives them.
registerHooks({
  resolve(id, context, next) {
    if (id === "c/schema") {
      return { url: SCHEMA, format: "module", shortCircuit: true };
    }
    if (id.startsWith("@salesforce/schema/")) {
      const [objectApiName, fieldApiName] =
        id.split("/").at(-1)?.split(".") ?? [];
      return {
        url: `data:text/javascript,export default ${JSON.stringify({ objectApiName, fieldApiName })}`,
        shortCircuit: true
      };
    }
    return next(id, context);
  },
  load: (url, context, next) =>
    url === SCHEMA
      ? {
          format: "module",
          source: readFileSync(new URL(url), "utf8"),
          shortCircuit: true
        }
      : next(url, context)
});
const { answerWith, apexCall } = await import("../app/door/calls.ts");
const { campInThisTab } = await import("../app/door/camp.ts");
const { doorOver, FAMILIES } = await import("../app/door/door.ts");
const { hereIn } = await import("../app/door/here.ts");
const { FILES } = await import("../app/door/table.ts");
const { stepsShown } = await appModules();

type Call = (sent?: object) => Promise<unknown>;
const ask = (name: string, sent?: object): Promise<unknown> =>
  (apexCall(name) as Call)(sent);

const MEDIUM = `data:application/json;base64,${readFileSync(
  path.join(REPO, "cloudflare/trial/camps/medium.json")
).toString("base64")}`;

/** One tab's keeping; opening again is a reload. */
function tab(): Storage {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, text: string) => void kept.set(key, text)
  } as unknown as Storage;
}
const open = (storage: Storage, camp = MEDIUM): void => {
  answerWith(doorOver(campInThisTab(camp, storage)));
};
const rename = (name: string, seen: string): Promise<unknown> =>
  ask("SetupTablesController.saveRow", {
    record: { sobjectType: "Group__c", Id: "g00", Name: name },
    seen: { Name: seen }
  });
const setupText = async (): Promise<string> =>
  JSON.stringify(await ask("SeasonSetupController.getSeasonSetupInCamp"));

const refused = (says: RegExp) => (error: unknown) => {
  const { ok, body } = error as {
    ok: boolean;
    body: { message: string; exceptionType?: string };
  };
  assert.equal(ok, false);
  assert.match(body.message, says);
  assert.equal(body.exceptionType, "System.AuraHandledException");
  return true;
};

describe("today's screens' door, over the camp in this tab", () => {
  it("keeps a renamed group across a reload", async () => {
    const storage = tab();
    open(storage);
    assert.deepEqual(await rename("Acorn Owls", "Acorns"), {
      id: "g00",
      changed: []
    });
    open(storage);
    const text = await setupText();
    assert.match(text, /"Acorn Owls"/);
    assert.doesNotMatch(text, /"Acorns"/);
  });

  it("shows a name someone else changed, and writes nothing over it", async () => {
    open(tab());
    await rename("Acorn Owls", "Acorns");
    assert.deepEqual(await rename("Oak Owls", "Acorns"), {
      id: null,
      changed: ["Name"],
      theirs: { Id: "g00", Name: "Acorn Owls" }
    });
    assert.match(await setupText(), /"Acorn Owls"/);
  });

  it("refuses a blank name in Salesforce's shape", async () => {
    open(tab());
    await assert.rejects(rename("  ", "Acorns"), refused(/required is blank/));
  });

  it("says plainly what isn't here yet, with the call's name in the console", async (t) => {
    const { mock } = t.mock.method(console, "error", () => undefined);
    open(tab());
    await assert.rejects(ask("ManualBuildController.publish"), (error) => {
      assert.equal(
        (error as { body: { stackTrace: string } }).body.stackTrace,
        "ManualBuildController.publish"
      );
      return refused(/^That isn't here yet\.$/)(error);
    });
    assert.deepEqual(mock.calls[0]?.arguments, [
      "Not answered here yet: ManualBuildController.publish"
    ]);
  });

  it("has one file for every call a screen makes, and answers no other", (t) => {
    const made = new Set(
      readdirSync(LWC, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".js") && !file.includes("__tests__"))
        .flatMap((file) => [
          ...readFileSync(path.join(LWC, file), "utf8").matchAll(
            /@salesforce\/apex\/([\w.]+)/g
          )
        ])
        .map(([, name = ""]) => name)
    );
    const listed = Object.values(FILES).flat() as string[];
    assert.deepEqual([...listed].sort(), [...made].sort());

    const here = hereIn(campInThisTab(MEDIUM, tab()));
    let answered = 0;
    for (const [file, family] of Object.entries(FAMILIES)) {
      const own: readonly string[] = FILES[file as keyof typeof FILES];
      const answers = Object.keys(family(here));
      answered += answers.length;
      assert.deepEqual(
        answers.filter((call) => !own.includes(call)),
        [],
        `${file}.ts answers a call table.ts doesn't give it`
      );
      t.diagnostic(
        `${file}: ${String(answers.length)} of ${String(own.length)} answered`
      );
    }
    t.diagnostic(`${String(answered)} of ${String(listed.length)} in all`);
  });

  it("says no answer came, not what is wrong, when the camp doesn't come", async () => {
    open(tab(), "data:application/json,{}");
    await assert.rejects(ask("SeasonSetupController.getSeasons"), (error) => {
      const { body } = error as { body: Record<string, unknown> };
      assert.deepEqual(body, { message: "Disconnected or Canceled" });
      return true;
    });
  });

  it("gets started with a step only once every call it needs is answered", () => {
    const all = Object.values(FILES).flat() as string[];
    const without = (...calls: string[]) =>
      stepsShown(all.filter((call) => !calls.includes(call)));
    // Giving people access is a Salesforce admin's: never here.
    assert.deepEqual(without(), [
      "sample",
      "season",
      "week",
      "electives",
      "publish"
    ]);
    assert.deepEqual(stepsShown([]), []);
    assert.deepEqual(without("GeneratedScheduleController.publish"), [
      "sample",
      "season",
      "week",
      "electives"
    ]);
    assert.deepEqual(without("ImportController.saveSetup"), [
      "week",
      "electives",
      "publish"
    ]);
    assert.deepEqual(
      without(
        "ElectiveSeatsController.finalizeRun",
        "GeneratedScheduleController.saveWeek"
      ),
      ["sample", "season", "publish"]
    );
  });
});
