/**
 * Runs an AI's cases (ai-cases.ts) on a camp kept online, for real, and holds every action to the same, so the
 * next family has only its cases to write:
 * - everything different after is what the case says, and a refusal leaves everything as it was;
 * - someone else's change is answered as that (409), and any other refusal as a refusal (400);
 * - a request with any field not as it should be, or one more, is refused and nothing is kept;
 * - what an answer says it kept for its Undo is there;
 * - someone else saving meanwhile loses nothing, and the action is whole or not at all;
 * - every action answered has a case, and every change one that is done and one the camp itself refuses.
 */
import assert from "node:assert/strict";
import { CAMPS, GIVEN, openedCamp, theyPut } from "./ai-camps.ts";
import type { Case } from "./ai-cases.ts";
import { CAPABILITIES, type Ai } from "./ai-door.ts";
import { different, heldIn } from "./ai-kept.ts";
import { ask } from "./app-doors.ts";

const { ADDRESSES } = await import("../app/ai/place.ts");
const WEEK = { week: "Week 1", program: "Day Camp" };

/** What was read, after any words before it. */
export const jsonIn = (said: string): Readonly<Record<string, unknown>> => {
  const from = said.search(/^\{/m);
  assert.ok(from >= 0, said);
  const text = said.slice(from);
  return JSON.parse(text.slice(0, text.lastIndexOf("}") + 1)) as Readonly<
    Record<string, unknown>
  >;
};

const methodOf = (tool: string): "GET" | "POST" | undefined =>
  CAPABILITIES.find(({ name }) => name === tool)?.method;
const aboutOf = (one: Case) => ({ ...WEEK, screen: one.screen ?? "" });
/** The season, week and schedule a case is about, as each request names them. */
const which = ({ camp = "Medium Camp", screen }: Case): object => ({
  season: CAMPS[camp].season,
  ...WEEK,
  ...(screen !== null && { schedule: screen })
});

/** The week as the AI reads it now: what its next change sends back. */
async function seenIn(ai: Ai, one: Case): Promise<object> {
  if (one.screen !== "Generated Schedule") {
    return {};
  }
  const { said, isRefused } = await ai.does("read_week_draft", which(one));
  assert.equal(isRefused, false, said);
  return { seen: jsonIn(said)["seen"] };
}

/** One action on the week as it was read; only a change of the week it names takes what was read. */
const inputOf = (one: Case, tool: string, input: object, seen: object) =>
  tool === "list_seasons"
    ? input
    : {
        ...which(one),
        ...(methodOf(tool) === "POST" && tool !== "undo_last_change" && seen),
        ...input
      };

/** The camp as it is when a case is asked, and what it asks with. */
async function readyFor(
  one: Case
): Promise<{ readonly ai: Ai; readonly input: object }> {
  const ai = await openedCamp(one.camp);
  for (const [tool, input] of one.before ?? []) {
    const { isRefused, said } = await ai.does(
      tool,
      inputOf(one, tool, input, await seenIn(ai, one)),
      () => "yes"
    );
    assert.equal(isRefused, false, said);
  }
  if (one.given !== undefined) {
    await GIVEN[one.given](ai);
  }
  const input = inputOf(one, one.tool, one.input, await seenIn(ai, one));
  return { ai, input };
}

/** Each field of a request not as it should be, and one nobody knows: refused, and nothing kept. */
const badly =
  (ai: Ai): Ai["first"] =>
  async (asking, asked) => {
    const { confirm, ...fields } = asked.fields ?? {};
    const bad = [
      ...Object.keys(fields).map((field) => ({ ...fields, [field]: 5 })),
      ...Object.entries(fields).flatMap(([field, value]) =>
        Array.isArray(value) ? [{ ...fields, [field]: [null] }] : []
      ),
      { ...fields, force: true }
    ];
    for (const one of bad) {
      const before = ai.camps.camp.saves();
      const got = await asking({
        ...asked,
        fields: { ...one, ...(confirm !== undefined && { confirm }) }
      });
      const what = `${asked.api} ${JSON.stringify(one)}`;
      assert.ok(got.kind === "answered", what);
      assert.equal(got.status, 400, `${what}: ${got.body}`);
      assert.equal(ai.camps.camp.saves(), before, what);
    }
  };

/** What it says it kept first is there, named so. */
function undoIsThere(ai: Ai): void {
  for (const answer of ai.answers) {
    const undo = answer?.body["undo"] as
      { readonly version?: string; readonly version_name?: string } | undefined;
    if (undo?.version !== undefined) {
      const kept = ai.camps.camp
        .kept("schedules")
        .find(({ id }) => id === undo.version);
      assert.equal(
        kept?.name,
        undo.version_name,
        "the version its Undo names is there"
      );
    }
  }
}

async function run(one: Case): Promise<void> {
  const { ai, input } = await readyFor(one);
  const { camp } = ai.camps;
  const theirs = async (isNow: boolean): Promise<void> => {
    if (
      one.screen !== null &&
      one.theirs !== undefined &&
      isNow === (one.theirs[2] ?? false)
    ) {
      await theyPut(ai, one.screen, one.theirs[0], one.theirs[1]);
    }
  };
  await theirs(false);
  const before = await heldIn(camp, aboutOf(one));
  const [sent, answered] = [ai.sent.length, ai.answers.length];
  if (one.isRefused !== true) {
    ai.first = badly(ai);
  }
  const { person } = one;
  const heard = await ai.does(
    one.tool,
    input,
    person &&
      (async () => {
        await theirs(true);
        return person;
      })
  );
  assert.equal(heard.isRefused, one.isRefused ?? false, heard.said);
  assert.equal(heard.asked.length, person === undefined ? 0 : 1);
  const words = [heard.said, ...heard.asked].join("\n");
  for (const name of one.names) {
    assert.ok(words.includes(name), `${name}: ${words}`);
  }
  for (const not of one.lacks ?? []) {
    assert.ok(!words.includes(not), `${not}: ${words}`);
  }
  const changed = different(before, await heldIn(camp, aboutOf(one)));
  assert.deepEqual(changed.sort(), [...(one.changed ?? [])].sort(), words);
  if (one.gives !== undefined) {
    assert.partialDeepStrictEqual(jsonIn(heard.said), one.gives);
  }
  const answers = ai.answers.slice(answered);
  const refused = answers.find((answer) => (answer?.status ?? 0) >= 300);
  if (refused !== undefined && refused !== null) {
    assert.equal(refused.status, one.isTheirs === true ? 409 : 400, words);
  }
  assert.equal(one.isTheirs === true && refused === undefined, false, words);
  undoIsThere(ai);
  cameTo(one, ai.sent.slice(sent), {
    isCamps: refused !== undefined,
    isMade: changed.length > 0
  });
}

/** What the cases of each action showed. */
const shown = new Map<string, Set<"done" | "refused">>();
function cameTo(
  { tool, isRefused }: Case,
  sent: readonly string[],
  { isCamps, isMade }: { readonly isCamps: boolean; readonly isMade: boolean }
): void {
  const its = shown.get(tool) ?? new Set();
  shown.set(tool, its);
  const wasSent = sent.some((address) =>
    address.startsWith(methodOf(tool) ?? "?")
  );
  if (wasSent && isRefused !== true) {
    // A change that changed nothing shows nothing of what the action does.
    if (isMade || methodOf(tool) === "GET") {
      its.add("done");
    }
  } else if (isCamps) {
    its.add("refused");
  }
}

/**
 * Someone saves a version of their own just as the change is to be kept: once, and it is done all the same;
 * each time, and it is refused. Either way theirs is there, and the change is whole or not at all.
 */
async function withOthersSaving(one: Case, isEachTime: boolean): Promise<void> {
  const { ai, input } = await readyFor(one);
  const { camp } = ai.camps;
  const before = await heldIn(camp, aboutOf(one));
  let saved = 0;
  ai.meanwhile = async (isKept) => {
    if (isKept && (isEachTime || saved === 0)) {
      saved += 1;
      await ask("ManualBuildController.saveVersion", {
        scheduleId: "manual-p2-w2",
        name: `Theirs ${String(saved)}`
      });
    }
  };
  const { person } = one;
  const heard = await ai.does(one.tool, input, person && (() => person));
  const all = different(before, await heldIn(camp, aboutOf(one)));
  const isTheirs = (line: string): boolean => /^Version "Theirs \d"/.test(line);
  const versions = all.filter((line) => /^Version "Theirs \d":/.test(line));
  assert.equal(versions.length, isEachTime ? 2 : 1);
  assert.equal(heard.isRefused, isEachTime, heard.said);
  assert.deepEqual(
    all.filter((line) => !isTheirs(line)).sort(),
    isEachTime ? [] : [...(one.changed ?? [])].sort(),
    heard.said
  );
  assert.equal(ai.answers.at(-1)?.status, isEachTime ? 409 : 200);
  undoIsThere(ai);
}

/** One test: its name, and what it does. */
type Check = readonly [name: string, run: () => Promise<void>];

/**
 * Every case as a test for the test file itself to define: a test defined here would be counted as this
 * file's, which is no test file (scripts/ci-split.js, "prove").
 */
export const checks = (cases: readonly Case[]): readonly Check[] => [
  ...cases.map((one): Check => [`${one.tool}: ${one.name}`, () => run(one)]),
  ...cases
    .filter((one) => one.isRefused !== true && one.changed !== undefined)
    .map((one): Check => [
      `${one.tool}, others saving meanwhile: ${one.name}`,
      async () => {
        await withOthersSaving(one, false);
        await withOthersSaving(one, true);
      }
    ])
];

/** After every case has run: no action is left without one. */
export function everyActionHasACase(): void {
  const answered = CAPABILITIES.filter(({ api, method }) =>
    Object.hasOwn(ADDRESSES, `${method} ${api}`)
  );
  assert.deepEqual(
    new Set(answered.map(({ api, method }) => `${method} ${api}`)),
    new Set(Object.keys(ADDRESSES)),
    "every address is some action's"
  );
  const missing = answered.flatMap(({ name, method }) =>
    (method === "POST" ? (["done", "refused"] as const) : (["done"] as const))
      .filter((way) => shown.get(name)?.has(way) !== true)
      .map((way) => `${name}: no case is ${way}`)
  );
  assert.deepEqual(missing, []);
}
