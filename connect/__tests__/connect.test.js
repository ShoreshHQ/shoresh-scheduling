/* eslint jest/expect-expect: ["error", { "assertFunctionNames": ["expect", "door.shows*"] }] */
/**
 * Shoresh for AI tools (MCP) and the command line: connect/*.js (docs/protocol/api.md,
 * API-1.6 to API-1.10). No Salesforce here: the sf command line is a stand-in.
 */
const fs = require("fs");
const path = require("path");
const { CAPABILITIES, byName, annotationsOf } = require("../capabilities");
const {
  requestFor,
  sfArgs,
  readResponse,
  check,
  signIn,
  importModules,
  TOO_BIG,
  PERSON_DECIDES,
  call: callAs
} = require("../client");
const { frontDoor, door, DECIDES, DECIDES_ONLY } = require("./data/frontDoor");
const { sfPath, sfCommand, sfEnv } = require("../sfProcess");
// A camp without a namespace (an org deployed without it); namespaces are camp.test.js's.
// A packaged camp: the namespace Salesforce says, handed to the screens' modules.
const packaged = async () => ({ namespace: "HereComesThe", version: null });
// What sf prints when the sign-in named isn't there.
const SIGNED_OUT =
  "Error (NamedOrgNotFoundError): Parsing --target-org\n\tNo authorization information found for nobody.";
const call = frontDoor({
  camp: async () => ({ namespace: "", version: null })
});
const { tools, handle, orgFrom, hostFrom, WEEK_VIEW } = require("../mcp");
const { parse, main } = require("../cli");

const CLASSES = path.resolve(__dirname, "../../force-app/main/default/classes");
// The web addresses other systems send their own batches to (a key, Flow or CSV), which a
// person's AI is never offered: it brings data in as the screens do (API-1.6).
const OUTSIDE_SYSTEMS_ONLY = [
  "activity",
  "camper",
  "camper_elective_choice",
  "camper_group",
  "division",
  "group",
  "staff"
];
// The Versions panel's own words module, as the connector runs it (shipped by build-connect.js).
const versionWords = async () =>
  require("../../force-app/main/default/lwc/versions/words.js");

/**
 * A tool family's screen modules (connect/families.js), from their source, merged as the
 * connector merges them: the same list the connector loads and build-connect.js ships.
 */
const familyModules = (family) =>
  Object.assign(
    {},
    ...require("../families").FAMILIES[family].modules.map((name) =>
      require(`../../force-app/main/default/lwc/${name.replace(".", "/")}.js`)
    )
  );

/** The test run's times with an offering taken out of each (a closed elective is offered at none). */
const runViewTimesWithout = (offering) =>
  require("../../force-app/main/default/lwc/electiveSeats/__tests__/data/run.js")
    .runView()
    .times.map((time) => ({
      ...time,
      offeringIds: time.offeringIds.filter((id) => id !== offering)
    }));

/** A stand-in for `sf api request rest --include`: answers status and body, and records each call. */
const sfAnswering =
  (status, body, seen = []) =>
  async (args, stdin) => {
    seen.push({ args, stdin });
    // Where Shoresh is (camp.js), as Salesforce answers it: no namespace, as in an org deployed without it.
    if (String(args[3]).startsWith("/services/data/")) {
      return 'HTTP/1.1 200\ncontent-type: application/json\n\n{"records":[]}';
    }
    return `HTTP/1.1 ${status}\ncontent-type: application/json\n\n${body}`;
  };

/**
 * Runs fn(dir) with a stand-in `sf` (the script script(dir) writes) first on the PATH, as runSf
 * finds it; the folder is removed after.
 */
async function withStandInSf(script, fn) {
  const dir = fs.mkdtempSync(
    path.join(require("os").tmpdir(), "connector-sf-")
  );
  fs.writeFileSync(path.join(dir, "sf"), script(dir), { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${before}`;
  try {
    return await fn(dir);
  } finally {
    process.env.PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const callTool = (name, args, run) =>
  handle(
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name, arguments: args }
    },
    {
      callFn: (n, input, opts) =>
        callAs(n, input, {
          camp: async () => ({ namespace: "", version: null }),
          ...opts,
          run
        })
    }
  );

/** What Shoresh has learned's own modules, as the connector runs them. */
const learnedModules = async () => ({
  ...require("../../force-app/main/default/lwc/learned/history.js"),
  ...require("../../force-app/main/default/lwc/learned/builtIn.js"),
  ...require("../../force-app/main/default/lwc/learned/view.js"),
  ...require("../../force-app/main/default/lwc/patterns/patterns.js"),
  ...require("../../force-app/main/default/lwc/terms/terms.js")
});

/**
 * A stand-in sf for a change or forget of a remembered answer: the list reads one answer, Id
 * `id`, whose line is "lunch is a fixed activity"; the change or forget answers `message`.
 */
const learnedAnswering =
  (id, message, seen = []) =>
  async (args, stdin) => {
    seen.push({ args, stdin });
    const body = /read_learned_answers/.test(args[3])
      ? JSON.stringify({
          camp: "Pine Hollow (made up)",
          setup: { labels: [] },
          answers: [
            {
              id,
              question: "kind|lunch",
              answer: "fixed",
              byYou: true,
              byName: "Pat",
              answeredOn: "2031-07-01",
              savedAt: "2031-07-01T10:00:00Z"
            }
          ],
          events: []
        })
      : JSON.stringify({ message });
    return `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
  };
const LUNCH = "lunch is a fixed activity";

// One request through the person's Salesforce place, with sf answering as given.
const throughThePlace = (out, asked) =>
  callAs(
    "list_seasons",
    {},
    {
      ...asked,
      camp: async () => ({ namespace: "", version: null }),
      run: async () => out
    }
  );
const SEASONS = 'HTTP/1.1 200\n\n{"message":"Seasons"}';
// A call made with no sign-in: what sf says then.
const signedOut = (name, input, asked) =>
  throughThePlace("Error (NamedOrgNotFound): No org found.", asked);

describe("Shoresh for AI tools and the command line", () => {
  // API-1.6
  it("matchesTheApi: every API web address has its actions (a delete also its question, API-1.102), no more, no fewer", () => {
    const addresses = fs
      .readdirSync(CLASSES)
      .filter((f) => f.endsWith(".cls"))
      .flatMap((f) => [
        ...fs
          .readFileSync(path.join(CLASSES, f), "utf8")
          .matchAll(/@RestResource\(\s*urlMapping\s*=\s*'\/v1\/([^']*)'/g)
      ])
      .map((m) => m[1])
      // What Shoresh's view of a week draws: part of a schedule read, not an action (API-1.26).
      .filter((a) => a !== "week_view")
      // Where the connector keeps a support code of its own: no action of the AI's (API-1.166).
      .filter((a) => a !== "keep_support_code")
      // Other systems' own doors, never a person's AI's (API-1.6).
      .filter((a) => !OUTSIDE_SYSTEMS_ONLY.includes(a))
      .sort();
    expect([...new Set(CAPABILITIES.map((c) => c.api))].sort()).toEqual(
      addresses
    );
    expect(CAPABILITIES).toHaveLength(101);
    for (const c of CAPABILITIES) {
      expect(
        requestFor(c, { season: "S", week: "W", records: [] }).path
      ).toMatch(new RegExp(`^/services/apexrest/v1/${c.api}(\\?|$)`));
      // A read, or a file made from what a screen reads (API-1.86 to API-1.89), is a GET.
      expect(c.method).toBe(
        /^(read|list|download)_/.test(c.name) ? "GET" : "POST"
      );
    }
  });

  // API-1.152: the field-level twin of matchesTheApi. Each web address's GET declares its fields
  // once (AgentRequest.Read fields()); a read tool sends exactly those, and a change tool whose
  // address also has a GET (what the screen reads first) has each of them as an input.
  it("fieldsMatchTheApi: every read sends exactly the fields its web address takes", () => {
    const { queryFields } = require("../camp");
    const source = (name) =>
      fs.readFileSync(path.join(CLASSES, `${name}.cls`), "utf8");
    // The GET's fields: the fields() of the read its get() answers with (nested, or its own class).
    const getFields = (text) => {
      const get = /@HttpGet\s+global static void get\(\)\s*\{([^}]*)\}/.exec(
        text
      );
      if (!get) return null;
      const made = /AgentRequest\.answer\(new ([\w.]+)\(/.exec(get[1]);
      if (!made) return undefined;
      const declared = new RegExp(`\\bclass ${made[1].split(".").pop()}\\b`);
      const where = declared.test(text) ? text : source(made[1].split(".")[0]);
      const fields =
        /Set<String> fields\(\)\s*\{\s*return new Set<String>(?:\{([^}]*)\})?\(?\)?;/.exec(
          where.slice(where.search(declared))
        );
      return [...(fields[1] ?? "").matchAll(/'([^']*)'/g)]
        .map((m) => m[1])
        .sort();
    };
    // The published schedule reads: OutgoingDoors answers them, for keys and Flow too (API-1.1).
    const outgoing = [];
    for (const f of fs.readdirSync(CLASSES).filter((f) => f.endsWith(".cls"))) {
      const text = source(f.slice(0, -4));
      const address = /@RestResource\(\s*urlMapping\s*=\s*'\/v1\/([^']*)'/.exec(
        text
      );
      const fields = address && getFields(text);
      if (!fields) {
        if (fields === undefined) outgoing.push(address[1]);
        continue;
      }
      for (const c of CAPABILITIES.filter((c) => c.api === address[1])) {
        if (c.method === "GET") {
          expect([c.name, queryFields(c).sort()]).toEqual([c.name, fields]);
        } else {
          const inputs = Object.keys(c.inputSchema.properties);
          expect([c.name, fields.filter((f) => !inputs.includes(f))]).toEqual([
            c.name,
            []
          ]);
        }
      }
    }
    expect(outgoing.sort()).toEqual([
      "activity_schedule",
      "elective_seats",
      "electives_offered",
      "group_schedule"
    ]);
  });

  // API-1.6 (Greg 2026-11-15, AI = screen)
  it("personsAiBringsDataInAsTheScreens: the outside systems' bring_in_* doors are no tool or command; a person's AI is pointed to import_list and import_choices", () => {
    const { usage } = require("../cli");
    const offered = [
      ...tools().map((t) => t.name),
      ...CAPABILITIES.map((c) => c.name)
    ];
    for (const name of [
      "bring_in_divisions",
      "bring_in_groups",
      "bring_in_activities",
      "bring_in_campers",
      "bring_in_camper_groups",
      "bring_in_camper_elective_choices",
      "bring_in_staff"
    ]) {
      expect(offered).not.toContain(name);
      expect(byName(name)).toBeUndefined();
      expect(usage()).not.toContain(name);
      expect(() => parse([name])).toThrow(/Usage/);
    }
    for (const c of CAPABILITIES) {
      expect([c.name, OUTSIDE_SYSTEMS_ONLY.includes(c.api)]).toEqual([
        c.name,
        false
      ]);
      // No tool sends the person's AI to an outside system's door.
      const text = JSON.stringify(c);
      expect([c.name, /bring_in_(?!choices)/.test(text)]).toEqual([
        c.name,
        false
      ]);
    }
    expect(byName("import_list").description).toMatch(/Import a list/);
    expect(byName("import_choices")).toBeDefined();
  });

  it("API-1.125: apply_to_other_weeks names both weeks, either screen, and asks first", async () => {
    const capability = byName("apply_to_other_weeks");
    expect(capability.inputSchema.required).toEqual(["week", "to_week"]);
    expect(capability.inputSchema.properties.schedule).toBeDefined();
    expect(capability.asksFirst).toBe(true);
    // WEEK-6.19 (Greg 2026-12-10): no screen's is a numbered-days season's only.
    expect(capability.description).toContain(
      "It works in every season, on Generated Schedule and on Manual Build."
    );
    const seen = [];
    const asked = { week: "Week 1", to_week: "Week 2" };
    await call("apply_to_other_weeks", asked, {
      run: sfAnswering(200, JSON.stringify({ message: "Done" }), seen)
    });
    expect(seen[0].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/apply_to_other_weeks",
      "--method",
      "POST"
    ]);
    expect(JSON.parse(seen[0].stdin)).toEqual(asked);
  });

  // API-1.180, WEEK-6.20 (Greg 2026-12-05): with from, apply_to_other_weeks is Generated
  // Schedule's Copy from another week, sent to the same web address as Apply to other weeks.
  it("API-1.180: apply_to_other_weeks takes from, the week's schedule to copy, and sends it as asked", async () => {
    const capability = byName("apply_to_other_weeks");
    expect(capability.inputSchema.properties.from.type).toBe("string");
    expect(capability.inputSchema.required).toEqual(["week", "to_week"]);
    expect(capability.description).toMatch(/Copy from another week/);
    expect(capability.description).not.toMatch(/^In a numbered-days season/);
    const seen = [];
    const asked = {
      week: "Week 1",
      to_week: "Week 2",
      from: "Published schedule"
    };
    await call("apply_to_other_weeks", asked, {
      run: sfAnswering(200, JSON.stringify({ message: "Done" }), seen)
    });
    expect(seen[0].args[3]).toBe("/services/apexrest/v1/apply_to_other_weeks");
    expect(JSON.parse(seen[0].stdin)).toEqual(asked);
  });

  // Design guide §2, word picks (Greg, 2026-11-12): the AI connector uses the same words as the screens.
  it("gregsWordPicks: no tool's description, about or input says Bring in, null, a record, a seat run or a place (a quoted answer key aside)", () => {
    const said = JSON.stringify(
      CAPABILITIES.map((c) => [c.description, c.about, c.inputSchema])
    );
    for (const banned of [
      /\bbr(ing|ings|ought)[ -]in\b/i,
      /\(null\b/i,
      /(?<![\\"])\brecords?\b(?!\\?")/i,
      /seat run/i,
      /\bplaces?\b(?! it)/i,
      /through an agent/i,
      /remembered from before/i
    ]) {
      expect([banned, said.match(banned)]).toEqual([banned, null]);
    }
  });

  // API-1.6, API-1.5
  // API-1.19
  it("plainNames: every action is list_seasons, read_<thing>, import_choices, change_<thing>, build_week, try_another_option, bring_back_option, fill_open_cells, start_over_week, publish_week, unpublish_week, lock_cells, unlock_cells, move_cell, take_out_cell, copy_cells, start_manual_week, finalize_electives, accept_line, undo_last_change, <verb>_version, rename/delete/add_to_setup, fill_in_weeks, merge_locations, mark_looks_right, elective_looks_right, copy_season, update_to_match_setup, rainy_day, assign_elective_seats, move_elective_seat, lock_elective_seat, change_seats, clear_electives, put_special_day_on_day, take_special_day_off_day, place_special_event, set_it_up, import_list, import_worksheet, import_last_year, import_special_schedule, undo_import, apply_to_other_weeks, download_<file>, forget_learned_answer, forget_learned_pattern, undo_learned_answer, make_linked_choice, delete_linked_choice, delete_elective, create_camp, create_season, delete_season, archive_season, bring_back_season, clear_day or clear_week, said without jargon", () => {
    for (const c of CAPABILITIES) {
      expect(c.name).toMatch(
        /^((read|change)_[a-z]+(_[a-z]+)*|import_choices|list_seasons|undo_last_change|build_week|try_another_option|bring_back_option|fill_open_cells|start_over_week|(un)?publish_week|(un)?lock_cells|move_cell|take_out_cell|copy_cells|start_manual_week|finalize_electives|accept_line|(list|save|restore|rename|delete)_versions?|rename_in_setup|delete_from_setup|add_to_setup|fill_in_weeks|merge_locations|mark_looks_right|elective_looks_right|copy_season|update_to_match_setup|rainy_day|assign_elective_seats|move_elective_seat|lock_elective_seat|change_seats|clear_electives|put_special_day_on_day|take_special_day_off_day|place_special_event|set_it_up|import_list|import_worksheet|import_last_year|import_special_schedule|undo_import|apply_to_other_weeks|download_(schedule|special_schedule|elective_files|setup)|forget_learned_(answer|pattern)|undo_learned_answer|make_linked_choice|delete_linked_choice|delete_elective|create_camp|create_season|delete_season|archive_season|bring_back_season|clear_day|clear_week)$/
      );
      expect(JSON.stringify(c)).not.toMatch(
        /resource|payload|entity|idempoten|endpoint|sobject/i
      );
    }
  });

  // API-1.6
  it("namesInTheScreensWords: no tool, web address, input or value an AI sends says a word the screens don't use", () => {
    const OLD =
      /bring_?in|offering|proposed|setup_?record|setup_delete|confirm_setup_guess|agent|finding|period|_rules|rain_plans|noted_item|elective_version|leaveOut|allCamp|byGroup|byActivity/i;
    // Every name in an input schema, and every value it allows.
    const namesIn = (schema) =>
      schema && typeof schema === "object"
        ? [
            ...Object.keys(schema.properties || {}),
            ...(schema.enum || []),
            ...Object.values(schema.properties || {}).flatMap(namesIn),
            ...namesIn(schema.items)
          ]
        : [];
    for (const c of CAPABILITIES) {
      for (const name of [c.name, c.api, ...namesIn(c.inputSchema)]) {
        expect([c.name, name]).not.toEqual([
          c.name,
          expect.stringMatching(OLD)
        ]);
      }
      expect([c.name, c.description]).not.toEqual([
        c.name,
        expect.stringMatching(
          /"(leaveOut|allCamp|byGroup|byActivity|proposed)"/
        )
      ]);
    }
    // The import engine's own camelCase values are said and taken in plain words.
    const { aiWord, engineWord } = require("../imports");
    const engine = {
      LEAVE_OUT: "leaveOut",
      LAYOUTS: ["allCamp", "byGroup", "byActivity"]
    };
    expect(
      ["leaveOut", "allCamp", "byGroup", "byActivity", "b"].map((w) =>
        aiWord(engine, w)
      )
    ).toEqual(["leave_out", "all_camp", "by_group", "by_activity", "b"]);
    expect(
      ["leave_out", "all_camp", "by_group", "by_activity", "b"].map((w) =>
        engineWord(engine, w)
      )
    ).toEqual(["leaveOut", "allCamp", "byGroup", "byActivity", "b"]);
    // The final seats sent out read as such, never like the screen's seats now.
    expect(byName("read_elective_seats")).toBeUndefined();
    // The web addresses themselves, AI or not.
    const DIR = path.resolve(__dirname, "../../force-app/main/default/classes");
    for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith(".cls"))) {
      const address = /@RestResource\(\s*urlMapping\s*=\s*'([^']*)'/.exec(
        fs.readFileSync(path.join(DIR, f), "utf8")
      );
      if (address) {
        expect([f, address[1]]).not.toEqual([f, expect.stringMatching(OLD)]);
      }
    }
  });

  // API-1.7
  it("actsAsThePerson: each action is the person's own sf CLI call to the API's address", async () => {
    const seen = [];
    await call(
      "read_group_schedule",
      { season: "Summer 2026", week: "Week 2" },
      { org: "my-camp", run: sfAnswering(200, "{}", seen) }
    );
    expect(seen[0].args).toEqual([
      "api",
      "request",
      "rest",
      "/services/apexrest/v1/group_schedule?season=Summer+2026&week=Week+2",
      "--method",
      "GET",
      "--include",
      "--target-org",
      "my-camp"
    ]);
    const posted = [];
    await call(
      "unpublish_week",
      { season: "Summer 2026", week: "Week 2" },
      { run: sfAnswering(200, "{}", posted) }
    );
    expect(posted[0].args).toEqual([
      "api",
      "request",
      "rest",
      "/services/apexrest/v1/unpublish_week",
      "--method",
      "POST",
      "--include",
      "--body",
      "-"
    ]);
    expect(JSON.parse(posted[0].stdin)).toEqual({
      season: "Summer 2026",
      week: "Week 2"
    });
    expect(() => sfArgs({ path: "/x", method: "GET" }, "--json")).toThrow(
      "That isn't a Salesforce sign-in name."
    );
    expect(() => sfArgs({ path: "/x", method: "GET" }, "a b")).toThrow(
      "That isn't a Salesforce sign-in name."
    );
  });

  // API-1.8
  // API-1.126
  it("signInOnlyWhenSignedOut: a person is told to sign in only when sf says the sign-in is gone; otherwise that Salesforce didn't answer", async () => {
    // A read changed nothing, so it says so (a change can't tell: camp.test.js, API-1.126).
    const noAnswer =
      "Salesforce didn't answer just now. Nothing was changed. Try again in a moment.";
    for (const out of [
      "",
      "Error (ETIMEDOUT): socket hang up",
      "Error: Command failed: sf api request rest",
      "Error (RefreshTokenAuthError): Error authenticating with the refresh token due to: connect ETIMEDOUT",
      // A web page while Salesforce is down: not a sign-in.
      "Error (1): HTTP response contains html content.\nCheck that the org exists and can be reached.\n\nHTTP status code: 503.\nREST API Status Codes and Error Responses:"
    ]) {
      await expect(
        call(
          "read_final_elective_seats",
          {},
          { org: "camp", run: async () => out }
        )
      ).rejects.toThrow(noAnswer);
    }
    for (const out of [
      SIGNED_OUT,
      "Error (RefreshTokenAuthError): Error authenticating with the refresh token due to: expired access/refresh token",
      "ENOENT",
      // The sign-in's org is gone: Salesforce answers its address with a page and 420.
      "Error (1): HTTP response contains html content.\nCheck that the org exists and can be reached.\n\nHTTP status code: 420.\nREST API Status Codes and Error Responses:",
      "Error (ERROR_HTTP_420): <html><head><title>Org not found</title></head></html>"
    ]) {
      await expect(
        call(
          "read_final_elective_seats",
          {},
          { org: "camp", run: async () => out }
        )
      ).rejects.toThrow(/^Couldn't reach Salesforce as "camp". Sign in once/);
    }
    // A warning sf prints before the answer is passed over, not taken for no answer.
    expect(
      readResponse(
        " ›   Warning: @salesforce/cli update available.\nHTTP/1.1 200\nx-request-id: 1\n\nok"
      )
    ).toEqual({ status: 200, body: "ok" });
    const [first] = door.calls();
    expect([first.sent, first.told]).toEqual([
      [["GET", "/services/apexrest/v1/elective_seats"]],
      [noAnswer]
    ]);
  });

  it("neverShowsTheSignIn: no sign-in passes through Shoresh's code, and none is written down", async () => {
    // Only Shoresh's answer is kept from what sf prints; its headers are dropped.
    expect(
      readResponse(
        "HTTP/1.1 200\nauthorization: secret\nset-cookie: sid=secret\n\nok"
      )
    ).toEqual({ status: 200, body: "ok" });
    // As sf prints it: no blank line before the answer.
    expect(
      readResponse(
        'HTTP/1.1 403\nx-empty:\nx-request-id: 1\n{\n  "message": "No."\n}'
      )
    ).toEqual({ status: 403, body: '{\n  "message": "No."\n}' });
    await expect(
      call(
        "read_final_elective_seats",
        {},
        { org: "nobody", run: async () => SIGNED_OUT }
      )
    ).rejects.toThrow(
      'Couldn\'t reach Salesforce as "nobody". Sign in once with: sf org login web --alias nobody'
    );
    for (const f of fs.readdirSync(path.resolve(__dirname, ".."))) {
      if (f.endsWith(".js")) {
        const text = fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
        // exports.js writes only the file a screen would download, into Downloads (API-1.90).
        const written =
          f === "exports.js" ? "" : "|writeFile|appendFile|createWriteStream";
        expect([
          f,
          new RegExp(
            `accessToken|Bearer|org display|sfdxAuthUrl|console\\.${written}`
          ).test(text)
        ]).toEqual([f, false]);
      }
    }
  });

  // API-1.105
  it("saysNoPermissionSetInWords: Salesforce's refusal naming a class never reaches the person", async () => {
    const refused = await callTool(
      "list_seasons",
      {},
      sfAnswering(
        403,
        JSON.stringify([
          {
            errorCode: "FORBIDDEN",
            message:
              "You do not have access to the Apex class named: AgentSeasons"
          }
        ])
      )
    );
    const said = refused.result.content[0].text;
    expect(said).toContain("Shoresh Scheduler");
    expect(said).not.toContain("AgentSeasons");
    expect(said).not.toContain("Apex");
  });

  // API-1.9
  // API-1.105
  it("passesOnThePlainSentence: a refusal or a conflict comes through as Shoresh's own sentence", async () => {
    const sentence =
      'This connection can\'t read the group schedule. A Salesforce admin can give it the "Read group schedules" permission set.';
    const refused = await callTool(
      "read_group_schedule",
      { season: "Summer 2026", week: "Week 2" },
      sfAnswering(403, JSON.stringify({ message: sentence }))
    );
    expect(refused.result).toEqual({
      content: [{ type: "text", text: `${sentence} ${PERSON_DECIDES}` }],
      isError: true
    });
  });

  // API-1.10
  // API-1.11
  it("personsOwnChanges: change_schedule_cell reads the week as the screen opens it and sends its edit to /v1/schedule_cell; undo_last_change sends what this conversation holds to /v1/undo_last_change", async () => {
    const seen = [];
    const fields = {
      season: "Summer 2026",
      week: "Week 1",
      group: "Group A",
      day: "Monday",
      time: "Period 2",
      was: "Gym games",
      activity: "Soccer"
    };
    // The edit is worked out here from the week as read (screenUndo.test.js has the runs).
    await call("change_schedule_cell", fields, {
      run: sfAnswering(400, JSON.stringify({ message: "No such week." }), seen)
    });
    expect(seen[0].args[3]).toBe(
      "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1"
    );
    const undone = await call(
      "undo_last_change",
      { season: "Summer 2026", week: "Week 1" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({
            message: "Undone: Placed Soccer · Group A · Monday · Period 2."
          }),
          seen
        )
      }
    );
    expect(seen[1].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/undo_last_change",
      "--method",
      "POST"
    ]);
    // Nothing held by the connector yet: Salesforce keeps nothing for Undo (API-1.14).
    expect(JSON.parse(seen[1].stdin)).toEqual({
      season: "Summer 2026",
      week: "Week 1",
      held: {}
    });
    expect(undone).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Undone: Placed Soccer · Group A · Monday · Period 2."
    });
    expect(
      parse([
        "change_schedule_cell",
        ...Object.entries(fields).flatMap(([k, v]) => [`--${k}`, v]),
        "--org",
        "my-camp"
      ])
    ).toEqual({ name: "change_schedule_cell", input: fields, org: "my-camp" });
  });

  it("everyListSaysWhatItHolds", () => {
    const lists = (schema) =>
      Object.values(schema.properties || {}).flatMap((field) => [
        ...(field.type === "array" ? [field] : []),
        ...(field.items && field.items.properties ? lists(field.items) : [])
      ]);
    let checked = 0;
    for (const c of CAPABILITIES) {
      for (const list of lists(c.inputSchema)) {
        expect(list.items).toBeDefined();
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  // API-1.128
  it("anOptionBroughtBackTakesItsNumberOnTheCommandLine", () => {
    const { byName } = require("../capabilities");
    const { type } = byName("bring_back_option").inputSchema.properties.option;
    expect(["number", "string"]).toContain(type);
    expect(byName("bring_back_option").inputSchema.required).toEqual([
      "week",
      "option"
    ]);
  });

  // API-1.127, API-1.128, API-1.129, API-1.130
  it("theBuildMenuBuildsHereSavesThere: each action asks the screen's Build menu and saves through build_week", async () => {
    for (const [name, buildAction, input] of [
      ["try_another_option", "TryAnother", {}],
      ["bring_back_option", "BringBack", { option: 1 }],
      ["fill_open_cells", "FillOpen", {}],
      ["start_over_week", "StartOver", {}]
    ]) {
      const seen = [];
      const answers = [
        'HTTP/1.1 200\n\n{"inputs":{},"setup":{},"labels":{}}',
        'HTTP/1.1 200\n\n{"message":"Done with Week 1."}'
      ];
      const run = async (args, stdin) => {
        seen.push({ args, stdin });
        return answers.shift();
      };
      const asked = [];
      const checks = async () => ({
        menuForAgent: (read, how) => {
          asked.push(how);
          return {
            ok: true,
            said: "3 of 4 placed.",
            save: { action: buildAction, revision: "r1", option: 2, days: [] }
          };
        }
      });
      const done = await call(
        name,
        { season: "Summer 2026", week: "Week 1", ...input },
        { run, checks, camp: packaged }
      );
      expect(asked).toEqual([
        { action: buildAction, week: "Week 1", option: input.option }
      ]);
      expect(seen[1].args[3]).toBe(
        "/services/apexrest/HereComesThe/v1/build_week"
      );
      expect(JSON.parse(seen[1].stdin).action).toBe(buildAction);
      expect(done.ok).toBe(true);
      expect(done.text).toBe("Done with Week 1. 3 of 4 placed.");
    }

    // A refusal is the screen's, and nothing is sent; so is the option the week is already on.
    for (const [said, ok] of [
      [{ ok: false, error: "No open cells." }, false],
      [{ ok: true, unchanged: "Already on it." }, true]
    ]) {
      const seen = [];
      const run = async (args, stdin) => {
        seen.push({ args, stdin });
        return 'HTTP/1.1 200\n\n{"inputs":{},"setup":{},"labels":{}}';
      };
      const done = await call(
        "fill_open_cells",
        { week: "Week 1" },
        {
          run,
          checks: async () => ({ menuForAgent: () => said }),
          camp: packaged
        }
      );
      expect(seen).toHaveLength(1);
      expect(done.ok).toBe(ok);
      expect(done.text).toContain(said.error || said.unchanged);
    }
    door.shows("try_another_option", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/build_week?season=Summer+2026&week=Week+1"
        ],
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/build_week",
          {
            season: "Summer 2026",
            week: "Week 1",
            action: "TryAnother",
            revision: "r1",
            option: 2,
            days: []
          }
        ]
      ],
      told: ["Done with Week 1. 3 of 4 placed.", "Season used: Summer 2026."]
    });
    door.shows("bring_back_option", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/build_week?season=Summer+2026&week=Week+1"
        ],
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/build_week",
          {
            season: "Summer 2026",
            week: "Week 1",
            option: 2,
            action: "BringBack",
            revision: "r1",
            days: []
          }
        ]
      ],
      told: ["Done with Week 1. 3 of 4 placed.", "Season used: Summer 2026."]
    });
    door.shows("fill_open_cells", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/build_week?season=Summer+2026&week=Week+1"
        ],
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/build_week",
          {
            season: "Summer 2026",
            week: "Week 1",
            action: "FillOpen",
            revision: "r1",
            option: 2,
            days: []
          }
        ]
      ],
      told: ["Done with Week 1. 3 of 4 placed.", "Season used: Summer 2026."]
    });
    door.shows("start_over_week", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/build_week?season=Summer+2026&week=Week+1"
        ],
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/build_week",
          {
            season: "Summer 2026",
            week: "Week 1",
            action: "StartOver",
            revision: "r1",
            option: 2,
            days: []
          }
        ]
      ],
      told: ["Done with Week 1. 3 of 4 placed.", "Season used: Summer 2026."]
    });
  });

  // API-1.135, API-1.136
  it("offeringsReadAndSaveThroughTheList: reads with its module and says the row's mark", async () => {
    const read = {
      elective_set: "Chugim",
      set_id: "s1",
      setup: {},
      labels: []
    };
    const offerings = async () => ({
      offeringsForAgent: (got, how) =>
        how.activity === "Nope"
          ? { error: "Chugim doesn't offer." }
          : {
              offerings: [
                { activity: "Swim", look: 'Choose how many seats "Swim" has' }
              ]
            }
    });
    const runOf =
      (seen, status = 200) =>
      async (args, stdin) => {
        seen.push({ args, stdin });
        return stdin
          ? `HTTP/1.1 ${status}\n\n${JSON.stringify({ message: "Changed." })}`
          : `HTTP/1.1 200\n\n${JSON.stringify(read)}`;
      };
    const seenRead = [];
    const said = await call(
      "read_electives_list",
      {},
      { run: runOf(seenRead), offerings, camp: packaged }
    );
    expect(seenRead[0].args[3]).toContain("/HereComesThe/v1/electives_list");
    expect(JSON.parse(said.text).electives[0].activity).toBe("Swim");
    const none = await call(
      "read_electives_list",
      { activity: "Nope" },
      { run: runOf([]), offerings, camp: packaged }
    );
    expect(none.ok).toBe(false);

    const change = {
      activity: "Swim",
      fields: { seats: "(blank)" },
      seen: { seats: "2" }
    };
    const seen = [];
    const changed = await call("change_elective", change, {
      run: runOf(seen),
      offerings,
      camp: packaged
    });
    expect(JSON.parse(seen[0].stdin).fields).toEqual({ seats: "(blank)" });
    expect(changed.text).toBe('Changed. Choose how many seats "Swim" has.');
    // A read that fails after the save doesn't undo what was said.
    const answers = ['HTTP/1.1 200\n\n{"message":"Changed."}'];
    const after = await call("change_elective", change, {
      run: async () => answers.shift() ?? "",
      offerings,
      camp: packaged
    });
    expect(after.ok).toBe(true);
    expect(after.text).toBe(
      "Changed. What the list now marks on it couldn't be read this time: read_electives_list says it."
    );
    door.shows("read_electives_list", {
      sent: [["GET", "/services/apexrest/HereComesThe/v1/electives_list"]],
      told: [
        "This elective set's rows on the Electives list as they are now. Its marks are the list's: anything not listed, Shoresh didn't find.",
        '{\n  "electives": [\n    {\n      "activity": "Swim",\n      "look": "Choose how many seats \\"Swim\\" has"\n    }\n  ]\n}'
      ]
    });
    door.shows("change_elective", {
      sent: [
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/change_elective",
          {
            activity: "Swim",
            fields: { seats: "(blank)" },
            seen: { seats: "2" }
          }
        ],
        ["GET", "/services/apexrest/HereComesThe/v1/electives_list"]
      ],
      told: ['Changed. Choose how many seats "Swim" has.']
    });
  });

  // API-1.131, API-1.132, API-1.133
  it("linkedChoicesReadAndSaveThroughTheEditor: reads with its module, proposes its name and says its marks", async () => {
    const read = {
      elective_set: "Chugim",
      set_id: "s1",
      setup: {},
      labels: [],
      places: { cells: [] }
    };
    const runOf = (seen, message) => async (args, stdin) => {
      seen.push({ args, stdin });
      return args[3].includes("?") || args[3].endsWith("linked_choices")
        ? `HTTP/1.1 200\n\n${JSON.stringify(read)}`
        : `HTTP/1.1 ${message ? 200 : 400}\n\n${JSON.stringify({ message: message ?? "No." })}`;
    };
    const linked = async () => ({
      linkedChoicesForAgent: (got, how) => ({ got, how }),
      proposedForAgent: () => "Pottery · Mon 9:00",
      notesForAgent: () => ['Monday Period 1: Also in "X".']
    });

    const seenRead = [];
    const said = await call(
      "read_linked_choices",
      { season: "Summer 2026", activity: "Pottery" },
      { run: runOf(seenRead), linked, camp: packaged }
    );
    expect(seenRead[0].args[3]).toContain("/HereComesThe/v1/linked_choices");
    expect(JSON.parse(said.text).how).toEqual({ activity: "Pottery" });

    const seen = [];
    const made = await call(
      "make_linked_choice",
      { activity: "Pottery", times: [{ day: "Monday", time: "Period 1" }] },
      {
        run: runOf(seen, 'Made the linked choice "x".'),
        linked,
        camp: packaged
      }
    );
    const sent = JSON.parse(seen.find((s) => s.stdin).stdin);
    expect(sent.name).toBe("Pottery · Mon 9:00");
    expect(made.ok).toBe(true);
    expect(made.text).toContain('Also in "X"');

    // A read that fails after the save doesn't undo what was said: it was made.
    const answers = [
      `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
      'HTTP/1.1 200\n\n{"message":"Made it."}'
    ];
    const after = await call(
      "make_linked_choice",
      { activity: "Pottery", times: [{ day: "Monday", time: "Period 1" }] },
      {
        run: async () => answers.shift() ?? "",
        linked,
        camp: packaged
      }
    );
    expect(after.ok).toBe(true);
    expect(after.text).toBe(
      "Made it. What the editor marks on it couldn't be read this time: read_linked_choices says it."
    );

    // A name given is sent as it is; a refusal is said with nothing more read.
    const refused = [];
    const no = await call(
      "change_linked_choice",
      { name: "Pottery", new_name: "Pots" },
      { run: runOf(refused), linked, camp: packaged }
    );
    expect(no.ok).toBe(false);
    expect(refused.length).toBe(1);
    expect(JSON.parse(refused[0].stdin).new_name).toBe("Pots");
    door.shows("read_linked_choices", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/linked_choices?season=Summer+2026"
        ]
      ],
      told: [
        "This elective set's linked choices, as the editor beside the Electives list shows them now. Its marks are the editor's: anything not listed, Shoresh didn't find.",
        '{\n  "got": {\n    "elective_set": "Chugim",\n    "set_id": "s1",\n    "setup": {},\n    "labels": [],\n    "places": {\n      "cells": []\n    }\n  },\n  "how": {\n    "activity": "Pottery"\n  }\n}',
        "Season used: Summer 2026."
      ]
    });
    door.shows("make_linked_choice", {
      sent: [
        ["GET", "/services/apexrest/HereComesThe/v1/linked_choices"],
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/make_linked_choice",
          {
            activity: "Pottery",
            times: [{ day: "Monday", time: "Period 1" }],
            name: "Pottery · Mon 9:00"
          }
        ],
        ["GET", "/services/apexrest/HereComesThe/v1/linked_choices"]
      ],
      told: ['Made the linked choice "x". Monday Period 1: Also in "X".']
    });
  });

  // API-1.19
  it("buildsHereSavesThere: build_week reads what Generate reads, builds the week on this computer and saves it through the screen's save", async () => {
    const seen = [];
    const answers = [
      `HTTP/1.1 200\ncontent-type: application/json\n\n${JSON.stringify({
        inputs: { herecomesthe__Thing__c: 1 },
        setup: {},
        labels: []
      })}`,
      'HTTP/1.1 200\n\n{"message":"Built Week 1."}'
    ];
    const run = async (args, stdin) => {
      seen.push({ args, stdin });
      return answers.shift();
    };
    const asked = [];
    const engine = async (namespace) => ({
      buildForAgent: (read) => {
        asked.push({ namespace, read });
        return { ok: true, save: { revision: "r1", option: 1, days: [] } };
      }
    });
    const built = await call(
      "build_week",
      { season: "Summer 2026", week: "Week 1" },
      { run, build: engine, camp: packaged }
    );
    expect(seen[0].args.slice(3, 6)).toEqual([
      "/services/apexrest/HereComesThe/v1/build_week?season=Summer+2026&week=Week+1",
      "--method",
      "GET"
    ]);
    expect(asked).toEqual([
      {
        namespace: "HereComesThe",
        read: { inputs: { herecomesthe__Thing__c: 1 }, setup: {}, labels: [] }
      }
    ]);
    expect(seen[1].args.slice(3, 6)).toEqual([
      "/services/apexrest/HereComesThe/v1/build_week",
      "--method",
      "POST"
    ]);
    expect(JSON.parse(seen[1].stdin)).toEqual({
      season: "Summer 2026",
      week: "Week 1",
      revision: "r1",
      option: 1,
      days: []
    });
    expect(built).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Built Week 1. The week's checks couldn't be read this time: read_week_checks reads them."
    });

    // With the counter's own modules: after the save, the week's checks are read as the counter
    // reads them and said with the build, so an AI can pass on what the screen shows beside the
    // grid (UX pass 2026-11-10: it said only "Built Week 1.").
    const counted = [
      ...[
        `HTTP/1.1 200\ncontent-type: application/json\n\n${JSON.stringify({ inputs: {}, setup: {}, labels: [] })}`,
        'HTTP/1.1 200\n\n{"message":"Built Week 1."}',
        `HTTP/1.1 200\n\n${JSON.stringify({ inputs: {}, setup: {}, labels: [], accepted: "[]" })}`
      ]
    ];
    const countedSeen = [];
    const withCounter = await call(
      "build_week",
      { season: "Summer 2026", week: "Week 1" },
      {
        run: async (args, stdin) => {
          countedSeen.push({ args, stdin });
          return counted.shift();
        },
        build: engine,
        camp: packaged,
        checks: async () => ({
          buildTerms: () => ({}),
          loadedOf: (inputs) => ({ input: inputs }),
          counterWeek: () => ({
            draft: { schedule: { days: [] } },
            checked: "checked"
          }),
          weekMeasure: () => "measure",
          readKept: (text) => JSON.parse(text),
          counterWords: () => ({
            placed: "174 of 174 placed",
            // Explained in read_week_checks, but nothing to look at (LOCK-4.6).
            open: [
              {
                line: "Bunk 1 · Monday · Lunch: Cleared by hand",
                can_accept: true,
                cleared_by_hand: true
              }
            ],
            over: { count: 1, lines: [{ line: "Art: 1 group over" }] },
            to_look_at: [
              { line: "Bunk 6 · Wednesday · Period 5: Over its weekly limit." }
            ],
            notes: [
              {
                line: "Nothing in setup needed a change, so everything was kept as it was."
              }
            ]
          }),
          nameDaysFor: () => {}
        })
      }
    );
    expect(countedSeen[2].args.slice(3, 6)).toEqual([
      "/services/apexrest/HereComesThe/v1/week_checks?season=Summer+2026&week=Week+1",
      "--method",
      "GET"
    ]);
    expect(withCounter.text).toBe(
      "Built Week 1. 174 of 174 placed. To look at: Art: 1 group over; Bunk 6 · Wednesday · Period 5: Over its weekly limit. Notes: Nothing in setup needed a change, so everything was kept as it was."
    );

    // A counter that can't be worked out adds nothing: the week is saved and said as built.
    const broken = [
      `HTTP/1.1 200\ncontent-type: application/json\n\n${JSON.stringify({ inputs: {}, setup: {}, labels: [] })}`,
      'HTTP/1.1 200\n\n{"message":"Built Week 1."}',
      "HTTP/1.1 200\n\nnot json"
    ];
    const stillBuilt = await call(
      "build_week",
      { season: "Summer 2026", week: "Week 1" },
      {
        run: async () => broken.shift(),
        build: engine,
        camp: packaged,
        checks: async () => ({ nameDaysFor: () => {} })
      }
    );
    expect(stillBuilt).toMatchObject({
      ok: true,
      text: "Built Week 1. The week's checks couldn't be read this time: read_week_checks reads them."
    });

    // A refusal while reading, or the engine's own, comes back as one sentence; nothing is saved.
    const refused = await call(
      "build_week",
      { season: "Summer 2026", week: "Week 9" },
      {
        run: sfAnswering(
          400,
          '{"message":"There is no week called \\"Week 9\\" that you can see."}'
        ),
        build: engine
      }
    );
    expect(refused.text).toBe(
      `There is no week called "Week 9" that you can see. ${DECIDES}`
    );
    const cannot = [];
    expect(
      await call(
        "build_week",
        { season: "Summer 2026", week: "Week 1" },
        {
          run: sfAnswering(200, '{"inputs":{}}', cannot),
          build: async () => ({
            buildForAgent: () => ({
              ok: false,
              error: "That option can't be built."
            })
          })
        }
      )
    ).toEqual({
      ok: false,
      status: 400,
      text: `That option can't be built. ${DECIDES}`
    });
    expect(cannot).toHaveLength(1);
    door.shows("build_week", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/build_week?season=Summer+2026&week=Week+1"
        ],
        [
          "POST",
          "/services/apexrest/HereComesThe/v1/build_week",
          {
            season: "Summer 2026",
            week: "Week 1",
            revision: "r1",
            option: 1,
            days: []
          }
        ],
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/week_checks?season=Summer+2026&week=Week+1"
        ]
      ],
      told: [
        "Built Week 1. 174 of 174 placed. To look at: Art: 1 group over; Bunk 6 · Wednesday · Period 5: Over its weekly limit. Notes: Nothing in setup needed a change, so everything was kept as it was.",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.20
  // API-1.30, API-1.31
  it("checksHereAcceptThere: read_week_checks reads what the counter reads and answers the counter's words; accept_line keeps only a line it lists, through /v1/accept_line", async () => {
    const read = {
      inputs: { herecomesthe__Thing__c: 1 },
      setup: {},
      labels: [],
      setup_changes: { dots: [{ key: "d|g|b", words: "Setup changed" }] },
      accepted: "[]"
    };
    const swim = {
      said: "Swim: 2 of 4",
      key: "under|a1|2|4",
      same: "under|a1",
      size: 2
    };
    const overlap = {
      text: "Bunk 1 · Monday · Period 2: clash",
      key: "x",
      acceptable: false
    };
    const handed = [];
    const checks = async (namespace) => ({
      buildTerms: () => "terms",
      loadedOf: (inputs) => ({ input: inputs }),
      counterWeek: () => ({
        draft: { schedule: { days: ["day"] } },
        checked: "checked"
      }),
      weekMeasure: (given) => {
        handed.push({ namespace, given });
        return "measure";
      },
      readKept: (text) => JSON.parse(text),
      checkLines: () => ({
        open: [],
        under: [swim],
        over: [],
        look: [overlap],
        notes: []
      }),
      counterWords: () => ({ placed: "3 of 4 placed" }),
      acceptable: (l) => l.acceptable !== false,
      wordsOf: (l) => l.said || l.text,
      saidOf: () => "Swim, 2 of 4",
      keptLine: (l) => JSON.stringify({ k: l.key, s: l.same, n: l.size }),
      nameDaysFor: () => {}
    });
    const seen = [];
    const answers = (more) => {
      const queue = [`HTTP/1.1 200\n\n${JSON.stringify(read)}`, ...more];
      return async (args, stdin) => {
        seen.push({ args, stdin });
        return queue.shift();
      };
    };
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const got = await call("read_week_checks", asked, {
      run: answers([]),
      checks,
      camp: packaged
    });
    expect(seen[0].args.slice(3, 6)).toEqual([
      "/services/apexrest/HereComesThe/v1/week_checks?season=Summer+2026&week=Week+1&program=Main",
      "--method",
      "GET"
    ]);
    expect(got).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      about: byName("read_week_checks").about,
      text: JSON.stringify({ placed: "3 of 4 placed" }, null, 2)
    });
    // LOCK-4.7: a Generated Schedule week read gives its revision as seen, for lock_cells.
    read.inputs.revision = "2,1";
    seen.length = 0;
    // Its locked cells too (none in this week; severalCellsAsTheGridDoes names some).
    const noLocks = async () => ({
      buildTerms: () => "terms",
      loadedOf: (inputs) => ({ input: inputs }),
      counterWeek: () => ({ draft: { schedule: { days: [] } } }),
      lockedKeys: () => new Set(),
      editContextOf: ({ draft }) => ({ week: draft.schedule.days }),
      nameDaysFor: () => {}
    });
    const withSeen = await call("read_week_checks", asked, {
      run: answers([]),
      checks,
      edits: noLocks
    });
    expect(JSON.parse(withSeen.text)).toEqual({
      placed: "3 of 4 placed",
      locked: [],
      seen: "2,1"
    });
    expect(byName("lock_cells").inputSchema.required).toContain("seen");
    expect(byName("unlock_cells").inputSchema.required).toContain("seen");
    delete read.inputs.revision;
    expect(handed[0].namespace).toBe("HereComesThe");
    expect([...handed[0].given.setupDots]).toEqual([
      ["d|g|b", "Setup changed"]
    ]);

    // A line it doesn't list, or one with nothing to accept, is refused naming those it can.
    seen.length = 0;
    for (const finding of ["Art: 1 of 3", overlap.text]) {
      const refused = await call(
        "accept_line",
        { ...asked, line: finding },
        { run: answers([]), checks }
      );
      expect(refused.ok).toBe(false);
      expect(refused.text).toMatch(
        /The lines that can be accepted: Swim: 2 of 4\. Nothing else was changed\./
      );
    }
    expect(seen.every((s) => s.args.includes("GET"))).toBe(true);

    seen.length = 0;
    const accepted = await call(
      "accept_line",
      { ...asked, line: " swim:  2 of 4" },
      { run: answers(['HTTP/1.1 200\n\n{"message":"Accepted."}']), checks }
    );
    expect(accepted).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Accepted: Swim, 2 of 4."
    });
    expect(seen[1].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/accept_line",
      "--method",
      "POST"
    ]);
    // API-1.25: two lines said word for word alike are one line to the AI: the first is accepted,
    // not asked about (review of #645, A7).
    const twice = async (namespace) => ({
      ...(await checks(namespace)),
      checkLines: () => ({
        open: [],
        under: [swim, { ...swim }],
        over: [],
        look: [],
        notes: []
      })
    });
    const alike = await call(
      "accept_line",
      { ...asked, line: "Swim: 2 of 4" },
      {
        run: answers(['HTTP/1.1 200\n\n{"message":"Accepted."}']),
        checks: twice
      }
    );
    expect(alike).toMatchObject({ ok: true, text: "Accepted: Swim, 2 of 4." });
    expect(JSON.parse(seen[1].stdin)).toEqual({
      ...asked,
      line: { k: "under|a1|2|4", s: "under|a1", n: 2 }
    });
    door.shows("read_week_checks", {
      sent: [
        [
          "GET",
          "/services/apexrest/HereComesThe/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ]
      ],
      told: [
        "The counter for this week on its screen (Generated Schedule or Manual Build), exactly as the screen shows it now. These are all of Shoresh's checks of the week: anything not listed, Shoresh didn't find.",
        '{\n  "placed": "3 of 4 placed"\n}',
        "Season used: Summer 2026."
      ]
    });
    door.shows("accept_line", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ],
        [
          "POST",
          "/services/apexrest/v1/accept_line",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            line: { k: "under|a1|2|4", s: "under|a1", n: 2 }
          }
        ]
      ],
      told: ["Accepted: Swim, 2 of 4.", "Season used: Summer 2026."]
    });
  });

  // API-1.18: the inputs a read declares are the one list it sends from.
  it("readsSendWhatTheyDeclare: a read sends every input it declares, but what is used on this computer", () => {
    const local = CAPABILITIES.filter((c) => c.localFields).map((c) => [
      c.name,
      c.localFields
    ]);
    expect(local).toEqual([
      ["read_electives_list", ["activity"]],
      ["read_linked_choices", ["activity"]],
      ["read_week_draft", ["day", "group"]],
      ["download_schedule", ["as", "what", "which"]],
      ["download_elective_files", ["file"]],
      ["download_setup", ["list"]]
    ]);
    const special = byName("read_special_schedule");
    const input = Object.fromEntries(
      Object.keys(special.inputSchema.properties).map((f) => [f, "x"])
    );
    const { path } = requestFor(special, input, "");
    for (const field of Object.keys(input)) {
      expect(path).toContain(`${field}=x`);
    }
  });

  // API-1.32
  it("versionsOfAProgram: list_versions asks for the program it was told, so a camp with several programs can list a week's versions", async () => {
    const seen = [];
    await call(
      "list_versions",
      { season: "Summer 2026", week: "Week 1", program: "Teens" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({
            week: "Week 1",
            program: "Teens",
            built: true,
            versions: []
          }),
          seen
        ),
        versions: versionWords
      }
    );
    expect(seen[0].args[3]).toBe(
      "/services/apexrest/v1/versions?season=Summer+2026&week=Week+1&program=Teens"
    );
  });

  // API-1.32
  // CORE-6.11
  it("versionsInThePanelsWords: list_versions reads the panel's own list and says each version in the panel's words", async () => {
    const seen = [];
    const rows = [
      {
        id: "a1",
        name: "Before Placed Soccer",
        origin: "Generated",
        reason: "AutoSaved",
        savedAt: "2026-10-31T19:40:00.000Z",
        publishedAt: null,
        namedByPublish: false
      },
      {
        id: "a2",
        name: "Published Oct 18, 2:40 PM",
        origin: "Generated",
        reason: null,
        savedAt: "2026-10-18T18:40:00.000Z",
        publishedAt: "2026-10-18T18:40:00.000Z",
        namedByPublish: true
      }
    ];
    const asked = { season: "Summer 2026", week: "Week 1" };
    const got = await call("list_versions", asked, {
      run: sfAnswering(
        200,
        JSON.stringify({
          week: "Week 1",
          program: "Main",
          built: true,
          versions: rows
        }),
        seen
      ),
      versions: versionWords
    });
    expect(seen[0].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/versions?season=Summer+2026&week=Week+1",
      "--method",
      "GET"
    ]);
    const when = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(new Date(rows[0].savedAt));
    expect(got.about).toBe(byName("list_versions").about);
    expect(JSON.parse(got.text)).toEqual({
      week: "Week 1",
      program: "Main",
      versions: [
        {
          name: "Before Placed Soccer",
          says: `Generated Schedule · Auto-saved · ${when}`,
          saved: "2026-10-31T19:40:00.000Z",
          can_delete: true
        },
        {
          name: "Published Oct 18, 2:40 PM",
          says: "Generated Schedule",
          saved: "2026-10-18T18:40:00.000Z",
          can_delete: false
        }
      ]
    });
    // CORE-6.11: on the camp's clock when the camp has one, whatever this computer's is.
    const camps = await call("list_versions", asked, {
      run: sfAnswering(
        200,
        JSON.stringify({
          week: "Week 1",
          program: "Main",
          built: true,
          time_zone: "America/Los_Angeles",
          versions: rows
        })
      ),
      versions: versionWords
    });
    expect(JSON.parse(camps.text).versions[0].says).toBe(
      "Generated Schedule · Auto-saved · Oct 31, 12:40 PM"
    );
    const none = await call("list_versions", asked, {
      run: sfAnswering(
        200,
        JSON.stringify({
          week: "Week 1",
          program: "Main",
          built: false,
          versions: []
        })
      ),
      versions: versionWords
    });
    expect(JSON.parse(none.text).versions).toBe("None yet");
    door.shows("list_versions", {
      sent: [
        ["GET", "/services/apexrest/v1/versions?season=Summer+2026&week=Week+1"]
      ],
      told: [
        "The Versions panel's list for this week, exactly as it is now. These are the only versions there are.",
        '{\n  "week": "Week 1",\n  "program": "Main",\n  "versions": "None yet"\n}',
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.33, API-1.34
  it("versionActionsAreThePanels: save, restore, rename and delete send the person's fields to their own addresses and pass on Shoresh's sentence", async () => {
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const cases = [
      ["save_version", { name: "Before the trip" }, "Saved Before the trip."],
      [
        "restore_version",
        { version: "Before Restore", saved: "2026-10-31T19:40:00.000Z" },
        "Restored Before Restore."
      ],
      [
        "rename_version",
        { version: "Before the trip", name: "Trip week" },
        "Renamed Before the trip to Trip week."
      ],
      ["delete_version", { version: "Trip week" }, "Deleted Trip week."]
    ];
    for (const [name, more, message] of cases) {
      const seen = [];
      const done = await call(
        name,
        { ...asked, ...more },
        { run: sfAnswering(200, JSON.stringify({ message }), seen) }
      );
      expect(seen[0].args.slice(3, 6)).toEqual([
        `/services/apexrest/v1/${name}`,
        "--method",
        "POST"
      ]);
      expect(JSON.parse(seen[0].stdin)).toEqual({ ...asked, ...more });
      expect(done).toEqual({
        ok: true,
        status: 200,
        season: "Summer 2026",
        text: message
      });
    }
    const refused = await call(
      "delete_version",
      { ...asked, version: "Published Oct 18, 2:40 PM" },
      {
        run: sfAnswering(
          400,
          JSON.stringify({
            message:
              "Published Oct 18, 2:40 PM wasn't deleted. \"Published Oct 18, 2:40 PM\" was the published schedule, which is kept as history, so it can't be deleted."
          })
        )
      }
    );
    expect(refused.ok).toBe(false);
    expect(refused.text).toMatch(
      /^Published Oct 18, 2:40 PM wasn't deleted\. /
    );
    door.shows("save_version", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/save_version",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            name: "Before the trip"
          }
        ]
      ],
      told: ["Saved Before the trip.", "Season used: Summer 2026."]
    });
    door.shows("restore_version", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/restore_version",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            version: "Before Restore",
            saved: "2026-10-31T19:40:00.000Z"
          }
        ]
      ],
      told: ["Restored Before Restore.", "Season used: Summer 2026."]
    });
    door.shows("rename_version", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/rename_version",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            version: "Before the trip",
            name: "Trip week"
          }
        ]
      ],
      told: [
        "Renamed Before the trip to Trip week.",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.36, API-1.37, LOCK-4.7
  it("unpublishAndLocksAreTheScreens: unpublish_week, lock_cells and unlock_cells send the person's fields to their own addresses and pass on Shoresh's sentence", async () => {
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const cases = [
      ["unpublish_week", {}, "Unpublished Week 1."],
      [
        "lock_cells",
        { day: "Monday", group: "Bunk 3", time: "Period 2", seen: "1,1" },
        "Locked Bunk 3 · Monday · Period 2."
      ],
      [
        "unlock_cells",
        { day: "Monday", group: "all", seen: "1,1" },
        "Unlocked Monday."
      ]
    ];
    for (const [name, more, message] of cases) {
      const seen = [];
      const done = await call(
        name,
        { ...asked, ...more },
        { run: sfAnswering(200, JSON.stringify({ message }), seen) }
      );
      expect(seen[0].args.slice(3, 6)).toEqual([
        `/services/apexrest/v1/${name}`,
        "--method",
        "POST"
      ]);
      expect(JSON.parse(seen[0].stdin)).toEqual({ ...asked, ...more });
      expect(done).toEqual({
        ok: true,
        status: 200,
        season: "Summer 2026",
        text: message
      });
    }
    const conflict = await call("unpublish_week", asked, {
      run: sfAnswering(
        409,
        JSON.stringify({
          message:
            "Someone else published or unpublished this week at the same moment, so nothing was unpublished."
        })
      )
    });
    expect(conflict.ok).toBe(false);
    expect(conflict.text).toBe(
      `Someone else published or unpublished this week at the same moment, so nothing was unpublished. ${DECIDES}`
    );
    door.shows("unlock_cells", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/unlock_cells",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            day: "Monday",
            group: "all",
            seen: "1,1"
          }
        ]
      ],
      told: ["Unlocked Monday.", "Season used: Summer 2026."]
    });
  });

  // API-1.108: every answer says which season Shoresh used, named or not, and the MCP answer
  // says it to the person.
  it("theSeasonUsedIsSaid: an answer naming its season carries it, and the tool result says it", async () => {
    const done = await call(
      "unpublish_week",
      { week: "Week 1" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({
            message: "Unpublished Week 1.",
            season: "Summer 2027"
          })
        )
      }
    );
    expect(done).toEqual({
      ok: true,
      status: 200,
      text: "Unpublished Week 1.",
      season: "Summer 2027"
    });
    const { toolResult } = require("../mcp");
    expect(toolResult(done).content.map((c) => c.text)).toEqual([
      "Unpublished Week 1.",
      "Season used: Summer 2027."
    ]);
    door.shows("unpublish_week", {
      sent: [
        ["POST", "/services/apexrest/v1/unpublish_week", { week: "Week 1" }]
      ],
      told: ["Unpublished Week 1.", "Season used: Summer 2027."]
    });
  });

  // WEEK-1.7
  it("numberedDaysForAnAi: in a numbered season an AI may name the number, the date or the weekday, and its answers say the number", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const edits = async () => familyModules("edits");
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    const { FIELD } = require(`${LWC}/schema/schema.js`);
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [swim, art] = inputs.activities.map((a) => a.Id);
    inputs.days = inputs.days.map((day) => ({
      ...day,
      items: [
        ...day.items,
        { id: swim, name: "Swim", kind: "A", gone: false },
        { id: art, name: "Art", kind: "A", gone: false }
      ],
      rows: ["1,2,3,", "1,3,2,"],
      locks: ["", ""]
    }));
    const moveOn = async (numbered, day) => {
      const seen = [];
      const queue = [
        `HTTP/1.1 200\n\n${JSON.stringify({
          inputs,
          labels: [],
          setup: { season: { [FIELD.Season.NumberedDays]: numbered } }
        })}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: "Done." })}`
      ];
      const done = await call(
        "move_cell",
        {
          season: "Summer 2026",
          week: "Week 1",
          program: "Main",
          day,
          group: "Bunk 1",
          time: "Period 1",
          was: "Swim",
          to_day: day,
          to_group: "Bunk 1",
          to_time: "Period 3"
        },
        {
          run: async (args, stdin) => {
            seen.push(stdin);
            return queue.shift();
          },
          edits
        }
      );
      return { done, sent: seen[1] };
    };
    for (const day of ["Day 1", "day 1", "2026-06-29", "Monday"]) {
      const { done, sent } = await moveOn(true, day);
      expect(done.ok).toBe(true);
      expect(sent).toContain("Day 1");
      expect(sent).not.toContain("Monday");
    }
    // A named-days season has no Day 1, and says Monday as before.
    const named = await moveOn(false, "Monday");
    expect(named.done.ok).toBe(true);
    expect(named.sent).toContain("Monday");
    expect((await moveOn(false, "Day 1")).done.ok).toBe(false);
  });

  // LOCK-4.1
  it("cellContextAsTheScreensEditor: a lock on any block of an activity locks all of it for an AI too", () => {
    const LWC = "../../force-app/main/default/lwc";
    const m = familyModules("edits");
    const { contextOf, lockedCells } = require("../cells");
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    // Bunk 2 on Monday: Swim for Periods 2 and 3, with only Period 3 locked.
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [swim] = inputs.activities.map((a) => a.Id);
    inputs.days = inputs.days.map((day) => {
      const at = day.items.length + 1;
      return {
        ...day,
        items: [
          ...day.items,
          { id: swim, name: "Swim", kind: "A", gone: false }
        ],
        rows: [",,,", `,${at},^,`],
        locks: day.dateValue === "2026-06-29" ? ["", ",,1,"] : ["", ""]
      };
    });
    const generated = contextOf(m, { inputs, setup: {}, labels: [] });
    const manual = contextOf(m, {
      draft: { schedule: { days: generated.week }, activities: [], away: [] },
      setup: {},
      labels: []
    });

    // Both blocks of the half-locked Swim are locked, as the grid shows them; Open is not.
    const monday = generated.week.findIndex(
      (day) => day.dateValue === "2026-06-29"
    );
    const cell = (block) => ({ day: monday, group: 1, block });
    expect([1, 2, 3].map((b) => generated.isLocked(cell(b)))).toEqual([
      true,
      true,
      false
    ]);
    expect(lockedCells(m, { inputs, setup: {}, labels: [] })).toHaveLength(2);
    // Manual Build has no locks.
    expect(manual.isLocked(cell(1))).toBe(false);
  });

  // API-1.38, API-1.39, API-1.40, API-1.138
  it("severalCellsAsTheGridDoes: move_cell, take_out_cell and copy_cells work the edit out with the week editor's own module and send its runs and words to their own addresses", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const edits = async () => familyModules("edits");
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    // Two days; Bunk 1: Flagpole, Swim, Art, Open; Bunk 2: Flagpole, Art, Swim, Open (locked
    // in Period 2 on Monday).
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [swim, art] = inputs.activities.map((a) => a.Id);
    inputs.days = inputs.days.map((day) => ({
      ...day,
      items: [
        ...day.items,
        { id: swim, name: "Swim", kind: "A", gone: false },
        { id: art, name: "Art", kind: "A", gone: false }
      ],
      rows: ["1,2,3,", "1,3,2,"],
      locks: day.dateValue === "2026-06-29" ? ["", ",,1,"] : ["", ""]
    }));
    const read = { inputs, setup: {}, labels: [] };
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const send = async (name, more, status = 200, message = "Done.") => {
      const seen = [];
      const queue = [
        `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
        `HTTP/1.1 ${status}\n\n${JSON.stringify({ message })}`
      ];
      const done = await call(
        name,
        { ...asked, ...more },
        {
          run: async (args, stdin) => {
            seen.push({ args, stdin });
            return queue.shift();
          },
          edits
        }
      );
      return { done, seen, sent: seen[1] && JSON.parse(seen[1].stdin) };
    };
    const monday = { day: "Monday", group: "Bunk 1" };

    // Onto Open: moved, keeping its length, with the screen's label.
    const moved = await send("move_cell", {
      ...monday,
      time: "Period 1",
      was: "Swim",
      to_day: "Monday",
      to_group: "Bunk 1",
      to_time: "Period 3"
    });
    expect(moved.seen[0].args[3]).toBe(
      "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
    );
    expect(moved.seen[1].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/move_cell",
      "--method",
      "POST"
    ]);
    expect(moved.sent.change).toBe("Moved Swim to Bunk 1 · Monday · Period 3");
    // Only the cells that change: Period 2 between them is left alone.
    expect(moved.sent.runs).toEqual([
      {
        day: "2026-06-29",
        groupId: inputs.groups[0].Id,
        firstBlockId: inputs.timeBlocks[1].Id,
        blockIds: [inputs.timeBlocks[1].Id],
        before: [`A:${swim}`],
        after: [""],
        locksBefore: [""]
      },
      expect.objectContaining({
        firstBlockId: inputs.timeBlocks[3].Id,
        before: [""],
        after: [`A:${swim}`]
      })
    ]);
    expect(moved.done).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Done."
    });
    expect(moved.sent.revision).toBeUndefined();

    // LOCK-4.8: the week as the agent read it goes with the edit, for the save to hold and compare.
    const withSeen = await send("move_cell", {
      ...monday,
      time: "Period 1",
      was: "Swim",
      to_day: "Monday",
      to_group: "Bunk 1",
      to_time: "Period 3",
      seen: "3,1"
    });
    expect(withSeen.sent.revision).toBe("3,1");

    // LOCK-4.8: read_week_checks names the locked cells as the screen names a cell.
    inputs.revision = "3,1";
    const checked = await call("read_week_checks", asked, {
      run: async () => `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
      checks: async () => ({
        buildTerms: () => "terms",
        loadedOf: (given) => ({ input: given }),
        counterWeek: () => ({ draft: { schedule: { days: [] } } }),
        weekMeasure: () => "measure",
        readKept: () => [],
        counterWords: () => ({ placed: "6 of 8 placed" }),
        nameDaysFor: () => {}
      }),
      edits
    });
    expect(JSON.parse(checked.text)).toEqual({
      placed: "6 of 8 placed",
      locked: [`Bunk 2 · Monday · ${inputs.timeBlocks[2].Name}`],
      seen: "3,1"
    });
    delete inputs.revision;

    // Onto a filled cell: swapped.
    const swapped = await send("move_cell", {
      ...monday,
      time: "Period 1",
      was: "swim",
      to_day: "2026-06-29",
      to_group: "Bunk 2",
      to_time: "Period 1"
    });
    expect(swapped.sent.change).toBe("Swapped Swim and Art");

    // API-1.138: longer over Open, shorter, and what the bottom handle refuses, through the tool.
    const longer = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Art",
      ends_at: "Period 3"
    });
    expect(longer.seen[1].args[3]).toBe("/services/apexrest/v1/move_cell");
    expect(longer.sent.change).toBe(
      "Art runs 2 time blocks · Bunk 1 · Monday · Period 2"
    );
    expect(longer.sent.runs).toEqual([
      expect.objectContaining({
        firstBlockId: inputs.timeBlocks[2].Id,
        blockIds: [inputs.timeBlocks[2].Id, inputs.timeBlocks[3].Id],
        before: [`A:${art}`, ""],
        after: [`A:${art}`, `^A:${art}`]
      })
    ]);
    const noRoom = await send("change_cell_length", {
      ...monday,
      time: "Period 1",
      was: "Swim",
      ends_at: "Period 2"
    });
    expect(noRoom.done.ok).toBe(false);
    expect(noRoom.done.text).toContain("Swim doesn't fit there.");
    expect(noRoom.seen).toHaveLength(1);
    const beforeIt = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Art",
      ends_at: "Period 1"
    });
    expect(beforeIt.done.text).toContain("Art can't end before it starts.");
    expect(beforeIt.seen).toHaveLength(1);
    const lockedLonger = await send("change_cell_length", {
      day: "Monday",
      group: "Bunk 2",
      time: "Period 2",
      was: "Swim",
      ends_at: "Period 3"
    });
    expect(lockedLonger.done.text).toContain(
      "Locked: Bunk 2 · Monday · Period 2"
    );
    expect(lockedLonger.seen).toHaveLength(1);
    const sameEnd = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Art",
      ends_at: "Period 2"
    });
    expect(sameEnd.done.ok).toBe(true);
    expect(sameEnd.done.text).toBe(
      "Art already ends at Period 2. Nothing was changed."
    );
    expect(sameEnd.seen).toHaveLength(1);
    // An Open cell has no handle, whichever end is asked for.
    for (const ends_at of ["Period 3", "Period 1"]) {
      const openCell = await send("change_cell_length", {
        ...monday,
        time: "Period 3",
        was: "Open",
        ends_at
      });
      expect(openCell.done.ok).toBe(false);
      expect(openCell.done.text).toContain("no length to change");
    }
    // Someone else's change: the cell, and the week as read.
    const stale = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Swim",
      ends_at: "Period 3"
    });
    expect(stale.done.status).toBe(409);
    expect(stale.seen).toHaveLength(1);
    const withWeek = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Art",
      ends_at: "Period 3",
      seen: "3,1"
    });
    expect(withWeek.sent.revision).toBe("3,1");
    // A longer one, from a cell in its middle; a fixed activity, as a hand edit; an event's none.
    const asRead = inputs.days[0];
    inputs.days[0] = {
      ...asRead,
      rows: ["1,2,^,", "1,3,2,"],
      locks: ["", ""]
    };
    const shorter = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Swim",
      ends_at: "Period 1"
    });
    expect(shorter.sent.change).toBe(
      "Swim runs 1 time block · Bunk 1 · Monday · Period 1"
    );
    const longerStill = await send("change_cell_length", {
      ...monday,
      time: "Period 2",
      was: "Swim",
      ends_at: "Period 3"
    });
    expect(longerStill.sent.change).toBe(
      "Swim runs 3 time blocks · Bunk 1 · Monday · Period 1"
    );
    inputs.days[0] = { ...asRead, rows: ["1,,3,", "1,3,2,"], locks: ["", ""] };
    const fixedName = asRead.items[0].name;
    const firstBlock = asRead.blocks[0].name;
    const fixed = await send("change_cell_length", {
      ...monday,
      time: firstBlock,
      was: fixedName,
      ends_at: "Period 1"
    });
    expect(fixed.sent.change).toBe(
      `${fixedName} runs 2 time blocks · Bunk 1 · Monday · ${firstBlock}`
    );
    const event = "a1B000000000001AAA";
    inputs.days[0] = {
      ...asRead,
      items: [...asRead.items, { id: event, name: "Color War", kind: "S" }],
      rows: [`${asRead.items.length + 1},,3,`, "1,3,2,"],
      locks: ["", ""]
    };
    const onEvent = await send("change_cell_length", {
      ...monday,
      time: firstBlock,
      was: "Color War",
      ends_at: "Period 1"
    });
    expect(onEvent.done.ok).toBe(false);
    expect(onEvent.done.text).toContain("no length to change");
    inputs.days[0] = asRead;

    // A locked cell, someone else's change and a name that isn't there: refused, nothing sent.
    const locked = await send("move_cell", {
      ...monday,
      time: "Period 2",
      was: "Art",
      to_day: "Monday",
      to_group: "Bunk 2",
      to_time: "Period 2"
    });
    expect(locked.done).toEqual({
      ok: false,
      status: 400,
      text: `Locked: Bunk 2 · Monday · Period 2. ${DECIDES}`
    });
    expect(locked.seen).toHaveLength(1);
    const changed = await send("take_out_cell", {
      ...monday,
      time: "Period 1",
      was: "Art"
    });
    expect(changed.done).toEqual({
      ok: false,
      status: 409,
      text: `Changed by someone else: Bunk 1 · Monday · Period 1 holds Swim now. Nothing was changed. ${DECIDES_ONLY}`
    });
    const unknown = await send("take_out_cell", {
      ...monday,
      group: "Bunk 9",
      time: "Period 1",
      was: "Swim"
    });
    expect(unknown.done.text).toBe(
      `There is no group called "Bunk 9" on that day. The groups: Bunk 1, Bunk 2. ${DECIDES}`
    );
    // API-1.143: Generated Schedule has no Clear day or Clear week; nothing is sent.
    const noClear = await send("clear_day", { ...monday });
    expect(noClear.done).toEqual({
      ok: false,
      status: 400,
      text: `Clear Day is on Manual Build only. Nothing was changed. ${DECIDES_ONLY}`
    });
    expect(noClear.seen).toHaveLength(1);
    const noWeek = await send("clear_week", {
      ...monday,
      day: undefined,
      group: undefined
    });
    expect(noWeek.done.text).toBe(
      `Clear Week is on Manual Build only. Nothing was changed. ${DECIDES_ONLY}`
    );
    expect(noWeek.seen).toHaveLength(1);

    // Taken out whole.
    const out = await send("take_out_cell", {
      ...monday,
      time: "Period 2",
      was: "Art"
    });
    expect(out.sent.change).toBe("Cleared Art · Bunk 1 · Monday · Period 2");
    expect(out.sent.runs[0].after).toEqual([""]);

    // Copied and pasted: the paste's own label, and a locked cell left as it is and said.
    const pasted = await send("copy_cells", {
      day: "Tuesday",
      groups: ["Bunk 1"],
      time: "Period 1",
      through_time: "Period 2",
      to_day: "Monday",
      to_group: "Bunk 2",
      to_time: "Period 1"
    });
    expect(pasted.sent.change).toBe(
      "Pasted 2 activities · Bunk 2 · Monday · Period 1"
    );
    expect(pasted.sent.said).toBe("1 left out: Art · Bunk 2 · Monday: locked.");
    expect(pasted.sent.runs).toEqual([
      expect.objectContaining({ before: [`A:${art}`], after: [`A:${swim}`] })
    ]);
    const same = await send("copy_cells", {
      day: "Tuesday",
      groups: ["Bunk 1"],
      time: "Period 1",
      to_day: "Monday",
      to_group: "Bunk 1",
      to_time: "Period 1"
    });
    expect(same.done).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Nothing to paste: Bunk 1 · Monday · Period 1 already matches."
    });
    expect(same.seen).toHaveLength(1);

    // Shoresh's own conflict comes back as its sentence.
    const conflict = await send(
      "move_cell",
      {
        ...monday,
        time: "Period 1",
        was: "Swim",
        to_day: "Monday",
        to_group: "Bunk 1",
        to_time: "Period 3"
      },
      409,
      "Changed by someone else since you read the week: Moved Swim to Bunk 1 · Monday · Period 3. Nothing was changed."
    );
    expect(conflict.done.ok).toBe(false);
    expect(conflict.done.text).toMatch(/^Changed by someone else since/);
    door.shows("change_cell_length", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ],
        [
          "POST",
          "/services/apexrest/v1/move_cell",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            change: "Swim runs 1 time block · Bunk 1 · Monday · Period 1",
            said: "",
            runs: [
              {
                day: "2026-06-29",
                groupId: "a0G000000000001AAA",
                firstBlockId: "a0B000000000002AAA",
                before: ["A:a0A000000000001AAA", "^A:a0A000000000001AAA"],
                after: ["A:a0A000000000001AAA", ""],
                blockIds: ["a0B000000000002AAA", "a0B000000000003AAA"],
                locksBefore: ["", ""]
              }
            ]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
    door.shows("take_out_cell", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ],
        [
          "POST",
          "/services/apexrest/v1/take_out_cell",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            change: "Cleared Art · Bunk 1 · Monday · Period 2",
            said: "",
            runs: [
              {
                day: "2026-06-29",
                groupId: "a0G000000000001AAA",
                firstBlockId: "a0B000000000003AAA",
                before: ["A:a0A000000000002AAA"],
                after: [""],
                blockIds: ["a0B000000000003AAA"],
                locksBefore: [""]
              }
            ]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
    door.shows("copy_cells", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ],
        [
          "POST",
          "/services/apexrest/v1/copy_cells",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            change: "Pasted 2 activities · Bunk 2 · Monday · Period 1",
            said: "1 left out: Art · Bunk 2 · Monday: locked.",
            runs: [
              {
                day: "2026-06-29",
                groupId: "a0G000000000002AAA",
                firstBlockId: "a0B000000000002AAA",
                before: ["A:a0A000000000002AAA"],
                after: ["A:a0A000000000001AAA"],
                blockIds: ["a0B000000000002AAA"],
                locksBefore: [""]
              }
            ]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
  });

  // LOCK-4.13
  it("theConnectorsOwnLockGate: a step that would alter a locked cell is never sent, even when the step's builder didn't check the lock", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    // Bunk 2's Monday Period 2 (Swim) is locked.
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [swim, art] = inputs.activities.map((a) => a.Id);
    inputs.days = inputs.days.map((day) => ({
      ...day,
      items: [
        ...day.items,
        { id: swim, name: "Swim", kind: "A", gone: false },
        { id: art, name: "Art", kind: "A", gone: false }
      ],
      rows: ["1,2,3,", "1,3,2,"],
      locks: day.dateValue === "2026-06-29" ? ["", ",,1,"] : ["", ""]
    }));
    const real = familyModules("edits");
    // A builder that forgot its own lock check (a tool to come): Art over the locked Swim.
    const edits = async () => ({
      ...real,
      moveStep: (ctx) => ({
        runs: [
          {
            day: ctx.week.findIndex((d) => d.dateValue === "2026-06-29"),
            group: 1,
            first: 2,
            before: [`A:${swim}`],
            after: [`A:${art}`]
          }
        ],
        label: "Moved Art to Bunk 2 · Monday · Period 2"
      })
    });
    const seen = [];
    const done = await call(
      "move_cell",
      {
        season: "Summer 2026",
        week: "Week 1",
        program: "Main",
        day: "Monday",
        group: "Bunk 1",
        time: "Period 2",
        was: "Art",
        to_day: "Monday",
        to_group: "Bunk 1",
        to_time: "Period 3"
      },
      {
        run: async (args, stdin) => {
          seen.push({ args, stdin });
          return `HTTP/1.1 200\n\n${JSON.stringify({ inputs, setup: {}, labels: [] })}`;
        },
        edits
      }
    );
    expect(done).toEqual({
      ok: false,
      status: 400,
      text: `Locked: Bunk 2 · Monday · Period 2. ${DECIDES}`
    });
    // Only the week was read: nothing was sent to be saved.
    expect(seen).toHaveLength(1);
  });

  // API-1.73, API-1.74
  it("specialDaysWithWhatWasSeen: special days are read by season in the web address, put on and taken off a day with what the day had as seen, and a replace is asked by Shoresh, never given by the AI", async () => {
    for (const name of ["put_special_day_on_day", "take_special_day_off_day"]) {
      expect(byName(name).inputSchema.required).toEqual([
        "special_day",
        "week",
        "day",
        "seen"
      ]);
    }
    const put = byName("put_special_day_on_day");
    expect(put.asksFirst).toBe(true);
    expect(put.description).toMatch(/Use this one instead\?/);
    expect(put.inputSchema.properties.replace).toBeUndefined();
    expect(put.inputSchema.properties.confirm).toBeDefined();
    expect(byName("take_special_day_off_day").asksFirst).toBeUndefined();
    const read = [];
    await call(
      "read_special_days",
      { season: "Summer 2026" },
      { run: sfAnswering(200, JSON.stringify({ message: "Days" }), read) }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/read_special_days?season=Summer+2026"
    );
    const asked = {
      put_special_day_on_day: {
        season: "Summer 2026",
        special_day: "Visiting Day",
        week: "Week 1",
        day: "Tuesday",
        seen: "Field Day"
      },
      take_special_day_off_day: {
        special_day: "Field Day",
        week: "Week 1",
        day: "Tuesday",
        seen: "Field Day"
      }
    };
    for (const [name, body] of Object.entries(asked)) {
      const sent = [];
      await call(name, body, {
        run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
      });
      expect(sent[0].args[3]).toBe(`/services/apexrest/v1/${name}`);
      expect(JSON.parse(sent[0].stdin)).toEqual(body);
    }
    door.shows("read_special_days", {
      sent: [
        ["GET", "/services/apexrest/v1/read_special_days?season=Summer+2026"]
      ],
      told: [
        "The special days and events now, and where they are. They hold no findings or problems.",
        "Days",
        "Season used: Summer 2026."
      ]
    });
    door.shows("take_special_day_off_day", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/take_special_day_off_day",
          {
            special_day: "Field Day",
            week: "Week 1",
            day: "Tuesday",
            seen: "Field Day"
          }
        ]
      ],
      told: ["Done"]
    });
  });

  // API-1.75
  it("specialEventAsTheScreensEditor: place_special_event works the cells out with the week editor's own special events and sends its runs and words", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const edits = async () => familyModules("edits");
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    // Flag, Period 1 to 3. Bunk 1: Flagpole, Swim, Art, Open; Bunk 2: Flagpole, Art, Swim, Open
    // (locked in Period 2 on Monday).
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [swim, art] = inputs.activities.map((a) => a.Id);
    inputs.days = inputs.days.map((day) => ({
      ...day,
      items: [
        ...day.items,
        { id: swim, name: "Swim", kind: "A", gone: false },
        { id: art, name: "Art", kind: "A", gone: false }
      ],
      rows: ["1,2,3,", "1,3,2,"],
      locks: day.dateValue === "2026-06-29" ? ["", ",,1,"] : ["", ""]
    }));
    const colorWar = "a0E000000000001AAA";
    const read = {
      inputs,
      setup: {
        special: { specialEvents: [{ Id: colorWar, Name: "Color War" }] }
      },
      labels: []
    };
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const send = async (more) => {
      const seen = [];
      const queue = [
        `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: "Done." })}`
      ];
      const done = await call(
        "place_special_event",
        { ...asked, ...more },
        {
          run: async (args, stdin) => {
            seen.push({ args, stdin });
            return queue.shift();
          },
          edits
        }
      );
      return { done, seen, sent: seen[1] && JSON.parse(seen[1].stdin) };
    };

    const placed = await send({
      event: "color war",
      day: "Tuesday",
      groups: ["Bunk 1", "Bunk 2"],
      time: "Period 2",
      through_time: "Period 3"
    });
    expect(placed.seen[1].args[3]).toBe(
      "/services/apexrest/v1/place_special_event"
    );
    expect(placed.sent.change).toBe(
      "Placed Color War · Bunk 1 to Bunk 2 · Tuesday · Period 2 to Period 3"
    );
    expect(placed.sent).not.toHaveProperty("event");
    expect(placed.sent.said).toBe("");
    expect(placed.sent.runs).toHaveLength(2);
    expect(placed.sent.runs[0]).toEqual(
      expect.objectContaining({
        day: "2026-06-30",
        groupId: inputs.groups[0].Id,
        before: [`A:${art}`, ""],
        after: [`S:${colorWar}`, `^S:${colorWar}`]
      })
    );
    expect(placed.done).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Done."
    });

    // One of the cells it covers was changed by hand: the change names what it replaced.
    const built = inputs.days[1].locks;
    inputs.days[1].locks = [",,2,", ""];
    const over = await send({
      event: "Color War",
      day: "Tuesday",
      groups: ["Bunk 1", "Bunk 2"],
      time: "Period 2",
      through_time: "Period 3"
    });
    expect(over.sent.said).toBe(
      "Replaced 1 changed by hand: Art · Bunk 1 · Tuesday."
    );
    inputs.days[1].locks = built;

    // A locked cell refuses it, in the screen's words; nothing is sent.
    const locked = await send({
      event: "Color War",
      day: "Monday",
      groups: ["Bunk 2"],
      time: "Period 2"
    });
    expect(locked.done).toEqual({
      ok: false,
      status: 400,
      text: `Locked: Bunk 2 · Monday · Period 2. ${DECIDES}`
    });
    expect(locked.seen).toHaveLength(1);
    const unknown = await send({
      event: "Carnival",
      day: "Monday",
      groups: ["Bunk 1"],
      time: "Period 1"
    });
    const none = await send({
      event: "Color War",
      day: "Monday",
      groups: [],
      time: "Period 1"
    });
    expect(none.done.text).toBe(
      `Say which groups (groups), like Group 3. ${DECIDES}`
    );
    expect(unknown.done.text).toBe(
      `There is no special event called "Carnival" in this season. The special events: Color War. ${DECIDES}`
    );

    // CORE-1.0, CORE-1.35: a camp that says Edah, Perek and Maccabiah hears its own words, with
    // its own plurals (never "Edahs"), in every refusal; nothing is sent.
    const custom = (term, singular, plural) => ({
      term,
      singular,
      plural,
      isCustom: true
    });
    read.labels = [
      custom("Group", "Edah", "Edot"),
      custom("TimeBlock", "Perek", "Prakim"),
      custom("SpecialEvent", "Maccabiah", "Maccabiot")
    ];
    const cell = { day: "Monday", groups: ["Bunk 1"], time: "Period 1" };
    const ownWords = await Promise.all(
      [
        { ...cell, event: "Color War", groups: [] },
        { ...cell, event: "Carnival" },
        { ...cell, event: "Color War", groups: ["Bunk 9"] },
        { ...cell, event: "Color War", time: "Period 9" }
      ].map(send)
    );
    expect(ownWords.map((sent) => sent.done.text)).toEqual(
      [
        "Say which Edot (groups), like Edah 3.",
        'There is no Maccabiah called "Carnival" in this season. The Maccabiot: Color War.',
        'There is no Edah called "Bunk 9" on that day. The Edot: Bunk 1, Bunk 2.',
        'There is no Perek called "Period 9" on that day. The Prakim: Flag, Period 1, Period 2, Period 3.'
      ].map((words) => `${words} ${DECIDES}`)
    );
    ownWords.forEach((sent) => expect(sent.seen).toHaveLength(1));
    door.shows("place_special_event", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ],
        [
          "POST",
          "/services/apexrest/v1/place_special_event",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            change:
              "Placed Color War · Bunk 1 to Bunk 2 · Tuesday · Period 2 to Period 3",
            said: "",
            runs: [
              {
                day: "2026-06-30",
                groupId: "a0G000000000001AAA",
                firstBlockId: "a0B000000000003AAA",
                before: ["A:a0A000000000002AAA", ""],
                after: ["S:a0E000000000001AAA", "^S:a0E000000000001AAA"],
                blockIds: ["a0B000000000003AAA", "a0B000000000004AAA"],
                locksBefore: ["", ""]
              },
              {
                day: "2026-06-30",
                groupId: "a0G000000000002AAA",
                firstBlockId: "a0B000000000003AAA",
                before: ["A:a0A000000000001AAA", ""],
                after: ["S:a0E000000000001AAA", "^S:a0E000000000001AAA"],
                blockIds: ["a0B000000000003AAA", "a0B000000000004AAA"],
                locksBefore: ["", ""]
              }
            ]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
  });

  // API-1.154
  it("takeOutASpecialEvent: take_out_cell on a special event clears the cell drawn as one with it, every bunk side by side, as Delete on the screen's Daily View does", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const edits = async () => familyModules("edits");
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    // Flag, Period 1 to 3. A Zoo trip over both bunks, Period 2 to 3, every day (Bunk 2's
    // Monday Period 2 locked).
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const trip = "a0E000000000001AAA";
    inputs.days = inputs.days.map((day) => {
      const items = [
        ...day.items,
        { id: trip, name: "Zoo trip", kind: "S", gone: false }
      ];
      const row = `1,,${items.length},^`;
      return {
        ...day,
        items,
        rows: [row, row],
        locks: day.dateValue === "2026-06-29" ? ["", ",,1,1"] : ["", ""]
      };
    });
    const read = { inputs, setup: {}, labels: [] };
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const send = async (more) => {
      const seen = [];
      const queue = [
        `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: "Done." })}`
      ];
      const done = await call(
        "take_out_cell",
        { ...asked, was: "Zoo trip", ...more },
        {
          run: async (args, stdin) => {
            seen.push({ args, stdin });
            return queue.shift();
          },
          edits
        }
      );
      return { done, seen, sent: seen[1] && JSON.parse(seen[1].stdin) };
    };

    // From its last block too: the cell drawn as one goes from both bunks, as one step.
    const out = await send({
      day: "Tuesday",
      group: "Bunk 2",
      time: "Period 3"
    });
    expect(out.seen[1].args[3]).toBe("/services/apexrest/v1/take_out_cell");
    expect(out.sent.change).toBe(
      "Cleared Zoo trip · Bunk 1 to Bunk 2 · Tuesday · Period 2 to Period 3"
    );
    expect(out.sent.runs).toEqual(
      inputs.groups.slice(0, 2).map((g) =>
        expect.objectContaining({
          day: "2026-06-30",
          groupId: g.Id,
          before: [`S:${trip}`, `^S:${trip}`],
          after: ["", ""]
        })
      )
    );
    expect(out.done.ok).toBe(true);

    // A name noted from a file (no record) is never drawn as one: Bunk 2 goes alone.
    const tuesday = inputs.days[1];
    inputs.days[1] = {
      ...tuesday,
      items: tuesday.items.map((item) =>
        item.id === trip ? { name: "Zoo trip", kind: "S", gone: false } : item
      )
    };
    const noted = await send({
      day: "Tuesday",
      group: "Bunk 2",
      time: "Period 2"
    });
    expect(noted.sent.change).toBe("Cleared Bunk 2 · Tuesday · Period 2");
    expect(noted.sent.runs).toHaveLength(1);
    inputs.days[1] = tuesday;

    // Not drawn as one with a locked cell (handEdits.js deleteStep): Monday's Bunk 1 goes alone,
    // said as the screen says one cell cleared.
    const alone = await send({
      day: "Monday",
      group: "Bunk 1",
      time: "Period 2"
    });
    expect(alone.sent.change).toBe("Cleared Bunk 1 · Monday · Period 2");
    expect(alone.sent.runs).toHaveLength(1);

    // A Lock beats it, in the screen's words; nothing is sent.
    const locked = await send({
      day: "Monday",
      group: "Bunk 2",
      time: "Period 2"
    });
    expect(locked.done).toEqual({
      ok: false,
      status: 400,
      text: `Locked: Bunk 2 · Monday · Period 2. ${DECIDES}`
    });
    expect(locked.seen).toHaveLength(1);
  });

  // API-1.76, API-1.77, API-1.78, API-1.79
  it("specialSchedulesWithWhatWasSeen: a special schedule is read by name in the web address, a cell needs what it held, a frame change sends the seen and says ask first before taking cells away, and Set it up sends the noted name", async () => {
    expect(
      byName("change_special_schedule_frame").inputSchema.required
    ).toEqual(["special", "action", "seen"]);
    // API-1.153: Shoresh asks, once; the description never has the AI ask as well.
    expect(byName("change_special_schedule_frame").asksFirst).toBe(true);
    expect(byName("change_special_schedule_frame").description).not.toMatch(
      /ask the person/i
    );
    expect(
      byName("change_special_schedule_cell").inputSchema.required
    ).toContain("was");
    const read = [];
    await call(
      "read_special_schedule",
      { season: "Summer 2026", special: "Color War" },
      { run: sfAnswering(200, JSON.stringify({ message: "Plan" }), read) }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/read_special_schedule?season=Summer+2026&special=Color+War"
    );
    // A cell is worked out with the page's own editor first (screenUndo.test.js).
    const asked = {
      change_special_schedule_frame: {
        special: "Color War",
        action: "add_time_block",
        start_time: "1:00 PM",
        end_time: "2:00 PM",
        seen: "4"
      },
      set_it_up: {
        week: "Week 1",
        kind: "special event",
        name: "Carnival"
      }
    };
    for (const [name, body] of Object.entries(asked)) {
      const sent = [];
      await call(name, body, {
        run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
      });
      expect(sent[0].args[3]).toBe(`/services/apexrest/v1/${name}`);
      expect(JSON.parse(sent[0].stdin)).toEqual(body);
    }
    door.shows("read_special_schedule", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_special_schedule?season=Summer+2026&special=Color+War"
        ]
      ],
      told: [
        "The special day's or event's own schedule now. It holds no findings or problems.",
        "Plan",
        "Season used: Summer 2026."
      ]
    });
    door.shows("set_it_up", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/set_it_up",
          { week: "Week 1", kind: "special event", name: "Carnival" }
        ]
      ],
      told: ["Done"]
    });
  });

  // API-1.66, API-1.67, API-1.68
  it("electiveSeatsAsTheSeatsScreen: the seats are read with their fields in the web address, assigned with the screen's own modules and the seats seen, and a move sends what was seen", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const electives = async () => familyModules("electives");
    const { runView } = require(`${LWC}/electiveSeats/__tests__/data/run.js`);
    expect(byName("assign_elective_seats").inputSchema.required).toEqual([
      "week",
      "seen"
    ]);
    expect(byName("move_elective_seat").inputSchema.required).toEqual([
      "week",
      "camper",
      "day",
      "time",
      "elective",
      "seen"
    ]);
    const read = [];
    await call(
      "read_elective_seats_now",
      { season: "Summer 2026", week: "Week 1", elective_set: "Chugim" },
      { run: sfAnswering(200, JSON.stringify({ message: "Seats" }), read) }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/elective_seats_now?season=Summer+2026&week=Week+1&elective_set=Chugim"
    );

    const asked = {
      season: "Summer 2026",
      week: "Week 1",
      elective_set: "Chugim"
    };
    const view = runView();
    const WORDS =
      "This assigns seats in Chugim in Week 1, in the Draft: 20 seats placed from the campers' choices. There is no undo.";
    // Shoresh asking first: its words, preview and confirm as parts; the answer adds the confirm's use.
    const ASKS = {
      message: `Nothing has been done yet. ${WORDS}`,
      preview: WORDS,
      confirm: "t1"
    };
    const assign = async (
      seen,
      more = {},
      after = { ...view, revision: 2, assigned: true },
      said = "Seats assigned in Chugim in Week 1."
    ) => {
      const seen_ = [];
      // A confirm in `more` is the person's Yes: Shoresh reads and asks, then reads and saves.
      const reads = `HTTP/1.1 200\n\n${JSON.stringify({ view, labels: [] })}`;
      const preview = `HTTP/1.1 200\n\n${JSON.stringify(ASKS)}`;
      const queue = [
        reads,
        preview,
        reads,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: said })}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ view: after, labels: [] })}`
      ];
      const done = await call(
        "assign_elective_seats",
        { ...asked, seen, ...more },
        {
          run: async (args, stdin) => {
            seen_.push({ args, stdin });
            return queue.shift();
          },
          electives,
          answer: more.confirm ? "yes" : "no"
        }
      );
      return { done, sent: seen_ };
    };
    // Shoresh asks first (API-1.106): its preview comes back as it is, nothing more read.
    const previewed = await assign("r1:1");
    expect(previewed.done).toEqual(
      expect.objectContaining({
        ok: false,
        text: `Nothing was done: the person said no on their screen to: ${WORDS} ${DECIDES}`
      })
    );
    expect(previewed.sent).toHaveLength(2);
    expect(JSON.parse(previewed.sent[1].stdin).confirm).toBeUndefined();
    const done = await assign("r1:1", { confirm: "t1" });
    expect(done.sent[0].args[3]).toBe(
      "/services/apexrest/v1/assign_elective_seats?season=Summer+2026&week=Week+1&elective_set=Chugim"
    );
    const body = JSON.parse(done.sent[3].stdin);
    // The screen's own request, worked out by its own modules.
    const m = await electives();
    const run = m.readRun(view);
    const expected = m.assignRequest(
      run,
      m.assignSeats(m.engineInput(run).input)
    );
    expect(body).toEqual({
      ...asked,
      seen: "r1:1",
      seats: expected.seats,
      dropped: expected.dropped,
      closed: expected.closedOfferingIds,
      confirm: "t1"
    });
    expect(body.seats.length).toBeGreaterThan(0);
    expect(done.done.ok).toBe(true);
    expect(done.done.text).toMatch(/^\d+ of \d+ placed\.$/);
    // ELECT-5.8: a large camp's seats are still being written: Shoresh's own words, never a count
    // of a board that is still filling ("0 of 600 placed." in the test org's large-camp run).
    const SAVING =
      "Seats in Chugim in Week 1 are being saved: this takes a few minutes. Read them again to see how far it has got; nothing else can change them until it is done.";
    const big = await assign(
      "r1:1",
      { confirm: "t1" },
      { ...view, revision: 1, save: { done: 0, total: 10800 } },
      SAVING
    );
    expect(big.done).toEqual(
      expect.objectContaining({ ok: true, text: SAVING })
    );

    // Read at another revision: refused before anything is sent.
    const stale = await assign("r1:0");
    expect(stale.done).toEqual(
      expect.objectContaining({ ok: false, status: 409 })
    );
    expect(stale.sent).toHaveLength(1);
    // No seen: asked for, nothing read or sent.
    const none = await assign("");
    expect(none.done.status).toBe(400);
    expect(none.sent).toHaveLength(0);

    const moved = [];
    const move = {
      ...asked,
      camper: "#12",
      day: "Monday",
      time: "Period 1",
      elective: "Archery",
      seen: "2"
    };
    await call("move_elective_seat", move, {
      run: sfAnswering(200, JSON.stringify({ message: "Moved" }), moved)
    });
    expect(moved[0].args[3]).toBe("/services/apexrest/v1/move_elective_seat");
    expect(JSON.parse(moved[0].stdin)).toEqual(move);

    // ELECT-5.2: a locked seat's refusal goes to the person as it is, and nothing is unlocked.
    const said = "Locked: Ivy Snowberry · Monday · Period 1";
    const refused = [];
    const answer = await call("move_elective_seat", move, {
      run: sfAnswering(409, JSON.stringify({ message: said }), refused)
    });
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain(said);
    expect(refused).toHaveLength(1);
    const { description } = byName("move_elective_seat");
    expect(description).toContain(
      "unlock it with lock_elective_seat only when they ask for that"
    );
    door.shows("read_elective_seats_now", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/elective_seats_now?season=Summer+2026&week=Week+1&elective_set=Chugim"
        ]
      ],
      told: [
        "The seats now, as the Elective Seats screen shows them: the Draft, or the Final seats when there is no Draft (it says which). They hold no findings or problems.",
        "Seats",
        "Season used: Summer 2026."
      ]
    });
    door.shows("assign_elective_seats", {
      no: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/assign_elective_seats?season=Summer+2026&week=Week+1&elective_set=Chugim"
          ],
          [
            "POST",
            "/services/apexrest/v1/assign_elective_seats",
            {
              season: "Summer 2026",
              week: "Week 1",
              elective_set: "Chugim",
              seen: "r1:1",
              seats: [
                {
                  camperId: "c1",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c2",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c3",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c4",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c1",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c2",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c3",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c4",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                }
              ],
              dropped: [
                { t: "2027-07-05|b1|d1", a: "a3", h: 0, m: 3 },
                { t: "2027-07-06|b1|d1", a: "a3", h: 0, m: 3 }
              ],
              closed: []
            }
          ]
        ],
        told: [
          "Nothing was done: the person said no on their screen to: This assigns seats in Chugim in Week 1, in the Draft: 20 seats placed from the campers' choices. There is no undo. Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it."
        ],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nThis assigns seats in Chugim in Week 1, in the Draft: 20 seats placed from the campers' choices. There is no undo."
      },
      yes: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/assign_elective_seats?season=Summer+2026&week=Week+1&elective_set=Chugim"
          ],
          [
            "POST",
            "/services/apexrest/v1/assign_elective_seats",
            {
              season: "Summer 2026",
              week: "Week 1",
              elective_set: "Chugim",
              seen: "r1:1",
              seats: [
                {
                  camperId: "c1",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c2",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c3",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c4",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c1",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c2",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c3",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c4",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                }
              ],
              dropped: [
                { t: "2027-07-05|b1|d1", a: "a3", h: 0, m: 3 },
                { t: "2027-07-06|b1|d1", a: "a3", h: 0, m: 3 }
              ],
              closed: []
            }
          ],
          [
            "GET",
            "/services/apexrest/v1/assign_elective_seats?season=Summer+2026&week=Week+1&elective_set=Chugim"
          ],
          [
            "POST",
            "/services/apexrest/v1/assign_elective_seats",
            {
              season: "Summer 2026",
              week: "Week 1",
              elective_set: "Chugim",
              seen: "r1:1",
              seats: [
                {
                  camperId: "c1",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c2",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c3",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c4",
                  day: "2027-07-05",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c1",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                },
                {
                  camperId: "c2",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c3",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o1",
                  linkedChoiceId: null
                },
                {
                  camperId: "c4",
                  day: "2027-07-06",
                  blockId: "b1",
                  offeringId: "o2",
                  linkedChoiceId: null
                }
              ],
              dropped: [
                { t: "2027-07-05|b1|d1", a: "a3", h: 0, m: 3 },
                { t: "2027-07-06|b1|d1", a: "a3", h: 0, m: 3 }
              ],
              closed: [],
              confirm: "t1"
            }
          ],
          [
            "GET",
            "/services/apexrest/v1/assign_elective_seats?season=Summer+2026&week=Week+1&elective_set=Chugim"
          ]
        ],
        told: [
          "Seats in Chugim in Week 1 are being saved: this takes a few minutes. Read them again to see how far it has got; nothing else can change them until it is done.",
          "Season used: Summer 2026."
        ],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nThis assigns seats in Chugim in Week 1, in the Draft: 20 seats placed from the campers' choices. There is no undo."
      }
    });
    door.shows("move_elective_seat", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/move_elective_seat",
          {
            season: "Summer 2026",
            week: "Week 1",
            elective_set: "Chugim",
            camper: "#12",
            day: "Monday",
            time: "Period 1",
            elective: "Archery",
            seen: "2"
          }
        ]
      ],
      told: ["Moved", "Season used: Summer 2026."]
    });
  });

  // API-1.67, ELECT-4.13: an AI's Assign holds the seats beside a closed elective as the screen's
  // does, and sends what it saw closed, so none is deleted and a change since is refused.
  it("electiveSeatsAssignHoldsTheOthers: with an elective closed, the seats of campers elsewhere are sent as they are, with what was closed", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const electives = async () => familyModules("electives");
    const { MONDAY, TUESDAY, assignedView, seat } = require(
      `${LWC}/electiveSeats/__tests__/data/run.js`
    );
    const view = assignedView({
      closedOfferingIds: ["o1"],
      times: runViewTimesWithout("o1"),
      seats: [seat("m1", "c1", MONDAY, "o1"), seat("m2", "c1", TUESDAY, "o2")]
    });
    const sent = [];
    const queue = [
      `HTTP/1.1 200\n\n${JSON.stringify({ view, labels: [] })}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ message: "Done" })}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ view, labels: [] })}`
    ];
    await call(
      "assign_elective_seats",
      {
        season: "Summer 2026",
        week: "Week 1",
        elective_set: "Chugim",
        seen: `r1:${view.revision}`,
        confirm: "t1"
      },
      {
        run: async (args, stdin) => {
          sent.push({ args, stdin });
          return queue.shift();
        },
        electives
      }
    );
    const body = JSON.parse(sent[1].stdin);
    expect(body.closed).toEqual(["o1"]);
    expect(body.seats).toContainEqual(
      expect.objectContaining({
        camperId: "c1",
        day: TUESDAY,
        offeringId: "o2"
      })
    );
    expect(body.seats.some((one) => one.offeringId === "o1")).toBe(false);
  });

  // API-1.67, CORE-6.22: the body Assign sends is the one Shoresh reads typed in one pass
  // (AssignSeatsBody): exactly its fields, each seat's and each dropped offering's, and the very
  // body AssignSeatsBodyTest reads, so a field added on either side fails here.
  it("assignBodyIsTheOneApexReadsTyped: the body the connector sends has exactly the fields AssignSeatsBody reads typed, as AssignSeatsBodyTest's body", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const { runView } = require(`${LWC}/electiveSeats/__tests__/data/run.js`);
    // The screens' made-up Ids as Salesforce Ids, so the typed read takes them.
    const SF_IDS = {
      r1: "a0B000000000001",
      e1: "a0C000000000001",
      w1: "a0D000000000001",
      s1: "a0E000000000001",
      b1: "a0F000000000001",
      d1: "a0G000000000001",
      g1: "a0H000000000001",
      g2: "a0H000000000002",
      o1: "a0J000000000001",
      o2: "a0J000000000002",
      o3: "a0J000000000003",
      o4: "a0J000000000004",
      a1: "a0K000000000001",
      a2: "a0K000000000002",
      a3: "a0K000000000003",
      a4: "a0K000000000004",
      c1: "a05000000000001",
      c2: "a05000000000002",
      c3: "a05000000000003",
      c4: "a05000000000004"
    };
    const view = JSON.parse(
      JSON.stringify(runView()).replace(
        /\b(r1|e1|w1|s1|b1|d1|g[12]|o[1-4]|a[1-4]|c[1-4])\b/g,
        (id) => SF_IDS[id]
      )
    );
    const asked = {
      season: "Summer 2026",
      week: "Week 1",
      elective_set: "Chugim"
    };
    const seen = `${view.run.id}:${view.revision}`;
    const queue = [
      `HTTP/1.1 200\n\n${JSON.stringify({ view, labels: [] })}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ message: "Nothing has been done yet.", preview: "Assign seats.", confirm: "t1" })}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ view, labels: [] })}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ message: "Seats assigned in Chugim in Week 1." })}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ view: { ...view, revision: 2 }, labels: [] })}`
    ];
    const sent = [];
    await call(
      "assign_elective_seats",
      { ...asked, seen, confirm: "t1" },
      {
        run: async (args, stdin) => {
          sent.push(stdin);
          return queue.shift();
        },
        electives: async () => familyModules("electives"),
        answer: "yes"
      }
    );
    const body = JSON.parse(sent[3]);
    const fieldsOf = (source, cls) => {
      const block = new RegExp(`class ${cls} \\{([\\s\\S]*?)\\n  \\}`).exec(
        source
      )[1];
      return [
        ...block.matchAll(/^\s+(?:public\s+)?[\w<>.]+\s+(\w+)(?:\s*=[^;]*)?;/gm)
      ]
        .map((m) => m[1])
        .sort();
    };
    const read = (file) => fs.readFileSync(path.join(CLASSES, file), "utf8");
    const saves = read("ElectiveSeatSaves.cls");
    expect(Object.keys(body).sort()).toEqual(
      fieldsOf(read("AssignSeatsBody.cls"), "AsSent")
    );
    expect(body.seats.length).toBeGreaterThan(0);
    for (const each of body.seats) {
      expect(Object.keys(each).sort()).toEqual(fieldsOf(saves, "SeatIn"));
    }
    expect(body.seats.some((each) => each.linkedChoiceId === null)).toBe(true);
    expect(body.dropped.length).toBeGreaterThan(0);
    for (const each of body.dropped) {
      expect(Object.keys(each).sort()).toEqual(fieldsOf(saves, "DroppedIn"));
    }
    // The very body AssignSeatsBodyTest feeds the typed read.
    const apex = /String CONNECTOR_BODY = '([^']*)';/.exec(
      read("AssignSeatsBodyTest.cls")
    );
    expect(apex && apex[1]).toBe(JSON.stringify(body));
  });

  // API-1.69, API-1.70, API-1.71, API-1.72
  it("restOfElectiveSeatsWithWhatWasSeen: a lock, a new version and the Clear send what was seen, the Clear's picture is read with the season in the web address, and the Clear asks first through Shoresh alone", async () => {
    expect(byName("clear_electives").asksFirst).toBe(true);
    expect(byName("clear_electives").description).not.toMatch(
      /ask the person/i
    );
    const read = [];
    await call(
      "read_electives_to_clear",
      { season: "Summer 2026" },
      { run: sfAnswering(200, JSON.stringify({ message: "Picture" }), read) }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/electives_to_clear?season=Summer+2026"
    );
    const asked = {
      lock_elective_seat: {
        season: "Summer 2026",
        week: "Week 1",
        camper: "#12",
        day: "Monday",
        time: "Period 1",
        locked: false,
        seen: "3"
      },
      change_seats: {
        season: "Summer 2026",
        week: "Week 1",
        seen: "4"
      },
      clear_electives: { season: "Summer 2026", week: "Week 1", seen: "a1b2" }
    };
    for (const [name, body] of Object.entries(asked)) {
      expect(byName(name).inputSchema.required).toContain("seen");
      const sent = [];
      await call(name, body, {
        run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
      });
      expect(sent[0].args[3]).toBe(`/services/apexrest/v1/${name}`);
      expect(JSON.parse(sent[0].stdin)).toEqual(body);
    }
    door.shows("lock_elective_seat", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/lock_elective_seat",
          {
            season: "Summer 2026",
            week: "Week 1",
            camper: "#12",
            day: "Monday",
            time: "Period 1",
            locked: false,
            seen: "3"
          }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
    door.shows("change_seats", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/change_seats",
          { season: "Summer 2026", week: "Week 1", seen: "4" }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
    door.shows("read_electives_to_clear", {
      sent: [
        ["GET", "/services/apexrest/v1/electives_to_clear?season=Summer+2026"]
      ],
      told: [
        "The season's electives as the Clear shows them now. They hold no findings or problems.",
        "Picture",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.65
  it("rainyDayAsTheScreensEditor: rainy_day works the day out with the week editor's own rainy day and sends its runs, marks, words and the day's marks as read", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const { nsRecord } = require("test-support/namespace");
    const edits = async () => familyModules("edits");
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    // SMALL with Soccer outdoors (Art its rain plan) in both bunks' Monday Period 1, Bunk 2's
    // locked; a mark from before on the day.
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [, art, soccer] = inputs.activities;
    const outdoors = nsRecord({ Outdoor__c: true, RainPlan__c: art.Id });
    inputs.activities = inputs.activities.map((r) =>
      r.Id === soccer.Id ? { ...r, ...outdoors } : r
    );
    const item = { kind: "A", id: soccer.Id, name: "Soccer", gone: false };
    const [bunk1] = inputs.groups.map((g) => g.Id);
    const [, p1, p2] = inputs.timeBlocks.map((b) => b.Id);
    const earlier = `${bunk1}|${p2}|${soccer.Id}`;
    inputs.days = inputs.days.map((day, d) => ({
      ...day,
      items: [...day.items, item],
      rows: d === 0 ? ["1,2,,", "1,2,,"] : day.rows,
      locks: d === 0 ? ["", ",1,,"] : day.locks,
      rain: d === 0 ? [earlier] : []
    }));
    const read = { inputs, setup: {}, labels: [] };
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const send = async (day, status = 200, message = "Done.") => {
      const seen = [];
      const queue = [
        `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
        `HTTP/1.1 ${status}\n\n${JSON.stringify({ message })}`
      ];
      const done = await call(
        "rainy_day",
        { ...asked, day },
        {
          run: async (args, stdin) => {
            seen.push({ args, stdin });
            return queue.shift();
          },
          edits
        }
      );
      return { done, seen, sent: seen[1] && JSON.parse(seen[1].stdin) };
    };

    const monday = await send("Monday");
    expect(monday.seen[1].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/rainy_day",
      "--method",
      "POST"
    ]);
    expect(monday.sent.change).toBe("Rainy Monday");
    expect(monday.sent.said).toBe(
      "1 switched to rain plans, 1 locked, left as is"
    );
    expect(monday.sent.runs).toEqual([
      expect.objectContaining({
        day: "2026-06-29",
        groupId: bunk1,
        firstBlockId: p1,
        before: [`A:${soccer.Id}`],
        after: [`A:${art.Id}`]
      })
    ]);
    expect(monday.sent.seen).toEqual([earlier]);
    expect(monday.sent.rain).toEqual([
      {
        day: "2026-06-29",
        cells: [earlier, `${bunk1}|${p1}|${art.Id}|switched`]
      }
    ]);
    expect(monday.done).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Done."
    });

    // Nothing outdoors: the screen's receipt, nothing sent.
    const tuesday = await send("Tuesday");
    expect(tuesday.done).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Rainy Tuesday: nothing outdoors to switch"
    });
    expect(tuesday.seen).toHaveLength(1);

    // Shoresh's own refusal comes back as its sentence.
    const conflict = await send(
      "Monday",
      409,
      "Changed by someone else since you read the week: Rainy Monday. Nothing was changed."
    );
    expect(conflict.done.ok).toBe(false);
    expect(conflict.done.status).toBe(409);
    door.shows("rainy_day", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main"
        ],
        [
          "POST",
          "/services/apexrest/v1/rainy_day",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            change: "Rainy Monday",
            said: "1 switched to rain plans, 1 locked, left as is",
            runs: [
              {
                day: "2026-06-29",
                groupId: "a0G000000000001AAA",
                firstBlockId: "a0B000000000002AAA",
                before: ["A:a0A000000000003AAA"],
                after: ["A:a0A000000000002AAA"],
                blockIds: ["a0B000000000002AAA"],
                locksBefore: [""]
              }
            ],
            rain: [
              {
                day: "2026-06-29",
                cells: [
                  "a0G000000000001AAA|a0B000000000003AAA|a0A000000000003AAA",
                  "a0G000000000001AAA|a0B000000000002AAA|a0A000000000002AAA|switched"
                ]
              }
            ],
            seen: ["a0G000000000001AAA|a0B000000000003AAA|a0A000000000003AAA"]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
  });

  // SPECIAL-2.6
  it("aSpecialDayListSaysWhatItLeftOut: an AI hears what new special days left out of the regular day, as the screen's summary says it", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const imports = async () =>
      importModules({
        engine: require(`${LWC}/importEngine/importEngine.js`),
        lists: require(`${LWC}/lists/lists.js`),
        table: require(`${LWC}/listImport/table.js`),
        listFlow: require(`${LWC}/listImport/flow.js`),
        terms: require(`${LWC}/terms/terms.js`),
        screens: require(`${LWC}/screens/screens.js`),
        remembered: require(`${LWC}/remembered/remembered.js`),
        patterns: require(`${LWC}/patterns/patterns.js`),
        choices: require(`${LWC}/choicesReader/choicesReader.js`),
        flow: require(`${LWC}/importScreen/flow.js`),
        summary: require(`${LWC}/importScreen/summary.js`),
        fromFile: require(`${LWC}/specialSchedule/fromFile.js`)
      });
    const read = JSON.stringify({
      season: "Summer 2026",
      setup: {
        season: { Id: "a00000000000001AAA", Name: "Summer 2026" },
        weeks: [],
        weekExceptions: [],
        locationTypes: [],
        locations: [],
        activities: [],
        programs: [],
        schedules: [],
        labels: [],
        special: { specialDays: [], specialEvents: [], briefs: [] }
      },
      answers: [],
      seen: "s1"
    });
    const save = async (result) => {
      const queue = [
        `HTTP/1.1 200\n\n${read}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: JSON.stringify(result) })}`
      ];
      return call(
        "import_list",
        {
          season: "Summer 2026",
          list: "specialEvents",
          file_name: "special.csv",
          csv_text: "Name,Type\nMaccabiah,Special day\nField Day,Special day",
          save: true,
          seen: "s1"
        },
        { run: async () => queue.shift(), imports }
      );
    };
    const leftOut = await save({
      added: { SpecialDay: 2 },
      seeded: {
        program: "Main",
        timeBlocks: 4,
        broughtIn: ["Lunch"],
        notEveryDay: ["Swim"],
        otherTimes: ["Rest", "Flag"]
      }
    });
    expect(leftOut.text).toMatch(
      /^Added 2 special days\. Each new special day starts from Main's 4 time blocks, with Lunch copied\. Not copied, since they don't run every day: Swim\. Not copied, since they are in other time blocks: Rest and Flag\. To undo this import, use undo_import/
    );
    const nothingLeftOut = await save({
      added: { SpecialDay: 2 },
      seeded: { program: "Main", timeBlocks: 4 }
    });
    expect(nothingLeftOut.text).toMatch(
      /^Added 2 special days\. Each new special day starts from Main's 4 time blocks\. To undo/
    );
    const noRegularDay = await save({
      added: { SpecialDay: 2 },
      seeded: { timeBlocks: 0 }
    });
    expect(noRegularDay.text).toMatch(/^Added 2 special days\. To undo/);
    door.shows("import_list", {
      sent: [
        ["GET", "/services/apexrest/v1/import_list?season=Summer+2026"],
        [
          "POST",
          "/services/apexrest/v1/import_list",
          {
            season: "Summer 2026",
            seen: "s1",
            plan: '{"seasonId":"a00000000000001AAA","screen":"specialEvents","files":"special.csv (Special Events)","records":[{"kind":"SpecialDay","key":"SpecialItem:SpecialDay:Maccabiah","fields":{"Name":"Maccabiah","Notes__c":null},"refs":{}},{"kind":"SpecialDay","key":"SpecialItem:SpecialDay:Field Day","fields":{"Name":"Field Day","Notes__c":null},"refs":{}}],"remember":[],"forget":[]}'
          }
        ]
      ],
      told: [
        "Added 2 special days. To undo this import, use undo_import (read_last_imports gives its seen): Shoresh asks the person first.",
        "Season used: Summer 2026."
      ]
    });
  });

  // Word walk W6: what an import saved is said once (c/lists savedLines), for the AI as on the screen.
  it("anImportSaysWhatItDidNotImport: a row that couldn't be read, and a row saved without its rain plan, are said after the save as Import a list's summary says them", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const imports = async () =>
      importModules({
        engine: require(`${LWC}/importEngine/importEngine.js`),
        lists: require(`${LWC}/lists/lists.js`),
        table: require(`${LWC}/listImport/table.js`),
        listFlow: require(`${LWC}/listImport/flow.js`),
        terms: require(`${LWC}/terms/terms.js`),
        screens: require(`${LWC}/screens/screens.js`),
        remembered: require(`${LWC}/remembered/remembered.js`),
        patterns: require(`${LWC}/patterns/patterns.js`),
        choices: require(`${LWC}/choicesReader/choicesReader.js`),
        flow: require(`${LWC}/importScreen/flow.js`),
        summary: require(`${LWC}/importScreen/summary.js`),
        fromFile: require(`${LWC}/specialSchedule/fromFile.js`)
      });
    const read = JSON.stringify({
      season: "Summer 2026",
      setup: {
        season: { Id: "a00000000000001AAA", Name: "Summer 2026" },
        weeks: [],
        weekExceptions: [],
        locationTypes: [],
        locations: [{ Id: "l1", Name: "Gym", GroupsThatFit__c: 2 }],
        activities: [],
        programs: [],
        schedules: [],
        labels: []
      },
      answers: [],
      seen: "s1"
    });
    const save = async (csv, answers = {}) => {
      const queue = [
        `HTTP/1.1 200\n\n${read}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: JSON.stringify({ added: { Activity: 1 } }) })}`
      ];
      return call(
        "import_list",
        {
          season: "Summer 2026",
          list: "activities",
          file_name: "activities.csv",
          csv_text: csv,
          answers,
          save: true,
          seen: "s1"
        },
        { run: async () => queue.shift(), imports }
      );
    };
    const unread = await save(
      "Activity,Location,Length\nCanoeing,Gym,1\nDrama,Gym,lots"
    );
    expect(unread.text).toMatch(
      /^Added 1 activity\. Not imported: Drama\. To undo this import, use undo_import/
    );
    const m = await imports();
    const noRainPlan = await save("Activity,Rain plan\nHiking,Movies", {
      [m.rainAddKey("Movies")]: "skip"
    });
    expect(noRainPlan.text).toMatch(
      /^Added 1 activity\. Hiking · no rain plan\. To undo this import/
    );
  });

  // API-1.80, API-1.81, API-1.82, API-1.83
  it("importsAsTheScreens: a file is reviewed with the import screen's own modules and saved with its own plan only with the seen, and undo asks first and says the screen's words", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const lists = require(`${LWC}/lists/lists.js`);
    const imports = async () =>
      importModules({
        engine: require(`${LWC}/importEngine/importEngine.js`),
        lists,
        table: require(`${LWC}/listImport/table.js`),
        listFlow: require(`${LWC}/listImport/flow.js`),
        terms: require(`${LWC}/terms/terms.js`),
        screens: require(`${LWC}/screens/screens.js`),
        remembered: require(`${LWC}/remembered/remembered.js`),
        patterns: require(`${LWC}/patterns/patterns.js`),
        choices: require(`${LWC}/choicesReader/choicesReader.js`),
        flow: require(`${LWC}/importScreen/flow.js`),
        summary: require(`${LWC}/importScreen/summary.js`),
        fromFile: require(`${LWC}/specialSchedule/fromFile.js`)
      });
    const setup = {
      season: { Id: "a00000000000001AAA", Name: "Summer 2026" },
      weeks: [],
      weekExceptions: [],
      locationTypes: [],
      locations: [
        { Id: "l1", Name: "Gym", GroupsThatFit__c: 2 },
        { Id: "l2", Name: "Pool", GroupsThatFit__c: 1 }
      ],
      activities: [
        {
          Id: "a1",
          Name: "Archery",
          Location__c: "l1",
          Length__c: 1,
          Priority__c: "Low",
          GroupsAtOnce__c: 1
        }
      ],
      programs: [],
      schedules: [],
      labels: []
    };
    const read = JSON.stringify({
      season: "Summer 2026",
      setup,
      answers: [],
      seen: "s1"
    });
    const file = {
      season: "Summer 2026",
      list: "activities",
      file_name: "activities.csv",
      csv_text: "Activity,Location\nArchery,Pool\nSwimming,Pool"
    };
    const send = async (
      input,
      saved = "{}",
      status = 200,
      name = "import_list"
    ) => {
      const sent = [];
      const queue = [
        `HTTP/1.1 200\n\n${read}`,
        `HTTP/1.1 ${status}\n\n${JSON.stringify({ message: saved })}`
      ];
      const done = await call(name, input, {
        run: async (args, stdin) => {
          sent.push({ args, stdin });
          return queue.shift();
        },
        imports
      });
      return { done, sent };
    };

    // The review: read as the screen reads it, nothing sent, with its questions and seen.
    const review = await send(file);
    expect(review.sent).toHaveLength(1);
    expect(review.sent[0].args[3]).toBe(
      "/services/apexrest/v1/import_list?season=Summer+2026"
    );
    expect(review.done.ok).toBe(true);
    const m = await imports();
    const t = m.buildTerms([]);
    const proposal = m.listProposal({
      screenKey: "activities",
      file: m.csvFile("activities.csv", file.csv_text),
      setup,
      terms: t,
      answers: {}
    });
    const difference = proposal.rows.find((r) => r.status === "changed")
      .differences[0];
    expect(review.done.text).toContain(
      `Keep or Change [id ${JSON.stringify(difference.id)}]`
    );
    expect(review.done.text).toContain("Swimming");
    expect(review.done.text).toContain('seen: "s1"');
    expect(review.done.text).toMatch(
      /Before it can be saved: 1 difference to answer/
    );
    // A new row left out says how to import it after all (Greg's word picks: Import, never Bring in).
    const leaveKey = review.done.text.match(
      /\[to leave it out, answer ("[^"]+"): "leave_out"\]/
    )[1];
    // An answer the camp gave before reads as the screen says it: Answered as before.
    const similarId = "similar|activity|archery|archry|Archery|Archry";
    const again = await call(
      "import_list",
      { ...file, csv_text: "Activity,Location\nArchery,Pool\nArchry,Pool" },
      {
        run: async () =>
          `HTTP/1.1 200\n\n${JSON.stringify({
            season: "Summer 2026",
            setup,
            answers: [{ key: similarId, answer: "b" }],
            seen: "s1"
          })}`,
        imports
      }
    );
    expect(again.text).toContain(
      `[id "${similarId}"] Are “Archry” and “Archery” the same activity? Answer with "b" = Same: “Archery”, "different" = Different: add “Archry”, "leave_out" = Leave it out for now. Answered: "b" (Same: “Archery”), Answered as before.`
    );
    const leftOutRow = await send({
      ...file,
      answers: { [JSON.parse(leaveKey)]: "leave_out" }
    });
    expect(leftOutRow.done.text).toContain(
      `[left out; to import it, leave ${leaveKey} out of answers]`
    );

    // No seen: nothing read or sent. Another seen: refused before anything is sent.
    expect((await send({ ...file, save: true })).done.status).toBe(400);
    const stale = await send({ ...file, save: true, seen: "s0" });
    expect(stale.done.status).toBe(409);
    expect(stale.sent).toHaveLength(1);
    // Waiting for an answer: nothing sent.
    const waiting = await send({ ...file, save: true, seen: "s1" });
    expect(waiting.done.status).toBe(400);
    expect(waiting.done.text).toMatch(/^Nothing was saved\./);
    expect(waiting.sent).toHaveLength(1);

    // Answered: the screen's own plan, with the seen.
    const answers = { [difference.id]: lists.CHANGE };
    const saved = await send(
      { ...file, answers, save: true, seen: "s1" },
      JSON.stringify({ added: { Activity: 1 }, changed: { Activity: 1 } })
    );
    expect(saved.sent[1].args[3]).toBe("/services/apexrest/v1/import_list");
    const body = JSON.parse(saved.sent[1].stdin);
    const answered = m.listProposal({
      screenKey: "activities",
      file: m.csvFile("activities.csv", file.csv_text),
      setup,
      terms: t,
      answers
    });
    const plan = m.listPlan(
      answered,
      answers,
      setup.season.Id,
      "activities.csv (Activities)"
    );
    const cards = m.questionCards(answered, t, answers);
    plan.remember = m.withLearning(
      plan.remember,
      cards,
      m.suggestionsFor(cards, [], {})
    );
    expect(body).toEqual({
      season: "Summer 2026",
      seen: "s1",
      plan: JSON.stringify(plan)
    });
    expect(saved.done.text).toMatch(
      /^Added 1 activity, Changed 1 activity\. To undo this import, use undo_import/
    );
    // WEEK-2.7: a program's new days moved the weeks with them: said after what was saved.
    const followed = await send(
      { ...file, answers, save: true, seen: "s1" },
      JSON.stringify({
        added: { Activity: 1 },
        changed: { Week: 2 },
        weeksFollowed: "Week 1 and Week 2 now run Monday to Saturday."
      })
    );
    expect(followed.done.text).toMatch(
      /^Added 1 activity, Changed 2 weeks\. Week 1 and Week 2 now run Monday to Saturday\. To undo this import/
    );
    // Someone changed it while it saved: Shoresh's own refusal.
    const conflict = await send(
      { ...file, answers, save: true, seen: "s1" },
      "Someone changed the setup",
      409
    );
    expect(conflict.done.status).toBe(409);

    // The worksheet is read at its own address.
    const sheet = await send(
      {
        season: "Summer 2026",
        file_name: "camp.xlsx",
        sheets: [{ name: "Activities", rows: [["Activity"], ["Archery"]] }]
      },
      "",
      200,
      "import_worksheet"
    );
    expect(sheet.sent[0].args[3]).toBe(
      "/services/apexrest/v1/import_worksheet?season=Summer+2026"
    );
    expect(sheet.done.ok).toBe(true);
    // Saved only with the seen the review gave, with the screen's own plan.
    const added = {
      season: "Summer 2026",
      file_name: "camp.xlsx",
      sheets: [{ name: "Activities", rows: [["Activity"], ["Swimming"]] }]
    };
    const first = await send(added, "", 200, "import_worksheet");
    expect(first.done.text).toContain('seen: "s1"');
    const kept = await send(
      { ...added, save: true, seen: "s1" },
      "Imported.",
      200,
      "import_worksheet"
    );
    expect(kept.sent).toHaveLength(2);

    // Undo: what was read, asked first, said in the screen's words.
    const last = [];
    await call(
      "read_last_imports",
      { season: "Summer 2026" },
      { run: sfAnswering(200, JSON.stringify({ message: "Imports" }), last) }
    );
    expect(last[0].args[3]).toBe(
      "/services/apexrest/v1/read_last_imports?season=Summer+2026"
    );
    expect(byName("undo_import").asksFirst).toBe(true);
    expect(byName("undo_import").description).not.toMatch(/ask the person/i);
    expect(byName("undo_import").inputSchema.required).toEqual(["seen"]);
    const undone = [];
    const result = {
      removed: 2,
      restored: 1,
      keptEdited: [],
      keptInUse: [],
      gone: []
    };
    const undo = await call(
      "undo_import",
      { season: "Summer 2026", seen: "a0I1" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({ message: JSON.stringify(result) }),
          undone
        ),
        imports
      }
    );
    expect(undone[0].args[3]).toBe("/services/apexrest/v1/undo_import");
    expect(JSON.parse(undone[0].stdin)).toEqual({
      season: "Summer 2026",
      seen: "a0I1"
    });
    expect(undo.text).toBe(m.undoMessage(result));
    // Undo asks the person: No sends only the question; Yes sends Shoresh's confirm once.
    for (const answer of ["no", "yes"]) {
      await call(
        "undo_import",
        { season: "Summer 2026", seen: "a0I1" },
        {
          run: async (args, stdin) =>
            `HTTP/1.1 200\n\n${JSON.stringify(
              JSON.parse(stdin).confirm
                ? { message: JSON.stringify(result) }
                : {
                    message: "Nothing has been done yet.",
                    preview: "This undoes the last import.",
                    confirm: "u1"
                  }
            )}`,
          imports,
          answer
        }
      );
    }
    door.shows("read_last_imports", {
      sent: [
        ["GET", "/services/apexrest/v1/read_last_imports?season=Summer+2026"]
      ],
      told: [
        "The imports Undo is offered for, as Roots and Settings show them. It holds nothing else.",
        "Imports",
        "Season used: Summer 2026."
      ]
    });
    door.shows("undo_import", {
      no: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/undo_import",
            { season: "Summer 2026", seen: "a0I1" }
          ]
        ],
        told: [
          "Nothing was done: the person said no on their screen to: This undoes the last import. Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it."
        ],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nThis undoes the last import."
      },
      yes: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/undo_import",
            { season: "Summer 2026", seen: "a0I1" }
          ],
          [
            "POST",
            "/services/apexrest/v1/undo_import",
            { season: "Summer 2026", seen: "a0I1", confirm: "u1" }
          ]
        ],
        told: [
          "Import undone. Removed what it added and put back 1 it changed.",
          "Season used: Summer 2026."
        ],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nThis undoes the last import."
      }
    });
    door.shows("import_worksheet", {
      sent: [
        ["GET", "/services/apexrest/v1/import_worksheet?season=Summer+2026"],
        [
          "POST",
          "/services/apexrest/v1/import_worksheet",
          {
            season: "Summer 2026",
            seen: "s1",
            plan: '{"seasonId":"a00000000000001AAA","files":"camp.xlsx","records":[{"kind":"Activity","key":"Activity:Swimming","fields":{"Name":"Swimming","Length__c":1,"TimesPerWeekMin__c":1,"NoWeeklyMax__c":false,"TimesPerWeekMax__c":1,"Priority__c":"Low","Outdoor__c":false,"NoGroupLimit__c":false,"GroupsAtOnce__c":1,"SameDivisionOnly__c":false,"EarlyWeekCount__c":null,"EarlyWeekByDay__c":null,"Notes__c":null},"refs":{"Location__c":null,"RainPlan__c":null},"who":[]}],"campWords":[],"remember":[],"forget":[]}'
          }
        ]
      ],
      told: ["Imported.", "Season used: Summer 2026."]
    });
  });

  // API-1.91
  it("failedSendsAsSettings: the failed sends are read with a GET of the season and nothing else", async () => {
    const sent = [];
    const said = await call(
      "read_failed_sends",
      { season: "Summer 2026" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({ message: "Sends that failed: one" }),
          sent
        )
      }
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].args[3]).toBe(
      "/services/apexrest/v1/read_failed_sends?season=Summer+2026"
    );
    expect(said.text).toContain("Sends that failed: one");
    const capability = byName("read_failed_sends");
    expect(capability.method).toBe("GET");
    expect(Object.keys(capability.inputSchema.properties)).toEqual(["season"]);
    door.shows("read_failed_sends", {
      sent: [
        ["GET", "/services/apexrest/v1/read_failed_sends?season=Summer+2026"]
      ],
      told: [
        "The failed sends Settings shows, in its sentences. It holds no destination's address, key or password.",
        "Sends that failed: one",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.151 (AI test 2026-11-17 items 51, 68 and 68a)
  it("toolsPointToTheScreensWayNotAround: Fill in weeks' refusal is passed on with no week added unasked, and one camper's picks said in words go through import_choices", () => {
    const fill = byName("fill_in_weeks").description;
    expect(fill).toContain(
      "A season that already has weeks is refused, as on the screen: tell the person so, and add no week unasked"
    );
    expect(fill).not.toContain("add more with add_to_setup");
    expect(byName("import_choices").description).toContain(
      "from a file or from the person's own words: one camper's new or changed choices go as a sheet of that one camper"
    );
    // Matched by number, or by name: a camper the review counts as new would be a second one.
    expect(byName("import_choices").description).toContain(
      "if the review counts that camper as new, stop and ask the person: saving would add a second camper."
    );
  });

  // API-1.150 (AI test 2026-11-17 items 73 and 84)
  it("forgettingNamesTheLineAsTheScreenDoes: forget_learned_answer's question and answer name the answer by its line on What Shoresh Has Learned, never by what is stored", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const learnedNow = JSON.stringify({
      camp: "Pine Hollow (made up)",
      setup: { labels: [] },
      answers: [
        {
          id: "a01",
          question: "kind|lunch",
          answer: "fixed",
          byYou: true,
          byName: "Pat",
          answeredOn: "2031-07-01",
          savedAt: "2031-07-01T10:00:00Z"
        }
      ],
      events: []
    });
    const modules = async () => ({
      ...require(`${LWC}/learned/history.js`),
      ...require(`${LWC}/learned/builtIn.js`),
      ...require(`${LWC}/learned/view.js`),
      ...require(`${LWC}/patterns/patterns.js`),
      ...require(`${LWC}/terms/terms.js`)
    });
    const answering = (message, sent) => async (args, stdin) => {
      sent.push({ args, stdin });
      // What Shoresh says once confirmed; before that it asks (`message` as an object).
      const said = stdin && JSON.parse(stdin).confirm ? message.done : message;
      const body = /read_learned_answers/.test(args[3])
        ? learnedNow
        : JSON.stringify(said);
      return `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
    };
    const input = { season: "Summer 2031", line: LUNCH, seen: "fixed" };
    const sent = [];
    const preview = {
      message:
        'Nothing has been done yet. This forgets the remembered answer "fixed": the next import asks that question again.',
      preview:
        'This forgets the remembered answer "fixed": the next import asks that question again.',
      confirm: "abc"
    };
    const asked = await call("forget_learned_answer", input, {
      run: answering(preview, sent),
      answer: "no",
      learned: modules
    });
    expect(asked.text).toBe(
      `Nothing was done: the person said no on their screen to: This forgets "lunch is a fixed activity": the next import asks that question again. ${DECIDES}`
    );
    // The person's dialog shows the preview, naming the line too.
    expect(door.calls()[0].asked[0]).toContain(
      'This forgets "lunch is a fixed activity": the next import asks that question again.'
    );
    // Read first (once forgotten, its line is gone), then the forget as asked.
    expect(sent.map((s) => s.args[3])).toEqual([
      "/services/apexrest/v1/read_learned_answers?season=Summer+2031",
      "/services/apexrest/v1/forget_learned_answer"
    ]);
    // Salesforce is sent the answer's own Id, never shown to the AI (API-1.150).
    expect(JSON.parse(sent[1].stdin)).toEqual({
      season: "Summer 2031",
      answer_id: "a01",
      seen: "fixed"
    });

    const done = await call(
      "forget_learned_answer",
      { ...input, confirm: "abc" },
      {
        run: answering(
          {
            ...preview,
            done: {
              message:
                'Forgot "fixed": the next import asks that question again. To undo it, use undo_learned_answer with undo "forget:a01".'
            }
          },
          []
        ),
        learned: modules,
        answer: "yes"
      }
    );
    expect(done.text).toMatch(
      /^Forgot "lunch is a fixed activity": the next import asks that question again\./
    );
    door.shows("forget_learned_answer", {
      no: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
          ],
          [
            "POST",
            "/services/apexrest/v1/forget_learned_answer",
            { season: "Summer 2031", seen: "fixed", answer_id: "a01" }
          ]
        ],
        told: [
          'Nothing was done: the person said no on their screen to: This forgets "lunch is a fixed activity": the next import asks that question again. Nothing else was changed. This is for the person to decide: tell them, and don\'t change anything to work around it.'
        ],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nThis forgets "lunch is a fixed activity": the next import asks that question again.'
      },
      yes: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
          ],
          [
            "POST",
            "/services/apexrest/v1/forget_learned_answer",
            { season: "Summer 2031", seen: "fixed", answer_id: "a01" }
          ],
          [
            "GET",
            "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
          ],
          [
            "POST",
            "/services/apexrest/v1/forget_learned_answer",
            {
              season: "Summer 2031",
              seen: "fixed",
              confirm: "abc",
              answer_id: "a01"
            }
          ]
        ],
        told: [
          'Forgot "lunch is a fixed activity": the next import asks that question again. To undo it, use undo_learned_answer with undo "forget:a01".',
          "Season used: Summer 2031."
        ],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nThis forgets "lunch is a fixed activity": the next import asks that question again.'
      }
    });
  });

  // API-1.93, API-1.94, API-1.95, API-1.96, API-1.97
  it("learnedAsTheScreen: What Shoresh has learned is read with one GET and listed with the screen's own modules; each change is sent with what was read as seen, and forgetting tells the AI to ask first", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const answers = [
      {
        id: "a01",
        question: "kind|lunch",
        answer: "fixed",
        byYou: true,
        byName: "Pat",
        answeredOn: "2031-07-01",
        savedAt: "2031-07-01T10:00:00Z"
      }
    ];
    const sent = [];
    const said = await call(
      "read_learned_answers",
      { season: "Summer 2031" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({
            camp: "Pine Hollow (made up)",
            setup: { labels: [] },
            answers,
            events: []
          }),
          sent
        ),
        learned: async () => ({
          ...require(`${LWC}/learned/history.js`),
          ...require(`${LWC}/learned/builtIn.js`),
          ...require(`${LWC}/learned/view.js`),
          ...require(`${LWC}/patterns/patterns.js`),
          ...require(`${LWC}/terms/terms.js`)
        })
      }
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].args[3]).toBe(
      "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
    );
    expect(said.ok).toBe(true);
    expect(said.text).toContain(
      "lunch is a fixed activity (Answered as before)"
    );
    expect(said.text).toContain(
      'remembered now: seen "fixed", can be changed to recurring'
    );
    expect(said.text).toContain("What Shoresh already knew");
    for (const name of [
      "change_learned_answer",
      "forget_learned_answer",
      "forget_learned_pattern"
    ]) {
      expect(byName(name).inputSchema.required).toContain("seen");
    }
    expect(byName("forget_learned_answer").asksFirst).toBe(true);
    expect(byName("forget_learned_answer").description).not.toContain(
      "Ask the person first"
    );
    expect(byName("forget_learned_pattern").asksFirst).toBe(true);
    expect(byName("forget_learned_pattern").description).not.toContain(
      "Ask the person first"
    );
    expect(byName("undo_learned_answer").inputSchema.required).toEqual([
      "undo"
    ]);
    door.shows("read_learned_answers", {
      sent: [
        ["GET", "/services/apexrest/v1/read_learned_answers?season=Summer+2031"]
      ],
      told: [
        "What the camp's imports have taught Shoresh, as the screen lists it. It holds no findings or problems.",
        'What Shoresh has learned for Pine Hollow (made up): 1 answer remembered now. Newest first:\n- Jul 1: lunch is a fixed activity (Answered as before) - remembered now: seen "fixed", can be changed to recurring (A recurring activity), activity (An activity)\nWhat Shoresh already knew (how it reads; nothing to change):\n- Every group, the same time block, every day: a fixed activity\n- One group has it at three or more times: an activity\n- At a set time that repeats: a recurring activity\n- A whole division together at once: a recurring activity\n- Anything else: an activity\n- Spelled with other spacing, capitals or punctuation: one name\n- Another ending, a few times, in the same place: one name\n- A division whose groups always move together: one group\n- A group with no division beside ones with: its own division\n- Usually a fixed activity, suggested when asked: Arrival, Boker Tov, Buses, Carpool, Closing Circle, Departure, Dismissal, Drop Off, Flagpole, Line Up, Mifkad, Morning Circle, Opening Circle, Pickup\n- Usually a recurring activity, suggested when asked: All Camp, Assembly, Ruach, Shabbat, Song Session\n- Usually an activity, suggested when asked: Archery, Arts and Crafts, Basketball, Canoeing, Ceramics, Climbing, Drama, Gaga, Nature, Ropes Course, Soccer, Tennis, Woodshop',
        "Season used: Summer 2031."
      ]
    });
  });

  // API-1.97 (Greg 2026-11-15, AI = screen)
  it("theCommandLineOffersNoLearnedUndo: one command per process holds no Undo, and its answer says so instead of offering one; the MCP server, which loads the command line too, still holds it", async () => {
    const out = [];
    const err = [];
    const code = await main(
      [
        "forget_learned_answer",
        "--season",
        "Summer 2031",
        "--line",
        LUNCH,
        "--seen",
        "fixed"
      ],
      {},
      { write: (text) => out.push(text) },
      { write: (text) => err.push(text) },
      (name, input, options) =>
        call(name, input, {
          ...options,
          learned: learnedModules,
          run: learnedAnswering(
            "a0Learned000009",
            'Forgot "fixed": the next import asks that question again. To undo it, use undo_learned_answer with undo "forget:a0Learned000009".'
          )
        })
    );
    expect(code).toBe(0);
    expect(out.join("")).toContain(
      'Forgot "lunch is a fixed activity": the next import asks that question again. The command line keeps no Undo between commands, as the screen keeps none once its page is closed.'
    );
    // Nothing held from the command: an undo of it is nothing to undo.
    const after = await call(
      "undo_learned_answer",
      { season: "Summer 2031", undo: "forget:a0Learned000009" },
      { run: sfAnswering(200, "{}") }
    );
    expect(after.ok).toBe(false);
    expect(after.text).toMatch(/^There's nothing to undo:/);
  });

  // API-1.97: the command line holds no Undo, so its "nothing to undo" says so for the command
  // line, never that the undo lasts until an AI app is closed; nothing is asked.
  it("theCommandLinesNothingToUndoIsSaidForTheCommandLine: undo_learned_answer there is refused in its own words, with nothing sent", async () => {
    const out = [];
    const err = [];
    const sent = [];
    const code = await main(
      [
        "undo_learned_answer",
        "--season",
        "Summer 2031",
        "--undo",
        "forget:a0Learned000009"
      ],
      {},
      { write: (text) => out.push(text) },
      { write: (text) => err.push(text) },
      (name, input, options) =>
        call(name, input, {
          ...options,
          learned: learnedModules,
          run: async (...args) => {
            sent.push(args);
            return { status: 200, body: "{}" };
          }
        })
    );
    expect(code).toBe(2);
    expect(out.join("")).toBe("");
    expect(
      err
        .join("")
        .startsWith(
          "There's nothing to undo: the command line keeps no Undo between commands, as the screen keeps none once its page is closed. Nothing was changed."
        )
    ).toBe(true);
    expect(err.join("")).not.toContain("AI app");
    expect(sent).toEqual([]);
  });

  it("learnedUndoLastsWhileTheConnectorRuns: only a change or forget made while this connector runs can be undone, each once; anything else is nothing to undo, with nothing asked", async () => {
    const nothing = `There's nothing to undo: Undo on What Shoresh Has Learned is only for a change, forget or forget pattern made through your AI, and lasts until the AI app is closed, as the screen offers Undo only while its page is open. Nothing was changed. ${DECIDES_ONLY}`;
    // An undo the connector didn't give (made before it started): refused, nothing sent.
    const before = [];
    const earlier = await call(
      "undo_learned_answer",
      { season: "Summer 2031", undo: "forget:a0Learned000001" },
      { run: sfAnswering(200, "{}", before) }
    );
    expect(earlier).toEqual({ ok: false, status: 400, text: nothing });
    expect(before).toEqual([]);

    // A forget made now gives its undo, held while the connector runs.
    await call(
      "forget_learned_answer",
      { season: "Summer 2031", line: LUNCH, seen: "fixed" },
      {
        learned: learnedModules,
        run: learnedAnswering(
          "a0Learned000001",
          'Forgot "fixed": the next import asks that question again. To undo it, use undo_learned_answer with undo "forget:a0Learned000001".'
        )
      }
    );
    const sent = [];
    const undone = await call(
      "undo_learned_answer",
      { season: "Summer 2031", undo: "forget:a0Learned000001" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({ message: "Remembered again." }),
          sent
        )
      }
    );
    expect(undone).toMatchObject({ ok: true, text: "Remembered again." });
    // The screen's own Undo, on the server, as before.
    expect(sent[0].args[3]).toBe("/services/apexrest/v1/undo_learned_answer");
    expect(JSON.parse(sent[0].stdin)).toEqual({
      season: "Summer 2031",
      undo: "forget:a0Learned000001"
    });
    // Once: the screen's Undo goes once it is used.
    const again = await call(
      "undo_learned_answer",
      { season: "Summer 2031", undo: "forget:a0Learned000001" },
      { run: sfAnswering(200, "{}") }
    );
    expect(again).toEqual({ ok: false, status: 400, text: nothing });

    // A change's undo is held too; a refused undo (someone changed it since) keeps it held,
    // as the screen keeps Undo after a failed write.
    await call(
      "change_learned_answer",
      {
        season: "Summer 2031",
        line: LUNCH,
        answer: "recurring",
        seen: "fixed"
      },
      {
        learned: learnedModules,
        run: learnedAnswering(
          "a0Learned000002",
          'Changed "fixed" to "recurring". Shoresh remembers it as changed by you, today. To undo it, use undo_learned_answer with undo "change:a0Learned000003:a0Learned000002".'
        )
      }
    );
    const change = {
      season: "Summer 2031",
      undo: "change:a0Learned000003:a0Learned000002"
    };
    const stale = await call("undo_learned_answer", change, {
      run: sfAnswering(
        409,
        JSON.stringify({ message: "That can't be undone now." })
      )
    });
    expect(stale).toMatchObject({ ok: false, status: 409 });
    const changedBack = await call("undo_learned_answer", change, {
      run: sfAnswering(200, JSON.stringify({ message: "Changed back." }))
    });
    expect(changedBack).toMatchObject({ ok: true, text: "Changed back." });
    // Another sign-in's conversation holds its own.
    await call(
      "forget_learned_answer",
      { line: LUNCH, seen: "fixed" },
      {
        org: "camp-a",
        learned: learnedModules,
        run: learnedAnswering(
          "a0Learned000004",
          'Forgot "fixed". To undo it, use undo_learned_answer with undo "forget:a0Learned000004".'
        )
      }
    );
    const otherOrg = await call(
      "undo_learned_answer",
      { undo: "forget:a0Learned000004" },
      { org: "camp-b", run: sfAnswering(200, "{}") }
    );
    expect(otherOrg).toEqual({ ok: false, status: 400, text: nothing });
    door.shows("change_learned_answer", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
        ],
        [
          "POST",
          "/services/apexrest/v1/change_learned_answer",
          {
            season: "Summer 2031",
            answer: "recurring",
            seen: "fixed",
            answer_id: "a0Learned000002"
          }
        ]
      ],
      told: [
        'Changed "fixed" to "recurring". Shoresh remembers it as changed by you, today. To undo it, use undo_learned_answer with undo "change:a0Learned000003:a0Learned000002".',
        "Season used: Summer 2031."
      ]
    });
    door.shows("undo_learned_answer", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/undo_learned_answer",
          { season: "Summer 2031", undo: "forget:a0Learned000001" }
        ]
      ],
      told: ["Remembered again.", "Season used: Summer 2031."]
    });
  });

  // API-1.155, API-1.153
  it("forgetPatternIsAskedInWords: the person's question names the pattern as What Shoresh has learned shows it, never its stored key", async () => {
    const ev = (n, day) => ({
      id: `${n}`,
      what: "answered",
      question: `kind|Lunch ${n}`,
      answer: "recurring",
      answerId: `a${n}`,
      byYou: n === 1,
      byName: "Dana",
      answeredOn: day,
      savedAt: `${day}T12:00:00.000Z`
    });
    const events = [
      ev(1, "2031-07-03"),
      ev(2, "2031-07-03"),
      ev(3, "2031-07-10")
    ];
    const answers = events.map((e) => ({
      id: e.answerId,
      question: e.question,
      answer: e.answer,
      answeredOn: e.answeredOn,
      byYou: e.byYou,
      byName: e.byName,
      savedAt: e.savedAt
    }));
    const m = await learnedModules();
    const line = m
      .historyLines(events, answers, m.buildTerms([]), m.speller({}))
      .find((l) => l.current && l.patternNow);
    const read = JSON.stringify({ setup: { labels: [] }, answers, events });
    const sent = [];
    const asked = await call(
      "forget_learned_pattern",
      { season: "Summer 2031", pattern: line.pattern, seen: "none" },
      {
        learned: learnedModules,
        answer: "no",
        run: async (args, stdin) => {
          sent.push({ args, stdin });
          const body = /read_learned_answers/.test(args[3])
            ? read
            : JSON.stringify({
                message: `Nothing has been done yet. This forgets the pattern "${line.pattern}": the answers saved until now no longer count toward it.`,
                preview: `This forgets the pattern "${line.pattern}": the answers saved until now no longer count toward it.`,
                confirm: "abc"
              });
          return `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
        }
      }
    );
    expect(door.calls()[0].asked[0]).toContain(
      `This forgets the pattern "${line.title}": the answers saved until now no longer count toward it.`
    );
    expect(asked.text).toContain(`This forgets the pattern "${line.title}"`);
    expect(asked.text).not.toContain(line.pattern);
    expect(JSON.parse(sent[sent.length - 1].stdin).pattern).toBe(line.pattern);
    // Yes: the same question, then Shoresh's confirm once.
    const agreed = [];
    await call(
      "forget_learned_pattern",
      { season: "Summer 2031", pattern: line.pattern, seen: "none" },
      {
        learned: learnedModules,
        answer: "yes",
        run: async (args, stdin) => {
          agreed.push({ args, stdin });
          const body = /read_learned_answers/.test(args[3])
            ? read
            : JSON.stringify(
                JSON.parse(stdin).confirm
                  ? { message: "Forgot the pattern." }
                  : {
                      message: "Nothing has been done yet.",
                      preview: `This forgets the pattern "${line.pattern}".`,
                      confirm: "abc"
                    }
              );
          return `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
        }
      }
    );
    expect(JSON.parse(agreed[agreed.length - 1].stdin).confirm).toBe("abc");
    door.shows("forget_learned_pattern", {
      no: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
          ],
          [
            "POST",
            "/services/apexrest/v1/forget_learned_pattern",
            {
              season: "Summer 2031",
              pattern: "pattern:meal:meal",
              seen: "none"
            }
          ]
        ],
        told: [
          'Nothing was done: the person said no on their screen to: This forgets the pattern "Lunch 1, Lunch 2 and Lunch 3 are recurring activities": the answers saved until now no longer count toward it. Nothing else was changed. This is for the person to decide: tell them, and don\'t change anything to work around it.'
        ],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nThis forgets the pattern "Lunch 1, Lunch 2 and Lunch 3 are recurring activities": the answers saved until now no longer count toward it.'
      },
      yes: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
          ],
          [
            "POST",
            "/services/apexrest/v1/forget_learned_pattern",
            {
              season: "Summer 2031",
              pattern: "pattern:meal:meal",
              seen: "none"
            }
          ],
          [
            "GET",
            "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
          ],
          [
            "POST",
            "/services/apexrest/v1/forget_learned_pattern",
            {
              season: "Summer 2031",
              pattern: "pattern:meal:meal",
              seen: "none",
              confirm: "abc"
            }
          ]
        ],
        told: ["Forgot the pattern.", "Season used: Summer 2031."],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nThis forgets the pattern "Lunch 1, Lunch 2 and Lunch 3 are recurring activities".'
      }
    });
  });

  // API-1.155
  it("answersThatArentJsonAreSaid: answers or layouts sent as text that isn't JSON are refused naming them, never read as none, and nothing is sent", async () => {
    for (const [name, input, field] of [
      [
        "import_list",
        {
          season: "Summer 2026",
          list: "activities",
          file_name: "a.csv",
          csv_text: "Name\nSwim",
          answers: "{not json"
        },
        "answers"
      ],
      [
        "import_worksheet",
        { season: "Summer 2026", answers: "[1," },
        "answers"
      ],
      [
        "import_last_year",
        { season: "Summer 2026", layouts: "{oops" },
        "layouts"
      ]
    ]) {
      const seen = [];
      const done = await call(name, input, {
        run: sfAnswering(200, "{}", seen)
      });
      expect([name, done]).toEqual([
        name,
        {
          ok: false,
          status: 400,
          text: `${field} isn't JSON Shoresh can read, so nothing was imported. ${DECIDES}`
        }
      ]);
      expect(
        seen.filter((s) => s.args[3].startsWith("/services/apexrest/"))
      ).toEqual([]);
    }
  });

  // API-1.155
  it("answersSentAsTextAreRefused: answers or layouts sent as JSON text, not as JSON, are refused naming them", async () => {
    for (const [name, input, field] of [
      [
        "import_list",
        {
          season: "Summer 2026",
          list: "activities",
          file_name: "a.csv",
          csv_text: "Name\nSwim",
          answers: '{"q1": "b"}'
        },
        "answers"
      ],
      ["import_last_year", { season: "Summer 2026", layouts: "{}" }, "layouts"]
    ]) {
      const seen = [];
      const done = await call(name, input, {
        run: sfAnswering(200, "{}", seen)
      });
      expect([name, done.text]).toEqual([
        name,
        `${field} isn't JSON Shoresh can read, so nothing was imported. ${DECIDES}`
      ]);
      expect(
        seen.filter((s) => s.args[3].startsWith("/services/apexrest/"))
      ).toEqual([]);
    }
  });

  // API-1.96, API-1.25
  it("forgetsOnlyAPatternThatIsThere: a pattern the screen doesn't offer Forget pattern on is refused naming the ones there, before anything is asked", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const sent = [];
    const said = await call(
      "forget_learned_pattern",
      { season: "Summer 2031", pattern: "none", seen: "none" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({ setup: { labels: [] }, answers: [], events: [] }),
          sent
        ),
        learned: async () => ({
          ...require(`${LWC}/learned/history.js`),
          ...require(`${LWC}/learned/builtIn.js`),
          ...require(`${LWC}/learned/view.js`),
          ...require(`${LWC}/patterns/patterns.js`),
          ...require(`${LWC}/terms/terms.js`)
        })
      }
    );
    expect(sent.map((s) => s.args[3])).toEqual([
      "/services/apexrest/v1/read_learned_answers?season=Summer+2031"
    ]);
    expect(said).toEqual({
      ok: false,
      status: 400,
      text: `There is no pattern called "none" on What Shoresh Has Learned now. There are no patterns there yet. ${DECIDES}`
    });
  });

  // API-1.117
  it("importsChoicesAsTheSeatsScreen: a choices file is read and reviewed with the screen's own modules, checked by the screen's own check, and imported only with save and the run as seen", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const choices = async () => ({
      ...require(`${LWC}/importEngine/importEngine.js`),
      ...require(`${LWC}/choicesReader/choicesReader.js`),
      ...require(`${LWC}/choicesImport/review.js`),
      ...require(`${LWC}/terms/terms.js`),
      ...require(`${LWC}/schema/schema.js`)
    });
    const { FIELD } = require(`${LWC}/schema/schema.js`);
    const S = FIELD.Schedule;
    const read = {
      season: "Summer 2027",
      setup: {
        season: { Id: "s1" },
        labels: [],
        weeks: [{ Id: "w2", Name: "Week 2" }],
        programs: [
          {
            program: { Id: "p1", Name: "Main" },
            divisions: [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [
                  { Id: "g1", Name: "Bunk 1" },
                  { Id: "g2", Name: "Bunk 2" }
                ]
              }
            ]
          }
        ],
        schedules: [
          {
            Id: "m2",
            [S.Week]: "w2",
            [S.Status]: "Draft",
            [S.Origin]: "Manual",
            [S.Program]: "p1"
          }
        ],
        activities: [
          { Id: "a1", Name: "Swim" },
          { Id: "a2", Name: "Art" }
        ],
        electives: {}
      },
      situation: {
        sets: [{ id: "e1", name: "Chugim", activityIds: ["a1", "a2"] }],
        runs: [],
        answers: []
      }
    };
    const check = {
      runId: null,
      runName: null,
      runRevision: null,
      isFinal: false,
      known: 0,
      added: 2,
      handChanged: [],
      differs: [],
      renamed: [],
      notOnSheet: 0
    };
    const input = {
      season: "Summer 2027",
      elective_set: "Chugim",
      week: "Week 2",
      file_name: "choices.csv",
      csv_text:
        "Camper,Bunk,Choice 1,Choice 2\nAvery Madeup,Bunk 1,Swim,Art\nCasey Madeup,Bunk 2,Art,Swim\n"
    };
    const answering = (answers, seen) => async (args, stdin) => {
      seen.push({ args, stdin });
      return answers.shift();
    };
    const ok = (body) =>
      `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
    const message = (o) => ok(JSON.stringify({ message: JSON.stringify(o) }));

    const seen = [];
    const review = await call("import_choices", input, {
      run: answering([ok(JSON.stringify(read)), message(check)], seen),
      choices
    });
    expect(review.ok).toBe(true);
    expect(review.text).toContain("2 campers: 2 new\n"); // no "0 already here" (CORE-6.13)

    // API-1.25: a week is found as every name is found (foundByName): "Week 2" beside "week 2" is
    // the one spelled so, never "There is no Week 2"; with neither spelled so, both are named.
    const twins = {
      ...read,
      setup: {
        ...read.setup,
        weeks: [...read.setup.weeks, { Id: "w3", Name: "week 2" }]
      }
    };
    const exactWeek = await call("import_choices", input, {
      run: answering([ok(JSON.stringify(twins)), message(check)], []),
      choices
    });
    expect(exactWeek.ok).toBe(true);
    const neitherWeek = await call(
      "import_choices",
      { ...input, week: "WEEK-2" },
      { run: answering([ok(JSON.stringify(twins))], []), choices }
    );
    expect(neitherWeek).toMatchObject({
      ok: false,
      status: 400,
      text: `"Week 2" and "week 2" are both weeks with that name, so Shoresh can't tell which you mean. Nothing was changed. ${DECIDES_ONLY}`
    });

    // A name Shoresh doesn't have: the review says what the screen starts it at, for the AI to
    // offer the person (UX pass 2026-11-10: the screen starts every name at an answer).
    const unknown = await call(
      "import_choices",
      {
        ...input,
        csv_text:
          "Camper,Bunk,Choice 1,Choice 2\nAvery Madeup,Bunk 1,Drama,Art\nCasey Madeup,Bunk 2,Art,Swim\n"
      },
      {
        run: answering([ok(JSON.stringify(read)), message(check)], []),
        choices
      }
    );
    expect(unknown.text).toContain(
      '- "Drama": added as an activity (How often 0) (the screen\'s start)'
    );
    // Greg's word picks (2026-11-12): Import, never Bring in.
    expect(unknown.text).toContain(
      "Names on the sheet Shoresh doesn't have yet, each as it will be imported:"
    );
    expect(review.text).toContain('save: true and seen: "none"');
    expect(review.text).not.toContain("Not read");

    // A bunk Shoresh doesn't have: the AI hears the screen's "Not read" row, never nothing.
    const noBunk = await call(
      "import_choices",
      {
        ...input,
        csv_text:
          "Camper,Bunk,Choice 1,Choice 2\nAvery Madeup,Bunk 99,Swim,Art\nCasey Madeup,Bunk 2,Art,Swim\n"
      },
      {
        run: answering([ok(JSON.stringify(read)), message(check)], []),
        choices
      }
    );
    expect(noBunk.text).toContain(
      "Not read (1): Avery Madeup, Row 2, Bunk 99 isn't one of your groups: not imported"
    );
    // Beside the can't-tell-apart refusal too, as the screen shows both.
    const apart = await call(
      "import_choices",
      {
        ...input,
        csv_text:
          "Camper,Bunk,Choice 1,Choice 2\nAvery Madeup,Bunk 1,Swim,Art\nAvery Madeup,Bunk 2,Art,Swim\nCasey Madeup,Bunk 99,Art,Swim\n"
      },
      {
        run: answering([ok(JSON.stringify(read)), message(check)], []),
        choices
      }
    );
    expect(apart.ok).toBe(false);
    expect(apart.text).toContain("send different_campers");
    expect(apart.text).toContain(
      "Not read (1): Casey Madeup, Row 4, Bunk 99 isn't one of your groups: not imported"
    );
    const asked = JSON.parse(seen[1].stdin);
    expect(asked.save).toBeUndefined();
    expect(asked.request).toMatchObject({
      seasonId: "s1",
      electiveSetId: "e1",
      weekId: "w2",
      scheduleId: "m2",
      fileName: "choices.csv"
    });
    expect(
      asked.request.campers.map((c) => [
        c.name,
        c.groupId,
        c.choices.map((x) => x.a)
      ])
    ).toEqual([
      ["Avery Madeup", "g1", ["a1", "a2"]],
      ["Casey Madeup", "g2", ["a2", "a1"]]
    ]);

    const stale = await call(
      "import_choices",
      { ...input, save: true, seen: "3" },
      {
        run: answering([ok(JSON.stringify(read)), message(check)], []),
        choices
      }
    );
    expect(stale).toMatchObject({ ok: false, status: 409 });

    const savedSeen = [];
    const done = await call(
      "import_choices",
      { ...input, save: true, seen: "none" },
      {
        run: answering(
          [
            ok(JSON.stringify(read)),
            message(check),
            message({
              campers: 2,
              added: 2,
              runName: "Chugim · Week 2",
              runId: "r1"
            })
          ],
          savedSeen
        ),
        choices
      }
    );
    expect(done).toMatchObject({
      ok: true,
      text: 'Imported 2 campers to "Chugim · Week 2": 2 new.'
    });
    expect(JSON.parse(savedSeen[2].stdin).save).toBe(true);
    // Word walk W6: a hand change kept and an activity added are said, as the screen's done lines.
    const keptAndAdded = await call(
      "import_choices",
      { ...input, save: true, seen: "none" },
      {
        run: answering(
          [
            ok(JSON.stringify(read)),
            message(check),
            message({
              campers: 2,
              added: 1,
              handKept: 1,
              activitiesAdded: 1,
              runName: "Chugim · Week 2",
              runId: "r1"
            })
          ],
          []
        ),
        choices
      }
    );
    expect(keptAndAdded.text).toBe(
      'Imported 2 campers to "Chugim · Week 2": 1 new; 1 changed by hand: kept; 1 added as activity.'
    );

    // A week with no schedule yet: said as the screen says it, with the step to take, never a
    // list of none to pick from.
    const unbuilt = await call("import_choices", input, {
      run: answering(
        [
          ok(
            JSON.stringify({ ...read, setup: { ...read.setup, schedules: [] } })
          )
        ],
        []
      ),
      choices
    });
    expect(unbuilt).toMatchObject({
      ok: false,
      text: `Build Week 2 first. Nothing was imported. ${DECIDES}`
    });
    // ELECT-2.5: a saved version (last year's imported one) is never the week's schedule: the
    // refusal says to restore it or build the week, and nothing is offered to pick.
    const onlyVersion = await call("import_choices", input, {
      run: answering(
        [
          ok(
            JSON.stringify({
              ...read,
              setup: {
                ...read.setup,
                schedules: [
                  {
                    Id: "v2",
                    [S.Week]: "w2",
                    [S.Program]: "p1",
                    [S.Origin]: "Imported",
                    [S.Status]: "Version"
                  }
                ]
              }
            })
          )
        ],
        []
      ),
      choices
    });
    expect(onlyVersion).toMatchObject({
      ok: false,
      text: `Restore a saved version or build Week 2 first. Nothing was imported. ${DECIDES}`
    });
    // A week with its Generated Schedule both drafted and published: the two are named apart,
    // as the screen's list names them, never both "Generated Schedule" (UX pass 2026-11-10).
    const generated = {
      [S.Week]: "w2",
      [S.Origin]: "Generated",
      [S.Program]: "p1"
    };
    const both = await call("import_choices", input, {
      run: answering(
        [
          ok(
            JSON.stringify({
              ...read,
              setup: {
                ...read.setup,
                schedules: [
                  { ...generated, Id: "g2", [S.Status]: "Draft" },
                  { ...generated, Id: "g3", [S.Status]: "Published" }
                ]
              }
            })
          )
        ],
        []
      ),
      choices
    });
    expect(both).toMatchObject({
      ok: false,
      text: `Say which schedule (schedule). The schedules: Generated Schedule, Generated Schedule · Published. ${DECIDES}`
    });
  });

  // ELECT-2.11
  it("importChoicesCountsDayOneFromThisCamp: a sheet's Day 1 is this camp's first day, whatever camp was read before", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const choices = async () => ({
      ...require(`${LWC}/importEngine/importEngine.js`),
      ...require(`${LWC}/choicesReader/choicesReader.js`),
      ...require(`${LWC}/choicesImport/review.js`),
      ...require(`${LWC}/terms/terms.js`),
      ...require(`${LWC}/schema/schema.js`)
    });
    const { FIELD } = require(`${LWC}/schema/schema.js`);
    const { countDaysFrom } = require(`${LWC}/dayNames/dayNames.js`);
    const P = FIELD.Program;
    const S = FIELD.Schedule;
    // A camp running Sunday to Thursday: its Day 1 is Sunday.
    const read = {
      season: "Summer 2027",
      setup: {
        season: { Id: "s1" },
        labels: [],
        weeks: [{ Id: "w2", Name: "Week 2" }],
        programs: [
          {
            program: {
              Id: "p1",
              Name: "Main",
              [P.Sunday]: true,
              [P.Monday]: true,
              [P.Tuesday]: true,
              [P.Wednesday]: true,
              [P.Thursday]: true
            },
            divisions: [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [{ Id: "g1", Name: "Bunk 1" }]
              }
            ]
          }
        ],
        schedules: [
          {
            Id: "m2",
            [S.Week]: "w2",
            [S.Status]: "Draft",
            [S.Origin]: "Manual",
            [S.Program]: "p1"
          }
        ],
        activities: [{ Id: "a1", Name: "Swim" }],
        electives: {}
      },
      situation: {
        sets: [{ id: "e1", name: "Chugim", activityIds: ["a1"] }],
        runs: [],
        answers: []
      }
    };
    const ok = (body) =>
      `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
    const check = {
      runId: null,
      runName: null,
      runRevision: null,
      isFinal: false,
      known: 0,
      added: 1,
      handChanged: [],
      differs: [],
      renamed: [],
      notOnSheet: 0
    };
    const seen = [];
    const answers = [
      ok(JSON.stringify(read)),
      ok(JSON.stringify({ message: JSON.stringify(check) }))
    ];
    // Another camp, read before in this process, starts on Monday.
    countDaysFrom(1);
    const review = await call(
      "import_choices",
      {
        season: "Summer 2027",
        elective_set: "Chugim",
        week: "Week 2",
        file_name: "days.csv",
        csv_text:
          "Camper,Bunk,Day,Period,Rank,Activity\nAvery Madeup,Bunk 1,Day 1,Period 1,1,Swim\n"
      },
      {
        run: async (args, stdin) => {
          seen.push({ args, stdin });
          return answers.shift();
        },
        choices
      }
    );
    expect(review.ok).toBe(true);
    const asked = JSON.parse(seen[1].stdin);
    expect(asked.request.campers[0].choices[0]).toMatchObject({
      n: "Swim",
      d: "Sunday",
      p: "Period 1"
    });
    // The review, which saves nothing: the proof is the save below.
    const reviewed = door.calls().at(-1);
    expect({ sent: reviewed.sent, told: reviewed.told }).toEqual({
      sent: [
        ["GET", "/services/apexrest/v1/import_choices?season=Summer+2027"],
        [
          "POST",
          "/services/apexrest/v1/import_choices",
          {
            season: "Summer 2027",
            request: {
              seasonId: "s1",
              electiveSetId: "e1",
              weekId: "w2",
              scheduleId: "m2",
              fileName: "days.csv",
              fingerprint:
                "b2d55b099366794b427b5863eed99df17b2658a03a4b9e02c19b26aebd2fba32",
              runRevision: null,
              addActivities: [],
              remember: {},
              campers: [
                {
                  key: "name:averymadeup",
                  row: 2,
                  name: "Avery Madeup",
                  camperNumber: null,
                  comment: null,
                  groupId: "g1",
                  divisionId: null,
                  choices: [
                    {
                      n: "Swim",
                      a: "a1",
                      r: 1,
                      k: "ranked",
                      d: "Sunday",
                      p: "Period 1"
                    }
                  ]
                }
              ]
            }
          }
        ]
      ],
      told: [
        'Review of days.csv for Chugim in Week 2 (Manual Build), as the Elective Seats screen\'s Import Choices shows it. Nothing is imported yet.\n- 1 camper: 1 new\nReady to import. To import it, send the same file and answers with save: true and seen: "none".',
        "Season used: Summer 2027."
      ]
    });

    // The save: the same file with save: true and the seen the review gave.
    const done = {
      campers: 1,
      added: 1,
      handKept: 0,
      activitiesAdded: 0,
      runName: "Chugim, Week 2"
    };
    answers.push(
      ok(JSON.stringify(read)),
      ok(JSON.stringify({ message: JSON.stringify(check) })),
      ok(JSON.stringify({ message: JSON.stringify(done) }))
    );
    await call(
      "import_choices",
      {
        season: "Summer 2027",
        elective_set: "Chugim",
        week: "Week 2",
        file_name: "days.csv",
        csv_text:
          "Camper,Bunk,Day,Period,Rank,Activity\nAvery Madeup,Bunk 1,Day 1,Period 1,1,Swim\n",
        save: true,
        seen: "none"
      },
      {
        run: async (args, stdin) => {
          seen.push({ args, stdin });
          return answers.shift();
        },
        choices
      }
    );
    door.shows("import_choices", {
      sent: [
        ["GET", "/services/apexrest/v1/import_choices?season=Summer+2027"],
        [
          "POST",
          "/services/apexrest/v1/import_choices",
          { season: "Summer 2027", request: asked.request }
        ],
        [
          "POST",
          "/services/apexrest/v1/import_choices",
          { season: "Summer 2027", request: asked.request, save: true }
        ]
      ],
      told: [
        'Imported 1 camper to "Chugim, Week 2": 1 new.',
        "Season used: Summer 2027."
      ]
    });
  });

  // ELECT-2.7 (Greg 2026-11-21): two campers may share a name; the AI answers as the screen.
  it("twoCampersMayShareAName: rows the person calls different campers come in as two, and a name two campers have is asked by row", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const choices = async () => ({
      ...require(`${LWC}/importEngine/importEngine.js`),
      ...require(`${LWC}/choicesReader/choicesReader.js`),
      ...require(`${LWC}/choicesImport/review.js`),
      ...require(`${LWC}/terms/terms.js`),
      ...require(`${LWC}/schema/schema.js`)
    });
    const { FIELD } = require(`${LWC}/schema/schema.js`);
    const S = FIELD.Schedule;
    const read = {
      season: "Summer 2027",
      setup: {
        season: { Id: "s1" },
        labels: [],
        weeks: [{ Id: "w2", Name: "Week 2" }],
        programs: [
          {
            program: { Id: "p1", Name: "Main" },
            divisions: [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [
                  { Id: "g1", Name: "Bunk 1" },
                  { Id: "g2", Name: "Bunk 2" }
                ]
              }
            ]
          }
        ],
        schedules: [
          {
            Id: "m2",
            [S.Week]: "w2",
            [S.Status]: "Draft",
            [S.Origin]: "Manual",
            [S.Program]: "p1"
          }
        ],
        activities: [
          { Id: "a1", Name: "Swim" },
          { Id: "a2", Name: "Art" }
        ],
        electives: {}
      },
      situation: {
        sets: [{ id: "e1", name: "Chugim", activityIds: ["a1", "a2"] }],
        runs: [],
        answers: []
      }
    };
    const check = {
      runId: null,
      runName: null,
      runRevision: null,
      isFinal: false,
      known: 0,
      added: 2,
      handChanged: [],
      differs: [],
      renamed: [],
      notOnSheet: 0
    };
    const input = {
      season: "Summer 2027",
      elective_set: "Chugim",
      week: "Week 2",
      file_name: "choices.csv",
      csv_text:
        "Camper,Bunk,Choice 1,Choice 2\nAvery Madeup,Bunk 1,Swim,Art\nCasey Madeup,Bunk 2,Art,Swim\n"
    };
    const answering = (answers, seen) => async (args, stdin) => {
      seen.push({ args, stdin });
      return answers.shift();
    };
    const ok = (body) =>
      `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
    const message = (o) => ok(JSON.stringify({ message: JSON.stringify(o) }));
    const twoNoas =
      "Camper,Bunk,Choice 1,Choice 2\nNoa Madeup,Bunk 1,Swim,Art\nNoa Madeup,Bunk 2,Art,Swim\n";
    const noas = { ...input, csv_text: twoNoas };

    // Not said: refused as the screen refuses, saying how to answer.
    const notSaid = await call("import_choices", noas, {
      run: answering([ok(JSON.stringify(read))], []),
      choices
    });
    expect(notSaid.ok).toBe(false);
    expect(notSaid.text).toContain(
      'If they are different campers, send different_campers: ["Noa Madeup"].'
    );

    // Said: each row is its own camper; the season already has one Noa, so each row is asked.
    const asking = {
      ...check,
      added: 0,
      whichCamper: [0, 1].map((index) => ({
        index,
        row: index + 2,
        choices: [{ id: "c7", label: "Noa Madeup, Bunk 1" }]
      }))
    };
    const seen = [];
    const review = await call(
      "import_choices",
      { ...noas, different_campers: ["noa madeup"] },
      {
        run: answering([ok(JSON.stringify(read)), message(asking)], seen),
        choices
      }
    );
    expect(review.ok).toBe(true);
    expect(
      JSON.parse(seen[1].stdin).request.campers.map((c) => [
        c.name,
        c.apart,
        c.groupId
      ])
    ).toEqual([
      ["Noa Madeup", true, "g1"],
      ["Noa Madeup", true, "g2"]
    ]);
    expect(review.text).toContain(
      '- Row 2, Noa Madeup: "Noa Madeup, Bunk 1", or "new"'
    );
    expect(review.text).toContain("Not ready to import");

    // Unanswered, nothing is saved.
    const early = await call(
      "import_choices",
      { ...noas, different_campers: ["Noa Madeup"], save: true, seen: "none" },
      {
        run: answering([ok(JSON.stringify(read)), message(asking)], []),
        choices
      }
    );
    expect(early.ok).toBe(false);
    expect(early.text).toContain("Nothing was imported.");

    // Answered by row: the request carries the camper chosen and a new one.
    const savedSeen = [];
    const done = await call(
      "import_choices",
      {
        ...noas,
        different_campers: ["Noa Madeup"],
        which_camper: { 2: "Noa Madeup, Bunk 1", 3: "new" },
        save: true,
        seen: "none"
      },
      {
        run: answering(
          [
            ok(JSON.stringify(read)),
            message(asking),
            message({ ...asking, added: 1, known: 1 }),
            message({
              campers: 2,
              added: 1,
              runName: "Chugim · Week 2",
              runId: "r1"
            })
          ],
          savedSeen
        ),
        choices
      }
    );
    expect(done.ok).toBe(true);
    expect(
      JSON.parse(savedSeen[3].stdin).request.campers.map((c) => [
        c.camperId,
        c.newCamper
      ])
    ).toEqual([
      ["c7", undefined],
      [undefined, true]
    ]);
  });

  // API-1.117a (Greg 2026-11-15, AI = screen)
  it("bringInChoicesStartsAsTheScreenStarts: a new name starts at the screen's answer and only an answer that differs is remembered; the file's fingerprint is the screen's", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const choices = async () => ({
      ...require(`${LWC}/importEngine/importEngine.js`),
      ...require(`${LWC}/choicesReader/choicesReader.js`),
      ...require(`${LWC}/choicesImport/review.js`),
      ...require(`${LWC}/terms/terms.js`),
      ...require(`${LWC}/schema/schema.js`)
    });
    const { FIELD } = require(`${LWC}/schema/schema.js`);
    const S = FIELD.Schedule;
    const read = {
      season: "Summer 2027",
      setup: {
        season: { Id: "s1" },
        labels: [],
        weeks: [{ Id: "w2", Name: "Week 2" }],
        programs: [
          {
            program: { Id: "p1", Name: "Main" },
            divisions: [
              {
                division: { Id: "d1", Name: "Juniors" },
                groups: [{ Id: "g1", Name: "Bunk 1" }]
              }
            ]
          }
        ],
        schedules: [
          {
            Id: "m2",
            [S.Week]: "w2",
            [S.Status]: "Draft",
            [S.Origin]: "Manual",
            [S.Program]: "p1"
          }
        ],
        activities: [
          { Id: "a1", Name: "Pottery" },
          { Id: "a2", Name: "Art" }
        ],
        electives: {}
      },
      situation: {
        sets: [{ id: "e1", name: "Chugim", activityIds: ["a1", "a2"] }],
        runs: [],
        answers: []
      }
    };
    const check = {
      runId: null,
      runName: null,
      runRevision: null,
      isFinal: false,
      known: 0,
      added: 1,
      handChanged: [],
      differs: [],
      renamed: [],
      notOnSheet: 0
    };
    const csv =
      "Camper,Bunk,Choice 1,Choice 2,Choice 3\nAvery Madeup,Bunk 1,Pottery Wheel,Drama,Art\n";
    const input = {
      season: "Summer 2027",
      elective_set: "Chugim",
      week: "Week 2",
      file_name: "choices.csv",
      csv_text: csv
    };
    const ok = (body) =>
      `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
    const message = (o) => ok(JSON.stringify({ message: JSON.stringify(o) }));
    const sentWith = async (extra) => {
      const seen = [];
      const answers = [ok(JSON.stringify(read)), message(check)];
      const said = await call(
        "import_choices",
        { ...input, ...extra },
        {
          run: async (args, stdin) => {
            seen.push(stdin);
            return answers.shift();
          },
          choices
        }
      );
      return { said, request: JSON.parse(seen[1]).request };
    };

    // No answers: nothing is held back; each name is at the screen's start, nothing remembered.
    const plain = await sentWith({});
    expect(plain.said.ok).toBe(true);
    expect(plain.said.text).toContain(
      '- "Pottery Wheel": same as Pottery (the screen\'s start)'
    );
    expect(plain.said.text).toContain(
      '- "Drama": added as an activity (How often 0) (the screen\'s start)'
    );
    expect(plain.request.remember).toEqual({});
    expect(plain.request.addActivities).toEqual(["Drama"]);
    expect(
      plain.request.campers[0].choices.map((c) => c.a || `add ${c.add}`)
    ).toEqual(["a1", "add Drama", "a2"]);
    // The screen's fingerprint: the SHA-256 of the file's bytes, here the text sent.
    expect(plain.request.fingerprint).toBe(
      require("crypto").createHash("sha256").update(csv, "utf8").digest("hex")
    );

    // The person says yes to the screen's starts: still nothing remembered, as on the screen.
    const accepted = await sentWith({
      answers: { "Pottery Wheel": "same:Pottery", Drama: "add" }
    });
    expect(accepted.request.remember).toEqual({});

    // An answer that differs from the start is the person's own and is remembered.
    const changed = await sentWith({
      answers: { "Pottery Wheel": "leave", Drama: "same:Art" }
    });
    expect(changed.said.text).toContain(
      '- "Pottery Wheel": left out (as answered)'
    );
    expect(changed.request.remember).toEqual({
      "choiceName|potterywheel": "leave",
      "choiceName|drama": "same|Art"
    });
    expect(changed.request.addActivities).toEqual([]);

    // Rows with no file bytes: no fingerprint, as the screen saves none when it can't hash.
    const rows = await sentWith({
      csv_text: undefined,
      sheets: [
        {
          name: "Sheet1",
          rows: csv
            .trim()
            .split("\n")
            .map((l) => l.split(","))
        }
      ]
    });
    expect(rows.request.fingerprint).toBeNull();
  });

  // API-1.98, API-1.99
  it("lastYearAsksTheScreensQuestionsAndMatchesItsBlocks: every question the screen asks is said with its choices and answered by choice, and a setup's times are read as the screen reads them, so its time blocks are matched, not added again", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const imports = async () =>
      importModules({
        engine: require(`${LWC}/importEngine/importEngine.js`),
        lists: require(`${LWC}/lists/lists.js`),
        table: require(`${LWC}/listImport/table.js`),
        listFlow: require(`${LWC}/listImport/flow.js`),
        terms: require(`${LWC}/terms/terms.js`),
        screens: require(`${LWC}/screens/screens.js`),
        remembered: require(`${LWC}/remembered/remembered.js`),
        patterns: require(`${LWC}/patterns/patterns.js`),
        choices: require(`${LWC}/choicesReader/choicesReader.js`),
        flow: require(`${LWC}/importScreen/flow.js`),
        summary: require(`${LWC}/importScreen/summary.js`),
        fromFile: require(`${LWC}/specialSchedule/fromFile.js`)
      });
    const m = await imports();
    const name = "maple-grove-2026-all-camp.xlsx";
    const { sheets } = m.workbookFile(
      require("xlsx"),
      name,
      fs.readFileSync(
        path.resolve(__dirname, "../../docs/samples/import", name)
      )
    );
    const files = [{ file_name: name, sheets }];
    const weeks = [
      {
        Id: "w1",
        Name: "Week 1",
        StartDate__c: "2027-06-28",
        EndDate__c: "2027-07-02"
      },
      {
        Id: "w2",
        Name: "Week 2",
        StartDate__c: "2027-07-05",
        EndDate__c: "2027-07-09"
      }
    ];
    const empty = {
      season: { Id: "a00000000000001AAA", Name: "Summer 2027" },
      weeks,
      weekExceptions: [],
      programs: [],
      activities: [],
      locations: [],
      locationTypes: [],
      schedules: [],
      labels: [],
      electives: { sets: [], offerings: [], linkedChoices: [] }
    };
    const send = async (setup, input, remembered = []) => {
      const sent = [];
      const read = JSON.stringify({
        season: "Summer 2027",
        setup,
        answers: remembered,
        imported: {},
        seen: "s1"
      });
      const queue = [
        `HTTP/1.1 200\n\n${read}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: JSON.stringify({ added: {}, changed: {}, removed: {}, leftAsIs: [], openNotKept: 0 }) })}`
      ];
      const done = await call(
        "import_last_year",
        { season: "Summer 2027", files, ...input },
        {
          run: async (args, stdin) => {
            sent.push({ args, stdin });
            return queue.shift();
          },
          imports
        }
      );
      return { done, sent };
    };

    // API-1.98: the screen's questions, each with its choices, as the screen asks them.
    const review = await send(empty, {});
    const similar = "similar|activity|music|musik|Music|Musik";
    expect(review.done.text).toContain(
      `[id "${similar}"] Are “Music” and “Musik” the same activity? Answer with "a" = Same: call it “Music”, "b" = Same: call it “Musik”, "different" = Different: keep both, "leave_out" = Leave it out for now.`
    );
    expect(review.done.text).toContain(
      `Which week is last year's schedule? Answer with "Week 1" = Week 1 (starts Jun 28), "Week 2" = Week 2 (starts Jul 5), "leave_out" = Leave it out for now.`
    );
    // An answer the camp gave before reads as the screen says it: Answered as before.
    const before = await send(empty, {}, [
      { key: "week|the file's week", answer: "Week 1" }
    ]);
    expect(before.done.text).toContain(
      `Which week is last year's schedule? Answer with "Week 1" = Week 1 (starts Jun 28), "Week 2" = Week 2 (starts Jul 5), "leave_out" = Leave it out for now. Answered: Week 1 (starts Jun 28) (Answered as before).`
    );
    // Answered by choice, the save keeps last year's week as a version, as the screen's does.
    const answers = { [similar]: "a", "week|the file's week": "Week 1" };
    const answered = await send(empty, { answers });
    expect(answered.done.text).toContain(
      "Last year's schedule: Week 1 (Main), kept as a version"
    );
    expect(answered.done.text).toMatch(/Ready to save: Add\./);
    const saved = await send(empty, { answers, save: true, seen: "s1" });
    const plan = JSON.parse(JSON.parse(saved.sent[1].stdin).plan);
    expect(plan.open).toEqual([]);
    expect(plan.versions.map((v) => v.weekId)).toEqual(["w1"]);

    // API-1.99: a second import into the setup the first made: its time blocks come from the web
    // address as "09:00:00.000Z" (the screen gets milliseconds) and are matched, not added again.
    const at = (h, min) =>
      `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00.000Z`;
    const blocks = [
      ["Period 1", 9, 0, 9, 50],
      ["Period 2", 10, 0, 10, 50],
      ["Period 3", 11, 0, 11, 50],
      ["Lunch", 12, 0, 13, 0],
      ["Period 4", 13, 10, 14, 0],
      ["Period 5", 14, 10, 15, 0],
      ["Period 6", 15, 10, 16, 0]
    ].map(([n, h1, m1, h2, m2], i) => ({
      Id: `tb${i + 1}`,
      Name: n,
      StartTime__c: at(h1, m1),
      EndTime__c: at(h2, m2),
      SortOrder__c: i + 1
    }));
    const days = [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday"
    ];
    const program = { Id: "p1", Name: "Main" };
    days.forEach((d, i) => {
      program[`${d}__c`] = i < 5;
    });
    const bunks = (did, dname, names) => ({
      division: { Id: did, Name: dname, SortOrder__c: 1 },
      groups: names.map((g, i) => ({
        Id: `${did}g${i}`,
        Name: g,
        SortOrder__c: i + 1
      }))
    });
    const second = await send(
      {
        ...empty,
        programs: [
          {
            program,
            timeBlocks: blocks,
            divisions: [
              bunks("d1", "Juniors", ["Bunk 1", "Bunk 2", "Bunk 3"]),
              bunks("d2", "Seniors", ["Bunk 4", "Bunk 5", "Bunk 6"])
            ],
            fixedActivities: [],
            recurringActivities: []
          }
        ]
      },
      { answers }
    );
    const comes = second.done.text
      .split("\n")
      .find((l) => l.startsWith("Comes in:"));
    expect(comes).toBeDefined();
    expect(comes).not.toMatch(/time block/);
    expect(comes).not.toMatch(/group|division|program/);
  });

  // API-1.84, API-1.85, API-1.144
  it("lastYearAndSpecialFilesAsTheScreens: Import last year reviews with the screen's own steps and saves its own plan only with the seen; a special schedule's file is read with its page's own module", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const imports = async () =>
      importModules({
        engine: require(`${LWC}/importEngine/importEngine.js`),
        lists: require(`${LWC}/lists/lists.js`),
        table: require(`${LWC}/listImport/table.js`),
        listFlow: require(`${LWC}/listImport/flow.js`),
        terms: require(`${LWC}/terms/terms.js`),
        screens: require(`${LWC}/screens/screens.js`),
        remembered: require(`${LWC}/remembered/remembered.js`),
        patterns: require(`${LWC}/patterns/patterns.js`),
        choices: require(`${LWC}/choicesReader/choicesReader.js`),
        flow: require(`${LWC}/importScreen/flow.js`),
        summary: require(`${LWC}/importScreen/summary.js`),
        fromFile: require(`${LWC}/specialSchedule/fromFile.js`)
      });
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
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    const activities = ["Archery", "Swim", "Arts"];
    const files = ["Bunk 1", "Bunk 2"].map((g, gi) => ({
      file_name: `Camp - ${g}.csv`,
      csv_text: [
        ["Time", ...days],
        ...[
          "Period 1 9:00-9:45",
          "Period 2 9:50-10:35",
          "Lunch 11:30-12:15"
        ].map((b, bi) => [
          b,
          ...days.map((_, d) =>
            bi === 2 ? "Lunch" : activities[(gi + d + bi) % 3]
          )
        ])
      ]
        .map((r) => r.join(","))
        .join("\n")
    }));
    const read = JSON.stringify({
      season: "Summer 2026",
      setup,
      answers: [],
      imported: {},
      seen: "s1"
    });
    const send = async (input) => {
      const sent = [];
      const queue = [
        `HTTP/1.1 200\n\n${read}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: JSON.stringify({ added: { Group: 2 }, changed: {}, removed: {}, leftAsIs: [], openNotKept: 0, weeksFollowed: "Week 1 and Week 2 now run Monday to Saturday." }) })}`
      ];
      const done = await call("import_last_year", input, {
        run: async (args, stdin) => {
          sent.push({ args, stdin });
          return queue.shift();
        },
        imports
      });
      return { done, sent };
    };
    const review = await send({ season: "Summer 2026", files });
    expect(review.sent).toHaveLength(1);
    expect(review.sent[0].args[3]).toBe(
      "/services/apexrest/v1/import_last_year?season=Summer+2026"
    );
    expect(review.done.text).toMatch(/Ready to save: Add\./);
    expect(review.done.text).toContain('seen: "s1"');
    const stale = await send({
      season: "Summer 2026",
      files,
      save: true,
      seen: "s0"
    });
    expect(stale.done.status).toBe(409);
    expect(stale.sent).toHaveLength(1);
    const saved = await send({
      season: "Summer 2026",
      files,
      save: true,
      seen: "s1"
    });
    expect(saved.sent[1].args[3]).toBe(
      "/services/apexrest/v1/import_last_year"
    );
    // WEEK-2.7: how the weeks followed a program's new days is said with what was saved.
    expect(saved.done.text).toContain(
      "Week 1 and Week 2 now run Monday to Saturday."
    );
    // The screen's own plan, from its own steps.
    const m = await imports();
    const t = m.buildTerms([]);
    const flow = {
      files: files.map((f) => m.csvFile(f.file_name, f.csv_text)),
      setup,
      terms: t,
      layouts: {},
      imported: [],
      inUse: {},
      versionUses: {}
    };
    let state = m.recomputed(flow, {}, {});
    state = m.appliedOnItsOwn(flow, state, {
      savedRows: [],
      remembered: {},
      autoUndone: []
    });
    state = m.recomputed(flow, state.answers, state.autoApplied);
    const plan = m.savePlan(flow, state.proposal, state.answers, {
      autoApplied: state.autoApplied,
      savedRows: [],
      remembered: {}
    });
    expect(JSON.parse(saved.sent[1].stdin)).toEqual({
      season: "Summer 2026",
      seen: "s1",
      plan: JSON.stringify(plan)
    });
    expect(saved.done.text).toMatch(/^Added 2 groups\./);

    // API-1.144: the last import's questions left for later, with the very files it read.
    const openRead = JSON.stringify({
      ...JSON.parse(read),
      open_files: JSON.stringify(flow.files)
    });
    const reopenSent = [];
    const reopened = await call(
      "import_last_year",
      { season: "Summer 2026", open_questions: true },
      {
        run: async (args, stdin) => {
          reopenSent.push({ args, stdin });
          return `HTTP/1.1 200\n\n${openRead}`;
        },
        imports
      }
    );
    expect(reopenSent[0].args[3]).toBe(
      "/services/apexrest/v1/import_last_year?season=Summer+2026&open_questions=true"
    );
    // The same review; only the way back names open_questions, since the AI never had the files.
    expect(reopened.text).toBe(
      review.done.text.replace(
        "send the review again with the same files",
        "send the review again with open_questions: true (no files)"
      )
    );
    expect(reopened.text).not.toBe(review.done.text);
    // Add saves them as a second import of the same files: the save is the plain one.
    const reopenSaved = [];
    await call(
      "import_last_year",
      { season: "Summer 2026", open_questions: true, save: true, seen: "s1" },
      {
        run: async (args, stdin) => {
          reopenSaved.push({ args, stdin });
          return reopenSaved.length === 1
            ? `HTTP/1.1 200\n\n${openRead}`
            : `HTTP/1.1 200\n\n${JSON.stringify({ message: JSON.stringify({ added: { Group: 2 }, changed: {}, removed: {}, leftAsIs: [], openNotKept: 0 }) })}`;
        },
        imports
      }
    );
    expect(reopenSaved[1].args[3]).toBe(
      "/services/apexrest/v1/import_last_year"
    );
    expect(JSON.parse(reopenSaved[1].stdin)).toEqual(
      JSON.parse(saved.sent[1].stdin)
    );
    const both = await send({
      season: "Summer 2026",
      files,
      open_questions: true
    });
    expect(both.done.ok).toBe(false);
    expect(both.sent).toHaveLength(0);

    // A special schedule's file: read with the page's own module, sent with what was seen.
    expect(byName("import_special_schedule").inputSchema.required).toEqual([
      "special",
      "seen",
      "file_name"
    ]);
    const special = [];
    const csvText =
      "Time,Blue,Gold\n9:00-9:45,Tug of war,Relay race\n9:50-11:20,Relay race,";
    await call(
      "import_special_schedule",
      {
        season: "Summer 2026",
        special: "Color War",
        seen: "4",
        file_name: "cw.csv",
        csv_text: csvText
      },
      {
        run: sfAnswering(200, JSON.stringify({ message: "Imported" }), special),
        imports
      }
    );
    const { pages } = m.pagesOf(m.csvFile("cw.csv", csvText));
    const { imported, noTimes, places } = m.planFromPage(pages[0]);
    expect(special[0].args[3]).toBe(
      "/services/apexrest/v1/import_special_schedule"
    );
    expect(JSON.parse(special[0].stdin)).toEqual({
      season: "Summer 2026",
      special: "Color War",
      seen: "4",
      file_name: "cw.csv",
      blocks: imported.blocks,
      columns: imported.columns,
      no_times: noTimes,
      places,
      page_count: 1,
      replace_edited: false
    });
    // Replacing what the person changed asks first: the person's yes goes as Shoresh's confirm.
    const replacing = [];
    await call(
      "import_special_schedule",
      {
        season: "Summer 2026",
        special: "Color War",
        seen: "4",
        file_name: "cw.csv",
        csv_text: csvText,
        replace_edited: true,
        confirm: "abc123"
      },
      {
        run: async (args, stdin) => {
          replacing.push({ args, stdin });
          return `HTTP/1.1 200\n\n${JSON.stringify(
            JSON.parse(stdin).confirm
              ? { message: "Imported" }
              : {
                  message: "Nothing has been done yet.",
                  preview: "This replaces what you changed.",
                  confirm: "abc123"
                }
          )}`;
        },
        answer: "yes",
        imports
      }
    );
    // Asked first without the AI's confirm; the person's Yes sends Shoresh's, once.
    expect(replacing).toHaveLength(2);
    expect(JSON.parse(replacing[0].stdin)).toEqual({
      ...JSON.parse(special[0].stdin),
      replace_edited: true
    });
    expect(JSON.parse(replacing[1].stdin)).toEqual({
      ...JSON.parse(special[0].stdin),
      replace_edited: true,
      confirm: "abc123"
    });
    expect(byName("import_special_schedule").description).toMatch(
      /Shoresh asks first/
    );
    door.shows("import_last_year", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/import_last_year?season=Summer+2026&open_questions=true"
        ],
        [
          "POST",
          "/services/apexrest/v1/import_last_year",
          {
            season: "Summer 2026",
            seen: "s1",
            plan: '{"seasonId":"a00000000000001AAA","files":"Camp - Bunk 1.csv, Camp - Bunk 2.csv","open":[],"remember":[],"forget":[],"numberDays":false,"fillWeeks":[],"versions":[],"specialDays":[],"removals":[],"programs":[{"key":"P0","id":null,"name":"Main","days":["Monday","Tuesday","Wednesday","Thursday","Friday"],"sortOrder":1}],"timeBlocks":[{"key":"B|P0|540-585","id":null,"programKey":"P0","name":"Period 1","start":"09:00","end":"09:45","partOfDay":"Morning","sortOrder":1},{"key":"B|P0|590-635","id":null,"programKey":"P0","name":"Period 2","start":"09:50","end":"10:35","partOfDay":"Morning","sortOrder":2},{"key":"B|P0|690-735","id":null,"programKey":"P0","name":"Lunch","start":"11:30","end":"12:15","partOfDay":"Morning","sortOrder":3}],"divisions":[{"key":"N|P0|Bunk 1","id":null,"programKey":"P0","name":"Bunk 1","sortOrder":1,"noDivision":true},{"key":"N|P0|Bunk 2","id":null,"programKey":"P0","name":"Bunk 2","sortOrder":2,"noDivision":true}],"groups":[{"key":"G|Bunk 1","id":null,"divisionKey":"N|P0|Bunk 1","name":"Bunk 1","sortOrder":1},{"key":"G|Bunk 2","id":null,"divisionKey":"N|P0|Bunk 2","name":"Bunk 2","sortOrder":2}],"locations":[],"activities":[{"key":"A|Archery","id":null,"name":"Archery","length":1,"min":3,"max":3,"groupsAtOnce":1,"locationKey":null,"who":[],"sortOrder":1},{"key":"A|Arts","id":null,"name":"Arts","length":1,"min":3,"max":4,"groupsAtOnce":1,"locationKey":null,"who":[],"sortOrder":2},{"key":"A|Swim","id":null,"name":"Swim","length":1,"min":3,"max":4,"groupsAtOnce":1,"locationKey":null,"who":[],"sortOrder":3}],"fixedActivities":[{"key":"F|P0|Lunch","id":null,"programKey":"P0","name":"Lunch","blockKey":"B|P0|690-735","length":1,"locationKey":null}],"recurringActivities":[],"electiveSets":[],"offerings":[],"linkedChoices":[],"guessed":[{"kind":"Activity","key":"A|Archery","fields":["often"]},{"kind":"Activity","key":"A|Arts","fields":["often"]},{"kind":"Activity","key":"A|Swim","fields":["often"]}],"autoApplied":[]}'
          }
        ]
      ],
      told: [
        "Added 2 groups. To undo this import, use undo_import (read_last_imports gives its seen): Shoresh asks the person first.",
        "Season used: Summer 2026."
      ]
    });
    // No: asked, and only the question is sent.
    const declined = [];
    await call(
      "import_special_schedule",
      {
        season: "Summer 2026",
        special: "Color War",
        seen: "4",
        file_name: "cw.csv",
        csv_text: csvText,
        replace_edited: true
      },
      {
        run: sfAnswering(
          200,
          JSON.stringify({
            message: "Nothing has been done yet.",
            preview: "This replaces what you changed.",
            confirm: "abc123"
          }),
          declined
        ),
        answer: "no",
        imports
      }
    );
    expect(declined).toHaveLength(1);
    door.shows("import_special_schedule", {
      no: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/import_special_schedule",
            {
              season: "Summer 2026",
              special: "Color War",
              seen: "4",
              file_name: "cw.csv",
              blocks: [
                { name: "", startTime: "09:00", endTime: "09:45" },
                { name: "", startTime: "09:50", endTime: "11:20" }
              ],
              columns: [
                { name: "Blue", cells: ["Tug of war", "Relay race"] },
                { name: "Gold", cells: ["Relay race", ""] }
              ],
              no_times: [],
              places: 0,
              page_count: 1,
              replace_edited: true
            }
          ]
        ],
        told: [
          "Nothing was done: the person said no on their screen to: This replaces what you changed. Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it."
        ],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nThis replaces what you changed."
      },
      yes: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/import_special_schedule",
            {
              season: "Summer 2026",
              special: "Color War",
              seen: "4",
              file_name: "cw.csv",
              blocks: [
                { name: "", startTime: "09:00", endTime: "09:45" },
                { name: "", startTime: "09:50", endTime: "11:20" }
              ],
              columns: [
                { name: "Blue", cells: ["Tug of war", "Relay race"] },
                { name: "Gold", cells: ["Relay race", ""] }
              ],
              no_times: [],
              places: 0,
              page_count: 1,
              replace_edited: true
            }
          ],
          [
            "POST",
            "/services/apexrest/v1/import_special_schedule",
            {
              season: "Summer 2026",
              special: "Color War",
              seen: "4",
              confirm: "abc123",
              file_name: "cw.csv",
              blocks: [
                { name: "", startTime: "09:00", endTime: "09:45" },
                { name: "", startTime: "09:50", endTime: "11:20" }
              ],
              columns: [
                { name: "Blue", cells: ["Tug of war", "Relay race"] },
                { name: "Gold", cells: ["Relay race", ""] }
              ],
              no_times: [],
              places: 0,
              page_count: 1,
              replace_edited: true
            }
          ]
        ],
        told: ["Imported", "Season used: Summer 2026."],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nThis replaces what you changed."
      }
    });
  });

  it("engineShipsWithTheConnector: Connector carries Generated Schedule's own build module and its counter's modules, unchanged but for where their imports point", () => {
    const {
      engineFiles,
      entriesOf,
      flatName,
      PDFJS_FILES,
      TO
    } = require("../../scripts/build-connect");
    const engine = engineFiles();
    expect(Object.keys(engine)).toContain(flatName("generatedWeek/build.js"));
    expect(
      fs
        .readdirSync(TO)
        .filter((f) => f.endsWith(".mjs") && !PDFJS_FILES[f])
        .sort()
    ).toEqual(Object.keys(engine).sort());
    // pdf.js, which a schedule PDF is read with (INGEST-1.11), ships unchanged.
    for (const [f, built] of Object.entries(PDFJS_FILES)) {
      const shipped = fs.readFileSync(path.join(TO, f));
      const published = fs.readFileSync(
        require.resolve(`pdfjs-dist/legacy/build/${built}`)
      );
      expect([f, shipped.equals(published)]).toEqual([f, true]);
    }
    const lwc = path.resolve(__dirname, "../../force-app/main/default/lwc");
    const unpointed = (text) =>
      text
        .replace(/^import \{ schemaName \} from "[^"]+";\n/, "")
        .replace(
          /^const (\w+) = schemaName\(("[^"]+")\);$/gm,
          (a, n, f) => `import ${n} from "@salesforce/schema/${JSON.parse(f)}";`
        )
        .replace(/ from "[^"]+";$/gm, "")
        .replace(/^import "[^"]+";$/gm, "");
    // The build module, and the counter's own modules a week's checks are read with (API-1.30).
    for (const entry of [
      ...entriesOf("build"),
      ...entriesOf("checks"),
      ...entriesOf("versions")
    ]) {
      const source = fs.readFileSync(path.join(lwc, entry), "utf8");
      expect(unpointed(engine[flatName(entry)])).toBe(unpointed(source));
    }
  });

  it("everyModuleTheConnectorLoadsShips: each screen module a tool family loads is one scripts/build-connect.js ships, and families are the only place modules are loaded", () => {
    const { engineFiles } = require("../../scripts/build-connect");
    const { FAMILIES } = require("../families");
    const shipped = Object.keys(engineFiles());
    const loaded = Object.values(FAMILIES).flatMap((f) => f.modules);
    expect(loaded.length).toBeGreaterThan(10);
    for (const name of loaded) {
      expect([name, shipped.includes(`engine.${name}.mjs`)]).toEqual([
        name,
        true
      ]);
    }
    // No other connector file imports a screen's module itself, so none can slip past.
    for (const f of fs.readdirSync(path.join(__dirname, ".."))) {
      if (!f.endsWith(".js") || f === "families.js") continue;
      const source = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
      expect([f, /engine\.\$\{|import\(/.test(source)]).toEqual([
        f,
        /^pdfPages\.js$/.test(f)
      ]);
    }
  });

  // A capability names its family, and what the family does with it where it does several.
  it("everyToolNamesItsFamily: a tool done by a family names one there is, and a does it has", () => {
    const { FAMILIES } = require("../families");
    const families = CAPABILITIES.filter((c) => c.family);
    expect(families.length).toBe(44);
    for (const c of families) {
      const { handle } = FAMILIES[c.family] ?? {};
      expect([c.name, typeof handle]).toEqual([c.name, "function"]);
      const known = handle.does
        ? handle.does.includes(c.does)
        : c.does === undefined;
      expect([c.name, c.does, known]).toEqual([c.name, c.does, true]);
    }
    // Every family is used, and every one of its does.
    for (const [name, { handle }] of Object.entries(FAMILIES)) {
      const tools = families.filter((c) => c.family === name);
      expect([name, tools.length > 0]).toEqual([name, true]);
      for (const does of handle.does ?? []) {
        expect([name, does, tools.some((c) => c.does === does)]).toEqual([
          name,
          does,
          true
        ]);
      }
    }
  });

  // What an AI sees of every tool stays exactly as it was before the tool families
  // (data/tools-list.json, made from main at 62ba108b): each tool's tools/list entry (name,
  // description, input schema, the week view) and its capability's AI-facing fields, in order.
  // A change to a tool's words or fields updates the fixture in the same change.
  it("toolsAsTheAiSeesThem: the tools/list answer and each capability are as before, in the same order", () => {
    const crypto = require("crypto");
    const hash = (v) =>
      crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
    const FIELDS = [
      "name",
      "api",
      "method",
      "description",
      "onScreen",
      "about",
      "inputSchema",
      "asksFirst",
      "showsWeek",
      "buildAction",
      "localFields",
      "importsWorkbook"
    ];
    const asSeen = (c) =>
      Object.fromEntries(
        FIELDS.filter((f) => c[f] !== undefined).map((f) => [f, c[f]])
      );
    const before = require("./data/tools-list.json");
    expect(
      Object.entries(Object.fromEntries(tools().map((t) => [t.name, hash(t)])))
    ).toEqual(Object.entries(before.tools));
    expect(CAPABILITIES.map((c) => [c.name, hash(asSeen(c))])).toEqual(
      Object.entries(before.capabilities)
    );
  });

  // API-1.22, API-1.23
  it("publishesAndFinalizesAsThePerson: publish_week and finalize_electives send the person's fields to /v1/publish_week and /v1/finalize_electives", async () => {
    const seen = [];
    const published = await call(
      "publish_week",
      { season: "Summer 2026", week: "Week 1", program: "Main" },
      {
        run: sfAnswering(200, '{"message":"Published Week 1."}', seen)
      }
    );
    expect(seen[0].args[3]).toBe("/services/apexrest/v1/publish_week");
    expect(JSON.parse(seen[0].stdin)).toEqual({
      season: "Summer 2026",
      week: "Week 1",
      program: "Main"
    });
    expect(published.text).toBe("Published Week 1.");
    const refused = await call(
      "finalize_electives",
      { season: "Summer 2026", week: "Week 1", elective_set: "Chugim" },
      {
        run: sfAnswering(
          400,
          '{"message":"Not finalized. No seats are assigned yet."}',
          seen
        )
      }
    );
    expect(seen[1].args[3]).toBe("/services/apexrest/v1/finalize_electives");
    expect(JSON.parse(seen[1].stdin)).toEqual({
      season: "Summer 2026",
      week: "Week 1",
      elective_set: "Chugim"
    });
    expect(refused).toEqual({
      ok: false,
      status: 400,
      text: `Not finalized. No seats are assigned yet. ${DECIDES}`
    });
  });

  it("sameNamesBothWays: the MCP tools and the command line take the same names", async () => {
    const init = await handle({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: { protocolVersion: "2099-01-01" }
    });
    expect(init.result.capabilities).toEqual({
      tools: {},
      resources: {},
      extensions: { "io.modelcontextprotocol/ui": {} }
    });
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(
      await handle({ jsonrpc: "2.0", method: "notifications/initialized" })
    ).toBeNull();
    const names = tools()
      .map((t) => t.name)
      .filter((n) => n !== "run_script");
    expect(names).toEqual(CAPABILITIES.map((c) => c.name));
    for (const name of names) {
      const words = [name, "--season", "S", "--week", "W"].slice(
        0,
        byName(name).inputSchema.properties.week ? 5 : 1
      );
      expect(parse(words).name).toBe(name);
    }
    expect(
      parse([
        "read_activity_schedule",
        "--season",
        "Summer 2026",
        "--week",
        "Week 1",
        "--csv",
        "--org",
        "my-camp"
      ])
    ).toEqual({
      name: "read_activity_schedule",
      input: { season: "Summer 2026", week: "Week 1", as_csv: true },
      org: "my-camp"
    });
    expect(() => parse(["delete_everything"])).toThrow(/Usage/);
    expect(orgFrom(["node", "mcp.js", "--org", "a"], {})).toBe("a");
    expect(orgFrom(["node", "mcp.js"], { CONNECTOR_ORG: "b" })).toBe("b");
  });
  // API-1.105
  it("refusalsLeaveItToThePerson: no sentence only an AI hears tells it to change something first", () => {
    // What a smaller AI read as orders (Hermes run 2026-11-02): "Fix it, then finalize", "First
    // choose another location", "Rename one in Shoresh, then ask again". The agent-only sentences
    // (Agent*.cls and the connector's own) may say to read again, never to repair. Shared screen
    // sentences hide their advice from an AI with AgentRefusal (ActivitiesAndLocationsTest).
    const REPAIR =
      /Fix it|then (retry|try again|ask again|finalize|delete|save)|\b(First|Build|Bring|Rename|Assign|Start|Change|Move|Delete|Take) [^.]*\bfirst\b|\binstead\.|Change it (on|there)/;
    const root = path.join(__dirname, "..", "..");
    const classes = path.join(root, "force-app/main/default/classes");
    const sources = [
      ...fs
        .readdirSync(classes)
        .filter(
          (f) =>
            (/^Agent.*\.cls$/.test(f) && !/Test(Data)?\.cls$/.test(f)) ||
            f === "OutgoingRows.cls"
        )
        .map((f) => path.join(classes, f)),
      ...[
        "cells.js",
        "client.js",
        "sfProcess.js",
        "scheduleViewsNamed.js",
        "electives.js",
        "imports.js",
        "learned.js",
        "camp.js",
        "exports.js",
        "lastYear.js",
        "specialFile.js"
      ].map((f) => path.join(root, "connect", f))
    ];
    const said = [];
    for (const file of sources) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(
        /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`([^`]*)`/g
      )) {
        const s = m[1] ?? m[2] ?? m[3];
        if (REPAIR.test(s)) said.push(`${path.basename(file)}: ${s}`);
      }
    }
    expect(said).toEqual([]);
  });

  // API-1.15
  it("tooBig: a Salesforce limit Apex can't catch is said as the screens say it", async () => {
    const run = sfAnswering(
      500,
      JSON.stringify([
        {
          errorCode: "APEX_ERROR",
          message:
            "System.LimitException: Too many SOQL queries: 101\n\nClass.AgentUndoImport.run: line 1"
        }
      ])
    );
    const done = await call("undo_import", { season: "Summer 2026" }, { run });
    expect(done).toEqual({
      ok: false,
      status: 500,
      text: `${TOO_BIG} ${DECIDES}`
    });
    expect(TOO_BIG).toBe(
      require("../../force-app/main/default/lwc/errors/errors.js").TOO_BIG
    );
  });

  // API-1.157
  it("carriesItsLicences: the connector carries Shoresh's licence and NOTICE, with the licence texts of what it bundles", () => {
    const {
      TO,
      LICENSE_FILE,
      NOTICE_FILE,
      VIEW_ENGINE
    } = require("../../scripts/build-connect");
    const ROOT = path.resolve(__dirname, "../..");
    const read = (...p) => fs.readFileSync(path.join(...p), "utf8");
    expect(read(TO, LICENSE_FILE)).toBe(read(ROOT, "LICENSE"));
    const notice = read(TO, NOTICE_FILE);
    expect(notice.startsWith(read(ROOT, "NOTICE"))).toBe(true);
    for (const licence of ["LWC-MIT.txt", "tslib-0BSD.txt"]) {
      expect(notice).toContain(read(ROOT, "docs/licenses", licence));
    }
    // Every bundled library the views carry is named in NOTICE and Settings' Legal, LWC at the
    // engine version the views were built with (each view marks it), so an upgrade can't go stale.
    const { parts } =
      require("../../force-app/main/default/lwc/about/aboutText.js").LEGAL;
    const { version } = JSON.parse(
      fs.readFileSync(path.join(VIEW_ENGINE, "../../package.json"), "utf8")
    );
    for (const view of ["week-view.html", "print-view.html"]) {
      const text = read(TO, view);
      expect([view, text.includes(`/** version: ${version} */`)]).toEqual([
        view,
        true
      ]);
      expect(notice).toContain(`Lightning Web Components ${version}`);
      expect(
        parts.some((p) => p.startsWith(`Lightning Web Components ${version},`))
      ).toBe(true);
      if (/Microsoft Corporation/.test(text)) {
        expect(notice).toContain("tslib");
        expect(parts.some((p) => p.startsWith("tslib,"))).toBe(true);
      }
    }
    expect(notice).toContain("SheetJS Community Edition 0.20.3");
  });

  it("shipsInsideThePackage: the connector is the Connector static resource, the same files as connect/, needing only Node", () => {
    const { connectorFiles, FROM, TO } = require("../../scripts/build-connect");
    expect(
      fs
        .readdirSync(TO)
        .filter(
          (f) =>
            f !== "manifest.json" &&
            !f.endsWith(".mjs") &&
            !f.endsWith(".cjs") &&
            !f.endsWith(".html") &&
            !f.endsWith(".txt") &&
            !f.startsWith("skill.")
        )
        .sort()
    ).toEqual(connectorFiles());
    for (const f of connectorFiles()) {
      const source = fs.readFileSync(path.join(FROM, f), "utf8");
      for (const [, needed] of source.matchAll(/require\("([^"]+)"\)/g)) {
        expect([f, needed]).toEqual([
          f,
          [
            "fs",
            "os",
            "path",
            "child_process",
            "crypto",
            "url",
            "vm",
            "worker_threads"
          ].includes(needed) || needed.startsWith("./")
            ? needed
            : "(only Node's own)"
        ]);
      }
    }
    expect(fs.readFileSync(path.join(FROM, "connector.js"), "utf8")).toMatch(
      /^#!\/usr\/bin\/env node\n/
    );
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")
    );
    expect(pkg.bin).toBeUndefined(); // nothing fetched from GitHub or a registry
  });

  // API-1.163
  it("shipsTheSkill: every file of connect/skill ships in the static resource, flat, unchanged, and nothing else named skill.", () => {
    const { skillFiles, TO } = require("../../scripts/build-connect");
    const files = skillFiles();
    expect(Object.keys(files)).toContain("skill.camp-scheduling.SKILL.md");
    expect(
      fs
        .readdirSync(TO)
        .filter((f) => f.startsWith("skill."))
        .sort()
    ).toEqual(Object.keys(files).sort());
  });

  // API-1.163
  it("refusesTwoSkillFilesWithOneFlatName: a/b.md and a.b.md would overwrite each other, so the build stops", () => {
    const os = require("os");
    const { skillFiles } = require("../../scripts/build-connect");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-"));
    try {
      fs.mkdirSync(path.join(root, "a"));
      fs.writeFileSync(path.join(root, "a", "b.md"), "one");
      fs.writeFileSync(path.join(root, "a.b.md"), "two");
      // a.b.md is refused outright: only a plain name.md ships, so no two files share one.
      expect(() => skillFiles(root)).toThrow("Skill file a.b.md can't ship");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // API-1.15
  it("testReadInOneSentence: the setup's test read says connected, a missing permission set, no Shoresh, or not signed in", async () => {
    const seen = [];
    const said = async (status, body) =>
      await check({ org: "shoresh", run: sfAnswering(status, body, seen) });
    expect(await said(400, '{"message":"Say which season (season)."}')).toEqual(
      {
        ok: true,
        text: "Connected: your AI can now see and change your camp's schedules, with the same access you have in Salesforce."
      }
    );
    // First what Salesforce says of the camp's Shoresh (camp.js), then the read at its address.
    expect(seen[0].args[3]).toMatch(/^\/services\/data\/v\d+\.0\/query\?q=/);
    expect(seen[1].args).toEqual([
      "api",
      "request",
      "rest",
      "/services/apexrest/v1/group_schedule",
      "--method",
      "GET",
      "--include",
      "--target-org",
      "shoresh"
    ]);
    const refused =
      'This connection can\'t read the group schedule. A Salesforce admin can give it the "Read group schedules" permission set.';
    expect(await said(403, JSON.stringify({ message: refused }))).toEqual({
      ok: false,
      text: `Not ready yet: ${refused}`
    });
    expect(
      (
        await said(
          404,
          '[{"errorCode":"NOT_FOUND","message":"Could not find a match for URL"}]'
        )
      ).text
    ).toBe(
      "Shoresh isn't in this Salesforce, or your account can't see it. Ask your Salesforce admin."
    );
    expect(
      (await check({ org: "shoresh", run: async () => SIGNED_OUT })).text
    ).toBe(
      "Not signed in to Salesforce yet, or the Salesforce command line isn't installed."
    );
    // Signed in, but no answer: never sent to sign in again (API-1.126).
    expect((await check({ org: "shoresh", run: async () => "" })).text).toBe(
      "Salesforce didn't answer just now. Try the test again in a moment."
    );
  });
  // API-1.17
  it("signsInThroughTheBrowserOnce: the desktop extension opens Salesforce's sign-in page once, however many actions are asked meanwhile", async () => {
    const message = {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "read_group_schedule", arguments: {} }
    };
    const signedInto = [];
    let signedIn = false;
    let finish;
    const callFn = async (name, input, asked) => {
      if (!signedIn) return signedOut(name, input, asked);
      return { ok: true, text: "the schedule" };
    };
    const sf = {
      installed: async () => true,
      signIn: (org, host) => {
        signedInto.push([org, host]);
        return new Promise((resolve) => {
          finish = () => {
            signedIn = true;
            resolve();
          };
        });
      }
    };
    const options = {
      org: "shoresh",
      browserSignIn: true,
      host: "maple-grove.my.salesforce.com",
      callFn,
      sf
    };
    const said =
      "Your browser has opened at Salesforce's sign-in page. Sign in and click Allow, then ask me again.";
    const [first, second] = await Promise.all([
      handle(message, options),
      handle(message, options)
    ]);
    expect(first.result).toEqual({
      content: [{ type: "text", text: said }],
      isError: true
    });
    expect(second.result.content[0].text).toBe(said);
    await Promise.resolve();
    expect(signedInto).toEqual([["shoresh", "maple-grove.my.salesforce.com"]]);
    finish();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const after = await handle(message, options);
    expect(after.result).toEqual({
      content: [{ type: "text", text: "the schedule" }],
      isError: false
    });
    // Without the extension's setting, no browser opens: the sentence says how to sign in.
    signedIn = false;
    const plain = await handle(message, { org: "shoresh", callFn, sf });
    expect(plain.result.content[0].text).toMatch(/^Couldn't reach Salesforce/);
    expect(signedInto).toHaveLength(1);
    // Salesforce didn't answer (API-1.126): said as it is, and no browser opens.
    const noAnswer = await handle(message, {
      ...options,
      callFn: async () => {
        throw new Error("Salesforce didn't answer just now.");
      }
    });
    expect(noAnswer.result.content[0].text).toBe(
      "Salesforce didn't answer just now."
    );
    expect(signedInto).toHaveLength(1);
    // No Salesforce command line: one plain sentence, no browser.
    const none = await handle(message, {
      ...options,
      sf: { ...sf, installed: async () => false }
    });
    expect(none.result.content[0].text).toBe(
      "The Salesforce command line isn't installed on this computer. Install it from https://developer.salesforce.com/tools/salesforcecli, then ask again."
    );
    expect(signedInto).toHaveLength(1);
  });

  // API-1.17, API-1.8
  it("signInIsSalesforcesOwn: sf opens the browser at the camp's address or Salesforce's usual page, and nothing it prints is kept", async () => {
    const seen = [];
    const run = async (args, stdin, timeout) => {
      seen.push({ args, timeout });
      return "Successfully authorized someone@example.com";
    };
    await expect(
      signIn("shoresh", "maple-grove.my.salesforce.com", run)
    ).resolves.toBeUndefined();
    await signIn("shoresh", undefined, run);
    expect(seen).toEqual([
      {
        args: [
          "org",
          "login",
          "web",
          "--alias",
          "shoresh",
          "--instance-url",
          "https://maple-grove.my.salesforce.com"
        ],
        timeout: 300000
      },
      { args: ["org", "login", "web", "--alias", "shoresh"], timeout: 300000 }
    ]);
    await expect(
      signIn("shoresh", "evil.example.com --x", run)
    ).rejects.toThrow(
      "That isn't a Salesforce address, like camp.my.salesforce.com."
    );
    expect(
      hostFrom(" https://Maple-Grove.lightning.force.com/lightning/n/x ")
    ).toBe("maple-grove.my.salesforce.com");
    expect(hostFrom("")).toBeUndefined();
    // A desktop app's short PATH still finds sf where its installers put it.
    expect(
      sfPath(
        { PATH: "/usr/bin", HOME: "/Users/dana" },
        "/apps/node/bin/node",
        "darwin"
      ).split(":")
    ).toEqual([
      "/usr/bin",
      "/apps/node/bin",
      "/usr/local/bin",
      "/opt/homebrew/bin",
      "/Users/dana/.npm-global/bin",
      "/usr/bin",
      "/bin"
    ]);
  });

  // API-1.168
  it("API-1.168: every request has a time limit; past it sf is stopped and the person hears Salesforce didn't answer, so whether it was done can't be told", async () => {
    const { REQUEST_TIME, NO_ANSWER } = require("../client");
    const { runSf } = require("../sfProcess");
    expect(REQUEST_TIME).toBe(3 * 60 * 1000);
    // Each request is given the limit, a change's and a read's.
    const limits = [];
    const run = async (args, stdin, timeout) => {
      limits.push([args[5], timeout]);
      return 'HTTP/1.1 200\ncontent-type: application/json\n\n{"message":"Done"}';
    };
    await call(
      "publish_week",
      { season: "Summer 2026", week: "Week 1" },
      { run }
    );
    await call("list_seasons", {}, { run });
    expect(limits).toEqual([
      ["POST", REQUEST_TIME],
      ["GET", REQUEST_TIME]
    ]);
    // The setup's test read too.
    limits.length = 0;
    await check({ org: "shoresh", run });
    expect(limits.map(([, t]) => t)).toEqual([REQUEST_TIME, REQUEST_TIME]);
    door.shows("list_seasons", {
      sent: [["GET", "/services/apexrest/v1/seasons"]],
      told: [
        "The seasons this person can see in Shoresh, with their weeks and programs. These are the only names that exist.",
        "Done"
      ]
    });
    door.shows("publish_week", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/publish_week",
          { season: "Summer 2026", week: "Week 1" }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
    if (process.platform === "win32") return;
    // A stand-in sf that never answers and, like a wrapper script, doesn't exec what it starts:
    // at the limit (here half a second) the whole group is stopped, the program it started
    // included, and it is said as no answer.
    await withStandInSf(
      (dir) =>
        `#!/bin/sh\n[ "$1" = warm ] && exit 0\necho $$ > "${dir}/pid"\nsleep 30 &\necho $! > "${dir}/child"\nwait\n`,
      async (dir) => {
        // macOS checks a newly written program the first time it starts (here 0.2 to over 0.5
        // seconds), so a stand-in started cold could be stopped before its first line ran and
        // never say its number. One start beforehand takes that check out of the half second.
        require("child_process").execFileSync(path.join(dir, "sf"), ["warm"]);
        const started = Date.now();
        await expect(
          call(
            "publish_week",
            { season: "Summer 2026", week: "Week 1" },
            { run: (args, stdin) => runSf(args, stdin, 500) }
          )
        ).rejects.toThrow(NO_ANSWER);
        expect(Date.now() - started).toBeLessThan(10000);
        // Both were stopped; the system clears a stopped program away in its own time (an orphan
        // is cleared by the system's first process, later on a busy machine), so this waits for
        // that, up to 5 seconds, rather than a fixed 200 ms.
        const gone = (pid) => {
          try {
            process.kill(pid, 0);
            return false;
          } catch (e) {
            return e.code === "ESRCH";
          }
        };
        for (const f of ["pid", "child"]) {
          const pid = Number(fs.readFileSync(path.join(dir, f), "utf8"));
          const until = Date.now() + 5000;
          while (!gone(pid) && Date.now() < until) {
            await new Promise((r) => setTimeout(r, 50));
          }
          expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
        }
      }
    );
  });

  // API-1.168
  it("API-1.168: past the time limit nothing sf started is left running, even one started late by a helper that has already ended", async () => {
    const { NO_ANSWER } = require("../client");
    const { runSf } = require("../sfProcess");
    if (process.platform === "win32") return;
    // The stand-in starts a second program late, through a helper that ends at once: that program
    // is no longer under sf (the system takes it over), so a reading of what sf started misses it.
    await withStandInSf(
      (dir) =>
        `#!/bin/sh\n[ "$1" = warm ] && exit 0\necho $$ > "${dir}/pid"\nsleep 30 &\necho $! > "${dir}/child"\n( sleep 0.1; sleep 30 & echo $! > "${dir}/late" ) &\nwait\n`,
      async (dir) => {
        // macOS's first-start check kept out of the half second (as above).
        require("child_process").execFileSync(path.join(dir, "sf"), ["warm"]);
        const alive = (pid) => {
          try {
            process.kill(pid, 0);
            return true;
          } catch (e) {
            return e.code !== "ESRCH";
          }
        };
        const pids = [];
        try {
          // One left running would keep sf's output open, so the person would hear nothing until
          // it ended: waited for 5 seconds at most. The limit (1.5 s) leaves the late one, started
          // at 0.1 s, time to start first.
          let waited;
          const heard = await Promise.race([
            call(
              "publish_week",
              { season: "Summer 2026", week: "Week 1" },
              { run: (args, stdin) => runSf(args, stdin, 1500) }
            ).then(
              () => "an answer",
              (e) => e.message
            ),
            new Promise((r) => {
              waited = setTimeout(() => r("nothing in 5 seconds"), 5000);
            })
          ]);
          clearTimeout(waited);
          expect(heard).toBe(NO_ANSWER);
          for (const f of ["pid", "child", "late"]) {
            pids.push(Number(fs.readFileSync(path.join(dir, f), "utf8")));
          }
          // Cleared away by the system in its own time, up to 5 seconds (as above).
          for (const pid of pids) {
            const until = Date.now() + 5000;
            while (alive(pid) && Date.now() < until) {
              await new Promise((r) => setTimeout(r, 50));
            }
            expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
          }
        } finally {
          // Only the programs this stand-in said it started, if any is still running.
          for (const f of ["pid", "child", "late"]) {
            const file = path.join(dir, f);
            const pid =
              fs.existsSync(file) && Number(fs.readFileSync(file, "utf8"));
            if (pid && alive(pid)) process.kill(pid, "SIGKILL");
          }
        }
      }
    );
  });

  // API-1.168
  it("API-1.168: stopping sf freezes all it started before stopping any, reading again until nothing new turns up", () => {
    const { stopTree } = require("../sfProcess");
    const said = [];
    // What ps answers each time it is read: sf (100) started 101; 101, before it was frozen,
    // started 102; then nothing new. 7 is someone else's.
    const readings = [
      "  100     1\n  101   100\n    7     1\n",
      "  100     1\n  101   100\n  102   101\n    7     1\n",
      "  100     1\n  101   100\n  102   101\n    7     1\n"
    ];
    stopTree(100, "darwin", {
      exists: () => true,
      kill: (pid, sig) => said.push(`${sig} ${pid}`),
      execFile: (file, args, ...rest) => {
        said.push("ps");
        rest[rest.length - 1](null, readings.shift());
      }
    });
    expect(said).toEqual([
      "SIGSTOP -100",
      "SIGSTOP 100",
      "ps",
      "SIGSTOP 101",
      "ps",
      "SIGSTOP 102",
      "ps",
      "SIGKILL -100",
      "SIGKILL 100",
      "SIGKILL 101",
      "SIGKILL 102"
    ]);
  });

  // API-1.168
  it("API-1.168: on Windows, what sf started is read first, then its tree stopped, then any that outlived its starter; never one made before its starter or whose starter is running", () => {
    const { stopTree } = require("../sfProcess");
    const said = [];
    // sf is 100. Each reading is "pid starter made" a line, as PowerShell's.
    const readings = [
      // Before: 101 is sf's. 103's starter number is 100's, but it was made before sf (a reused
      // number). 105's starter, 7, is running.
      "7 1 10\r\n100 50 1000\r\n101 100 1500\r\n103 100 500\r\n105 7 2000\r\n",
      // After taskkill /T: 102, started by 101 after the first reading, outlived it. 106 was made
      // before 101, so a reused number's.
      "7 1 10\r\n102 101 1600\r\n103 100 500\r\n106 101 1400\r\n",
      // 101's number is another running program's now: what it started (109) stays.
      "101 50 1700\r\n109 101 1800\r\n103 100 500\r\n106 101 1400\r\n"
    ];
    stopTree(100, "win32", {
      execFile: (file, args, opts, done) => {
        said.push(
          file === "taskkill" ? `stop ${args.slice(1).join(" ")}` : "read"
        );
        done(null, file === "taskkill" ? "" : readings.shift());
      }
    });
    expect(said).toEqual([
      "read",
      "stop 100 /T /F",
      "read",
      "stop 102 /T /F",
      "read"
    ]);
    expect(readings).toEqual([]);
  });

  // API-1.168
  it("API-1.168: on Windows, when the reading fails or hasn't sf in it, sf's tree is stopped with taskkill /T, as before", () => {
    const { stopTree } = require("../sfProcess");
    const answers = [
      // PowerShell blocked: it can't start at all.
      () => {
        throw Object.assign(new Error("spawn powershell.exe EACCES"), {
          code: "EACCES"
        });
      },
      // It starts but fails.
      (done) => done(new Error("blocked by policy"), ""),
      // It answers, without sf in it.
      (done) => done(null, "7 1 10\r\n101 100 1500\r\n")
    ];
    for (const answer of answers) {
      const said = [];
      stopTree(100, "win32", {
        execFile: (file, args, opts, done) => {
          if (file === "taskkill") {
            said.push(`stop ${args.slice(1).join(" ")}`);
            return done(null, "");
          }
          said.push("read");
          answer(done);
        }
      });
      expect(said).toEqual(["read", "stop 100 /T /F"]);
    }
  });

  // API-1.168
  it("API-1.168: on Windows, the reading of every process is PowerShell's own, with when each was made", async () => {
    if (process.platform !== "win32") return;
    const { listProcesses } = require("../sfProcess");
    const { execFile } = require("child_process");
    const all = await new Promise((r) => listProcesses(execFile, r));
    const me = all.find(({ pid }) => pid === process.pid);
    expect(me).toBeDefined();
    expect(me.parent).toBe(process.ppid);
    expect(me.created).toBeGreaterThan(Date.now() - 24 * 60 * 60 * 1000);
    expect(me.created).toBeLessThanOrEqual(Date.now());
  });

  // API-1.168
  it("API-1.168: if ps can't be read, what was frozen is stopped, never left frozen", () => {
    const { stopTree } = require("../sfProcess");
    for (const ps of [
      () => {
        throw Object.assign(new Error("spawn ENOEXEC"), { code: "ENOEXEC" });
      },
      (file, args, done) => done(new Error("ps failed"), "")
    ]) {
      const said = [];
      stopTree(100, "linux", {
        exists: () => true,
        kill: (pid, sig) => said.push(`${sig} ${pid}`),
        execFile: ps
      });
      expect(said).toEqual([
        "SIGSTOP -100",
        "SIGSTOP 100",
        "SIGKILL -100",
        "SIGKILL 100"
      ]);
    }
  });

  // API-1.168
  it("API-1.168: Ctrl-C, closing the terminal, or the AI app stopping the connector stops sf too, and the connector ends as before", async () => {
    if (process.platform === "win32") return;
    const { spawn } = require("child_process");
    const alive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return e.code !== "ESRCH";
      }
    };
    const until = async (test) => {
      const end = Date.now() + 5000;
      while (!test() && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    for (const sig of ["SIGINT", "SIGHUP", "SIGTERM"]) {
      await withStandInSf(
        (dir) =>
          `#!/bin/sh\n[ "$1" = warm ] && exit 0\necho $$ > "${dir}/pid"\nexec sleep 30\n`,
        async (dir) => {
          require("child_process").execFileSync(path.join(dir, "sf"), ["warm"]);
          // The connector, waiting on sf, run as a terminal runs it: in a group of its own.
          const connector = path.join(dir, "connector.js");
          fs.writeFileSync(
            connector,
            `require(${JSON.stringify(require.resolve("../sfProcess"))}).runSf(["x"], "", 0).then(() => process.exit(0));\n`
          );
          const parent = spawn(process.execPath, [connector], {
            detached: true,
            stdio: "ignore",
            env: { ...process.env } // the stand-in first on the PATH, as Jest holds it
          });
          const ended = new Promise((r) =>
            parent.on("exit", (code, signal) => r(signal ?? code))
          );
          const pidFile = path.join(dir, "pid");
          let sf = 0;
          try {
            await until(
              () =>
                fs.existsSync(pidFile) &&
                fs.readFileSync(pidFile, "utf8").trim()
            );
            sf = Number(fs.readFileSync(pidFile, "utf8"));
            // As Ctrl-C (or the terminal closing) reaches the connector's group, not sf's.
            process.kill(-parent.pid, sig);
            expect(await ended).toBe(sig);
            await until(() => !alive(sf));
            expect(() => process.kill(sf, 0)).toThrow(/ESRCH/);
          } finally {
            // Only what this test started, if any is still running.
            if (sf && alive(sf)) process.kill(sf, "SIGKILL");
            if (parent.exitCode === null && parent.signalCode === null) {
              parent.kill("SIGKILL");
            }
          }
        }
      );
    }
  });

  // API-1.168
  it("API-1.168: an answer bigger than Shoresh reads is said as that, trying again won't help, never as no answer", async () => {
    const { ANSWER_TOO_BIG, READ_TOO_BIG } = require("../client");
    const { runSf } = require("../sfProcess");
    expect(READ_TOO_BIG).toMatch(
      /trying again won't help\. Nothing was changed\./
    );
    expect(ANSWER_TOO_BIG).toMatch(/trying again won't help/);
    expect(ANSWER_TOO_BIG).toMatch(/can't tell whether this was done/);
    if (process.platform === "win32") return;
    await withStandInSf(
      () =>
        `#!/bin/sh\nprintf 'HTTP/1.1 200\\n\\n'\nhead -c 5000 /dev/zero | tr '\\0' x\n`,
      async () => {
        // A change: the answer came, so it may have been done.
        await expect(
          call(
            "publish_week",
            { season: "Summer 2026", week: "Week 1" },
            { run: (args, stdin) => runSf(args, stdin, 0, 1000) }
          )
        ).rejects.toThrow(ANSWER_TOO_BIG);
        // A read: nothing was changed, and trying again won't help.
        await expect(
          call(
            "list_seasons",
            {},
            { run: (args, stdin) => runSf(args, stdin, 0, 1000) }
          )
        ).rejects.toThrow(READ_TOO_BIG);
      }
    );
  });

  // API-1.17
  it("API-1.17: the browser sign-in rejects unless sf says it signed in: an error, its port in use, five minutes gone, each with its own sentence", async () => {
    const { SIGN_IN_FAILED, SIGN_IN_SLOW, SIGN_IN_PORT } = require("../client");
    const { runSf } = require("../sfProcess");
    if (process.platform === "win32") return;
    const signInWith = (script, limit) =>
      withStandInSf(
        () => script,
        () =>
          signIn("shoresh", "maple-grove.my.salesforce.com", (args, stdin) =>
            runSf(args, stdin, limit ?? 10000)
          )
      );
    await expect(
      signInWith(
        "#!/bin/sh\necho 'Successfully authorized dana@example.com with org ID 00D000000000001'\n"
      )
    ).resolves.toBeUndefined();
    // A My Domain that isn't there: sf fails.
    await expect(
      signInWith(
        "#!/bin/sh\necho 'Error (ENOTFOUND): getaddrinfo ENOTFOUND maple-grov.my.salesforce.com' >&2\nexit 1\n"
      )
    ).rejects.toThrow(SIGN_IN_FAILED);
    // Another sign-in holds sf's port, as sf says it.
    await expect(
      signInWith(
        "#!/bin/sh\necho 'Error (EADDRINUSE): Cannot start the OAuth redirect server on port 1717.' >&2\nexit 1\n"
      )
    ).rejects.toThrow(SIGN_IN_PORT);
    // Nobody signs in before the limit.
    await expect(signInWith("#!/bin/sh\nsleep 30\n", 300)).rejects.toThrow(
      SIGN_IN_SLOW
    );
    // sf ends without a word of a sign-in.
    await expect(signInWith("#!/bin/sh\nexit 0\n")).rejects.toThrow(
      SIGN_IN_FAILED
    );
  });

  // API-1.169
  it("API-1.169: Salesforce letting only admins sign in until the command line's app is installed is said in camp words, with the admin's clicks, wherever it shows", async () => {
    const { APP_NOT_INSTALLED } = require("../client");
    // Salesforce's own words for it (Help 005132365), as sf prints them.
    const refused =
      "Error (OAUTH_APPROVAL_ERROR_GENERIC): app must be installed into org";
    expect(APP_NOT_INSTALLED).toBe(
      `${require("../../force-app/main/default/lwc/connectAi/prompt.js").APP_NOT_INSTALLED} Then ask again.`
    );
    expect(APP_NOT_INSTALLED).toContain(
      "Setup, Connected Apps OAuth Usage, Salesforce CLI, Install, Install"
    );
    // The browser sign-in.
    await expect(
      signIn("shoresh", "maple-grove.my.salesforce.com", async () => refused)
    ).rejects.toThrow(APP_NOT_INSTALLED);
    await expect(
      signIn("shoresh", undefined, async () => "app must be installed into org")
    ).rejects.toThrow(APP_NOT_INSTALLED);
    // An action, never "sign in again".
    await expect(
      call("list_seasons", {}, { org: "camp", run: async () => refused })
    ).rejects.toThrow(APP_NOT_INSTALLED);
    // The setup's test read.
    expect(
      (await check({ org: "shoresh", run: async () => refused })).text
    ).toBe(APP_NOT_INSTALLED);
  });

  // API-1.17
  it("API-1.17: a sign-in that failed is said on the next call, once; the call after opens Salesforce's sign-in page again", async () => {
    const { APP_NOT_INSTALLED } = require("../client");
    const message = {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "read_group_schedule", arguments: {} }
    };
    const opened = [];
    let failWith;
    const sf = {
      installed: async () => true,
      signIn: async (org, host) => {
        opened.push(host);
        throw failWith;
      }
    };
    const options = {
      org: "shoresh",
      browserSignIn: true,
      host: "maple-grove.my.salesforce.com",
      callFn: signedOut,
      sf,
      log: () => {}
    };
    const text = async () =>
      (await handle(message, options)).result.content[0].text;
    const settle = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    const opening =
      "Your browser has opened at Salesforce's sign-in page. Sign in and click Allow, then ask me again.";
    for (const [failed, said] of [
      [new Error(APP_NOT_INSTALLED), APP_NOT_INSTALLED],
      [
        new Error(
          "That isn't a Salesforce address, like camp.my.salesforce.com."
        ),
        "That isn't a Salesforce address, like camp.my.salesforce.com."
      ],
      // Anything else: a fixed sentence, never JavaScript's words.
      [
        new TypeError("Cannot read properties of undefined (reading 'map')"),
        "Salesforce's sign-in didn't finish, so Shoresh isn't connected yet. Check that the Salesforce address in Shoresh's settings in Claude is your camp's (or leave it empty), then ask me again."
      ]
    ]) {
      failWith = failed;
      opened.length = 0;
      expect(await text()).toBe(opening);
      await settle();
      expect(await text()).toBe(said);
      expect(opened).toHaveLength(1);
      expect(await text()).toBe(opening);
      await settle();
      expect(opened).toHaveLength(2);
      // Said, then the page again: leave it said-and-cleared for the next case.
      expect(await text()).toBe(said);
    }
    // A failure followed by a sign-in that worked (another way, or a later try) is forgotten: the
    // next time they are signed out, the page opens, with no old news.
    failWith = new Error(APP_NOT_INSTALLED);
    let signedIn = false;
    options.callFn = async (name, input, asked) => {
      if (!signedIn) return signedOut(name, input, asked);
      await throughThePlace(SEASONS, asked);
      return { ok: true, status: 200, text: "the schedule" };
    };
    expect(await text()).toBe(opening);
    await settle();
    signedIn = true;
    expect(await text()).toBe("the schedule");
    signedIn = false;
    opened.length = 0;
    expect(await text()).toBe(opening);
    expect(opened).toHaveLength(1);
    await settle();
    expect(await text()).toBe(APP_NOT_INSTALLED);
  });

  // API-1.15
  it("findsSfOnWindowsWithoutAShell: sf.cmd's own node script is started directly, never through cmd.exe", () => {
    const env = {
      Path: "C:\\Windows\\system32",
      ProgramFiles: "C:\\Program Files",
      APPDATA: "C:\\Users\\dana\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\dana\\AppData\\Local"
    };
    const dirs = sfPath(env, "C:\\node\\node.exe", "win32");
    expect(dirs.split(";")).toEqual([
      "C:\\Windows\\system32",
      "C:\\node",
      "C:\\Program Files\\sf\\bin",
      "C:\\Users\\dana\\AppData\\Roaming\\npm"
    ]);
    const on = (...files) => ({
      platform: "win32",
      env,
      dirs,
      node: "C:\\claude\\node.exe",
      exists: (f) => files.includes(f),
      read: () => ""
    });
    // The Salesforce installer: bin\sf.cmd, its own node and script under client\bin.
    expect(
      sfCommand(
        ["--version"],
        on(
          "C:\\Program Files\\sf\\bin\\sf.cmd",
          "C:\\Program Files\\sf\\client\\bin\\node.exe",
          "C:\\Program Files\\sf\\client\\bin\\run.js"
        )
      )
    ).toEqual({
      file: "C:\\Program Files\\sf\\client\\bin\\node.exe",
      args: [
        "--no-deprecation",
        "C:\\Program Files\\sf\\client\\bin\\run.js",
        "--version"
      ]
    });
    // After sf update: the version its client\bin\sf.cmd hands over to, as Salesforce's sf.cmd does.
    const client = "C:\\Users\\dana\\AppData\\Local\\sf\\client";
    const updated = {
      ...on(
        `${client}\\bin\\sf.cmd`,
        `${client}\\2.160.1\\bin\\node.exe`,
        `${client}\\2.160.1\\bin\\run.js`,
        "C:\\Program Files\\sf\\bin\\sf.cmd",
        "C:\\Program Files\\sf\\client\\bin\\node.exe",
        "C:\\Program Files\\sf\\client\\bin\\run.js"
      ),
      read: () =>
        '@echo off\r\nset SF_BINPATH=%~dp0sf\r\n"%~dp0..\\2.160.1\\bin\\sf.cmd" %*\r\n'
    };
    expect(sfCommand(["--version"], updated)).toEqual({
      file: `${client}\\2.160.1\\bin\\node.exe`,
      args: ["--no-deprecation", `${client}\\2.160.1\\bin\\run.js`, "--version"]
    });
    // An update whose sf.cmd can't be read: the installed copy.
    expect(
      sfCommand(["--version"], {
        ...updated,
        read: () => {
          throw new Error("EACCES");
        }
      }).file
    ).toBe("C:\\Program Files\\sf\\client\\bin\\node.exe");
    // npm's: the CLI's script, with the node on the PATH.
    const npm = "C:\\Users\\dana\\AppData\\Roaming\\npm";
    const run = `${npm}\\node_modules\\@salesforce\\cli\\bin\\run.js`;
    expect(
      sfCommand(
        ["org", "list"],
        on(`${npm}\\sf.cmd`, run, "C:\\node\\node.exe")
      )
    ).toEqual({
      file: "C:\\node\\node.exe",
      args: ["--no-deprecation", run, "org", "list"]
    });
    expect(sfCommand(["org", "list"], on(`${npm}\\sf.cmd`, run))).toEqual({
      file: "C:\\claude\\node.exe",
      args: ["--no-deprecation", run, "org", "list"]
    });
    // Not installed: sf, which isn't found, so the person is told to install it.
    expect(sfCommand(["--version"], on())).toEqual({
      file: "sf",
      args: ["--version"]
    });
    // Elsewhere, sf itself.
    expect(
      sfCommand(["--version"], { platform: "linux", exists: () => true })
    ).toEqual({ file: "sf", args: ["--version"] });
    // One PATH for sf, however Windows spells it, and sf never updates itself mid-call.
    const given = sfEnv({ ...env, HOME: "x" }, "win32");
    expect(Object.keys(given).filter((k) => /^path$/i.test(k))).toEqual([
      "PATH"
    ]);
    expect(given.PATH.split(";")).toContain("C:\\Program Files\\sf\\bin");
    expect(given.SF_DISABLE_AUTOUPDATE).toBe("true");
  });

  // API-1.17
  it("theExtensionIsTheSameConnector: the static resource's manifest.json makes it a Claude desktop extension running connector.js", () => {
    const { RESOURCE } = require("../../scripts/build-connect");
    const manifest = JSON.parse(
      fs.readFileSync(path.join(RESOURCE, "manifest.json"), "utf8")
    );
    expect(manifest.server).toEqual({
      type: "node",
      entry_point: "connector.js",
      mcp_config: {
        command: "node",
        args: ["${__dirname}/connector.js", "--org", "shoresh"],
        env: {
          CONNECTOR_SIGN_IN: "browser",
          CONNECTOR_SALESFORCE: "${user_config.salesforce_address}"
        }
      }
    });
    expect(manifest.user_config.salesforce_address.required).toBe(false);
    expect(JSON.stringify(manifest)).not.toMatch(
      /token|password|secret|github/i
    );
    // No folders: Claude's extension installer stops at a folder entry in the zip.
    expect(
      fs
        .readdirSync(RESOURCE)
        .filter((f) => fs.statSync(path.join(RESOURCE, f)).isDirectory())
    ).toEqual([]);
  });
  // API-1.18
  it("codeModeSameNamesSameAnswers: a script gets one async function per MCP tool, same name, same answer", async () => {
    const code = require("../code");
    const names = tools()
      .map((t) => t.name)
      .filter((n) => n !== "run_script");
    expect(
      Object.keys(code)
        .filter((k) => k !== "ACTIONS")
        .sort()
    ).toEqual([...names].sort());
    for (const name of names) {
      const seenScript = [];
      const seenMcp = [];
      const input = { season: "S", week: "W", records: [] };
      const fromScript = await code[name](input, {
        run: sfAnswering(
          409,
          '{"message":"Changed by someone else"}',
          seenScript
        )
      });
      const fromMcp = await callTool(
        name,
        input,
        sfAnswering(409, '{"message":"Changed by someone else"}', seenMcp)
      );
      // The script asks Salesforce for the camp's namespace too; the actions themselves are the same.
      const actions = (seen) =>
        seen.filter((s) => s.args[3].startsWith("/services/apexrest/"));
      expect(actions(seenScript)).toEqual(seenMcp);
      expect(fromMcp.result).toEqual({
        content: [{ type: "text", text: fromScript.text }],
        isError: !fromScript.ok
      });
    }
  });

  // API-1.18
  it("codeModeOneDescription: the MCP tool list and code mode come from the same one description of every action", () => {
    const { ACTIONS } = require("../code");
    expect(ACTIONS).toBe(CAPABILITIES);
    const listed = tools();
    // As the AI sees them: an ask-first action has no confirm for it to send (API-1.153).
    const forTheAi = ACTIONS.map(require("../mcp").forTheAi);
    // Last, the AI's code mode, its function list made from the same ACTIONS (API-1.119).
    expect(listed.pop()).toEqual(require("../script").scriptTool(forTheAi));
    expect(listed.map(({ _meta, ...tool }) => tool)).toEqual(
      forTheAi.map(({ name, description, inputSchema, title, hints }) => ({
        name,
        description,
        inputSchema,
        annotations: annotationsOf({ title, hints })
      }))
    );
  });

  // API-1.47, API-1.48
  it("setupRecordsAsCampSetup: renaming and deleting a setup record send its kind, name and program to their own web address, with no week", async () => {
    for (const name of ["rename_in_setup", "delete_from_setup"]) {
      const schema = byName(name).inputSchema;
      expect(schema.required).toEqual(
        name === "rename_in_setup"
          ? ["kind", "name", "new_name"]
          : ["kind", "name"]
      );
      expect(schema.properties.week).toBeUndefined();
    }
    // API-1.153: Shoresh asks, once; the description never has the AI ask as well.
    expect(byName("delete_from_setup").description).toMatch(
      /When Shoresh asks first/
    );
    expect(byName("delete_from_setup").description).not.toMatch(
      /ask the person/i
    );
    const asked = {
      season: "Summer 2026",
      kind: "bunk",
      name: "Bunk 3",
      new_name: "Cedar"
    };
    const seen = [];
    const done = await call("rename_in_setup", asked, {
      run: sfAnswering(
        200,
        JSON.stringify({ message: 'Renamed the bunk "Bunk 3" to "Cedar".' }),
        seen
      )
    });
    expect(seen[0].args[3]).toBe("/services/apexrest/v1/rename_in_setup");
    expect(JSON.parse(seen[0].stdin)).toEqual(asked);
    expect(done.text).toBe('Renamed the bunk "Bunk 3" to "Cedar".');
    const refused = await call(
      "delete_from_setup",
      { kind: "location", name: "Gym" },
      {
        run: sfAnswering(
          400,
          JSON.stringify({
            message:
              '"Gym" not deleted. Nothing was removed. This can\'t be deleted yet: "Gym games" happens here.'
          }),
          []
        )
      }
    );
    expect(refused.ok).toBe(false);
    expect(refused.text).toMatch(/not deleted. Nothing was removed./);
    door.shows("rename_in_setup", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/rename_in_setup",
          {
            season: "Summer 2026",
            kind: "bunk",
            name: "Bunk 3",
            new_name: "Cedar"
          }
        ]
      ],
      told: [
        'Renamed the bunk "Bunk 3" to "Cedar".',
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.102
  it("askBeforeDeleteAsCampSetup: Camp Setup's question before a delete is read from the delete's own web address, by name", async () => {
    expect(byName("delete_from_setup").description).toMatch(
      /read_delete_question/
    );
    const question = 'Delete "Main"? Anything inside it is deleted too.';
    const read = [];
    const done = await call(
      "read_delete_question",
      { season: "Summer 2026", kind: "program", name: "Main" },
      {
        run: sfAnswering(200, JSON.stringify({ message: question }), read)
      }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/delete_from_setup?season=Summer+2026&kind=program&name=Main"
    );
    expect(done.text).toBe(question);
    door.shows("read_delete_question", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/delete_from_setup?season=Summer+2026&kind=program&name=Main"
        ]
      ],
      told: [
        "Camp Setup's question before its Delete, word for word. It holds no findings or problems.",
        'Delete "Main"? Anything inside it is deleted too.',
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.49, API-1.50
  it("setupFieldsAsCampSetup: changing a setup record's fields and adding one send kind, name, program and fields to their own web address, with no week", async () => {
    expect(byName("change_in_setup").inputSchema.required).toEqual([
      "kind",
      "name",
      "fields",
      "seen"
    ]);
    expect(byName("change_in_setup").description).toMatch(
      /read_from_setup and send what it said as seen/
    );
    expect(byName("read_from_setup").inputSchema.required).toEqual([
      "kind",
      "name"
    ]);
    expect(byName("add_to_setup").inputSchema.required).toEqual([
      "kind",
      "name"
    ]);
    for (const name of ["change_in_setup", "add_to_setup"]) {
      const schema = byName(name).inputSchema;
      expect(schema.properties.week).toBeUndefined();
      expect(schema.properties.fields.type).toBe("object");
    }
    expect(byName("add_to_setup").inputSchema.properties.name.description).toBe(
      "What to call it."
    );
    const asked = {
      season: "Summer 2026",
      kind: "activity",
      name: "Swim",
      fields: { length: "2", location: "Pool" },
      seen: { length: "1", location: "Gym" }
    };
    const seen = [];
    const done = await call("change_in_setup", asked, {
      run: sfAnswering(
        200,
        JSON.stringify({
          message: 'Changed the activity "Swim": length 2, location Pool.'
        }),
        seen
      )
    });
    expect(seen[0].args[3]).toBe("/services/apexrest/v1/change_in_setup");
    expect(JSON.parse(seen[0].stdin)).toEqual(asked);
    expect(done.text).toBe(
      'Changed the activity "Swim": length 2, location Pool.'
    );
    const added = [];
    await call(
      "add_to_setup",
      { kind: "location", name: "Lake" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({ message: 'Added the location "Lake".' }),
          added
        )
      }
    );
    expect(added[0].args[3]).toBe("/services/apexrest/v1/add_to_setup");
    const read = [];
    await call(
      "read_from_setup",
      { season: "Summer 2026", kind: "time block", name: "Lunch" },
      {
        run: sfAnswering(
          200,
          JSON.stringify({ message: "The time block" }),
          read
        )
      }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/read_from_setup?season=Summer+2026&kind=time+block&name=Lunch"
    );
    expect(JSON.parse(added[0].stdin)).toEqual({
      kind: "location",
      name: "Lake"
    });
    door.shows("read_from_setup", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_from_setup?season=Summer+2026&kind=time+block&name=Lunch"
        ],
        ["GET", "/services/apexrest/v1/import_list?season=Summer+2026"]
      ],
      told: [
        "What it holds now, as Camp Setup shows it, then what needs a look in the season's setup, as Camp Setup and Roots show it (each with the screen that fixes it). Tell the person about anything that needs a look; never say setup is fine while it lists something.",
        "The time block\n\nWhat needs a look in this season's setup couldn't be read this time: Roots shows it.",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.51, API-1.52
  it("activityRulesAndWeeksAsCampSetup: an activity's details are read by name in the web address and changed with what was seen; filling in weeks sends the season's dates as seen", async () => {
    expect(byName("change_activity_details").inputSchema.required).toEqual([
      "name",
      "fields",
      "seen"
    ]);
    expect(byName("fill_in_weeks").inputSchema.required).toEqual(["seen"]);
    const read = [];
    await call(
      "read_activity_details",
      { season: "Summer 2026", name: "Swim" },
      {
        run: sfAnswering(200, JSON.stringify({ message: "The activity" }), read)
      }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/read_activity_details?season=Summer+2026&name=Swim"
    );
    const asked = {
      season: "Summer 2026",
      name: "Swim",
      fields: { who_can_do_it: "Juniors" },
      seen: { who_can_do_it: "everyone" }
    };
    const changed = [];
    await call("change_activity_details", asked, {
      run: sfAnswering(200, JSON.stringify({ message: "Changed" }), changed)
    });
    expect(changed[0].args[3]).toBe(
      "/services/apexrest/v1/change_activity_details"
    );
    expect(JSON.parse(changed[0].stdin)).toEqual(asked);
    const weeks = {
      season: "Summer 2026",
      seen: { start_date: "2026-06-29", end_date: "2026-08-07" }
    };
    const filled = [];
    await call("fill_in_weeks", weeks, {
      run: sfAnswering(200, JSON.stringify({ message: "Added" }), filled)
    });
    expect(filled[0].args[3]).toBe("/services/apexrest/v1/fill_in_weeks");
    expect(JSON.parse(filled[0].stdin)).toEqual(weeks);
    door.shows("read_activity_details", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_activity_details?season=Summer+2026&name=Swim"
        ]
      ],
      told: [
        "What the activity's details hold now, as Camp Setup shows them. They hold no findings or problems.",
        "The activity",
        "Season used: Summer 2026."
      ]
    });
    door.shows("change_activity_details", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/change_activity_details",
          {
            season: "Summer 2026",
            name: "Swim",
            fields: { who_can_do_it: "Juniors" },
            seen: { who_can_do_it: "everyone" }
          }
        ]
      ],
      told: ["Changed", "Season used: Summer 2026."]
    });
    door.shows("fill_in_weeks", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/fill_in_weeks",
          {
            season: "Summer 2026",
            seen: { start_date: "2026-06-29", end_date: "2026-08-07" }
          }
        ]
      ],
      told: ["Added", "Season used: Summer 2026."]
    });
  });

  // API-1.56, API-1.57, API-1.58
  it("campWordsSeasonAndMergeAsCampSetup: camp words and the season are changed with what was seen, the matching places are read by name in the web address, and a merge asks the person first and sends each place as seen", async () => {
    expect(byName("change_camp_words").inputSchema.required).toEqual([
      "words",
      "seen"
    ]);
    expect(byName("change_season").inputSchema.required).toEqual([
      "fields",
      "seen"
    ]);
    expect(byName("merge_locations").inputSchema.required).toEqual([
      "name",
      "seen"
    ]);
    expect(byName("merge_locations").asksFirst).toBe(true);
    expect(byName("merge_locations").description).not.toMatch(
      /ask the person/i
    );
    const read = [];
    await call(
      "read_camp_words",
      { season: "Summer 2026" },
      { run: sfAnswering(200, JSON.stringify({ message: "Words" }), read) }
    );
    await call(
      "read_same_locations",
      { season: "Summer 2026", name: "Pool" },
      { run: sfAnswering(200, JSON.stringify({ message: "Places" }), read) }
    );
    expect(read.map((r) => r.args[3])).toEqual([
      "/services/apexrest/v1/read_camp_words?season=Summer+2026",
      "/services/apexrest/v1/read_same_locations?season=Summer+2026&name=Pool"
    ]);
    const asked = {
      change_camp_words: {
        season: "Summer 2026",
        words: { Group: "Bunk / Bunks" },
        seen: { Group: "Group / Groups" }
      },
      change_season: {
        season: "Summer 2026",
        fields: { name: "Summer 2027" },
        seen: { name: "Summer 2026" }
      },
      merge_locations: {
        season: "Summer 2026",
        name: "Pool",
        keep: "Pool",
        seen: { Pool: "1", pool: "2" }
      }
    };
    for (const [name, body] of Object.entries(asked)) {
      const sent = [];
      await call(name, body, {
        run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
      });
      expect(sent[0].args[3]).toBe(`/services/apexrest/v1/${name}`);
      expect(JSON.parse(sent[0].stdin)).toEqual(body);
    }
    door.shows("read_camp_words", {
      sent: [
        ["GET", "/services/apexrest/v1/read_camp_words?season=Summer+2026"]
      ],
      told: [
        "The camp's words now, as Camp Setup shows them. They hold no findings or problems.",
        "Words",
        "Season used: Summer 2026."
      ]
    });
    door.shows("change_camp_words", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/change_camp_words",
          {
            season: "Summer 2026",
            words: { Group: "Bunk / Bunks" },
            seen: { Group: "Group / Groups" }
          }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
    door.shows("change_season", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/change_season",
          {
            season: "Summer 2026",
            fields: { name: "Summer 2027" },
            seen: { name: "Summer 2026" }
          }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
    door.shows("read_same_locations", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_same_locations?season=Summer+2026&name=Pool"
        ]
      ],
      told: [
        "The matching locations now, as Camp Setup's question shows them. They hold no findings or problems.",
        "Places",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.59, API-1.60
  it("guessesReadAndConfirmedWithTheValueSeen: the guesses are read by season in the web address, and Looks right sends the guess's kind, name, field and value as seen", async () => {
    expect(byName("mark_looks_right").inputSchema.required).toEqual([
      "kind",
      "name",
      "field",
      "seen"
    ]);
    const read = [];
    await call(
      "read_setup_guesses",
      { season: "Summer 2026" },
      { run: sfAnswering(200, JSON.stringify({ message: "Guesses" }), read) }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/read_setup_guesses?season=Summer+2026"
    );
    const body = {
      season: "Summer 2026",
      kind: "activity",
      name: "Swim",
      field: "how_often",
      seen: "1 to 2 a week"
    };
    const sent = [];
    await call("mark_looks_right", body, {
      run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
    });
    expect(sent[0].args[3]).toBe("/services/apexrest/v1/mark_looks_right");
    expect(JSON.parse(sent[0].stdin)).toEqual(body);
    door.shows("read_setup_guesses", {
      sent: [
        ["GET", "/services/apexrest/v1/read_setup_guesses?season=Summer+2026"]
      ],
      told: [
        "The guesses still marked now, as Camp Setup shows them. They hold no findings or problems.",
        "Guesses",
        "Season used: Summer 2026."
      ]
    });
    door.shows("mark_looks_right", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/mark_looks_right",
          {
            season: "Summer 2026",
            kind: "activity",
            name: "Swim",
            field: "how_often",
            seen: "1 to 2 a week"
          }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
  });

  // API-1.61, API-1.62, API-1.63, API-1.64
  it("copySeasonAndUpdateToMatchWithWhatWasSeen: the copy and the setup changes are read with their fields in the web address, and the copy and the update send what was seen", async () => {
    expect(byName("copy_season").inputSchema.required).toEqual([
      "name",
      "start_date",
      "seen"
    ]);
    expect(byName("update_to_match_setup").inputSchema.required).toEqual([
      "week",
      "changes",
      "seen"
    ]);
    expect(byName("update_to_match_setup").description).toMatch(
      /Shoresh asks first/
    );
    const read = [];
    await call(
      "read_season_copy",
      { season: "Summer 2026", start_date: "2027-06-28" },
      { run: sfAnswering(200, JSON.stringify({ message: "Copy" }), read) }
    );
    await call(
      "read_setup_changes",
      { season: "Summer 2026", week: "Week 1", schedule: "Manual Build" },
      { run: sfAnswering(200, JSON.stringify({ message: "Changes" }), read) }
    );
    expect(read.map((r) => r.args[3])).toEqual([
      "/services/apexrest/v1/read_season_copy?season=Summer+2026&start_date=2027-06-28",
      "/services/apexrest/v1/read_setup_changes?season=Summer+2026&week=Week+1&schedule=Manual+Build"
    ]);
    const asked = {
      copy_season: {
        season: "Summer 2026",
        name: "Summer 2027",
        start_date: "2027-06-28",
        seen: { season: "2027-06-28 to 2027-08-06" }
      },
      update_to_match_setup: {
        season: "Summer 2026",
        week: "Week 1",
        changes: ["a1b2"],
        seen: "c3d4"
      }
    };
    for (const [name, body] of Object.entries(asked)) {
      const sent = [];
      await call(name, body, {
        run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
      });
      expect(sent[0].args[3]).toBe(`/services/apexrest/v1/${name}`);
      expect(JSON.parse(sent[0].stdin)).toEqual(body);
    }
    door.shows("read_season_copy", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_season_copy?season=Summer+2026&start_date=2027-06-28"
        ]
      ],
      told: [
        "The copy's dates now, as Camp Setup's Copy season page shows them. They hold no findings or problems.",
        "Copy",
        "Season used: Summer 2026."
      ]
    });
    door.shows("read_setup_changes", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_setup_changes?season=Summer+2026&week=Week+1&schedule=Manual+Build"
        ]
      ],
      told: [
        'The changes setup makes to the week now, as the screen lists them. Their checks are not in this answer (read those with read_week_checks, whose things to look at begins with "Changed since: setup" while there are changes to make).',
        "Changes",
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.100, API-1.101
  it("guessedReadAndLooksRightWithGuessedSeen: the guessed electives are read by season in the web address, and Looks right sends the activity, its elective set and seen guessed", async () => {
    expect(byName("elective_looks_right").inputSchema.required).toEqual([
      "activity",
      "seen"
    ]);
    const read = [];
    await call(
      "read_guessed_electives",
      { season: "Summer 2026" },
      { run: sfAnswering(200, JSON.stringify({ message: "Proposed" }), read) }
    );
    expect(read[0].args[3]).toBe(
      "/services/apexrest/v1/read_guessed_electives?season=Summer+2026"
    );
    const body = {
      season: "Summer 2026",
      elective_set: "Chugim",
      activity: "Drama",
      seen: "guessed"
    };
    const sent = [];
    await call("elective_looks_right", body, {
      run: sfAnswering(200, JSON.stringify({ message: "Done" }), sent)
    });
    expect(sent[0].args[3]).toBe("/services/apexrest/v1/elective_looks_right");
    expect(JSON.parse(sent[0].stdin)).toEqual(body);
    door.shows("read_guessed_electives", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_guessed_electives?season=Summer+2026"
        ]
      ],
      told: [
        "The electives still guessed now, as Camp Setup shows them. They hold no findings or problems.",
        "Proposed",
        "Season used: Summer 2026."
      ]
    });
    door.shows("elective_looks_right", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/elective_looks_right",
          {
            season: "Summer 2026",
            elective_set: "Chugim",
            activity: "Drama",
            seen: "guessed"
          }
        ]
      ],
      told: ["Done", "Season used: Summer 2026."]
    });
  });

  // API-1.53, API-1.54, API-1.55
  it("runsInCoversAndWhoAsLists: the weeks something runs in, who a recurring activity covers and who can do an activity go as lists, so a name with a comma stays one name", async () => {
    const fields =
      byName("change_in_setup").inputSchema.properties.fields.description;
    expect(fields).toMatch(/runs_in: a list of the week names/);
    expect(fields).toMatch(/covers: a list of the division and group names/);
    expect(
      byName("add_to_setup").inputSchema.properties.fields.description
    ).not.toMatch(/runs_in/);
    expect(
      byName("change_activity_details").inputSchema.properties.fields
        .description
    ).toMatch(/who_can_do_it \(a list of division and group names/);
    const asked = {
      season: "Summer 2026",
      kind: "recurring activity",
      name: "Rest",
      fields: { runs_in: ["Week 1", "Week 3"], covers: ["Bunk 4, boys"] },
      seen: { runs_in: ["Week 1", "Week 2"], covers: ["Seniors"] }
    };
    const sent = [];
    await call("change_in_setup", asked, {
      run: sfAnswering(200, JSON.stringify({ message: "Changed" }), sent)
    });
    expect(sent[0].args[3]).toBe("/services/apexrest/v1/change_in_setup");
    expect(JSON.parse(sent[0].stdin)).toEqual(asked);
  });

  it("manualBuildWeeksSayWhichSchedule: a cell change, the grid's multi-cell edits, checks and accepts, undo, versions, publish, unpublish and locks take schedule and send it; build stays Generated Schedule's", async () => {
    const either = [
      "change_schedule_cell",
      "move_cell",
      "change_cell_length",
      "take_out_cell",
      "copy_cells",
      "read_week_checks",
      "accept_line",
      "undo_last_change",
      "save_version",
      "restore_version",
      "delete_version",
      "apply_to_other_weeks",
      "publish_week",
      "unpublish_week",
      "lock_cells",
      "unlock_cells"
    ];
    for (const name of either) {
      expect(byName(name).inputSchema.properties.schedule).toBeDefined();
    }
    for (const name of [
      "build_week",
      "start_manual_week",
      "list_versions",
      "rename_version"
    ]) {
      expect(byName(name).inputSchema.properties.schedule).toBeUndefined();
    }
    const asked = {
      season: "Summer 2026",
      week: "Week 1",
      schedule: "Manual Build"
    };
    const seen = [];
    const done = await call("publish_week", asked, {
      run: sfAnswering(
        200,
        JSON.stringify({ message: "Published Week 1." }),
        seen
      )
    });
    expect(seen[0].args[3]).toBe("/services/apexrest/v1/publish_week");
    expect(JSON.parse(seen[0].stdin)).toEqual(asked);
    expect(done).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Published Week 1."
    });
  });

  // API-1.123
  it("draftReadAsItsScreen: read_week_draft reads what the counter reads at its own address, gives the counter and, on Generated Schedule, seen ahead of compact rows laid out with the cell edits' own reading (the grid's padlocks, away, Open, kinds, special days, days not read), and narrows the rows to a day or group", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const checks = async () => familyModules("checks");
    const edits = async () => familyModules("edits");
    const reading =
      (body, seen = []) =>
      async (args) => {
        seen.push(args);
        return `HTTP/1.1 200\n\n${JSON.stringify(body)}`;
      };

    // Generated Schedule: Bunk 1 Flagpole, Swim, Art, Open; Bunk 2 Flagpole, Art, Swim (locked
    // on Monday), Open (mornings only, so away).
    const { camp, SMALL } = require(
      `${LWC}/generatedSchedule/__tests__/data/camp.js`
    );
    const inputs = camp({ ...SMALL, scheduleId: "a0S000000000001AAA" });
    const [swim, art] = inputs.activities.map((a) => a.Id);
    inputs.days = inputs.days.map((day) => ({
      ...day,
      items: [
        ...day.items,
        { id: swim, name: "Swim", kind: "A", gone: false },
        { id: art, name: "Art", kind: "A", gone: false }
      ],
      rows: ["1,2,3,", "1,3,2,"],
      locks: day.dateValue === "2026-06-29" ? [",2,,2", ",,3,"] : ["", ""]
    }));
    const read = { inputs, setup: {}, labels: [], accepted: "[]" };
    const asked = { season: "Summer 2026", week: "Week 1", program: "Main" };
    const seen = [];
    const got = await call("read_week_draft", asked, {
      run: reading(read, seen),
      checks,
      edits
    });
    expect(seen[0][3]).toBe(
      "/services/apexrest/v1/read_week_draft?season=Summer+2026&week=Week+1&program=Main"
    );
    expect(got.ok).toBe(true);
    expect(got.about).toBe(byName("read_week_draft").about);
    // A long answer cut short loses cells, never the problems or seen.
    expect(got.text).not.toContain("\n");
    expect(got.text.indexOf('"checks"')).toBeLessThan(
      got.text.indexOf('"rows"')
    );
    expect(got.text.indexOf('"seen"')).toBeLessThan(got.text.indexOf('"rows"'));
    const answer = JSON.parse(got.text);
    const rows = (a) =>
      a.rows.map((r) =>
        Object.fromEntries(r.map((value, i) => [a.columns[i], value]))
      );
    expect(answer.schedule).toBe("Generated Schedule");
    expect(answer.rows).toHaveLength(16);
    expect(rows(answer).slice(4, 8)).toEqual([
      {
        date: "2026-06-29",
        day: "Monday",
        group: "Bunk 2",
        time_block: "Flag",
        start_time: "08:30",
        end_time: "09:00",
        activity: "Flagpole",
        // The grid's padlock on a fixed activity, though no one locked it.
        notes: "locked, fixed activity"
      },
      expect.objectContaining({ time_block: "Period 1", activity: "Art" }),
      expect.objectContaining({
        time_block: "Period 2",
        activity: "Swim",
        notes: "locked, changed by hand"
      }),
      expect.objectContaining({
        time_block: "Period 3",
        activity: "Open",
        notes: "away"
      })
    ]);
    // LOCK-1.1: a build keeps these too, and nobody locked them.
    expect(rows(answer)[1].notes).toBe("changed by hand");
    expect(rows(answer)[3]).toMatchObject({
      activity: "Open",
      notes: "cleared by hand"
    });
    // Monday and Tuesday's four Flagpoles, and the one cell the director locked.
    expect(
      rows(answer).filter((r) => r.notes?.includes("locked"))
    ).toHaveLength(5);
    expect(answer.seen).toBe("2026-06-29:1");

    // What the screen lists as not placed (CORE-6.1), and nothing about it otherwise.
    expect(answer).not.toHaveProperty("not_placed");
    const line = "Art · Bunk 1 · Monday · Period 1";
    const crowded = { ...read, inputs: { ...inputs, notPlaced: [line] } };
    const said = await call("read_week_draft", asked, {
      run: reading(crowded),
      checks,
      edits
    });
    expect(JSON.parse(said.text).not_placed).toEqual([line]);

    // One day or one group: fewer rows, the same counter; never no rows for a wrong name.
    const narrowed = async (extra) =>
      call(
        "read_week_draft",
        { ...asked, ...extra },
        {
          run: reading(read),
          checks,
          edits
        }
      );
    const monday = JSON.parse((await narrowed({ day: "monday" })).text);
    expect(monday.rows).toHaveLength(8);
    expect(rows(monday).every((r) => r.date === "2026-06-29")).toBe(true);
    expect(monday.checks).toEqual(answer.checks);
    const byDate = JSON.parse((await narrowed({ day: "2026-06-30" })).text);
    expect(rows(byDate).every((r) => r.day === "Tuesday")).toBe(true);
    const bunk = JSON.parse((await narrowed({ group: "bunk 2" })).text);
    expect(bunk.rows).toHaveLength(8);
    expect(rows(bunk).every((r) => r.group === "Bunk 2")).toBe(true);
    const both = JSON.parse(
      (await narrowed({ day: "Monday", group: "Bunk 2" })).text
    );
    expect(both.rows).toHaveLength(4);
    expect(await narrowed({ day: "Sunday" })).toMatchObject({
      ok: false,
      text: `Week 1 has no day "Sunday" in its schedule. The days: Monday, Tuesday. ${DECIDES}`
    });
    expect(await narrowed({ group: "Bunk 9" })).toMatchObject({
      ok: false,
      text: `There is no group called "Bunk 9" on Week 1. The groups: Bunk 1, Bunk 2. ${DECIDES}`
    });
    // API-1.182: two groups one name finds on a day are named, as a cell edit names them.
    const twins = {
      ...read,
      inputs: {
        ...inputs,
        days: inputs.days.map((day) => ({
          ...day,
          groups: day.groups.map((g, i) =>
            i === 1 ? { ...g, name: "bunk 1" } : g
          )
        }))
      }
    };
    expect(
      await call(
        "read_week_draft",
        { ...asked, group: "BUNK 1" },
        { run: reading(twins), checks, edits }
      )
    ).toMatchObject({
      ok: false,
      text: `"Bunk 1" and "bunk 1" are both groups with that name, so Shoresh can't tell which you mean. Nothing was changed. ${DECIDES_ONLY}`
    });

    // What a cell holds, and a day that can't be read: said, never left out.
    const varied = {
      ...read,
      inputs: {
        ...inputs,
        days: inputs.days.map((day, d) =>
          d === 0
            ? {
                ...day,
                items: [
                  ...day.items,
                  {
                    id: "a0X000000000001AAA",
                    name: "Color War",
                    kind: "S",
                    gone: false
                  },
                  {
                    id: "a0E000000000001AAA",
                    name: "Chug A",
                    kind: "E",
                    gone: false
                  },
                  {
                    id: "a0R000000000001AAA",
                    name: "Rest",
                    kind: "R",
                    gone: false
                  }
                ],
                rows: [
                  `1,${day.items.length + 1},${day.items.length + 2},${day.items.length + 3}`,
                  day.rows[1]
                ],
                locks: [",2,,", ",,,"]
              }
            : { ...day, problem: "It can't be opened." }
        )
      }
    };
    const kinds = JSON.parse(
      (
        await call("read_week_draft", asked, {
          run: reading(varied),
          checks,
          edits
        })
      ).text
    );
    expect(rows(kinds).slice(1, 4)).toEqual([
      expect.objectContaining({
        activity: "Color War",
        notes: "changed by hand, special event"
      }),
      expect.objectContaining({ activity: "Chug A", notes: "elective set" }),
      expect.objectContaining({
        activity: "Rest",
        notes: "locked, recurring activity"
      })
    ]);
    expect(kinds.days_not_read).toEqual([
      { date: "2026-06-30", day: "Tuesday", problem: "It can't be opened." }
    ]);
    expect(kinds.rows).toHaveLength(8);

    // CORE-1.0: the kinds in the camp's own words, as typed; the standard ones in lower case.
    const custom = (term, singular) => ({
      term,
      singular,
      plural: `${singular}s`,
      isCustom: true
    });
    const inCampWords = JSON.parse(
      (
        await call("read_week_draft", asked, {
          run: reading({
            ...varied,
            labels: [
              custom("ElectiveSet", "Chug"),
              custom("SpecialEvent", "Maccabiah"),
              custom("FixedActivity", "Flag time"),
              custom("RecurringActivity", "Rest time")
            ]
          }),
          checks,
          edits
        })
      ).text
    );
    expect(rows(inCampWords).slice(0, 4)).toEqual([
      expect.objectContaining({ notes: "locked, Flag time" }),
      expect.objectContaining({
        activity: "Color War",
        notes: "changed by hand, Maccabiah"
      }),
      expect.objectContaining({ activity: "Chug A", notes: "Chug" }),
      expect.objectContaining({ activity: "Rest", notes: "locked, Rest time" })
    ]);

    // The counter, exactly as read_week_checks gives it on the same week.
    const counted = await call("read_week_checks", asked, {
      run: reading(read),
      checks,
      edits
    });
    const { seen: _, locked, ...words } = JSON.parse(counted.text);
    expect(answer.checks).toEqual(words);
    expect(locked).toEqual(["Bunk 2 · Monday · Period 2"]);

    // Manual Build: no locks and no seen; Tuesday is a special day, said by its name.
    const fixture = require(`${LWC}/weekEditor/__tests__/data/draftFixture.js`);
    const draft = {
      ...fixture.draft(fixture.WITH_SOCCER, ["1,2,", "1,,"]),
      specials: { days: [{ dateValue: "2026-06-30", name: "Color War" }] }
    };
    const manual = await call(
      "read_week_draft",
      { ...asked, schedule: "Manual Build" },
      {
        run: reading({ draft, setup: {}, labels: [], accepted: "[]" }),
        checks,
        edits
      }
    );
    const manualAnswer = JSON.parse(manual.text);
    expect(manualAnswer.schedule).toBe("Manual Build");
    expect(manualAnswer.seen).toBeUndefined();
    expect(manualAnswer.special_days).toEqual([
      { date: "2026-06-30", day: "Tuesday", special_day: "Color War" }
    ]);
    expect(
      rows(manualAnswer).map((r) => [r.group, r.time_block, r.activity])
    ).toEqual([
      ["Bunk 1", "Period 1", "Flagpole"],
      ["Bunk 1", "Period 2", "Soccer"],
      ["Bunk 1", "Lunch", "Open"],
      ["Bunk 2", "Period 1", "Flagpole"],
      ["Bunk 2", "Period 2", "Open"],
      ["Bunk 2", "Lunch", "Open"]
    ]);
    expect(manualAnswer.checks.placed).toBe("1 of 3 placed");

    // A week never built: Shoresh's own sentence, passed on.
    const refused = await call("read_week_draft", asked, {
      run: async () =>
        `HTTP/1.1 400\n\n${JSON.stringify({ message: "Week 1 hasn't been built for Juniors yet, so it has no draft." })}`,
      checks,
      edits
    });
    expect(refused).toMatchObject({
      ok: false,
      text: `Week 1 hasn't been built for Juniors yet, so it has no draft. ${DECIDES}`
    });
  });

  /** read_week_draft on a Manual Build week of Bunk 1 and Bunk 2, changed by `change`. */
  const draftAnswer = async (change, extra = {}) => {
    const LWC = "../../force-app/main/default/lwc";
    const fixture = require(`${LWC}/weekEditor/__tests__/data/draftFixture.js`);
    const draft = fixture.draft(fixture.WITH_SOCCER, ["1,2,", "1,,"]);
    draft.schedule.days = draft.schedule.days.map(change);
    return call(
      "read_week_draft",
      {
        season: "Summer 2026",
        week: "Week 1",
        program: "Main",
        schedule: "Manual Build",
        ...extra
      },
      {
        run: async () =>
          `HTTP/1.1 200\n\n${JSON.stringify({ draft, setup: {}, labels: [], accepted: "[]" })}`,
        checks: async () => familyModules("checks"),
        edits: async () => familyModules("edits")
      }
    );
  };

  // API-1.123
  it("draftSameNamedGroupsStayApart: two groups with one name are said, each row says which it is, and a filter that can't tell them apart is refused in the cell edits' words", async () => {
    const twoBunkOnes = (day) => ({
      ...day,
      groups: day.groups.map((g) => ({ ...g, name: "Bunk 1" }))
    });
    const got = await draftAnswer(twoBunkOnes);
    expect(got.ok).toBe(true);
    expect(got.text.indexOf("groups_with_the_same_name")).toBeLessThan(
      got.text.indexOf('"rows"')
    );
    const answer = JSON.parse(got.text);
    expect(answer.groups_with_the_same_name).toEqual(["Bunk 1"]);
    const notes = answer.columns.indexOf("notes");
    const time = answer.columns.indexOf("time_block");
    const activity = answer.columns.indexOf("activity");
    expect(
      answer.rows
        .filter((r) => r[time] === "Period 2")
        .slice(0, 2)
        .map((r) => [r[activity], r[notes]])
    ).toEqual([
      ["Soccer", "group 1 of 2 called Bunk 1"],
      ["Open", "group 2 of 2 called Bunk 1"]
    ]);
    expect(await draftAnswer(twoBunkOnes, { group: "bunk 1" })).toMatchObject({
      ok: false,
      text: `There are 2 groups called "Bunk 1", so Shoresh can't tell which you mean. Nothing was changed. ${DECIDES_ONLY}`
    });
  });

  // API-1.123, DIV-1.4
  it("draftNamesSameNamedGroupsAsItsScreen: two groups of one name are named with their divisions, are asked for by those names, and a cell edit finds them so", async () => {
    const twoBunkOnes = (day) => ({
      ...day,
      groups: day.groups.map((g) => ({ ...g, name: "Bunk 1" }))
    });
    const LWC = "../../force-app/main/default/lwc";
    const fixture = require(`${LWC}/weekEditor/__tests__/data/draftFixture.js`);
    const draft = fixture.draft(fixture.WITH_SOCCER, ["1,2,", "1,,"]);
    draft.schedule.days = draft.schedule.days.map(twoBunkOnes);
    const [first, second] = draft.schedule.days[0].groups;
    const division = (name, group) => ({
      division: { Name: name },
      groups: [{ Id: group.id }]
    });
    const body = {
      draft,
      setup: {
        programs: [
          {
            divisions: [division("Juniors", first), division("Seniors", second)]
          }
        ]
      },
      labels: [],
      accepted: "[]"
    };
    const asked = {
      season: "Summer 2026",
      week: "Week 1",
      program: "Main",
      schedule: "Manual Build"
    };
    const modules = {
      checks: async () => familyModules("checks"),
      edits: async () => familyModules("edits")
    };
    const read = async (extra) => {
      const got = await call(
        "read_week_draft",
        { ...asked, ...extra },
        {
          run: async () => `HTTP/1.1 200\n\n${JSON.stringify(body)}`,
          ...modules
        }
      );
      return got.ok ? JSON.parse(got.text) : got;
    };
    const all = await read({});
    const group = all.columns.indexOf("group");
    expect(all.groups_with_the_same_name).toBeUndefined();
    expect([...new Set(all.rows.map((r) => r[group]))]).toEqual([
      "Bunk 1 (Juniors)",
      "Bunk 1 (Seniors)"
    ]);
    expect(JSON.stringify(all.rows)).not.toContain("of 2 called");
    const one = await read({ group: "Bunk 1 (Seniors)" });
    expect([...new Set(one.rows.map((r) => r[group]))]).toEqual([
      "Bunk 1 (Seniors)"
    ]);
    expect(await read({ group: "Bunk 1" })).toMatchObject({
      ok: false,
      text: `"Bunk 1 (Juniors)" and "Bunk 1 (Seniors)" are both groups with that name, so Shoresh can't tell which you mean. Nothing was changed. ${DECIDES_ONLY}`
    });
    expect(await read({ group: "Bunk 9" })).toMatchObject({
      ok: false,
      text: expect.stringContaining(
        "The groups: Bunk 1 (Juniors), Bunk 1 (Seniors)."
      )
    });
    // A group really named as another is shown is asked about, never picked silently.
    const days = draft.schedule.days;
    draft.schedule.days = days.map((day) => ({
      ...day,
      groups: [
        ...day.groups,
        { ...second, id: "third", name: "Bunk 1 (Juniors)" }
      ],
      rows: [...day.rows, day.rows[1]]
    }));
    for (const name of ["Bunk 1 (Juniors)", "bunk 1 juniors"]) {
      expect(await read({ group: name })).toMatchObject({
        ok: false,
        text: expect.stringContaining(
          'There are 2 groups called "Bunk 1 (Juniors)"'
        )
      });
    }
    draft.schedule.days = days;
    // A cell edit takes the name the read gave.
    const sent = [];
    const queue = [
      `HTTP/1.1 200\n\n${JSON.stringify(body)}`,
      `HTTP/1.1 200\n\n${JSON.stringify({ message: "Done." })}`
    ];
    const edited = await call(
      "change_schedule_cell",
      {
        ...asked,
        day: "Monday",
        group: "Bunk 1 (Seniors)",
        time: "Lunch",
        activity: "Soccer",
        was: "Open"
      },
      {
        run: async (args, stdin) => {
          sent.push(stdin);
          return queue.shift();
        },
        ...modules
      }
    );
    expect(edited).toMatchObject({ ok: true });
    expect(JSON.parse(sent[1]).runs[0].groupId).toBe(second.id);
    door.shows("change_schedule_cell", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
        ],
        [
          "POST",
          "/services/apexrest/v1/schedule_cell",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            schedule: "Manual Build",
            change: "Placed Soccer · Bunk 1 (Seniors) · Monday · Lunch",
            said: "",
            runs: [
              {
                day: "2026-06-29",
                groupId: "g2",
                firstBlockId: "t3",
                before: [""],
                after: ["A:a3"],
                blockIds: ["t3"]
              }
            ]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
  });

  // API-1.123
  it("draftDaysNotReadAreNeverRefused: when no day can be read the answer says so, for any group or day asked for, instead of refusing the group", async () => {
    const unread = (day) => ({ ...day, problem: "It can't be opened." });
    for (const extra of [{}, { group: "Bunk 1" }, { group: "Bunk 9" }]) {
      const got = await draftAnswer(unread, extra);
      expect(got.ok).toBe(true);
      const answer = JSON.parse(got.text);
      expect(answer.days_not_read.length).toBeGreaterThan(0);
      expect(answer.days_not_read[0].problem).toBe("It can't be opened.");
      expect(answer.rows).toEqual([]);
      expect(answer.checks).toBeDefined();
    }
    door.shows("read_week_draft", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/read_week_draft?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
        ]
      ],
      told: [
        "This week's draft on its screen (Generated Schedule or Manual Build), exactly as the screen shows it now, which can differ from the published week. Its checks are the screen's counter: anything not listed, Shoresh didn't find.",
        '{"week":"Week 1","schedule":"Manual Build","checks":{"placed":"0 of 0 placed","needs_a_look":false,"still_needed":0,"priorities":[]},"days_not_read":[{"date":"2026-06-29","day":"Monday","problem":"It can\'t be opened."},{"date":"2026-06-30","day":"Tuesday","problem":"It can\'t be opened."}],"columns":["date","day","group","time_block","start_time","end_time","activity","notes"],"rows":[]}',
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.44, API-1.45, API-1.143
  // GEN-9.12, API-1.30
  it("electivesOverfillingAPlaceAreSaid: read_week_checks lists a place elective sets alone overfill, on either schedule", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const checks = async () => familyModules("checks");
    const { draft } = require(
      `${LWC}/weekEditor/__tests__/data/draftFixture.js`
    );
    const SET = "a0X000000000001AAA";
    const week = draft(
      [{ kind: "E", id: SET, name: "Chugim" }],
      [",1,", ",1,"]
    );
    const activities = [{ Id: "a3", Name: "Soccer", Location__c: "field" }];
    const locations = [{ Id: "field", Name: "Field", GroupsThatFit__c: 1 }];
    const inDivisions = (...ids) => ({
      activities,
      programs: [
        {
          divisions: ids.map((groups, i) => ({
            division: { Id: `div${i}` },
            groups: groups.map((Id) => ({ Id }))
          }))
        }
      ],
      electives: {
        offerings: [{ Id: "o1", ElectiveSet__c: SET, Activity__c: "a3" }]
      }
    });
    const either = {
      "Manual Build": {
        draft: {
          ...week,
          activityRecords: activities,
          locationRecords: locations
        }
      },
      "Generated Schedule": {
        inputs: {
          programId: "p1",
          weekId: "w1",
          days: week.schedule.days,
          groups: ["g1", "g2"].map((Id) => ({ Id, Name: Id })),
          activities,
          locations
        }
      }
    };
    const saidOf = async (schedule, setup) => {
      const read = { ...either[schedule], setup, labels: [], accepted: "[]" };
      const got = await call(
        "read_week_checks",
        { season: "Summer 2026", week: "Week 1", program: "Main", schedule },
        {
          run: async () => `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
          checks,
          edits: async () => familyModules("edits")
        }
      );
      return JSON.parse(got.text).to_look_at;
    };
    for (const schedule of Object.keys(either)) {
      expect(await saidOf(schedule, inDivisions(["g1"], ["g2"]))).toEqual([
        {
          line: "Chugim · Monday · Period 2: More groups at Field than fit",
          can_accept: false
        }
      ]);
      // One division's bunks taking it together are one group there.
      expect(await saidOf(schedule, inDivisions(["g1", "g2"]))).toBeUndefined();
    }
    // On a day a special day replaces, what Finalize would refuse on its own schedule.
    const [monday] = week.schedule.days;
    const specials = {
      days: [
        {
          dateValue: monday.dateValue,
          name: "Maccabiah Day",
          plan: { ...monday, groups: [monday.groups[0]], rows: [",1,"] },
          whole: {
            ...monday,
            groups: [monday.groups[0], { id: "t1", name: "Teen 1" }]
          }
        }
      ]
    };
    either["Manual Build"].draft.specials = specials;
    either["Generated Schedule"].inputs.specials = specials;
    for (const schedule of Object.keys(either)) {
      expect(await saidOf(schedule, inDivisions(["g1"], ["t1"]))).toEqual([
        {
          line: "Chugim · Monday · Period 2: More groups at Field than fit",
          can_accept: false
        }
      ]);
    }
  });

  // CORE-6.21, API-1.30: noted beside what needs a look, on either schedule, as on the screen.
  it('setupChangedIsALine: read_week_checks begins its things to look at with "Changed since: setup" while setup has changes to update to and nothing stops the comparing, on either schedule; an unbuilt week is refused', async () => {
    const LWC = "../../force-app/main/default/lwc";
    const checks = async () => familyModules("checks");
    const { draft } = require(
      `${LWC}/weekEditor/__tests__/data/draftFixture.js`
    );
    const week = draft([], [",1,", ",1,"]);
    const either = {
      "Manual Build": {
        draft: { ...week, activityRecords: [], locationRecords: [] }
      },
      "Generated Schedule": {
        inputs: {
          programId: "p1",
          weekId: "w1",
          days: week.schedule.days,
          groups: ["g1", "g2"].map((Id) => ({ Id, Name: Id })),
          activities: [],
          locations: []
        }
      }
    };
    const said = async (schedule, setupChanges) => {
      const read = {
        ...either[schedule],
        setup: {},
        labels: [],
        accepted: "[]",
        ...(setupChanges === undefined ? {} : { setup_changes: setupChanges })
      };
      const got = await call(
        "read_week_checks",
        { season: "Summer 2026", week: "Week 1", program: "Main", schedule },
        {
          run: async () => `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
          checks,
          edits: async () => familyModules("edits")
        }
      );
      return JSON.parse(got.text).to_look_at;
    };
    const line = { line: "Changed since: setup", can_accept: false };
    for (const schedule of Object.keys(either)) {
      // Changes to update to: the line, first, with nothing to accept.
      expect((await said(schedule, { changes: [{}], dots: [] }))[0]).toEqual(
        line
      );
      // No changes: no line.
      expect(await said(schedule, { changes: [], dots: [] })).toBeUndefined();
      expect(await said(schedule, undefined)).toBeUndefined();
      // The comparing stopped (a problem): said under the rail, not here.
      expect(
        await said(schedule, { changes: [{}], problem: "Can't compare." })
      ).toBeUndefined();
    }
    // A week never built is refused, so there is no checking to put the line in.
    const refused = await call(
      "read_week_checks",
      {
        season: "Summer 2026",
        week: "Week 1",
        program: "Main",
        schedule: "Generated Schedule"
      },
      {
        run: async () =>
          `HTTP/1.1 400\n\n${JSON.stringify({ message: `Week 1 hasn't been built for Seniors yet, so it has no checks.` })}`,
        checks,
        edits: async () => familyModules("edits")
      }
    );
    expect(refused).toMatchObject({
      ok: false,
      text: `Week 1 hasn't been built for Seniors yet, so it has no checks. ${DECIDES}`
    });
  });

  it("changesOfAreaAreSaid: read_week_checks says each group's changes of area, and they are nothing to look at", async () => {
    const {
      walkingDraft
    } = require("../../force-app/main/default/lwc/weekEditor/__tests__/data/draftFixture.js");
    const checks = async () => familyModules("checks");
    const saidOf = async (schedule, areas, draftOf = walkingDraft) => {
      const draft = draftOf(areas);
      const inputs = {
        programId: "p1",
        weekId: "w1",
        days: draft.schedule.days,
        groups: [
          { Id: "g1", Name: "Bunk 1" },
          { Id: "g2", Name: "Bunk 2" }
        ],
        activities: draft.activityRecords,
        locations: draft.locationRecords
      };
      const read = {
        ...(schedule === "Manual Build" ? { draft } : { inputs }),
        setup: {},
        labels: [],
        accepted: "[]"
      };
      const got = await call(
        "read_week_checks",
        { season: "Summer 2026", week: "Week 1", program: "Main", schedule },
        { run: async () => `HTTP/1.1 200\n\n${JSON.stringify(read)}`, checks }
      );
      return JSON.parse(got.text);
    };
    // Swim, Soccer, Boating, every cell filled and nothing short: movement alone never asks for
    // a look.
    const nothingElse = (areas) => {
      const draft = walkingDraft(areas);
      const [monday] = draft.schedule.days;
      return {
        ...draft,
        activities: draft.activities.map((a) => ({
          ...a,
          length: 1,
          minPerWeek: 0
        })),
        activityRecords: [
          ...draft.activityRecords,
          { Id: "a2", Name: "Boating", Location__c: "lake" }
        ],
        schedule: {
          ...draft.schedule,
          days: [
            {
              ...monday,
              groups: monday.groups.slice(0, 1),
              items: [
                ...monday.items,
                { kind: "A", id: "a2", name: "Boating", gone: false }
              ],
              rows: ["1,2,3"]
            }
          ]
        }
      };
    };
    const quiet = await saidOf(
      "Manual Build",
      ["Lakefront", "Fields"],
      nothingElse
    );
    expect(quiet.movement).toEqual(["Bunk 1: 2 changes of area. Monday: 2."]);
    expect(quiet.needs_a_look).toBe(false);
    // One cell left Open: a generated week needs a look, one built by hand is only unfinished.
    const oneOpen = (areas) => {
      const draft = nothingElse(areas);
      draft.schedule.days[0].rows = ["1,2,"];
      return draft;
    };
    for (const [schedule, needsALook] of [
      ["Manual Build", false],
      ["Generated Schedule", true]
    ]) {
      const { placed, needs_a_look } = await saidOf(
        schedule,
        ["Lakefront", "Fields"],
        oneOpen
      );
      expect([schedule, placed, needs_a_look]).toEqual([
        schedule,
        "2 of 3 placed",
        needsALook
      ]);
    }
    for (const schedule of ["Manual Build", "Generated Schedule"]) {
      const { movement, ...rest } = await saidOf(schedule, [
        "Lakefront",
        "Fields"
      ]);
      expect(movement).toEqual(["Bunk 1: 2 changes of area. Monday: 2."]);
      expect(rest).toEqual(await saidOf(schedule, [null, null]));
    }
  });

  it("manualBuildAsItsScreen: on a Manual Build week, read_week_checks measures the draft as its week editor does, and move_cell works the edit out with the editor's own module and sends it without locks", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const checks = async () => familyModules("checks");
    const edits = async () => familyModules("edits");
    const fixture = require(`${LWC}/weekEditor/__tests__/data/draftFixture.js`);
    // Bunk 1: Flagpole, Soccer, Open on Monday; Flagpole, Open, Open on Tuesday.
    const draft = fixture.draft(fixture.WITH_SOCCER, ["1,2,", "1,,"]);
    const read = { draft, setup: {}, labels: [], accepted: "[]" };
    const asked = {
      season: "Summer 2026",
      week: "Week 1",
      program: "Main",
      schedule: "Manual Build"
    };
    const answering = (seen) => {
      const queue = [
        `HTTP/1.1 200\n\n${JSON.stringify(read)}`,
        `HTTP/1.1 200\n\n${JSON.stringify({ message: "Done." })}`
      ];
      return async (args, stdin) => {
        seen.push({ args, stdin });
        return queue.shift();
      };
    };

    const seen = [];
    const got = await call("read_week_checks", asked, {
      run: answering(seen),
      checks
    });
    expect(seen[0].args[3]).toBe(
      "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
    );
    const m = await checks();
    const t = m.buildTerms([]);
    expect(got.ok).toBe(true);
    expect(JSON.parse(got.text)).toEqual(
      m.counterWords(
        m.manualMeasure(draft, { t, setup: {}, setupDots: new Map() }),
        m.readKept("[]"),
        undefined,
        undefined,
        false,
        true
      )
    );
    // Open and short until it is done, as on its screen: no needs-a-look mark for that alone.
    expect(JSON.parse(got.text)).toMatchObject({
      placed: "1 of 6 placed",
      needs_a_look: false
    });

    const sent = [];
    const moved = await call(
      "move_cell",
      {
        ...asked,
        day: "Monday",
        group: "Bunk 1",
        time: "Period 2",
        was: "Soccer",
        to_day: "Tuesday",
        to_group: "Bunk 1",
        to_time: "Period 2"
      },
      { run: answering(sent), edits }
    );
    expect(moved).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Done."
    });
    expect(sent[1].args[3]).toBe("/services/apexrest/v1/move_cell");
    const body = JSON.parse(sent[1].stdin);
    expect(body).toMatchObject({ ...asked, said: "" });
    expect(body.change).toMatch(/^Moved Soccer to Bunk 1 · Tuesday · Period 2/);
    expect(body.runs.length).toBeGreaterThan(0);
    for (const run of body.runs) {
      expect(run.locksBefore).toBeUndefined();
    }

    // API-1.143: Clear day and Clear week, as Manual Build's Edit menu runs them.
    const { toolRuns } = require(`${LWC}/weekEditor/tools.js`);
    const { serverRunsOf } = require(`${LWC}/weekEditor/handEdits.js`);
    const asTheScreen = (tool) =>
      serverRunsOf(
        toolRuns(tool, draft.schedule.days, { isAway: () => false }).runs,
        draft.schedule.days
      );
    const clearSent = [];
    const cleared = await call(
      "clear_day",
      { ...asked, day: "Monday" },
      { run: answering(clearSent), edits }
    );
    expect(cleared.ok).toBe(true);
    // WEEK-6.14: its own address, where the week is kept as "Before Clear Monday" first.
    expect(clearSent[1].args[3]).toBe("/services/apexrest/v1/clear_cells");
    const dayBody = JSON.parse(clearSent[1].stdin);
    expect(dayBody.change).toBe("Cleared Monday");
    // WEEK-6.15: the screen's own preview goes with it, for Shoresh to ask first.
    expect(dayBody.preview[dayBody.preview.length - 1]).toBe(
      'The week as it is now is kept in Versions as "Before Clear Monday".'
    );
    expect(dayBody.preview.length).toBeGreaterThan(1);
    expect(dayBody.confirm).toBeUndefined();
    const yesSent = [];
    // Shoresh asks, the person says Yes: the week is read again and its confirm sent, once.
    const askingFirst = async (args, stdin) => {
      yesSent.push({ args, stdin });
      if (!stdin) return `HTTP/1.1 200\n\n${JSON.stringify(read)}`;
      return `HTTP/1.1 200\n\n${JSON.stringify(
        JSON.parse(stdin).confirm
          ? { message: "Done." }
          : {
              message: "Nothing has been done yet.",
              preview: `Clear ${JSON.parse(stdin).change.replace("Cleared ", "")}.`,
              confirm: "ticket"
            }
      )}`;
    };
    await call(
      "clear_day",
      { ...asked, day: "Monday", confirm: "ticket" },
      { run: askingFirst, edits, answer: "yes" }
    );
    expect(JSON.parse(yesSent[1].stdin).confirm).toBeUndefined();
    expect(JSON.parse(yesSent[3].stdin).confirm).toBe("ticket");
    // No sends nothing confirmed. Clear Week asks the same way.
    const clicks = [
      ["clear_day", { ...asked, day: "Monday" }, "no"],
      ["clear_week", asked, "no"],
      ["clear_week", asked, "yes"]
    ];
    for (const [name, input, answer] of clicks) {
      await call(name, input, { run: askingFirst, edits, answer });
    }
    expect(dayBody.runs).toEqual(
      asTheScreen({
        kind: "clear",
        dates: [draft.schedule.days[0].dateValue],
        name: "Monday"
      })
    );
    const groupSent = [];
    await call(
      "clear_day",
      { ...asked, day: "Monday", group: "Bunk 1" },
      { run: answering(groupSent), edits }
    );
    const groupBody = JSON.parse(groupSent[1].stdin);
    expect(groupBody.change).toBe("Cleared Bunk 1 · Monday");
    const monday = draft.schedule.days[0];
    expect(groupBody.runs).toEqual(
      asTheScreen({
        kind: "clear",
        dates: [monday.dateValue],
        groupId: monday.groups.find((g) => g.name === "Bunk 1").id,
        name: "Bunk 1 · Monday"
      })
    );
    // Bunk 2 has nothing on Monday: its own day clears nothing, Bunk 1's cells untouched.
    const otherSent = [];
    const other = await call(
      "clear_day",
      { ...asked, day: "Monday", group: "Bunk 2" },
      { run: answering(otherSent), edits }
    );
    expect(other.text).toMatch(/^Nothing to clear/);
    expect(otherSent).toHaveLength(1);
    // The week as it is called, though the AI spelled it loosely.
    read.week_name = "Week 1";
    const weekSent = [];
    await call(
      "clear_week",
      { ...asked, week: "week 1" },
      { run: answering(weekSent), edits }
    );
    delete read.week_name;
    expect(weekSent[1].args[3]).toBe("/services/apexrest/v1/clear_cells");
    const weekBody = JSON.parse(weekSent[1].stdin);
    expect(weekBody.change).toBe("Cleared Week 1");
    expect(weekBody.runs).toEqual(
      asTheScreen({
        kind: "clear",
        dates: draft.schedule.days.map((d) => d.dateValue),
        name: "Week 1",
        inWeek: true
      })
    );
    // Nothing to clear is said, and nothing is sent.
    const emptySent = [];
    const empty = await call(
      "clear_day",
      { ...asked, day: "Tuesday" },
      { run: answering(emptySent), edits }
    );
    expect(empty.ok).toBe(true);
    expect(empty.text).toMatch(/^Nothing to clear/);
    expect(emptySent).toHaveLength(1);
    // A day a special day replaces: offered, as on the screen, and its tool's words said.
    draft.specials = {
      days: [
        { dateValue: draft.schedule.days[1].dateValue, name: "Visiting Day" }
      ]
    };
    const specialSent = [];
    const special = await call(
      "clear_day",
      { ...asked, day: "Tuesday" },
      { run: answering(specialSent), edits }
    );
    delete draft.specials;
    expect(special).toEqual({
      ok: true,
      status: 200,
      season: "Summer 2026",
      text: "Tuesday is Visiting Day: left as it is."
    });
    expect(specialSent).toHaveLength(1);
    door.shows("move_cell", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
        ],
        [
          "POST",
          "/services/apexrest/v1/move_cell",
          {
            season: "Summer 2026",
            week: "Week 1",
            program: "Main",
            schedule: "Manual Build",
            change: "Moved Soccer to Bunk 1 · Tuesday · Period 2",
            said: "",
            runs: [
              {
                day: "2026-06-29",
                groupId: "g1",
                firstBlockId: "t2",
                before: ["A:a3"],
                after: [""],
                blockIds: ["t2"]
              },
              {
                day: "2026-06-30",
                groupId: "g1",
                firstBlockId: "t2",
                before: [""],
                after: ["A:a3"],
                blockIds: ["t2"]
              }
            ]
          }
        ]
      ],
      told: ["Done.", "Season used: Summer 2026."]
    });
    door.shows("clear_day", {
      no: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
          ],
          [
            "POST",
            "/services/apexrest/v1/clear_cells",
            {
              season: "Summer 2026",
              week: "Week 1",
              program: "Main",
              schedule: "Manual Build",
              change: "Cleared Monday",
              said: "",
              runs: [
                {
                  day: "2026-06-29",
                  groupId: "g1",
                  firstBlockId: "t2",
                  before: ["A:a3"],
                  after: [""],
                  blockIds: ["t2"]
                }
              ],
              preview: [
                "Bunk 1 · Monday: Soccer",
                'The week as it is now is kept in Versions as "Before Clear Monday".'
              ]
            }
          ]
        ],
        told: [
          "Nothing was done: the person said no on their screen to: Clear Monday. Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it."
        ],
        asked: "In Salesforce: Pine Hollow (made up)\n\nClear Monday."
      },
      yes: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
          ],
          [
            "POST",
            "/services/apexrest/v1/clear_cells",
            {
              season: "Summer 2026",
              week: "Week 1",
              program: "Main",
              schedule: "Manual Build",
              change: "Cleared Monday",
              said: "",
              runs: [
                {
                  day: "2026-06-29",
                  groupId: "g1",
                  firstBlockId: "t2",
                  before: ["A:a3"],
                  after: [""],
                  blockIds: ["t2"]
                }
              ],
              preview: [
                "Bunk 1 · Monday: Soccer",
                'The week as it is now is kept in Versions as "Before Clear Monday".'
              ]
            }
          ],
          [
            "GET",
            "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
          ],
          [
            "POST",
            "/services/apexrest/v1/clear_cells",
            {
              season: "Summer 2026",
              week: "Week 1",
              program: "Main",
              schedule: "Manual Build",
              change: "Cleared Monday",
              said: "",
              runs: [
                {
                  day: "2026-06-29",
                  groupId: "g1",
                  firstBlockId: "t2",
                  before: ["A:a3"],
                  after: [""],
                  blockIds: ["t2"]
                }
              ],
              preview: [
                "Bunk 1 · Monday: Soccer",
                'The week as it is now is kept in Versions as "Before Clear Monday".'
              ],
              confirm: "ticket"
            }
          ]
        ],
        told: ["Done.", "Season used: Summer 2026."],
        asked: "In Salesforce: Pine Hollow (made up)\n\nClear Monday."
      }
    });
    door.shows("clear_week", {
      no: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
          ],
          [
            "POST",
            "/services/apexrest/v1/clear_cells",
            {
              season: "Summer 2026",
              week: "Week 1",
              program: "Main",
              schedule: "Manual Build",
              change: "Cleared Week 1",
              said: "",
              runs: [
                {
                  day: "2026-06-29",
                  groupId: "g1",
                  firstBlockId: "t2",
                  before: ["A:a3"],
                  after: [""],
                  blockIds: ["t2"]
                }
              ],
              preview: [
                "Bunk 1 · Monday: Soccer",
                'The week as it is now is kept in Versions as "Before Clear Week 1".'
              ]
            }
          ]
        ],
        told: [
          "Nothing was done: the person said no on their screen to: Clear Week 1. Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it."
        ],
        asked: "In Salesforce: Pine Hollow (made up)\n\nClear Week 1."
      },
      yes: {
        sent: [
          [
            "GET",
            "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
          ],
          [
            "POST",
            "/services/apexrest/v1/clear_cells",
            {
              season: "Summer 2026",
              week: "Week 1",
              program: "Main",
              schedule: "Manual Build",
              change: "Cleared Week 1",
              said: "",
              runs: [
                {
                  day: "2026-06-29",
                  groupId: "g1",
                  firstBlockId: "t2",
                  before: ["A:a3"],
                  after: [""],
                  blockIds: ["t2"]
                }
              ],
              preview: [
                "Bunk 1 · Monday: Soccer",
                'The week as it is now is kept in Versions as "Before Clear Week 1".'
              ]
            }
          ],
          [
            "GET",
            "/services/apexrest/v1/week_checks?season=Summer+2026&week=Week+1&program=Main&schedule=Manual+Build"
          ],
          [
            "POST",
            "/services/apexrest/v1/clear_cells",
            {
              season: "Summer 2026",
              week: "Week 1",
              program: "Main",
              schedule: "Manual Build",
              change: "Cleared Week 1",
              said: "",
              runs: [
                {
                  day: "2026-06-29",
                  groupId: "g1",
                  firstBlockId: "t2",
                  before: ["A:a3"],
                  after: [""],
                  blockIds: ["t2"]
                }
              ],
              preview: [
                "Bunk 1 · Monday: Soccer",
                'The week as it is now is kept in Versions as "Before Clear Week 1".'
              ],
              confirm: "ticket"
            }
          ]
        ],
        told: ["Done.", "Season used: Summer 2026."],
        asked: "In Salesforce: Pine Hollow (made up)\n\nClear Week 1."
      }
    });
  });
});

describe("a list import says its days as its own season (WEEK-2.6)", () => {
  // WEEK-2.6
  it("a Sunday-to-Thursday camp's first call, a list import, reads Day 2 as Monday", async () => {
    const LWC = "../../force-app/main/default/lwc";
    const imports = async () =>
      importModules({
        engine: require(`${LWC}/importEngine/importEngine.js`),
        lists: require(`${LWC}/lists/lists.js`),
        table: require(`${LWC}/listImport/table.js`),
        listFlow: require(`${LWC}/listImport/flow.js`),
        terms: require(`${LWC}/terms/terms.js`),
        screens: require(`${LWC}/screens/screens.js`),
        remembered: require(`${LWC}/remembered/remembered.js`),
        patterns: require(`${LWC}/patterns/patterns.js`),
        choices: require(`${LWC}/choicesReader/choicesReader.js`),
        flow: require(`${LWC}/importScreen/flow.js`),
        summary: require(`${LWC}/importScreen/summary.js`),
        fromFile: require(`${LWC}/specialSchedule/fromFile.js`)
      });
    // A camp read before, whose week starts on Monday: what the call must not lean on.
    require(`${LWC}/dayNames/dayNames.js`).setDayNaming({
      numbered: true,
      firstDay: 1
    });
    const sunToThu = {
      Id: "p1",
      Name: "Main",
      Sunday__c: true,
      Monday__c: true,
      Tuesday__c: true,
      Wednesday__c: true,
      Thursday__c: true,
      Friday__c: false,
      Saturday__c: false
    };
    const setup = {
      season: {
        Id: "a00000000000001AAA",
        Name: "Summer 2026",
        NumberedDays__c: true,
        StartDate__c: "2026-06-28"
      },
      weeks: [],
      weekExceptions: [],
      locationTypes: [],
      locations: [{ Id: "l1", Name: "Gym", GroupsThatFit__c: 2 }],
      activities: [
        {
          Id: "a1",
          Name: "Archery",
          Location__c: "l1",
          Length__c: 1,
          Priority__c: "Low",
          GroupsAtOnce__c: 1,
          EarlyWeekCount__c: 2,
          EarlyWeekByDay__c: "Monday"
        }
      ],
      programs: [
        {
          program: sunToThu,
          timeBlocks: [],
          divisions: [],
          fixedActivities: [],
          recurringActivities: []
        }
      ],
      schedules: [],
      labels: []
    };
    const read = JSON.stringify({
      season: "Summer 2026",
      setup,
      answers: [],
      seen: "s1"
    });
    const done = await call(
      "import_list",
      {
        season: "Summer 2026",
        list: "activities",
        file_name: "activities.csv",
        csv_text: "Activity,Location,Early in week\nArchery,Gym,2 by Day 2"
      },
      { run: async () => `HTTP/1.1 200\n\n${read}`, imports }
    );
    expect(done.ok).toBe(true);
    // Day 2 of a Sunday-first week is Monday, as set up: nothing differs.
    expect(done.text).not.toContain("Keep or Change");

    // API-1.6: a column's choices are in plain words, and an answer in them is read back.
    const columns = done.text.split("\n").find((l) => l.startsWith("Columns:"));
    expect(columns).toContain('"rain_plan" (Rain plan)');
    expect(columns).toContain('"groups_at_once" (Groups at once)');
    expect(columns.match(/"[a-z]+[A-Z]\w*"/g)).toBeNull();
    const chosen = await call(
      "import_list",
      {
        season: "Summer 2026",
        list: "activities",
        file_name: "activities.csv",
        csv_text: "Activity,Location,Early in week\nArchery,Gym,2 by Day 2",
        answers: { "columns|activities|location": "rain_plan" }
      },
      { run: async () => `HTTP/1.1 200\n\n${read}`, imports }
    );
    expect(chosen.text).toContain('"Location" → Rain plan');
  });
});

// API-1.161
describe("both MCP revisions are answered (API-1.161)", () => {
  const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28" };
  const listSeasons = (meta) =>
    handle(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_seasons", arguments: {}, ...meta }
      },
      {
        callFn: (n, input, opts) =>
          callAs(n, input, {
            camp: async () => ({ namespace: "", version: null }),
            ...opts,
            run: sfAnswering(200, '{"text":"Summer 2026 (now)."}')
          })
      }
    );

  it("theOldHandshakeIsAnsweredAsBefore: initialize gets 2025-06-18, and its answers have no 2026-07-28 fields", async () => {
    const init = await handle({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" }
    });
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.serverInfo.name).toBe("shoresh");
    expect(init.result.resultType).toBeUndefined();
    const listed = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list"
    });
    expect(listed.result).toEqual({ tools: tools() });
    const called = await listSeasons({});
    expect(called.result.resultType).toBeUndefined();
    expect(called.result.content.map((c) => c.text).join("\n")).toContain(
      "Summer 2026"
    );
    expect(called.result.isError).toBe(false);
  });

  it("serverDiscoverSaysTheSame: 2026-07-28's discover names its revision and declares what initialize does, and Skills over MCP (API-1.164)", async () => {
    const init = await handle({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {}
    });
    const found = await handle({
      jsonrpc: "2.0",
      id: "discover-1",
      method: "server/discover",
      params: {
        _meta: {
          ...META,
          "io.modelcontextprotocol/clientCapabilities": {}
        }
      }
    });
    expect(found.result).toEqual({
      resultType: "complete",
      supportedVersions: ["2026-07-28"],
      capabilities: {
        ...init.result.capabilities,
        extensions: {
          ...init.result.capabilities.extensions,
          "io.modelcontextprotocol/skills": { directoryRead: false }
        }
      },
      _meta: { "io.modelcontextprotocol/serverInfo": init.result.serverInfo },
      instructions: init.result.instructions,
      ttlMs: 0,
      cacheScope: "private"
    });
  });

  it("eachRequestNamesItsRevision: a 2026-07-28 tool list and tool call are the same tools and answers", async () => {
    const listed = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: META }
    });
    expect(listed.result).toEqual({
      resultType: "complete",
      tools: tools(),
      ttlMs: 0,
      cacheScope: "private"
    });
    const before = await listSeasons({});
    const now = await listSeasons({ _meta: META });
    expect(now.result).toEqual({ resultType: "complete", ...before.result });
    const pages = await handle({
      jsonrpc: "2.0",
      id: 2,
      method: "resources/list",
      params: { _meta: META }
    });
    expect(pages.result).toEqual({
      resultType: "complete",
      resources: [WEEK_VIEW],
      ttlMs: 0,
      cacheScope: "private"
    });
  });

  it("anUnknownRevisionIsRefusedWithTheOnesKnown: -32022 names the revision asked and the ones answered", async () => {
    const callFn = jest.fn();
    for (const method of ["server/discover", "tools/list", "tools/call"]) {
      const refused = await handle(
        {
          jsonrpc: "2.0",
          id: 4,
          method,
          params: {
            name: "list_seasons",
            arguments: {},
            _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01" }
          }
        },
        { callFn }
      );
      expect(refused.error).toEqual({
        code: -32022,
        message: "Unsupported protocol version",
        data: {
          supported: ["2026-07-28", "2025-06-18"],
          requested: "1900-01-01"
        }
      });
    }
    expect(callFn).not.toHaveBeenCalled();
  });

  it("theOldRevisionIsAnsweredAsBeforeHoweverItIsNamed: initialize with any _meta, and 2025-06-18 named on a request, get the old answers", async () => {
    for (const named of ["2026-07-28", "1900-01-01"]) {
      const init = await handle({
        jsonrpc: "2.0",
        id: 0,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          _meta: { "io.modelcontextprotocol/protocolVersion": named }
        }
      });
      expect(init.result.protocolVersion).toBe("2025-06-18");
      expect(init.result.resultType).toBeUndefined();
    }
    const listed = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {
        _meta: { "io.modelcontextprotocol/protocolVersion": "2025-06-18" }
      }
    });
    expect(listed.result).toEqual({ tools: tools() });
  });

  it("aMissingPageIsEachRevisionsOwnError: -32002 under 2025-06-18, -32602 under 2026-07-28", async () => {
    const ask = (meta) =>
      handle({
        jsonrpc: "2.0",
        id: 5,
        method: "resources/read",
        params: { uri: "ui://connector/nothing.html", ...meta }
      });
    expect((await ask({})).error.code).toBe(-32002);
    expect((await ask({ _meta: META })).error.code).toBe(-32602);
  });
});

// API-1.184
describe("before the camp accepts Shoresh's terms", () => {
  const words =
    "Shoresh can't be used until a Salesforce admin accepts its terms in the Shoresh Scheduling tab.";

  it("termsNotYetAccepted: a read and a change are refused in Shoresh's words alone, and no tool accepts the terms", async () => {
    const read = await call(
      "list_seasons",
      {},
      { run: sfAnswering(400, JSON.stringify({ message: words })) }
    );
    expect(read).toEqual({
      ok: false,
      status: 400,
      text: `${words} ${DECIDES}`
    });
    const seen = [];
    const change = await call(
      "lock_cells",
      {
        season: "Summer 2026",
        week: "Week 1",
        group: "Bunk 1",
        day: "Monday",
        time: "Period 1"
      },
      { run: sfAnswering(400, JSON.stringify({ message: words }), seen) }
    );
    expect(change).toEqual({
      ok: false,
      status: 400,
      text: `${words} ${DECIDES}`
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(tools().filter((t) => /terms/i.test(t.name))).toEqual([]);
  });
});

/** A camp's answers in turn, as sf prints them. */
const answering = (...answers) => {
  const queue = answers.map(
    ([status, body]) => `HTTP/1.1 ${status}\n\n${JSON.stringify(body)}`
  );
  return async () => queue.shift();
};
/** Shoresh asking first (API-1.106), then doing it on the confirm. */
const PREVIEWED = (words) => [
  200,
  {
    message: `Nothing has been done yet. ${words}`,
    preview: words,
    confirm: "t1"
  }
];
const SAID_NO = (words) =>
  `Nothing was done: the person said no on their screen to: ${words} ${DECIDES}`;
const YES_ASKED = (words) => `In Salesforce: Pine Hollow (made up)\n\n${words}`;

/** An ask-first action clicked No, then clicked Yes; `done` is Shoresh's answer to the confirm. */
async function bothClicks(name, input, words, done) {
  await call(name, input, {
    answer: "no",
    run: answering(PREVIEWED(words))
  });
  await call(name, input, {
    answer: "yes",
    run: answering(PREVIEWED(words), [200, { message: done }])
  });
}

/** What door.shows expects of those two clicks. */
function clicked(api, body, words, done, season = []) {
  const save = (sent) => ["POST", `/services/apexrest/v1/${api}`, sent];
  return {
    no: {
      sent: [save(body)],
      told: [SAID_NO(words)],
      asked: YES_ASKED(words)
    },
    yes: {
      sent: [save(body), save({ ...body, confirm: "t1" })],
      told: [done, ...season],
      asked: YES_ASKED(words)
    }
  };
}

describe("a camp's seasons and its removals, through the connector", () => {
  const saved = (api, body) => ({
    sent: [["POST", `/services/apexrest/v1/${api}`, body]],
    told: [`Done: ${api}.`]
  });
  const once = (api, body) =>
    call(api, body, { run: answering([200, { message: `Done: ${api}.` }]) });

  // API-1.139
  it("aCampIsMadeByItsName", async () => {
    await once("create_camp", { name: "Maple Grove" });
    door.shows("create_camp", saved("create_camp", { name: "Maple Grove" }));
    door.shows("create_camp", {
      sent: [
        ["POST", "/services/apexrest/v1/create_camp", { name: "Maple Grove" }]
      ],
      told: ["Done: create_camp."]
    });
  });

  // API-1.140
  it("aSeasonIsMadeWithItsDates", async () => {
    const season = {
      camp: "Maple Grove",
      name: "Summer 2027",
      start_date: "2027-06-21",
      end_date: "2027-08-13"
    };
    await once("create_season", season);
    door.shows("create_season", saved("create_season", season));
    door.shows("create_season", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/create_season",
          {
            camp: "Maple Grove",
            name: "Summer 2027",
            start_date: "2027-06-21",
            end_date: "2027-08-13"
          }
        ]
      ],
      told: ["Done: create_season."]
    });
  });

  // API-1.141
  it("aSeasonIsDeletedOnlyOnTheYes", async () => {
    const words = "Delete Summer 2025 and everything in it?";
    const body = { season: "Summer 2025" };
    await bothClicks("delete_season", body, words, "Deleted Summer 2025.");
    door.shows(
      "delete_season",
      clicked("delete_season", body, words, "Deleted Summer 2025.", [
        "Season used: Summer 2025."
      ])
    );
    door.shows("delete_season", {
      no: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/delete_season",
            { season: "Summer 2025" }
          ]
        ],
        told: [
          "Nothing was done: the person said no on their screen to: Delete Summer 2025 and everything in it? Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it."
        ],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nDelete Summer 2025 and everything in it?"
      },
      yes: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/delete_season",
            { season: "Summer 2025" }
          ],
          [
            "POST",
            "/services/apexrest/v1/delete_season",
            { season: "Summer 2025", confirm: "t1" }
          ]
        ],
        told: ["Deleted Summer 2025.", "Season used: Summer 2025."],
        asked:
          "In Salesforce: Pine Hollow (made up)\n\nDelete Summer 2025 and everything in it?"
      }
    });
  });

  // API-1.145
  it("aSeasonIsArchivedAndBroughtBack", async () => {
    for (const api of ["archive_season", "bring_back_season"]) {
      const body = { season: "Summer 2025" };
      await once(api, body);
      const expected = saved(api, body);
      expected.told.push("Season used: Summer 2025.");
      door.shows(api, expected);
    }
    door.shows("archive_season", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/archive_season",
          { season: "Summer 2025" }
        ]
      ],
      told: ["Done: archive_season.", "Season used: Summer 2025."]
    });
    door.shows("bring_back_season", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/bring_back_season",
          { season: "Summer 2025" }
        ]
      ],
      told: ["Done: bring_back_season.", "Season used: Summer 2025."]
    });
  });

  it("anElectiveIsDeletedOnlyOnTheYes", async () => {
    const words = 'Delete "Pottery" from Chugim?';
    const body = { elective_set: "Chugim", activity: "Pottery" };
    await bothClicks("delete_elective", body, words, "Deleted Pottery.");
    door.shows(
      "delete_elective",
      clicked("delete_elective", body, words, "Deleted Pottery.")
    );
    door.shows("delete_elective", {
      no: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/delete_elective",
            { elective_set: "Chugim", activity: "Pottery" }
          ]
        ],
        told: [
          'Nothing was done: the person said no on their screen to: Delete "Pottery" from Chugim? Nothing else was changed. This is for the person to decide: tell them, and don\'t change anything to work around it.'
        ],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nDelete "Pottery" from Chugim?'
      },
      yes: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/delete_elective",
            { elective_set: "Chugim", activity: "Pottery" }
          ],
          [
            "POST",
            "/services/apexrest/v1/delete_elective",
            { elective_set: "Chugim", activity: "Pottery", confirm: "t1" }
          ]
        ],
        told: ["Deleted Pottery."],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nDelete "Pottery" from Chugim?'
      }
    });
  });

  it("aLinkedChoiceIsDeletedOnlyOnTheYes", async () => {
    const words = 'Delete the linked choice "Pots"?';
    const body = { elective_set: "Chugim", name: "Pots" };
    await bothClicks("delete_linked_choice", body, words, "Deleted Pots.");
    door.shows(
      "delete_linked_choice",
      clicked("delete_linked_choice", body, words, "Deleted Pots.")
    );
    door.shows("delete_linked_choice", {
      no: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/delete_linked_choice",
            { elective_set: "Chugim", name: "Pots" }
          ]
        ],
        told: [
          'Nothing was done: the person said no on their screen to: Delete the linked choice "Pots"? Nothing else was changed. This is for the person to decide: tell them, and don\'t change anything to work around it.'
        ],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nDelete the linked choice "Pots"?'
      },
      yes: {
        sent: [
          [
            "POST",
            "/services/apexrest/v1/delete_linked_choice",
            { elective_set: "Chugim", name: "Pots" }
          ],
          [
            "POST",
            "/services/apexrest/v1/delete_linked_choice",
            { elective_set: "Chugim", name: "Pots", confirm: "t1" }
          ]
        ],
        told: ["Deleted Pots."],
        asked:
          'In Salesforce: Pine Hollow (made up)\n\nDelete the linked choice "Pots"?'
      }
    });
  });

  it("aWeekIsStartedByHandFromAnother", async () => {
    const body = { week: "Week 2", program: "Main", from_week: "Week 1" };
    await once("start_manual_week", body);
    door.shows("start_manual_week", saved("start_manual_week", body));
    door.shows("start_manual_week", {
      sent: [
        [
          "POST",
          "/services/apexrest/v1/start_manual_week",
          { week: "Week 2", program: "Main", from_week: "Week 1" }
        ]
      ],
      told: ["Done: start_manual_week."]
    });
  });
});

describe("each asks the person first: No does nothing, Yes sends it once", () => {
  const words = "Shoresh's own question, naming what would change.";
  for (const [name, input] of [
    ["delete_version", { week: "Week 1", version: "Try 2" }],
    ["apply_to_other_weeks", { week: "Week 1", to_week: "Week 2" }],
    ["finalize_electives", { week: "Week 1", elective_set: "Chugim" }],
    ["clear_electives", { week: "Week 1", seen: "r1:2" }],
    ["delete_from_setup", { kind: "activity", name: "Archery" }],
    [
      "change_in_setup",
      {
        kind: "fixed activity",
        name: "Lunch",
        fields: { time_block: "Period 2" },
        seen: { time_block: "Period 1" }
      }
    ],
    [
      "add_to_setup",
      {
        kind: "fixed activity",
        name: "Mifkad",
        fields: { time_block: "Period 1" }
      }
    ],
    // seen as AgentMergeLocations takes it: each place's exact name with its groups that fit.
    ["merge_locations", { name: "Pool", seen: { Pool: "1", pool: "2" } }],
    // seen as AgentCopySeason takes it: the copy's dates, the season's and each week's.
    [
      "copy_season",
      {
        name: "Summer 2027",
        start_date: "2027-06-21",
        seen: {
          season: "2027-06-21 to 2027-08-13",
          "Week 1": "2027-06-21 to 2027-06-25"
        }
      }
    ],
    ["update_to_match_setup", { week: "Week 1", changes: ["c1"], seen: "s1" }],
    // It asks only when another special day is on the day: seen names that one.
    [
      "put_special_day_on_day",
      {
        special_day: "Color War",
        week: "Week 1",
        day: "Monday",
        seen: "Maccabiah"
      }
    ],
    // AgentSpecialFrame asks only for the three actions that take cells away: each is here.
    [
      "change_special_schedule_frame",
      {
        special: "Color War",
        action: "remove_station",
        target: "Gold",
        seen: "4"
      }
    ]
  ]) {
    it(`asksFirst ${name}`, async () => {
      await bothClicks(name, input, words, "Done.");
      door.shows(name, clicked(name, input, words, "Done."));
    });
  }

  // API-1.78: the other two actions that take cells away ask the same way.
  for (const [action, target] of [
    ["remove_time_block", "Period 1"],
    ["clear", undefined]
  ]) {
    it(`asksFirst change_special_schedule_frame ${action}`, async () => {
      const name = "change_special_schedule_frame";
      const input = {
        special: "Color War",
        action,
        ...(target ? { target } : {}),
        seen: "4"
      };
      await bothClicks(name, input, words, "Done.");
      door.shows(name, clicked(name, input, words, "Done."));
    });
  }
});

describe("the last few actions, through the connector", () => {
  const api = (name) => `/services/apexrest/v1/${name}`;

  // API-1.1
  it("electivesOfferedAreReadForTheWeek", async () => {
    await call(
      "read_electives_offered",
      { week: "Week 1" },
      { run: answering([200, { season: "Summer 2026", records: [] }]) }
    );
    door.shows("read_electives_offered", {
      sent: [["GET", `${api("electives_offered")}?week=Week+1`]],
      told: [
        byName("read_electives_offered").about,
        '{"season":"Summer 2026","rows":[]}',
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.1
  it("theFinalElectiveSeatsAreRead", async () => {
    const seat = {
      camper_name: "Avery Madeup",
      bunk: "Bunk 1",
      activity: "Swim"
    };
    await call(
      "read_final_elective_seats",
      { week: "Week 1" },
      { run: answering([200, { season: "Summer 2026", records: [seat] }]) }
    );
    door.shows("read_final_elective_seats", {
      sent: [["GET", `${api("elective_seats")}?week=Week+1`]],
      told: [
        byName("read_final_elective_seats").about,
        '{"season":"Summer 2026","rows":[{"camper_name":"Avery Madeup","bunk":"Bunk 1","activity":"Swim"}]}',
        "Season used: Summer 2026."
      ]
    });
  });

  // API-1.133
  it("aLinkedChoiceIsRenamed", async () => {
    const linked = async () => ({ notesForAgent: () => [] });
    await call(
      "change_linked_choice",
      { name: "Pots", new_name: "Clay" },
      {
        linked,
        run: answering(
          [200, { message: "Renamed to Clay." }],
          [200, { elective_set: "Chugim" }]
        )
      }
    );
    door.shows("change_linked_choice", {
      sent: [
        [
          "POST",
          api("change_linked_choice"),
          { name: "Pots", new_name: "Clay" }
        ],
        ["GET", api("linked_choices")]
      ],
      told: ["Renamed to Clay."]
    });
  });

  // API-1.167
  it("aSupportCodeIsReadForItsDetail", async () => {
    const detail = { code: "K7Q-4MX", detail: "A made-up error." };
    await call(
      "read_support_code",
      { code: "K7Q-4MX" },
      { run: answering([200, detail]) }
    );
    door.shows("read_support_code", {
      sent: [["GET", `${api("read_support_code")}?code=K7Q-4MX`]],
      told: [byName("read_support_code").about, JSON.stringify(detail)]
    });
  });
});
