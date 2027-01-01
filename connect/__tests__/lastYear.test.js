/**
 * import_last_year (connect/lastYear.js) when the plan Add would save can't be worked out: the
 * AI hears why in the screen's sentence (c/importScreen flow.js), never a plan quietly missing,
 * with a support code only when the connector kept it in the camp's org (/v1/keep_support_code).
 * No Salesforce here: the sf command line is a stand-in. Made-up camp.
 */
const { call: callAs } = require("../client");
const { FAMILIES } = require("../families");

const LWC = "../../force-app/main/default/lwc";

// The plan Add would save is worked out by the engine; here it fails as a bug in it would.
jest.mock("c/importEngine", () => {
  const actual = jest.requireActual("c/importEngine");
  return { ...actual, planFor: jest.fn(actual.planFor) };
});

/** The imports family's modules from their source, shaped as the connector shapes them. */
const imports = async () =>
  FAMILIES.imports.shape(
    FAMILIES.imports.modules.map((name) =>
      require(`${LWC}/${name.replace(".", "/")}.js`)
    )
  );

const setup = {
  season: { Id: "a00000000000001AAA", Name: "Summer 2026" },
  weeks: [],
  weekExceptions: [],
  programs: [],
  activities: [],
  locations: [],
  locationTypes: [],
  schedules: [],
  labels: [],
  electives: { sets: [], offerings: [], linkedChoices: [] }
};
const read = JSON.stringify({
  season: "Summer 2026",
  setup,
  answers: [],
  imported: {},
  seen: "s1"
});
const files = ["Bunk 1", "Bunk 2"].map((g) => ({
  file_name: `Camp - ${g}.csv`,
  csv_text: [
    "Time,Monday,Tuesday",
    "Period 1 9:00-9:45,Archery,Swim",
    "Period 2 9:50-10:35,Swim,Arts",
    "Lunch 11:30-12:15,Lunch,Lunch"
  ].join("\n")
}));

/**
 * One call, Salesforce answering with what the screen reads, and the keep door with `kept`'s
 * status; what was sent is kept.
 */
async function send(input, kept = 200, options = {}) {
  const sent = [];
  const done = await callAs("import_last_year", input, {
    camp: async () => ({ namespace: "", version: null }),
    run: async (args, stdin) => {
      sent.push({ args, stdin });
      if (kept === "signed-out" && /keep_support_code$/.test(args[3])) {
        return "Error (NoDefaultEnv): No default environment found.";
      }
      return /keep_support_code$/.test(args[3])
        ? `HTTP/1.1 ${kept}\n\n${JSON.stringify({ message: "Kept." })}`
        : `HTTP/1.1 200\n\n${read}`;
    },
    imports,
    ...options
  });
  return { done, sent };
}

const CODE =
  /For support: ([ACDEFGHJKMNPQRTUVWXY34679]{3}-[ACDEFGHJKMNPQRTUVWXY34679]{3})\.$/;

describe("import_last_year: a plan that can't be made", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { planFor } = require(`${LWC}/importEngine/importEngine.js`);
    planFor.mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined");
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // API-1.84, API-1.166, CORE-6.15
  it("aPlanThatCantBeMadeIsSaidWithTheCodeTheConnectorKept: the review and a save say why in the screen's sentence with the code kept in the camp's org, and no plan is sent", async () => {
    const review = await send({ season: "Summer 2026", files });
    expect(review.done.ok).toBe(true);
    const said = review.done.text.match(
      new RegExp(
        `This file can't be added yet\\. Try again\\. ${CODE.source}`,
        "m"
      )
    );
    expect(said).not.toBeNull();
    expect(review.done.text).not.toMatch(/Ready to save/);
    // The code said is the one kept, with what the connector knows; nothing of the files' rows.
    const keep = review.sent.find((s) => /keep_support_code$/.test(s.args[3]));
    expect(keep.args.slice(4, 6)).toEqual(["--method", "POST"]);
    const body = JSON.parse(keep.stdin);
    expect(Object.keys(body).sort()).toEqual(["code", "detail"]);
    expect(body.code).toBe(said[1]);
    expect(body.detail).toMatch(/^import_last_year: the plan Add would save/);
    expect(body.detail).not.toMatch(/Archery|Period 1/);

    const saved = await send({
      season: "Summer 2026",
      files,
      save: true,
      seen: "s1"
    });
    expect(saved.done.ok).toBe(false);
    expect(saved.done.text).toMatch(
      new RegExp(
        `^Nothing was saved\\. This file can't be added yet\\. Try again\\. ${CODE.source}`
      )
    );
    // The read and the code kept: no plan went to Salesforce.
    expect(saved.sent.map((s) => s.args[3])).toEqual([
      "/services/apexrest/v1/import_last_year?season=Summer+2026",
      "/services/apexrest/v1/keep_support_code"
    ]);
  });

  // API-1.17, API-1.166
  it("aCodeKeptSignedOutOpensNoBrowser: in a chat, the review and a save say why with no code", async () => {
    const opened = [];
    const settings = {
      browserSignIn: true,
      inChat: true,
      sf: {
        installed: async () => true,
        signIn: async () => opened.push("browser")
      }
    };
    for (const input of [{}, { save: true, seen: "s1" }]) {
      const got = await send(
        { season: "Summer 2026", files, ...input },
        "signed-out",
        { org: "codes", settings }
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(got.sent.some((s) => /keep_support_code$/.test(s.args[3]))).toBe(
        true
      );
      expect(opened).toEqual([]);
      expect(got.done.text).toMatch(
        /This file can't be added yet\. Try again\./
      );
      expect(got.done.text).not.toMatch(/For support/);
    }
  });

  // API-1.84, API-1.166, CORE-6.15
  it("aPlanThatCantBeMadeIsSaidWithNoCodeWhenItCantBeKept: a code the camp's org didn't keep is never given, and the detail goes to the connector's own log", async () => {
    const review = await send({ season: "Summer 2026", files }, 500);
    expect(review.done.ok).toBe(true);
    expect(review.done.text).toMatch(
      /This file can't be added yet\. Try again\.$/m
    );
    expect(review.done.text).not.toMatch(/For support/);
    const logged = process.stderr.write.mock.calls.map((c) => c[0]).join("");
    expect(logged).toMatch(
      /Shoresh [A-Z0-9]{3}-[A-Z0-9]{3}: import_last_year: the plan Add would save/
    );
    expect(logged).toMatch(
      /not kept in the camp's Salesforce, so it wasn't given/
    );

    const saved = await send(
      { season: "Summer 2026", files, save: true, seen: "s1" },
      500
    );
    expect(saved.done.text).toBe(
      "Nothing was saved. This file can't be added yet. Try again."
    );
  });
});
