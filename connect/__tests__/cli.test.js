/**
 * The command line and code mode as their own layers over MCP's actions
 * (docs/protocol/api/command-line.md, Command line and Code mode). Salesforce is a stand-in here; the same
 * rules are checked against the test org by hand with scripts/e2e-connect.js.
 */
const { parse, main, EXIT } = require("../cli");
const { toolResult } = require("../mcp");
const { call: callAs, PERSON_DECIDES } = require("../client");

const call = (name, input, options) =>
  callAs(name, input, {
    camp: async () => ({ namespace: "", version: null }),
    ...options
  });

const sfAnswering =
  (status, body, seen = []) =>
  async (args, stdin) => {
    seen.push({ args, stdin });
    // Where Shoresh is (camp.js), as Salesforce answers it: no namespace, as in an org deployed without it.
    if (String(args[3]).startsWith("/services/data/")) {
      return 'HTTP/1.1 200\ncontent-type: application/json\n\n{"records":[]}';
    }
    return `HTTP/1.1 ${status}\ncontent-type: application/json\nset-cookie: sid=SECRET\n\n${body}`;
  };

/** One command, as typed, against a stand-in Salesforce: what it printed and its exit code. */
async function command(argv, status, body, seen = []) {
  const out = [];
  const err = [];
  const code = await main(
    argv,
    {},
    { write: (t) => out.push(t) },
    { write: (t) => err.push(t) },
    (name, input, options) =>
      call(name, input, { ...options, run: sfAnswering(status, body, seen) })
  );
  return { code, out: out.join(""), err: err.join(""), seen };
}

// Shoresh asking first (AgentAskFirst): what it said, its preview and its confirm, each its own part;
// and the command line's answer, which adds how to send the confirm after the person's yes.
const WORDS = 'Version "Try 2" would be deleted for good.';
const ASKS = JSON.stringify({
  message: `Nothing has been done yet. ${WORDS}`,
  preview: WORDS,
  confirm: "abc123"
});
const PREVIEW = `Nothing has been done yet. ${WORDS} Show the person exactly this and ask. Only if they say yes, send the same request again with confirm: "abc123".`;

describe("Command line", () => {
  // API-1.109
  it("typedAsTheToolsFields: each input by the tool's own field name, a non-text field as JSON", () => {
    expect(
      parse([
        "copy_cells",
        "--week",
        "Week 1",
        "--groups",
        '["Bunk 1", "Bunk 2"]',
        "--season",
        "Summer 2026"
      ]).input
    ).toEqual({
      week: "Week 1",
      groups: ["Bunk 1", "Bunk 2"],
      season: "Summer 2026"
    });
    expect(
      parse(["import_special_schedule", "--replace_edited", "true"]).input
        .replace_edited
    ).toBe(true);
    expect(
      parse(["change_in_setup", "--fields", '{"place": "Pool"}']).input
    ).toEqual({ fields: { place: "Pool" } });
    expect(
      parse(["read_week_checks", "--week", "Week 1", "--program", "Juniors"])
        .input
    ).toEqual({ week: "Week 1", program: "Juniors" });
  });

  // API-1.109
  it("wrongInputsAreRefusedBeforeAsking: an unknown action, input or value is named and nothing is asked", async () => {
    expect(() => parse(["read_group_schedule", "--bunk", "3"])).toThrow(
      /read_group_schedule has no --bunk\. Its inputs: --season, --week, --as_csv\./
    );
    expect(() => parse(["copy_cells", "--groups", "Bunk 1"])).toThrow(
      /--groups needs JSON, like: --groups '\["Bunk 1", "Bunk 2"\]'/
    );
    expect(() => parse(["read_group_schedule", "--week"])).toThrow(
      "--week needs a value."
    );
    expect(() => parse(["read_group_schedule", "Week 1"])).toThrow(
      /isn't an input/
    );
    const typo = await command(["delete_everything"], 200, "{}");
    expect(typo.code).toBe(EXIT.couldNotAsk);
    expect(typo.seen).toEqual([]);
    expect(typo.err).toMatch(/^Usage/);
  });

  // API-1.110
  it("printsWhatMcpSays: the MCP tool's lines, in order, one a line; a refusal ends with the person decides", async () => {
    const body = JSON.stringify({
      message: "Unpublished Week 1.",
      season: "Summer 2027"
    });
    const done = await command(
      ["unpublish_week", "--week", "Week 1"],
      200,
      body
    );
    const mcp = toolResult(
      await call(
        "unpublish_week",
        { week: "Week 1" },
        {
          run: sfAnswering(200, body)
        }
      )
    );
    expect(done.out).toBe(`${mcp.content.map((c) => c.text).join("\n")}\n`);
    expect(done.out).toBe("Unpublished Week 1.\nSeason used: Summer 2027.\n");
    expect(done.err).toBe("");

    const refused = await command(
      ["unpublish_week", "--week", "Week 1"],
      409,
      JSON.stringify({ message: "Week 1 isn't published.", season: "S" })
    );
    expect(refused.out).toBe("");
    expect(refused.err).toBe(
      `Week 1 isn't published. ${PERSON_DECIDES}\nSeason used: S.\n`
    );
  });

  // API-1.110
  it("aCsvStaysACsv: with --csv only the file is on standard output; the season named is said beside it", async () => {
    const said = await command(
      [
        "read_group_schedule",
        "--season",
        "Summer 2027",
        "--week",
        "Week 1",
        "--csv"
      ],
      200,
      "week,group\nWeek 1,Bunk 1"
    );
    expect(said.code).toBe(0);
    expect(said.out).toBe("week,group\nWeek 1,Bunk 1\n");
    // Its week view can't be read here, so what had no room is said to be unread (INGEST-4.20).
    // What the answer is, and is not, is said beside a CSV file too (API-1.27).
    expect(said.err.split("\n")[0]).toMatch(
      /holds no findings, checks, problems/
    );
    expect(said.err.replace(/^.*\n/, "")).toBe(
      "Season used: Summer 2027.\nWhether this week has anything not placed because its cell was taken couldn't be read this time: Shoresh's Schedules screen lists it.\n"
    );
  });

  // API-1.111
  it("exitSaysDoneRefusedOrAsksFirst: 0 done, 3 asks first, 2 refused, 1 couldn't ask", async () => {
    const week = ["--season", "S", "--week", "Week 1"];
    expect(
      (await command(["unpublish_week", ...week], 200, '{"message":"Done."}'))
        .code
    ).toBe(0);
    const preview = await command(
      ["delete_version", ...week, "--version", "Try 2"],
      200,
      ASKS
    );
    expect(preview.code).toBe(3);
    expect(preview.out).toBe(`${PREVIEW}\nSeason used: S.\n`);
    expect(
      (await command(["unpublish_week", ...week], 409, '{"message":"No."}'))
        .code
    ).toBe(2);
    expect(
      (await command(["unpublish_week", "--org", "-x"], 200, "{}")).code
    ).toBe(1);
    expect(EXIT).toEqual({ done: 0, couldNotAsk: 1, refused: 2, asksFirst: 3 });
  });

  // API-1.112
  it("confirmOnlyAsTyped: the confirm goes only when typed, unchanged, and the command line asks once", async () => {
    const seen = [];
    await command(
      ["delete_version", "--week", "Week 1", "--version", "Try 2"],
      200,
      ASKS,
      seen
    );
    const sent = seen.filter((s) =>
      s.args[3].startsWith("/services/apexrest/")
    );
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].stdin).confirm).toBeUndefined();
    const again = [];
    await command(
      [
        "delete_version",
        "--week",
        "Week 1",
        "--version",
        "Try 2",
        "--confirm",
        "abc123"
      ],
      200,
      '{"message":"Deleted."}',
      again
    );
    expect(JSON.parse(again[0].stdin).confirm).toBe("abc123");
  });

  // API-1.113
  it("printsNoSignIn: only Shoresh's answer is printed, never sf's headers or a sign-in", async () => {
    const said = await command(
      ["unpublish_week", "--week", "Week 1"],
      200,
      '{"message":"Done."}'
    );
    expect(said.out + said.err).not.toMatch(
      /SECRET|sid=|login\.salesforce|frontdoor/
    );
    const out = [];
    const err = [];
    const code = await main(
      ["unpublish_week", "--org", "camp"],
      {},
      { write: (t) => out.push(t) },
      { write: (t) => err.push(t) },
      (name, input, options) =>
        call(name, input, {
          ...options,
          run: async () =>
            "Error (NamedOrgNotFoundError): No authorization information found for camp."
        })
    );
    expect(code).toBe(1);
    expect(err.join("")).toBe(
      'Couldn\'t reach Salesforce as "camp". Sign in once with: sf org login web --alias camp\n'
    );
    expect(err.join("")).not.toMatch(/https?:/);
  });
});

describe("Code mode", () => {
  const code = require("../code");

  // API-1.114
  it("codeModeAnswersWhatMcpSays: plain values in, the answer MCP's lines are made from out", async () => {
    const seen = [];
    const body = JSON.stringify({ message: "Copied.", season: "Summer 2026" });
    const said = await code.add_to_setup(
      { kind: "location", name: "Pool", fields: { type: "Water" } },
      { run: sfAnswering(200, body, seen) }
    );
    const sent = seen.filter((s) =>
      s.args[3].startsWith("/services/apexrest/")
    );
    expect(JSON.parse(sent[0].stdin).fields).toEqual({ type: "Water" });
    expect(said.season).toBe("Summer 2026");
    const mcp = toolResult(said);
    expect(mcp.content.map((c) => c.text)).toEqual([
      said.text,
      "Season used: Summer 2026."
    ]);
    expect(mcp.isError).toBe(!said.ok);
    const refused = await code.unpublish_week(
      { week: "Week 1" },
      { run: sfAnswering(409, '{"message":"No."}') }
    );
    expect(refused.ok).toBe(false);
    expect(refused.text.endsWith(PERSON_DECIDES)).toBe(true);
    // A refusal that already says nothing was changed doesn't hear it twice.
    const nothing = await code.unpublish_week(
      { week: "Week 1" },
      {
        run: sfAnswering(
          409,
          '{"message":"Week 1 isn\'t published. Nothing was changed."}'
        )
      }
    );
    expect(nothing.text).toBe(
      "Week 1 isn't published. Nothing was changed. This is for the person to decide: tell them, and don't change anything to work around it."
    );
    const lower = await code.unpublish_week(
      { week: "Week 1" },
      {
        run: sfAnswering(
          409,
          '{"message":"Week 1 is final, so nothing was changed."}'
        )
      }
    );
    expect(lower.text).not.toContain("Nothing else was changed");
  });

  // API-1.115
  it("codeModeTellsAPreviewFromDone: asksFirst only when Shoresh did nothing yet", async () => {
    const preview = await code.delete_version(
      { week: "Week 1", version: "Try 2" },
      { run: sfAnswering(200, ASKS) }
    );
    expect(preview).toMatchObject({ ok: true, asksFirst: true, text: PREVIEW });
    const done = await code.delete_version(
      { week: "Week 1", version: "Try 2", confirm: "abc123" },
      { run: sfAnswering(200, '{"message":"Deleted."}') }
    );
    expect(done.asksFirst).toBeUndefined();
  });

  // API-1.116
  it("codeModeNeverConfirmsOnItsOwn: a preview is answered once, with no confirm added", async () => {
    const seen = [];
    await code.delete_version(
      { week: "Week 1", version: "Try 2" },
      { run: sfAnswering(200, ASKS, seen) }
    );
    const sent = seen.filter((s) =>
      s.args[3].startsWith("/services/apexrest/")
    );
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].stdin)).not.toHaveProperty("confirm");
  });
});

describe("the repo's copy and the built copy", () => {
  const { spawnSync } = require("child_process");
  const path = require("path");
  const { REPO_COPY } = require("../cli");
  const ROOT = path.join(__dirname, "..", "..");
  const run = (file) =>
    spawnSync(process.execPath, [path.join(ROOT, file)], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 20000
    });

  // API-1.174
  it("run from the repo's connect/ folder says first, in one line, that the screens' modules are only in the built copy", () => {
    const repo = run("connect/cli.js");
    expect(repo.stderr.split("\n")[0]).toBe(REPO_COPY);
    expect(repo.stderr.split("\n")[1]).toMatch(/^Usage/);
    const built = run(
      "force-app/main/default/staticresources/Connector/cli.js"
    );
    expect(built.stderr).toMatch(/^Usage/);
    expect(built.stderr).not.toContain(REPO_COPY);
  });
});
