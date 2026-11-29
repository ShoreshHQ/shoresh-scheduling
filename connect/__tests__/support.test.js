/**
 * Support codes for problems only the connector met (connect/support.js; CORE-6.15, API-1.166):
 * kept in the camp's org through /v1/keep_support_code, said only when kept, never a code that
 * leads nowhere. No Salesforce here: the sf command line is a stand-in. Made-up camp only.
 */
const fs = require("fs");
const path = require("path");
const { call } = require("../client");
const {
  CODE_LETTERS,
  newCode,
  supportSaid,
  scriptError
} = require("../support");

const ROOT = path.resolve(__dirname, "../../force-app/main/default");
const CODE = /^[ACDEFGHJKMNPQRTUVWXY34679]{3}-[ACDEFGHJKMNPQRTUVWXY34679]{3}$/;

/** A send that answers the keep door with `status`; what was sent is kept. */
function sender(status, sent = []) {
  return async (api, body) => {
    sent.push({ api, body });
    if (status instanceof Error) throw status;
    return { status, body: JSON.stringify({ message: "Kept." }) };
  };
}

describe("the connector's support codes", () => {
  beforeEach(() => {
    jest.spyOn(process.stderr, "write").mockImplementation(() => true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // CORE-6.15
  it("usesTheScreensLetters: the same letters as ErrorCodes.cls and c/shoreshErrors, two threes", () => {
    const apex = fs.readFileSync(
      path.join(ROOT, "classes/ErrorCodes.cls"),
      "utf8"
    );
    const lwc = fs.readFileSync(
      path.join(ROOT, "lwc/shoreshErrors/shoreshErrors.js"),
      "utf8"
    );
    expect(/LETTERS = '([A-Z0-9]+)'/.exec(apex)[1]).toBe(CODE_LETTERS);
    expect(/CODE_LETTERS = "([A-Z0-9]+)"/.exec(lwc)[1]).toBe(CODE_LETTERS);
    const made = new Set(Array.from({ length: 50 }, () => newCode()));
    for (const code of made) expect(code).toMatch(CODE);
    expect(made.size).toBeGreaterThan(40);
  });

  // API-1.166, CORE-6.15
  it("API-1.166: a problem only the connector met is said with the code the camp's org kept, with what the connector knows", async () => {
    const sent = [];
    const said = await supportSaid(
      "That didn't work. Try again.",
      "read_week_draft: TypeError: x is not a function",
      { send: sender(200, sent) }
    );
    const [, code] =
      /^That didn't work\. Try again\. For support: (\S+)\.$/.exec(said);
    expect(code).toMatch(CODE);
    expect(sent).toEqual([
      {
        api: "keep_support_code",
        body: {
          code,
          detail: "read_week_draft: TypeError: x is not a function"
        }
      }
    ]);
    // The screens' own module already made a code (never kept): it is used again, not a second.
    const again = await supportSaid(
      "This file can't be added yet. Try again. For support: K7Q-4MX.",
      "import_last_year",
      { send: sender(200) }
    );
    expect(again).toBe(
      "This file can't be added yet. Try again. For support: K7Q-4MX."
    );
  });

  // API-1.166, CORE-6.15
  it("API-1.166: a code the camp's org didn't keep is never given; the detail stays in the connector's own log", async () => {
    for (const refused of [400, 500, new Error("Salesforce didn't answer")]) {
      const lines = [];
      const said = await supportSaid(
        "This file can't be added yet. Try again. For support: K7Q-4MX.",
        "import_last_year: the plan couldn't be made",
        { send: sender(refused), log: (line) => lines.push(line) }
      );
      expect(said).toBe("This file can't be added yet. Try again.");
      expect(lines).toEqual([
        "Shoresh K7Q-4MX: import_last_year: the plan couldn't be made",
        "Shoresh K7Q-4MX: not kept in the camp's Salesforce, so it wasn't given"
      ]);
    }
  });

  it("tellsAScriptErrorFromWords: a bug is a script error; a refusal the connector says on purpose is not", () => {
    expect(scriptError(new TypeError("x is not a function"))).toBe(true);
    expect(scriptError(new SyntaxError("Unexpected token"))).toBe(true);
    expect(
      scriptError(new Error("That isn't a Salesforce sign-in name."))
    ).toBe(false);
  });

  // API-1.166, CORE-6.15
  it("API-1.166: a script error in a tool is said as the screens say it, with the code kept, and a refusal in words passes as it is", async () => {
    const sent = [];
    const run = async (args, stdin) => {
      sent.push({ path: args[3], stdin });
      return /keep_support_code$/.test(args[3])
        ? `HTTP/1.1 200\n\n${JSON.stringify({ message: "Kept." })}`
        : `HTTP/1.1 200\n\n${JSON.stringify({
            season: "Summer 2026",
            setup: {},
            seen: "s1"
          })}`;
    };
    const camp = async () => ({ namespace: "", version: null });
    const files = [{ file_name: "Cedar.csv", csv_text: "Time,Monday" }];
    const done = await call(
      "import_last_year",
      { season: "Summer 2026", files },
      {
        camp,
        run,
        imports: async () => {
          throw new TypeError("Cannot read properties of undefined");
        }
      }
    );
    expect(done.ok).toBe(false);
    const [, code] =
      /^That didn't work\. Try again\. For support: (\S+)\.$/.exec(done.text);
    const keep = sent.find((s) => /keep_support_code$/.test(s.path));
    const body = JSON.parse(keep.stdin);
    expect(body.code).toBe(code);
    expect(body.detail).toMatch(
      /^import_last_year: TypeError: Cannot read properties of undefined\n/
    );
    // A refusal in words is said as it is, with no code.
    await expect(
      call(
        "import_last_year",
        { season: "Summer 2026", files },
        {
          camp,
          run,
          imports: async () => {
            throw new Error(
              "This copy of Shoresh's connector can't import a file."
            );
          }
        }
      )
    ).rejects.toThrow("This copy of Shoresh's connector can't import a file.");
  });

  // API-1.167
  it("API-1.167: read_support_code reads the one code given, as the person, and passes on Shoresh's answer or its refusal", async () => {
    const { byName } = require("../capabilities");
    const tool = byName("read_support_code");
    expect(tool.method).toBe("GET");
    expect(tool.inputSchema.required).toEqual(["code"]);
    expect(tool.description).toMatch(/Shoresh Scheduler permission set/);
    const camp = async () => ({ namespace: "", version: null });
    const seen = [];
    const answering = (status, message) => async (args) => {
      seen.push(args[3]);
      return `HTTP/1.1 ${status}\n\n${JSON.stringify({ message })}`;
    };
    const found =
      "Support code K7Q-4MX: it happened on 29 November 2026, 2:03 PM EST, to Dana Cedar. The technical detail, as Shoresh kept it: From the AI connector: TypeError";
    const read = await call(
      "read_support_code",
      { code: "K7Q-4MX" },
      { camp, run: answering(200, found) }
    );
    expect(seen).toEqual([
      "/services/apexrest/v1/read_support_code?code=K7Q-4MX"
    ]);
    expect(read.ok).toBe(true);
    expect(read.text).toBe(found);
    const needs =
      "Reading a support code needs the Shoresh Scheduler permission set, so nothing was read. A Salesforce admin can give it to you.";
    const refused = await call(
      "read_support_code",
      { code: "K7Q-4MX" },
      { camp, run: answering(400, needs) }
    );
    expect(refused).toMatchObject({ ok: false, status: 400, text: needs });
  });
});
