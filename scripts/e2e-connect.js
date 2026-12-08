#!/usr/bin/env node
/**
 * End-to-end check of the command line and code mode against the real test org (shoresh-test),
 * by the rules in docs/protocol/api/command-line.md (Command line API-1.109 to 1.113, Code mode API-1.114 to
 * 1.116, code mode for an AI API-1.118 to 1.122, and API-1.105, 1.106, 1.108 they carry, and a week's draft read, API-1.123). Not run in CI: run it by hand, once, with
 *
 *   node scripts/e2e-connect.js
 *
 * It runs the connector as a camp gets it (the Connector static resource's connector.js and
 * code.js, so the build engine and the screens' modules are there), on its own made-up camp,
 * "E2E Pinecrest (made up)", made by scripts/apex/e2e-pinecrest-seed.apex and taken out again
 * by scripts/apex/e2e-pinecrest-cleanup.apex. Every command names that camp's season, so no other
 * camp (Cedar Ridge, Hermes's) is ever read or changed. It holds the org lock
 * (/tmp/shoresh-test-org.lock) and refuses to start while a CI Scratch-org job is queued or
 * running. Files the downloads make in ~/Downloads are removed again. It prints a pass/fail table.
 * The built copy must be the version the org holds (API-1.156): deploy this branch first, or every
 * step is refused as older or newer than the camp's Shoresh.
 *
 * The ask-first round trip (preview, then the same request with its confirm) is done once, on a
 * version this check saved itself: here the check is the person saying yes. A product script must
 * never do that without a person (API-1.116).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");
const { orgNamespace, withNamespace } = require("./org-namespace");

const ROOT = path.join(__dirname, "..");
const SHIPPED = path.join(
  ROOT,
  "force-app/main/default/staticresources/Connector"
);
const ORG = "shoresh-test";
const LOCK = "/tmp/shoresh-test-org.lock";
const SEASON = "E2E Pinecrest Summer 2027";
const { PERSON_DECIDES } = require(path.join(SHIPPED, "client.js"));
// Shoresh's own words that an ask-first answer did nothing yet (AgentAskFirst.NOT_YET, its message
// part, API-1.106). The connector stopped reading them in #480, which took its copy away.
const NOT_YET = "Nothing has been done yet.";
// A refusal that already says "Nothing was changed." ends with the person-decides sentence without
// its own "Nothing else was changed." (API-1.105, #482), as the connector says it (client.js toAgent).
const PERSON_DECIDES_ONLY = PERSON_DECIDES.replace(
  /^Nothing else was changed\. /,
  ""
);
/** A refusal ends with API-1.105's sentence that the person decides, "Nothing" said once. */
const endsPersonDecides = (text) =>
  text.includes(`Nothing was changed. ${PERSON_DECIDES_ONLY}`) ||
  (text.includes(PERSON_DECIDES) &&
    !/nothing was changed\.\s*Nothing else was changed\./i.test(text));
const { toolResult, handle } = require(path.join(SHIPPED, "mcp.js"));

// ---------- the org: CI not using it, the lock, the camp ----------

function ciUsingTheOrg() {
  for (const status of ["in_progress", "queued"]) {
    const runs = JSON.parse(
      execFileSync("gh", [
        "run",
        "list",
        "--repo",
        "ShoreshHQ/shoresh-scheduling",
        "--status",
        status,
        "--json",
        "databaseId"
      ])
    );
    for (const { databaseId } of runs) {
      const jobs = JSON.parse(
        execFileSync("gh", [
          "run",
          "view",
          String(databaseId),
          "--repo",
          "ShoreshHQ/shoresh-scheduling",
          "--json",
          "jobs"
        ])
      ).jobs;
      if (
        jobs.some((j) => /Scratch org/.test(j.name) && j.status !== "completed")
      ) {
        return true;
      }
    }
  }
  return false;
}

function apex(file) {
  const out = spawnSync(
    "sf",
    [
      "apex",
      "run",
      "--file",
      path.join(ROOT, "scripts/apex", file),
      "--target-org",
      ORG,
      "--json"
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
  );
  const said = JSON.parse(out.stdout || "{}");
  if (!said.result?.success) {
    throw new Error(
      `${file} failed: ${said.result?.compileProblem || said.result?.exceptionMessage || said.message || "no answer"}`
    );
  }
}

// ---------- one command, and the rules every answer is held to ----------

const DOWNLOADS = path.join(os.homedir(), "Downloads");
const listDownloads = () =>
  fs.existsSync(DOWNLOADS) ? new Set(fs.readdirSync(DOWNLOADS)) : new Set();

function cli(args) {
  const run = spawnSync(
    process.execPath,
    [path.join(SHIPPED, "connector.js"), ...args, "--org", ORG],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
  );
  return { code: run.status, out: run.stdout, err: run.stderr };
}

const KIND = { 0: "done", 2: "refused", 3: "asks first", 1: "couldn't ask" };
// A sign-in address, session or token (API-1.113).
const SECRET =
  /frontdoor\.jsp|secur\/|login\.salesforce\.com|sid=|access_token|Bearer |00D[A-Za-z0-9]{12,15}![A-Za-z0-9._]+/;

/** The rule checks for one command's answer: [ruleId, passed, why] each. */
function checksFor(action, takesSeason, said, expect, csv, local) {
  const { code, out, err } = said;
  const kind = KIND[code] ?? `exit ${code}`;
  const text = code === 2 || code === 1 ? err : out;
  const checks = [];
  checks.push([
    "API-1.111",
    code === 0 || code === 2 || code === 3,
    `exit ${code} (${kind})`
  ]);
  if (expect !== "any") {
    checks.push(["expected", kind === expect, `wanted ${expect}`]);
  }
  checks.push([
    "API-1.110",
    code === 2 || code === 1
      ? out === "" && err !== ""
      : out !== "" && (err === "" || (csv && /^Season used: /.test(err))),
    "stdout for done and ask-first, stderr for refusals"
  ]);
  if (code === 2) {
    checks.push([
      "API-1.105",
      endsPersonDecides(text),
      "a refusal ends with the person decides"
    ]);
  }
  if (code === 3) {
    checks.push([
      "API-1.106",
      text.startsWith(NOT_YET) && /confirm: "[^"]+"/.test(text),
      "a preview says nothing was done and gives a confirm"
    ]);
  }
  if (local) {
    // A refusal made on this computer before Shoresh is asked names no season: none was used.
    checks.push([
      "API-1.110",
      code === 2 && !/^Season used: /m.test(out + err),
      "refused here, naming no season"
    ]);
  } else if (takesSeason && code !== 1) {
    const used = /^Season used: (.*)\.$/m.exec(out + err)?.[1];
    checks.push([
      "API-1.108",
      used === SEASON,
      used ? `Season used: ${used}` : "no Season used line"
    ]);
  }
  checks.push(["API-1.113", !SECRET.test(out + err), "no sign-in or token"]);
  return checks;
}

const rows = [];
const ctx = {};

/**
 * Runs one command, holds its answer to the rules, and keeps it for later steps. local: the
 * connector refuses it on this computer, before Shoresh is asked (API-1.110).
 */
function step(action, input = {}, expect = "done", more = [], local = false) {
  const args = [action];
  const schema = require(path.join(SHIPPED, "capabilities.js")).byName(action)
    .inputSchema.properties;
  const withSeason = schema.season ? { season: SEASON, ...input } : input;
  for (const [field, value] of Object.entries(withSeason)) {
    if (value === true && field === "as_csv") {
      args.push("--csv");
    } else {
      args.push(
        `--${field}`,
        typeof value === "string" ? value : JSON.stringify(value)
      );
    }
  }
  const said = cli(args);
  const checks = checksFor(
    action,
    Boolean(schema.season),
    said,
    expect,
    input.as_csv === true,
    local
  );
  const text = said.code === 0 || said.code === 3 ? said.out : said.err;
  for (const [id, holds, why] of more) checks.push([id, holds(text), why]);
  rows.push({
    what: `cli ${action}`,
    kind: KIND[said.code] ?? `exit ${said.code}`,
    checks,
    said: (said.code === 0 || said.code === 3 ? said.out : said.err).trim()
  });
  return said.code === 0 || said.code === 3 ? said.out : said.err;
}

/** A value an answer said, by its JSON name ("seen": "..."), or undefined. */
function said(text, name) {
  const m = new RegExp(
    `"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|\\{[^}]*\\})`
  ).exec(text);
  return m ? JSON.parse(m[1]) : undefined;
}
/** What read_week_draft's answer says a cell holds. */
function draftCell(text, group, day, time) {
  try {
    const answer = JSON.parse(
      text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
    );
    const at = (name) => answer.columns.indexOf(name);
    return answer.rows.find(
      (r) =>
        r[at("group")] === group &&
        r[at("day")] === day &&
        r[at("time_block")] === time
    )?.[at("activity")];
  } catch {
    return undefined;
  }
}
const confirmIn = (text) => /confirm: "([^"]+)"/.exec(text)?.[1];
/** A seen an answer gave in words: seen: "x" or seen: x. */
const seenIn = (text) => /seen: "?([^"\s]+?)"?(?:[\s.,;]|$)/.exec(text)?.[1];

/**
 * How many of a query's rows the org has now (read as the signed-in person). Names are written
 * bare and given the org's namespace here, when it was made with one (scripts/org-namespace.js).
 */
let namespaceRead;
function count(soql) {
  if (namespaceRead === undefined) namespaceRead = orgNamespace(ORG);
  const out = spawnSync(
    "sf",
    [
      "data",
      "query",
      "--query",
      withNamespace(soql, namespaceRead),
      "--target-org",
      ORG,
      "--json"
    ],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }
  );
  return JSON.parse(out.stdout || "{}").result?.totalSize ?? -1;
}

/** A read-back in the org, held to a rule like an answer is. */
function landed(what, id, soql, wanted) {
  const n = count(soql);
  rows.push({
    what: `org ${what}`,
    kind: `${n} rows`,
    checks: [[id, n === wanted, `wanted ${wanted}, found ${n}`]],
    said: soql
  });
}

const IN_SEASON = `Season__r.Name = '${SEASON}'`;
const has = (words) => (text) => text.includes(words);
const ticketed = (action, input, done) => {
  const preview = step(action, input, "asks first");
  return step(action, { ...input, confirm: confirmIn(preview) }, "done", [
    ["API-1.106", has(done), `done with its preview's confirm: "${done}"`]
  ]);
};

// ---------- electives, all the way (the seed's Chugim in Week 2) ----------

function electives() {
  const at = { week: "Week 2", elective_set: "Chugim" };
  const campers = [
    ["E2E-1", "Avery Madeup", "Bunk 1"],
    ["E2E-2", "Blake Madeup", "Bunk 1"],
    ["E2E-3", "Casey Madeup", "Bunk 2"]
  ];
  // Start the week's electives as a person does, with a choices file (API-1.117).
  const sheet = {
    ...at,
    file_name: "chugim-week2.csv",
    csv_text:
      "Camper,Camper number,Bunk,Choice 1,Choice 2\n" +
      campers
        .map(([, name, bunk], i) => `${name},${i + 1},${bunk},Swim,Art`)
        .join("\n") +
      "\n"
  };
  const sheetReview = step("import_choices", sheet, "done", [
    ["API-1.117", has("- 3 campers: "), "reviewed as the screen counts it"]
  ]);
  // Said in the screen's own word, Import (#391).
  step(
    "import_choices",
    { ...sheet, save: true, seen: seenIn(sheetReview) },
    "done",
    [
      [
        "API-1.117",
        has('Imported 3 campers to "Chugim · Week 2"'),
        "the week's electives started"
      ]
    ]
  );
  landed(
    "run started",
    "API-1.117",
    `SELECT Id FROM ElectiveRun__c WHERE ${IN_SEASON}`,
    1
  );
  // The run says which file it came from, as the screen's does (the CSV's SHA-256).
  landed(
    "file fingerprint",
    "API-1.117",
    `SELECT Id FROM ElectiveRun__c WHERE ${IN_SEASON} AND SourceFingerprint__c != null`,
    1
  );
  // The campers came in with the sheet, in its bunks (the screen's own Bring in).
  landed(
    "choices in",
    "API-6.4",
    `SELECT Id FROM Preference__c WHERE ElectiveRun__r.${IN_SEASON} AND Group__c != null`,
    3
  );
  step("read_electives_offered", { week: "Week 2" }, "done", [
    [
      "API-1.6",
      (t) => t.includes('"Swim"') && t.includes('"Art"'),
      "both offerings"
    ]
  ]);
  const now = () =>
    seenIn(
      step("read_elective_seats_now", at, "done", [
        ["API-1.66", has("Chugim in Week 2"), "the run read"]
      ])
    );
  // Assign asks first (API-1.106): its preview says only the seats that change, then the yes.
  const assign = (seen, preview, done) =>
    step(
      "assign_elective_seats",
      {
        ...at,
        seen,
        confirm: confirmIn(
          step("assign_elective_seats", { ...at, seen }, "asks first", [
            ["API-1.106", has(preview), `the preview says: "${preview}"`]
          ])
        )
      },
      "done",
      [["API-1.67", has("3 of 3 placed"), done]]
    );
  assign(
    now(),
    "This assigns seats in Chugim in Week 2, in the Draft: 3 seats placed from the campers' choices. There is no undo.",
    "every camper seated"
  );
  // Same camp, same choices, Assign again: exactly the same seats (same inputs, same output).
  const seatLines = (text) =>
    text
      .split("\n")
      .filter((l) => / #\d+, Bunk \d: /.test(l))
      .join("\n");
  const once = seatLines(step("read_elective_seats_now", at, "done"));
  assign(
    now(),
    "in the Draft: no seat changes; 3 seats stay as they are. There is no undo.",
    "seated again"
  );
  step("read_elective_seats_now", at, "done", [
    [
      "API-1.67",
      (t) => seatLines(t) === once && once.includes(": Monday, Period 1: "),
      "exactly the same seats as the first Assign"
    ]
  ]);
  landed(
    "seats",
    "API-1.67",
    `SELECT Id FROM Assignment__c WHERE ElectiveRun__r.${IN_SEASON}`,
    3
  );
  step(
    "lock_elective_seat",
    {
      ...at,
      camper: "Avery Madeup",
      day: "Monday",
      time: "Period 1",
      locked: true,
      seen: now()
    },
    "done",
    [["API-1.69", has("Locked Avery Madeup"), "locked"]]
  );
  step(
    "lock_elective_seat",
    {
      ...at,
      camper: "Avery Madeup",
      day: "Monday",
      time: "Period 1",
      locked: false,
      seen: now()
    },
    "done",
    [["API-1.69", has("Unlocked Avery Madeup"), "unlocked"]]
  );
  // Whoever Assign put in Art: Swim (2 seats) is full, and a move by hand there goes through and
  // is said over its seats (ELECT-4.5); moving them to Swim again, where they now are, changes
  // nothing.
  const seats = step("read_elective_seats_now", at, "done");
  const inArt =
    /- ([^#\n]+?) #\d+, Bunk \d: Monday, Period 1: Art/.exec(seats)?.[1] ??
    "Casey Madeup";
  step(
    "move_elective_seat",
    {
      ...at,
      camper: inArt,
      day: "Monday",
      time: "Period 1",
      elective: "Swim",
      seen: seenIn(seats)
    },
    "done",
    [
      ["API-1.68", has(`Moved ${inArt} to Swim, locked.`), "moved by hand"],
      [
        "ELECT-4.5",
        has("Swim is over its seats on Monday, Period 1: 3 of 2."),
        "a full offering goes over, said"
      ]
    ]
  );
  step(
    "move_elective_seat",
    {
      ...at,
      camper: inArt,
      day: "Monday",
      time: "Period 1",
      elective: "Swim",
      seen: now()
    },
    "done",
    [
      [
        "API-1.68",
        has(`${inArt} is already in Swim then; nothing changed.`),
        "already there, said truly"
      ]
    ]
  );
  // Swim is over its seats now, so Finalize is refused naming it (ELECT-5.7, #395), straight
  // away, with nothing asked and no confirm (API-1.181). So is a Clear of seats still being worked
  // on. The person moves the camper back to Art, and then it finalizes.
  step("finalize_electives", at, "refused", [
    [
      "ELECT-5.7",
      has("Not finalized. Swim is over its seats on Monday, Period 1: 3 of 2."),
      "refused while over its seats, naming it"
    ],
    ["API-1.181", (text) => !confirmIn(text), "refused before asking"]
  ]);
  const working = step("read_electives_to_clear", {}, "done");
  step(
    "clear_electives",
    { week: "Week 2", seen: seenIn(working) },
    "refused",
    [
      [
        "API-1.181",
        (text) => /is still being worked on\./.test(text) && !confirmIn(text),
        "seats still worked on: refused before asking"
      ]
    ]
  );
  step(
    "move_elective_seat",
    {
      ...at,
      camper: inArt,
      day: "Monday",
      time: "Period 1",
      elective: "Art",
      seen: now()
    },
    "done",
    [["API-1.68", has(`Moved ${inArt} to Art, locked.`), "moved back"]]
  );
  ticketed("finalize_electives", at, "Finalized Chugim in Week 2");
  step("read_final_elective_seats", { week: "Week 2" }, "done", [
    ["API-6.2", has('"camper_name": "Casey Madeup"'), "finalized seats go out"]
  ]);
  for (const f of [
    "rosters",
    "print_rosters",
    "camper_schedules",
    "full_report",
    "campers"
  ]) {
    step("download_elective_files", { ...at, file: f }, "done", [
      ["API-1.88", has("Saved Chugim Week 2"), `${f} made`]
    ]);
  }
  const clear = step("read_electives_to_clear", {}, "done", [
    ["API-1.71", has("3 campers in all"), "what the Clear would take"]
  ]);
  // Said as the screen's own Clear says it, in the camp's words (API-1.72, CORE-1.0, #423).
  ticketed(
    "clear_electives",
    { week: "Week 2", seen: seenIn(clear) },
    "Cleared these seats and 3 campers."
  );
  landed(
    "campers cleared",
    "API-1.72",
    `SELECT Id FROM Camper__c WHERE ${IN_SEASON}`,
    0
  );
}

// ---------- imports that save, read back, undone ----------

function importsSave() {
  const lastSeen = (from) => {
    const text = step("read_last_imports", {}, "done");
    const re = from
      ? new RegExp(`Last from ${from}:[^;]*?seen: "([^"]+)"`)
      : /Last import:[^;]*?seen: "([^"]+)"/;
    return re.exec(text)?.[1];
  };
  const undo = (from, what) =>
    ticketed(
      "undo_import",
      { seen: lastSeen(from), ...(from ? { from } : {}) },
      what
    );
  const activity = (name, wanted, id) =>
    landed(
      `activity ${name}`,
      id,
      `SELECT Id FROM Activity__c WHERE ${IN_SEASON} AND Name = '${name}'`,
      wanted
    );

  // A list (Camp Setup's Import a list): review, save, read back, undo, gone.
  const list = {
    list: "activities",
    file_name: "e2e-list.csv",
    csv_text: "Activity,Location\nArchery,Field\n"
  };
  const review = step("import_list", list, "done", [
    ["API-1.80", has("Ready to save: Add 1"), "reviewed"]
  ]);
  step("import_list", { ...list, save: true, seen: seenIn(review) }, "done", [
    ["API-1.80", has("Added 1 activity"), "saved"]
  ]);
  activity("Archery", 1, "API-1.80");
  undo(null, "Import undone");
  activity("Archery", 0, "API-1.83");

  // The camp worksheet.
  const sheet = {
    file_name: "e2e-sheet.csv",
    csv_text: "Activity,Location\nClimbing,Field\n"
  };
  const sheetReview = step("import_worksheet", sheet, "done", [
    ["API-1.81", has("Add 1"), "reviewed"]
  ]);
  step(
    "import_worksheet",
    { ...sheet, save: true, seen: seenIn(sheetReview) },
    "done",
    [["API-1.81", has("Added"), "saved"]]
  );
  activity("Climbing", 1, "API-1.81");
  undo(null, "Import undone");
  activity("Climbing", 0, "API-1.83");

  // Import last year: a by-group file for each bunk.
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const files = ["Bunk 1", "Bunk 2"].map((g) => ({
    file_name: `Camp - ${g}.csv`,
    csv_text: [
      ["Time", ...days],
      ["Period 1 9:00-9:50", ...days.map(() => "Swim")],
      ["Period 2 10:00-10:50", ...days.map(() => "Rowing")],
      ["Lunch 11:00-11:50", ...days.map(() => "Lunch")]
    ]
      .map((r) => r.join(","))
      .join("\n")
  }));
  const answers = {
    "week|the file's week": "Week 1",
    "kind|Rowing": "activity"
  };
  const lastYear = step("import_last_year", { files, answers }, "done", [
    ["API-1.84", has("Ready to save"), "reviewed"]
  ]);
  step(
    "import_last_year",
    { files, answers, save: true, seen: seenIn(lastYear) },
    "done",
    [["API-1.84", (t) => !/Nothing (is|was) saved/.test(t), "saved"]]
  );
  activity("Rowing", 1, "API-1.84");
  undo(null, "Import undone");
  activity("Rowing", 0, "API-1.83");

  // A special day's schedule from a file.
  step("add_to_setup", { kind: "special day", name: "Lake day" }, "done");
  const plan = step("read_special_schedule", { special: "Lake day" }, "done");
  step(
    "import_special_schedule",
    {
      special: "Lake day",
      seen: seenIn(plan),
      file_name: "e2e-lake.csv",
      csv_text: "Time,Bunk 1,Bunk 2\n9:00 AM,Swim,Art\n10:00 AM,Art,Swim\n"
    },
    "done",
    [["API-1.85", (t) => !/Nothing was imported/.test(t), "imported"]]
  );
  step("read_special_schedule", { special: "Lake day" }, "done", [
    ["API-1.85", (t) => /Bunk 1 Swim/.test(t), "the file's cells are there"]
  ]);
}

// ---------- every command, once ----------

function everyCommand() {
  const week = { week: "Week 1" };
  step("list_seasons", {}, "done");
  // Setup reads and changes.
  step("read_camp_words");
  step("read_from_setup", { kind: "activity", name: "Swim" });
  const swim = step("read_from_setup", { kind: "location", name: "Pool" });
  step(
    "change_in_setup",
    {
      kind: "location",
      name: "Pool",
      fields: { groups_that_fit: "3" },
      seen: { groups_that_fit: said(swim, "groups_that_fit") ?? "2" }
    },
    "any"
  );
  step(
    "add_to_setup",
    { kind: "location", name: "Lake", fields: { groups_that_fit: "2" } },
    "any"
  );
  step(
    "rename_in_setup",
    { kind: "location", name: "Lake", new_name: "Lakefront" },
    "any"
  );
  step("read_delete_question", { kind: "location", name: "Lakefront" }, "any");
  const del = step(
    "delete_from_setup",
    { kind: "location", name: "Lakefront" },
    "asks first"
  );
  ctx.deleteConfirm = confirmIn(del);
  step("read_activity_details", { name: "Art" });
  step(
    "change_activity_details",
    { name: "Art", fields: { notes: "Bring smocks" }, seen: { notes: "" } },
    "any"
  );
  step(
    "fill_in_weeks",
    { seen: { start_date: "2027-07-05", end_date: "2027-07-16" } },
    "any"
  );
  step(
    "change_camp_words",
    { words: { group: "Bunk / Bunks" }, seen: { group: "(blank)" } },
    "any"
  );
  step(
    "change_season",
    { fields: { end_date: "2027-07-16" }, seen: { end_date: "2027-07-16" } },
    "any"
  );
  // The short-week choice (API-1.142), keep to keep, so the rest of the run is unchanged.
  step("change_season", {
    fields: { short_week: "keep" },
    seen: { short_week: "keep" }
  });
  // Clear day and week are Manual Build's (API-1.143); questions left by the last import (API-1.144).
  step("clear_day", { ...week, day: "Monday" }, "any");
  step("clear_week", week, "any");
  step("import_last_year", { open_questions: true }, "any");
  step("read_same_locations", { name: "Pool" }, "any");
  step("merge_locations", { name: "Pool", seen: { Pool: "3" } }, "any");
  step("read_setup_guesses");
  step(
    "mark_looks_right",
    {
      kind: "activity",
      name: "Swim",
      field: "how_often",
      seen: "1 to 5 a week"
    },
    "any"
  );
  step("read_guessed_electives");
  step("elective_looks_right", { activity: "Swim", seen: "guessed" }, "any");
  const copy = step("read_season_copy", { start_date: "2028-07-03" }, "any");
  step(
    "copy_season",
    {
      name: "E2E Pinecrest Summer 2028",
      start_date: "2028-07-03",
      seen: said(copy, "seen") ?? { season: "x" }
    },
    "any"
  );
  // A person's AI brings data in only as the screens do (import_list, import_choices); the
  // bring_in_* doors are for other systems sending it themselves, not offered to it (API-1.6).
  // The week: build, check, publish, read.
  step("build_week", week);
  const checks = step("read_week_checks", week);
  ctx.seen = said(checks, "seen");
  const finding = /"([^"]+: \d+ of \d+)"/.exec(checks)?.[1];
  step("accept_line", { ...week, line: finding ?? "Swim: 1 of 2" }, "any");
  step("publish_week", week);
  const csv = step("read_group_schedule", { ...week, as_csv: true });
  step("read_group_schedule", week);
  step("read_activity_schedule", week);
  step("read_electives_offered", week, "any");
  step("read_final_elective_seats", week, "any");
  // A cell from what was published: Bunk 1, Monday, Period 1.
  const cell =
    /Week 1,2027-07-05,Bunk 1,Period 1,[^,]*,[^,]*,([^,\n]*)/
      .exec(csv)?.[1]
      ?.trim() ?? "Art";
  const other = cell === "Soccer" ? "Art" : "Soccer";
  const at = { ...week, group: "Bunk 1", day: "Monday", time: "Period 1" };
  step(
    "change_schedule_cell",
    { ...at, was: cell, activity: other, seen: ctx.seen },
    "any"
  );
  const holds = rows[rows.length - 1].kind === "done" ? other : cell;
  // Undo is held for one conversation, as the screen's for one open page (API-1.14): each command
  // line command runs on its own, so it has nothing to undo, and says so.
  step("undo_last_change", week, "refused", [
    [
      "API-1.14",
      (t) => t.includes("The command line can't undo"),
      "the command line holds no Undo"
    ]
  ]);
  // The draft as its screen has it: the cell just changed, which the published week doesn't
  // have, and the seen the edits below take (API-1.123).
  ctx.seen = said(
    step("read_week_draft", week, "done", [
      [
        "API-1.123",
        (t) => draftCell(t, "Bunk 1", "Monday", "Period 1") === holds,
        `Bunk 1 · Monday · Period 1 holds ${holds}`
      ],
      ["API-1.123", (t) => Boolean(said(t, "seen")), "gives seen"]
    ]),
    "seen"
  );
  step(
    "move_cell",
    {
      ...week,
      day: "Monday",
      group: "Bunk 1",
      time: "Period 1",
      was: cell,
      to_day: "Tuesday",
      to_group: "Bunk 1",
      to_time: "Period 1",
      seen: ctx.seen
    },
    "any"
  );
  ctx.seen = said(step("read_week_checks", week), "seen");
  step(
    "take_out_cell",
    {
      ...week,
      day: "Wednesday",
      group: "Bunk 2",
      time: "Period 2",
      was: "x",
      seen: ctx.seen
    },
    "any"
  );
  step(
    "copy_cells",
    {
      ...week,
      day: "Monday",
      groups: ["Bunk 1"],
      time: "Period 2",
      to_day: "Thursday",
      to_group: "Bunk 3",
      to_time: "Period 2",
      seen: ctx.seen
    },
    "any"
  );
  ctx.seen = said(step("read_week_checks", week), "seen");
  step("rainy_day", { ...week, day: "Friday", seen: ctx.seen }, "any");
  ctx.seen = said(step("read_week_checks", week), "seen");
  step(
    "lock_cells",
    { ...week, day: "Monday", group: "Bunk 4", seen: ctx.seen },
    "any"
  );
  ctx.seen = said(step("read_week_checks", week), "seen");
  step(
    "unlock_cells",
    { ...week, day: "Monday", group: "Bunk 4", seen: ctx.seen },
    "any"
  );
  // A group or day left out is refused, never widened (API-1.107).
  step(
    "lock_cells",
    { ...week, day: "Monday", group: "", seen: ctx.seen },
    "refused"
  );
  // The Build menu (API-1.127 to API-1.130), ending with the week built again.
  step("try_another_option", week);
  step("bring_back_option", { ...week, option: 1 });
  step("fill_open_cells", week, "any");
  step("start_over_week", week);
  step("build_week", week);
  // Linked choices (API-1.131 to API-1.134).
  step("read_linked_choices", {}, "any");
  step(
    "make_linked_choice",
    { activity: "Nope", times: [{ day: "Monday", time: "Period 1" }] },
    "any"
  );
  step("change_linked_choice", { name: "Nope", new_name: "Still nope" }, "any");
  step("delete_linked_choice", { name: "Nope" }, "any");
  // Offerings (API-1.135 to API-1.137).
  step("read_electives_list", {}, "any");
  step(
    "change_elective",
    { activity: "Nope", fields: { seats: "1" }, seen: { seats: "2" } },
    "any"
  );
  step("delete_elective", { activity: "Nope" }, "any");
  // A placement's length (API-1.138).
  step(
    "change_cell_length",
    {
      ...week,
      day: "Monday",
      group: "Bunk 1",
      time: "Period 1",
      was: "Nope",
      ends_at: "Period 1"
    },
    "any"
  );
  // A camp and seasons (API-1.139 to API-1.141); this org has camps, so a new one is refused.
  step("create_camp", { name: "Nope" }, "refused");
  step(
    "create_season",
    { name: "Nope", start_date: "soon", end_date: "soon" },
    "refused"
  );
  step("delete_season", { season: SEASON }, "refused");
  step("read_setup_changes", week, "any");
  step("update_to_match_setup", { ...week, changes: [], seen: "x" }, "any");
  // Versions.
  step("save_version", { ...week, name: "E2E try" });
  step("list_versions", week);
  step(
    "rename_version",
    { ...week, version: "E2E try", name: "E2E try 2" },
    "any"
  );
  const delv = step(
    "delete_version",
    { ...week, version: "E2E try 2" },
    "asks first"
  );
  // A confirm that isn't this preview's is refused with nothing done (API-1.106).
  step(
    "delete_version",
    { ...week, version: "E2E try 2", confirm: "not-the-one" },
    "refused"
  );
  // The round trip, on this check's own version (here the check is the person saying yes).
  if (confirmIn(delv)) {
    step(
      "delete_version",
      { ...week, version: "E2E try 2", confirm: confirmIn(delv) },
      "done"
    );
  }
  step("restore_version", { ...week, version: "Published" }, "any");
  step("unpublish_week", week, "any");
  step("start_manual_week", { week: "Week 2" }, "any");
  // Electives (this camp has no elective set: Shoresh says so).
  step("read_elective_seats_now", week, "any");
  step("assign_elective_seats", { ...week, seen: "x" }, "any");
  step(
    "move_elective_seat",
    {
      ...week,
      camper: "Avery Madeup",
      day: "Monday",
      time: "Period 1",
      elective: "Swim",
      seen: "x"
    },
    "any"
  );
  step(
    "lock_elective_seat",
    {
      ...week,
      camper: "Avery Madeup",
      day: "Monday",
      time: "Period 1",
      locked: true,
      seen: "x"
    },
    "any"
  );
  step("change_seats", { ...week, seen: "x" }, "any");
  step("finalize_electives", week, "any");
  const clear = step("read_electives_to_clear", {}, "any");
  step("clear_electives", { seen: said(clear, "seen") ?? "x" }, "any");
  // Special days and events.
  step("add_to_setup", { kind: "special day", name: "Color war" }, "any");
  step("read_special_days");
  step(
    "put_special_day_on_day",
    {
      special_day: "Color war",
      week: "Week 2",
      day: "Wednesday",
      seen: "none"
    },
    "any"
  );
  step(
    "take_special_day_off_day",
    {
      special_day: "Color war",
      week: "Week 2",
      day: "Wednesday",
      seen: "Color war"
    },
    "any"
  );
  step(
    "place_special_event",
    {
      ...week,
      event: "Campfire",
      day: "Monday",
      groups: ["Bunk 1"],
      time: "Period 4"
    },
    "any"
  );
  const special = step(
    "read_special_schedule",
    { special: "Color war" },
    "any"
  );
  step(
    "change_special_schedule_cell",
    {
      special: "Color war",
      column: "Bunk 1",
      time: "Period 1",
      was: "Open",
      activity: "Swim"
    },
    "any"
  );
  step(
    "change_special_schedule_frame",
    {
      special: "Color war",
      action: "clear",
      seen: said(special, "seen") ?? "none"
    },
    "any"
  );
  step(
    "set_it_up",
    { week: "Week 2", kind: "special day", name: "Color war" },
    "any"
  );
  // Imports.
  const csvText = "Activity,Location\nArchery,Field\n";
  step(
    "import_list",
    { list: "activities", file_name: "e2e.csv", csv_text: csvText },
    "any"
  );
  step("import_worksheet", { file_name: "e2e.csv", csv_text: csvText }, "any");
  step(
    "import_last_year",
    { files: [{ file_name: "e2e.csv", csv_text: csvText }] },
    "any"
  );
  step(
    "import_special_schedule",
    {
      special: "Color war",
      seen: said(special, "seen") ?? "none",
      file_name: "e2e.csv",
      csv_text: "Time,Bunk 1\n9:00 AM,Swim\n10:00 AM,Art\n"
    },
    "any"
  );
  const imports = step("read_last_imports", {}, "any");
  step("undo_import", { seen: said(imports, "seen") ?? "x" }, "any");
  step("read_failed_sends");
  // Files (removed from ~/Downloads afterwards).
  step("download_schedule", week, "any");
  step("download_special_schedule", { special: "Color war" }, "any");
  step("download_elective_files", week, "any");
  step("download_setup", {}, "any");
  // Learned answers.
  // An answer is named by its line on What Shoresh has learned, never by its Id (API-1.150, #468).
  const learned = step("read_learned_answers", {}, "any");
  // A remembered answer's line, before its (how) and [mark], and its seen (connect/learned.js
  // lineText).
  const knew = learned.indexOf("What Shoresh already knew");
  const remembered =
    /^- (.+?) \([^()]*\)(?: \[[^\]]*\])? - remembered now: seen ("(?:[^"\\]|\\.)*")/m.exec(
      knew < 0 ? learned : learned.slice(0, knew)
    );
  const line = remembered?.[1];
  const seen = remembered ? JSON.parse(remembered[2]) : "x";
  step(
    "change_learned_answer",
    { line: line ?? "none", answer: "x", seen },
    "any"
  );
  step("forget_learned_answer", { line: line ?? "none", seen }, "any");
  step("forget_learned_pattern", { pattern: "none", seen: "x" }, "any");
  // The command line holds no Undo between commands, so this is refused here, nothing asked
  // (API-1.97).
  step(
    "undo_learned_answer",
    { undo: "none" },
    "refused",
    [
      [
        "API-1.97",
        (t) => t.startsWith("There's nothing to undo"),
        "nothing asked"
      ]
    ],
    true
  );
  // The ask-first previews from earlier were never confirmed: nothing was taken away.
  ctx.unconfirmed = [ctx.deleteConfirm].filter(Boolean).length;
}

// ---------- code mode: one script, several calls ----------

async function codeMode() {
  const camp = require(path.join(SHIPPED, "code.js"));
  const opt = { org: ORG };
  const week = { season: SEASON, week: "Week 1" };
  const add = (what, checks, answer) =>
    rows.push({
      what: `code ${what}`,
      kind: answer.asksFirst ? "asks first" : answer.ok ? "done" : "refused",
      checks,
      said: String(answer.text).slice(0, 200)
    });

  const published = await camp.publish_week(week, opt);
  add(
    "publish_week",
    [
      [
        "API-1.114",
        published.ok && published.season === SEASON,
        `season ${published.season}`
      ]
    ],
    published
  );

  const seasons = await camp.list_seasons({}, opt);
  add(
    "list_seasons",
    [
      [
        "API-1.114",
        seasons.ok && seasons.text.includes(SEASON),
        "names the camp's season"
      ]
    ],
    seasons
  );

  // The same read through code mode and the command line: the same lines (API-1.114, 1.110).
  const read = await camp.read_group_schedule(week, opt);
  const typed = cli([
    "read_group_schedule",
    "--season",
    SEASON,
    "--week",
    "Week 1"
  ]);
  const lines = toolResult(read)
    .content.map((c) => c.text)
    .join("\n");
  add(
    "read_group_schedule",
    [
      [
        "API-1.114",
        lines === typed.out.trim(),
        "same lines as the command line and MCP"
      ],
      ["API-1.108", read.season === SEASON, `season ${read.season}`]
    ],
    read
  );

  const saved = await camp.save_version(
    { ...week, name: "E2E code mode" },
    opt
  );
  add(
    "save_version",
    [
      [
        "API-1.114",
        saved.ok && saved.season === SEASON,
        `season ${saved.season}`
      ]
    ],
    saved
  );

  const preview = await camp.delete_version(
    { ...week, version: "E2E code mode" },
    opt
  );
  add(
    "delete_version (no confirm)",
    [
      [
        "API-1.115",
        preview.ok === true && preview.asksFirst === true,
        "told apart from done"
      ],
      [
        "API-1.116",
        String(preview.text).startsWith(NOT_YET),
        "nothing done, nothing confirmed by itself"
      ]
    ],
    preview
  );

  const wrong = await camp.delete_version(
    { ...week, version: "E2E code mode", confirm: "not-the-one" },
    opt
  );
  add(
    "delete_version (wrong confirm)",
    [
      [
        "API-1.106",
        !wrong.ok && wrong.status === 409,
        `status ${wrong.status}`
      ],
      [
        "API-1.105",
        String(wrong.text).endsWith(PERSON_DECIDES),
        "ends with the person decides"
      ]
    ],
    wrong
  );

  const versions = await camp.list_versions(week, opt);
  add(
    "list_versions",
    [
      [
        "API-1.106",
        versions.ok && versions.text.includes("E2E code mode"),
        "the version is still there"
      ]
    ],
    versions
  );

  // The round trip, once, on this script's own version (the check is the person here).
  const ticket = confirmIn(preview.text);
  const done = await camp.delete_version(
    { ...week, version: "E2E code mode", confirm: ticket },
    opt
  );
  add(
    "delete_version (its own confirm)",
    [
      [
        "API-1.106",
        done.ok && !done.asksFirst,
        "done with the confirm its preview gave"
      ]
    ],
    done
  );
}

// ---------- code mode for an AI: run_script through MCP (API-1.118 to API-1.122) ----------

async function aiCodeMode() {
  let id = 0;
  const mcp = async (method, params) =>
    (
      await handle(
        { jsonrpc: "2.0", id: ++id, method, params },
        { org: ORG, log: () => {} }
      )
    ).result;
  const tool = async (name, args) =>
    (await mcp("tools/call", { name, arguments: args })).content
      .map((c) => c.text)
      .join("\n");
  const add = (what, checks, said) =>
    rows.push({
      what: `ai script ${what}`,
      kind: "script",
      checks,
      said: String(said).slice(0, 200)
    });

  const listed = (await mcp("tools/list")).tools.find(
    (t) => t.name === "run_script"
  );
  add(
    "tools/list",
    [
      [
        "API-1.119",
        Boolean(listed?.description.includes("- camp.read_group_schedule({")),
        "lists the functions"
      ]
    ],
    listed?.description
  );

  // Many calls in one script, then the same reads one by one: the same lines (API-1.120).
  const reads = [
    ["list_seasons", {}],
    ["read_group_schedule", { season: SEASON, week: "Week 1" }],
    ["read_activity_schedule", { season: SEASON, week: "Week 1" }],
    ["read_week_checks", { season: SEASON, week: "Week 1" }]
  ];
  const week = JSON.stringify({ season: SEASON, week: "Week 1" });
  const script = [
    ...reads.map(
      ([name, input]) => `await camp.${name}(${JSON.stringify(input)});`
    ),
    `await camp.save_version({ ...${week}, name: "E2E ai script" });`,
    `const p = await camp.delete_version({ ...${week}, version: "E2E ai script" });`,
    "print(p.asksFirst ? 'asks first' : 'done');",
    "return p.season;"
  ].join("\n");
  const ran = await tool("run_script", { script });
  const oneByOne = [];
  for (const [name, input] of reads)
    oneByOne.push([name, input, await tool(name, input)]);
  const same = oneByOne.every(([name, input, lines], i) =>
    ran.includes(`${i + 1}. ${name} ${JSON.stringify(input)}\n${lines}\n`)
  );
  add(
    `${reads.length + 2} calls`,
    [
      ["API-1.120", same, "each read's lines equal the same call one by one"],
      [
        "API-1.120",
        ran.includes(`Season used: ${SEASON}.`),
        "says the season used"
      ],
      [
        "API-1.120",
        ran.includes(`Returned: ${SEASON}`),
        "the script got code mode's answer"
      ],
      [
        "API-1.122",
        ran.includes(NOT_YET) &&
          ran.includes("Printed:\nasks first") &&
          !/confirm"?\s*:\s*"[^"]+"/.test(ran),
        "the preview's text is in the answer, without its confirm"
      ]
    ],
    ran
  );

  // A confirm a script sends is left out, so nothing is done in a script without the person's own
  // yes (API-1.122, Greg 2026-11-21, #452). Here the script holds the very confirm the command
  // line's preview gave for this version, which would delete it if it were sent.
  const ticket = confirmIn(
    step(
      "delete_version",
      { season: SEASON, week: "Week 1", version: "E2E ai script" },
      "asks first"
    )
  );
  const done = await tool("run_script", {
    script: `const d = await camp.delete_version({ ...${week}, version: "E2E ai script", confirm: ${JSON.stringify(ticket ?? "")} });
const v = await camp.list_versions(${week});
return { asksFirst: d.asksFirst === true, notYet: d.text.startsWith(${JSON.stringify(NOT_YET)}), kept: v.text.includes("E2E ai script") };`
  });
  add(
    "confirm",
    [
      [
        "API-1.122",
        Boolean(ticket) &&
          done.includes(
            'Returned: {"asksFirst":true,"notYet":true,"kept":true}'
          ),
        "a confirm sent in a script is left out: it asks first, nothing done"
      ]
    ],
    done
  );

  const fenced = await tool("run_script", {
    script: "return typeof require + typeof process + typeof fetch;"
  });
  const limit = await tool("run_script", {
    script: `for (let i = 0; i < 41; i++) await camp.list_seasons({});`
  });
  add(
    "sandbox and limits",
    [
      [
        "API-1.118",
        fenced.includes("Returned: undefinedundefinedundefined"),
        "nothing beyond camp"
      ],
      [
        "API-1.121",
        limit.includes("at most 40 calls") &&
          limit.includes("40. list_seasons"),
        "stops at 40 calls"
      ]
    ],
    `${fenced}\n${limit.slice(-200)}`
  );
}

// ---------- the run ----------

function table() {
  let failed = 0;
  const out = [
    "",
    "what                                       answer      result  rules"
  ];
  for (const row of rows) {
    const bad = row.checks.filter(([, ok]) => !ok);
    if (bad.length) failed++;
    out.push(
      `${row.what.padEnd(42)} ${row.kind.padEnd(11)} ${bad.length ? "FAIL" : "pass"}    ${row.checks
        .map(([id, ok, why]) => (ok ? id : `${id} FAILED (${why})`))
        .join(", ")}`
    );
  }
  out.push(
    "",
    `${rows.length - failed} passed, ${failed} failed, of ${rows.length}.`
  );
  return { text: out.join("\n"), failed };
}

async function run() {
  if (ciUsingTheOrg()) {
    console.error(
      "A CI Scratch-org job is queued or running; try again when it's done."
    );
    return 1;
  }
  try {
    fs.mkdirSync(LOCK);
  } catch {
    console.error(`Someone holds the org lock (${LOCK}); try again later.`);
    return 1;
  }
  const before = listDownloads();
  try {
    apex("e2e-pinecrest-cleanup.apex");
    apex("e2e-pinecrest-seed.apex");
    everyCommand();
    await codeMode();
    await aiCodeMode();
    electives();
    importsSave();
  } finally {
    try {
      apex("e2e-pinecrest-cleanup.apex");
    } catch (e) {
      console.error(`Cleanup didn't finish: ${e.message}`);
    }
    for (const f of listDownloads()) {
      if (!before.has(f)) fs.rmSync(path.join(DOWNLOADS, f), { force: true });
    }
    fs.rmdirSync(LOCK);
  }
  const { text, failed } = table();
  console.log(text);
  if (process.argv.includes("--answers")) {
    for (const row of rows)
      console.log(`\n## ${row.what} (${row.kind})\n${row.said.slice(0, 600)}`);
  }
  return failed ? 2 : 0;
}

if (require.main === module) {
  run().then(
    (code) => (process.exitCode = code),
    (e) => {
      console.error(e.message);
      process.exitCode = 1;
    }
  );
}
