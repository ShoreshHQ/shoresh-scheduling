/**
 * read_from_setup with what needs a look in the season's setup (API-1.179): the same list Camp
 * Setup and Roots show, worked out with their own module on the season as Camp Setup reads it.
 * Made-up camp only.
 */
const path = require("path");
const { call: callAs } = require("../client");
const { needsLookWords } = require("../setupRead");

const call = (name, input, options) =>
  callAs(name, input, {
    camp: async () => ({ namespace: "", version: null }),
    ...options
  });

/** The setup family's modules from their source, merged as the connector merges them. */
const setupModules = async () =>
  Object.assign(
    {},
    ...require("../families").FAMILIES.setup.modules.map((name) =>
      require(
        path.join(
          __dirname,
          "../../force-app/main/default/lwc",
          `${name.replace(".", "/")}.js`
        )
      )
    )
  );

const SEASON = {
  Id: "a01000000000001AAA",
  Name: "Summer 2026",
  StartDate__c: "2026-06-29",
  EndDate__c: "2026-08-07"
};

/** Salesforce answering read_from_setup, and import_list's read with this setup (or status). */
const answering =
  (setup, seen = [], listStatus = 200) =>
  async (args, stdin) => {
    seen.push({ args, stdin });
    const at = String(args[3]);
    if (at.startsWith("/services/data/")) {
      return 'HTTP/1.1 200\ncontent-type: application/json\n\n{"records":[]}';
    }
    if (at.includes("/v1/import_list")) {
      return `HTTP/1.1 ${listStatus}\n\n${JSON.stringify(
        listStatus === 200
          ? { setup, answers: [], seen: "s1", season: "Summer 2026" }
          : { message: "No." }
      )}`;
    }
    return `HTTP/1.1 200\n\n${JSON.stringify({
      message: "The time block Lunch: start_time 12:00 PM.",
      season: "Summer 2026"
    })}`;
  };

// API-1.179
describe("read_from_setup says what needs a look, as Camp Setup and Roots show it", () => {
  it("lists the season's Needs a look after what the thing holds, each with the screen that fixes it", async () => {
    const seen = [];
    const said = await call(
      "read_from_setup",
      { kind: "time block", name: "Lunch" },
      {
        run: answering(
          { season: SEASON, weeks: [], programs: [], labels: [] },
          seen
        ),
        setup: setupModules
      }
    );
    expect(said.ok).toBe(true);
    expect(said.text).toBe(
      "The time block Lunch: start_time 12:00 PM.\n\nNeeds a look in this season's setup, as Camp Setup and Roots show it (each with the screen that fixes it): Summer 2026: No weeks yet. (Weeks); Summer 2026: No programs yet. Every season needs at least one. (Programs); Summer 2026: No activities yet. (Activities)"
    );
    // The season the read used, as Camp Setup reads it.
    expect(
      seen.map((s) => s.args[3]).filter((at) => at.includes("import_list"))
    ).toEqual(["/services/apexrest/v1/import_list?season=Summer+2026"]);
    expect(said.about).toMatch(/never say setup is fine/);
  });

  it("in the camp's own words", async () => {
    const said = await call(
      "read_from_setup",
      { kind: "time block", name: "Lunch" },
      {
        run: answering({
          season: SEASON,
          weeks: [],
          programs: [],
          labels: [
            {
              term: "Week",
              singular: "Session",
              plural: "Sessions",
              isCustom: true
            }
          ]
        }),
        setup: setupModules
      }
    );
    expect(said.text).toContain("Summer 2026: No Sessions yet. (Sessions)");
  });

  it("says when nothing needs a look", async () => {
    const m = await setupModules();
    expect(
      needsLookWords([], m.buildTerms([]), m)
    ).toBe(
      "Needs a look: nothing in this season's setup, as Camp Setup and Roots show it."
    );
  });

  it("says when the list can't be read this time, never that nothing needs a look", async () => {
    const said = await call(
      "read_from_setup",
      { kind: "time block", name: "Lunch" },
      {
        run: answering(null, [], 500),
        setup: setupModules
      }
    );
    expect(said.ok).toBe(true);
    expect(said.text).toBe(
      "The time block Lunch: start_time 12:00 PM.\n\nWhat needs a look in this season's setup couldn't be read this time: Roots shows it."
    );
  });
});
