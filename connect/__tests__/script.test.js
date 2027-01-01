/**
 * Code mode for an AI in a chat: run_script (docs/protocol/api.md, API-1.118 to API-1.122).
 */
/* eslint jest/expect-expect: ["error", { "assertFunctionNames": ["expect", "door.shows*"] }] */
const mcp = require("../mcp");
const { door } = require("./data/frontDoor");

const { handle } = mcp;
const { CAPABILITIES } = require("../capabilities");
const {
  scriptTool,
  signature,
  runScript,
  CALL_LIMIT,
  TIME_LIMIT_MS,
  MEMORY_MB,
  GRACE_MS
} = require("../script");
const { PERSON_DECIDES, answer } = require("../client");

const QUESTION = "Nothing has been done yet. Delete Try 2 from Week 1?";
// Shoresh asking first, as the connector reads its parts (client.js answer).
const PREVIEW = {
  ...answer({
    status: 200,
    body: JSON.stringify({
      message: QUESTION,
      preview: "Delete Try 2 from Week 1?",
      confirm: "abc123"
    })
  }),
  asksFirst: true
};

/** Shoresh as a stub: what each call is answered, and the calls it was asked. */
function camp(asked = []) {
  return async (name, input) => {
    asked.push({ name, input });
    if (name === "unpublish_week")
      return { ok: false, status: 409, text: "Week 1 isn't published." };
    if (name === "delete_version") {
      return input.confirm === "abc123"
        ? { ok: true, status: 200, text: "Deleted Try 2." }
        : PREVIEW;
    }
    return {
      ok: true,
      status: 200,
      text: `${name} for ${input.week ?? "the camp"}`,
      season: "Summer 2026"
    };
  };
}

let id = 0;
async function tool(name, args, callFn) {
  const said = await handle(
    {
      jsonrpc: "2.0",
      id: ++id,
      method: "tools/call",
      params: { name, arguments: args }
    },
    { callFn, log: () => {} }
  );
  return said.result;
}
const lines = (result) => result.content.map((c) => c.text);
const runs = (script, callFn = camp()) =>
  tool("run_script", { script }, callFn);

describe("Code mode for an AI: run_script", () => {
  // API-1.118
  it("sandboxHasNothingElse: a script reaches only camp and print, never require, process, the network, timers or new code", async () => {
    const seen = await runs(
      "return [typeof require, typeof process, typeof fetch, typeof setTimeout, typeof module, typeof globalThis.camp].join(',')"
    );
    expect(lines(seen)[0]).toMatch(
      /Returned: undefined,undefined,undefined,undefined,undefined,undefined/
    );
    for (const reach of [
      'require("fs")',
      "process.exit(1)",
      'await fetch("https://example.com")',
      'eval("1")',
      'camp.list_seasons.constructor("return process")()',
      '(await camp.list_seasons({})).constructor.constructor("return process")()'
    ]) {
      const said = await runs(reach);
      expect(said.isError).toBe(true);
      expect(lines(said)[0]).toMatch(
        /The script didn't finish: The script stopped with an error: /
      );
    }
  });

  // API-1.119
  it("descriptionFromActions: the tool's function list is every action's line, made from ACTIONS", async () => {
    const listed = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list"
    });
    const tool = listed.result.tools.find((t) => t.name === "run_script");
    const forTheAi = CAPABILITIES.map(mcp.forTheAi);
    expect(tool).toEqual(scriptTool(forTheAi));
    for (const action of forTheAi) {
      expect(tool.description).toContain(signature(action));
    }
    expect(
      signature(CAPABILITIES.find((c) => c.name === "read_group_schedule"))
    ).toMatch(/^- camp\.read_group_schedule\(\{ .*week.* \}\): /);
  });

  // API-1.120
  it("answersAsOneByOne: each call the script makes is answered with the lines the same tool call answers", async () => {
    const script = `
      const a = await camp.read_group_schedule({ week: "Week 1" });
      const b = await camp.unpublish_week({ week: "Week 1" });
      return { a: a.ok, season: a.season, b: b.ok, refused: b.text };`;
    const said = await runs(script);
    const one = await tool("read_group_schedule", { week: "Week 1" }, camp());
    const two = await tool("unpublish_week", { week: "Week 1" }, camp());
    expect(lines(said)[0]).toBe(
      [
        "The script made 2 calls to Shoresh, in this order:",
        '1. read_group_schedule {"week":"Week 1"}',
        ...lines(one),
        '2. unpublish_week {"week":"Week 1"}',
        ...lines(two),
        `Returned: ${JSON.stringify({
          a: true,
          season: "Summer 2026",
          b: false,
          refused: `Week 1 isn't published. ${PERSON_DECIDES}`
        })}`
      ].join("\n")
    );
    expect(lines(one)).toContain("Season used: Summer 2026.");
    expect(said.isError).toBe(false);
  });

  // API-1.121
  it("theLimitsAreTheRules: 40 calls, 120 seconds, 128 MB, and 10 seconds' grace", () => {
    expect([CALL_LIMIT, TIME_LIMIT_MS, MEMORY_MB, GRACE_MS]).toEqual([
      40, 120000, 128, 10000
    ]);
  });

  // API-1.121
  it("timeAndCallLimits: a script stops at its call limit and its time limit, even in an endless loop, and says what it did", async () => {
    const asked = [];
    const many = await runScript("for (;;) await camp.list_seasons({});", {
      callLimit: 3,
      callAction: async (name) => {
        asked.push(name);
        return { answer: { ok: true, text: "ok" }, lines: ["ok"] };
      }
    });
    expect(asked).toHaveLength(3);
    expect(many.ok).toBe(false);
    expect(many.text).toMatch(/at most 3 calls; this call was not made/);
    const endless = await runScript(
      "await camp.list_seasons({}); while (true) {}",
      {
        timeLimitMs: 500,
        callAction: async () => ({
          answer: { ok: true, text: "ok" },
          lines: ["Seasons."]
        })
      }
    );
    expect(endless.ok).toBe(false);
    expect(endless.text).toContain("1. list_seasons {}\nSeasons.");
    expect(endless.text).toMatch(/ran out of time/);
  });

  // API-1.121
  it("memoryAndGraceLimits: a script past its memory is stopped plainly, and a call still unanswered after the grace is said as sent", async () => {
    const big = await runScript(
      "const a = []; for (;;) a.push(new Array(1e5).fill(a.length));",
      {
        callAction: async () => ({ answer: { ok: true }, lines: [] })
      }
    );
    expect(big.ok).toBe(false);
    expect(big.text).toMatch(/more than 128 MB of memory and was stopped/);
    const started = Date.now();
    const hung = await runScript("await camp.list_seasons({});", {
      timeLimitMs: 200,
      graceMs: 200,
      callAction: () => new Promise(() => {})
    });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(hung.text).toContain(
      "1. list_seasons {}\nSent to Shoresh; its answer wasn't received before the script was stopped, so it may or may not have been done."
    );
    expect(hung.text).toMatch(/ran out of time/);
  });

  // API-1.122
  it("askFirstAndErrorsArePlain: a preview's question is in the answer with no confirm, a confirm the script sends is left out, errors are said plainly", async () => {
    const asked = [];
    const said = await runs(
      `const p = await camp.delete_version({ week: "Week 1", version: "Try 2" });
       return p.asksFirst;`,
      camp(asked)
    );
    // API-1.153: nobody is asked in a script and the AI never holds a confirm.
    expect(lines(said)[0]).toContain(QUESTION);
    expect(lines(said)[0]).not.toContain("abc123");
    expect(lines(said)[0]).toMatch(/call delete_version on its own/);
    expect(lines(said)[0]).toMatch(/Returned: true$/);
    expect(asked).toEqual([
      { name: "delete_version", input: { week: "Week 1", version: "Try 2" } }
    ]);
    const tried = [];
    const sent = await runs(
      `await camp.delete_version({ week: "Week 1", version: "Try 2", confirm: "abc123" });`,
      camp(tried)
    );
    expect(lines(sent)[0]).not.toContain("Deleted Try 2.");
    expect(tried).toEqual([
      { name: "delete_version", input: { week: "Week 1", version: "Try 2" } }
    ]);
    expect(lines(await runs("this is not ("))[0]).toMatch(
      /^The script made no calls to Shoresh\.\nThe script didn't finish: The script can't be read: /
    );
    expect(lines(await runs('throw new Error("no week 9")'))[0]).toMatch(
      /stopped with an error: no week 9$/
    );
    expect(lines(await runs("await camp.no_such_thing({})"))[0]).toMatch(
      /stopped with an error: camp\.no_such_thing is not a function/
    );
    expect((await runs("")).isError).toBe(true);
  });
});

describe("run_script, through the connector to the camp", () => {
  // API-1.118, API-1.114
  it("aScriptsCallsReachTheCampAndComeBack: each call is the tool's own request, and what the script prints is what the AI is told", async () => {
    const answers = [
      'HTTP/1.1 200\n\n{"message":"Published Week 1."}',
      'HTTP/1.1 409\n\n{"message":"Week 2 isn\'t built."}'
    ];
    await door.through(
      "run_script",
      {
        script:
          "print((await camp.publish_week({ week: 'Week 1' })).text); print((await camp.publish_week({ week: 'Week 2' })).ok);"
      },
      {
        camp: async () => ({ namespace: "", version: null }),
        run: async () => answers.shift()
      }
    );
    const publish = (week) => [
      "POST",
      "/services/apexrest/v1/publish_week",
      { week }
    ];
    door.showsScript({
      sent: [publish("Week 1"), publish("Week 2")],
      told: [
        'The script made 2 calls to Shoresh, in this order:\n1. publish_week {"week":"Week 1"}\nPublished Week 1.\n2. publish_week {"week":"Week 2"}\nWeek 2 isn\'t built. Nothing else was changed. This is for the person to decide: tell them, and don\'t change anything to work around it.\nPrinted:\nPublished Week 1.\nfalse'
      ]
    });
  });
});
