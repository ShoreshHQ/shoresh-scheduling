/**
 * The `shoresh` command (skills/shoresh/cli.js, docs/adr/0037) is a front door: each command runs
 * one existing script with the words given, and ends as that script ends. The scripts here are
 * stand-ins in a folder of their own; no real one is ever run.
 */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { run, PAGES, SCRIPTS } = require("../../skills/shoresh/cli");
const { parse, NO_UNDO_HERE } = require("../../connect/cli");
const mcp = require("../../connect/mcp");
const { goldenRules } = require("../../connect/skills");
const { CAPABILITIES } = require("../../connect/capabilities");

const REPO = path.resolve(__dirname, "../..");

let made;
beforeAll(() => {
  // A copy of the command beside stand-ins: each says its own name, the words and the folder.
  made = fs.mkdtempSync(path.join(os.tmpdir(), "shoresh-command-"));
  const put = (file, text) => {
    const to = path.join(made, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, text);
  };
  for (const file of Object.values(SCRIPTS))
    put(
      file,
      file.endsWith(".js")
        ? `console.log(JSON.stringify(["${file}", ...process.argv.slice(2)])); process.exitCode = 3;\n`
        : `printf '%s\\n' "${file}" "$@"; pwd; echo aside >&2; exit 3\n`
    );
  fs.mkdirSync(path.join(made, "skills/shoresh"));
  fs.copyFileSync(
    path.join(REPO, "skills/shoresh/cli.js"),
    path.join(made, "skills/shoresh/cli.js")
  );
  fs.copyFileSync(path.join(REPO, "shoresh"), path.join(made, "shoresh"));
  fs.chmodSync(path.join(made, "shoresh"), 0o755);
});
afterAll(() => fs.rmSync(made, { recursive: true, force: true }));

/** The copied command, run from another folder as a person would. */
function typed(...words) {
  return spawnSync(path.join(made, "shoresh"), words, {
    cwd: os.tmpdir(),
    encoding: "utf8",
    timeout: 20000
  });
}

const DEPLOY = "skills/install-cloudflare/deploy-camp.sh";
const words = ["a b", "go", "c0de", "--confirm", "$HOME; exit 0"];

it.each([
  ["install", DEPLOY, []],
  ["update", DEPLOY, ["update"]],
  ["mend", DEPLOY, ["mend"]],
  ["undo-update", DEPLOY, ["back"]],
  ["health", "skills/install-cloudflare/camp-health.sh", []],
  ["remove", "skills/install-cloudflare/take-down.sh", []],
  ["preview", "skills/put-trial-online/deploy-preview.sh", []]
])(
  "%s runs its script with the words untouched and ends as it does",
  (command, script, first) => {
    const ran = typed(command, ...words);
    const lines = ran.stdout.trimEnd().split("\n");
    expect(lines.slice(0, -1)).toEqual([script, ...first, ...words]);
    // The person's folder, so a camp file named from it is found.
    expect(lines.at(-1)).toBe(fs.realpathSync(os.tmpdir()));
    expect(ran.stderr).toBe("aside\n");
    expect(ran.status).toBe(3);
  }
);

it("runs from a link in any folder", () => {
  const away = fs.mkdtempSync(path.join(made, "away-"));
  fs.symlinkSync(path.join(made, "shoresh"), path.join(away, "shoresh"));
  const ran = spawnSync(path.join(away, "shoresh"), ["health"], {
    cwd: away,
    encoding: "utf8",
    timeout: 20000
  });
  expect(ran.stdout.split("\n")[0]).toBe(
    "skills/install-cloudflare/camp-health.sh"
  );
});

it("preview check looks at the site", () => {
  const ran = typed("preview", "check", "try.example.org");
  expect(ran.stdout.split("\n").slice(0, 2)).toEqual([
    "skills/put-trial-online/check-live.sh",
    "try.example.org"
  ]);
});

/** What `schedule <words>` starts, with nothing really run. */
function started(words, { built = 0 } = {}) {
  const ran = [];
  let err = "";
  const status = run(["schedule", ...words], {
    root: made,
    err: { write: (text) => (err += text) },
    actions: () => CAPABILITIES,
    spawn: (program, args, how) => {
      ran.push({ args, how });
      return { status: ran.length === 1 ? built : 3 };
    }
  });
  return { ran, status, err };
}

it("schedule builds the connector's copy, then runs that and ends as it does", () => {
  const words = ["read_group_schedule", "--week", "Week 2", "--csv"];
  const { ran, status } = started(words);
  expect(ran[0].args).toEqual([path.join(made, "scripts/build-connect.js")]);
  // The build prints nothing over the action's answer.
  expect(ran[0].how.stdio[1]).toBe("ignore");
  expect(ran[1].args).toEqual([
    path.join(made, "force-app/main/default/staticresources/Connector/cli.js"),
    ...words
  ]);
  expect(ran[1].how.stdio).toBe("inherit");
  expect(status).toBe(3);
});

it.each(["read_group_schedule", "publish_week"])(
  "%s runs nothing where the build fails",
  (action) => {
    const { ran, status, err } = started([action], { built: 1 });
    expect(ran).toHaveLength(1);
    expect(status).toBe(1);
    // Said, not silent.
    expect(err).not.toBe("");
  }
);

/** The real command and the real build, in a copy of the code of their own. */
describe("schedule, really built", () => {
  const BUILT = "force-app/main/default/staticresources/Connector/cli.js";
  let code;
  beforeAll(() => {
    code = fs.mkdtempSync(path.join(os.tmpdir(), "shoresh-built-"));
    for (const part of [
      "connect",
      "scripts",
      "force-app",
      "skills",
      "shoresh",
      "package.json",
      "docs/licenses",
      "LICENSE",
      "NOTICE"
    ])
      fs.cpSync(path.join(REPO, part), path.join(code, part), {
        recursive: true
      });
    fs.symlinkSync(
      fs.realpathSync(path.join(REPO, "node_modules")),
      path.join(code, "node_modules")
    );
  }, 60000);
  afterAll(() => fs.rmSync(code, { recursive: true, force: true }));

  // `--help` is no action: the command line says how it is used and contacts nothing.
  const help = () =>
    spawnSync(path.join(code, "shoresh"), ["schedule", "--help"], {
      encoding: "utf8",
      timeout: 30000
    });
  const read = (file) => fs.readFileSync(path.join(code, file), "utf8");

  it("renews a copy that is behind before running it", () => {
    fs.appendFileSync(path.join(code, BUILT), "// behind\n");
    const ran = help();
    expect(ran.stderr).toContain("Usage:");
    expect(read(BUILT)).toBe(read("connect/cli.js"));
  }, 40000);

  it("says why and runs nothing where the code and its version disagree", () => {
    fs.appendFileSync(path.join(code, "connect/cli.js"), "// changed\n");
    const ran = help();
    expect(ran.stderr).toContain("connect/extension/version.json");
    expect(ran.stderr).not.toContain("Usage:");
    expect(ran.status).toBe(1);
  }, 40000);
});

it.each(["--help", "-h"])("%s prints the list", (word) => {
  expect(said(word)).toEqual(said());
});

// The command line holds no Undo: wherever the connector's words promise one, say so.
const [noUndo, instead] = NO_UNDO_HERE.split(" Nothing was changed. ");

it("the list says neither Undo works here", () => {
  const { out } = said("schedule");
  for (const name of ["undo_last_change", "undo_learned_answer"])
    expect(out).toContain(
      `${CAPABILITIES.find((c) => c.name === name).title}\n      ${noUndo}\n`
    );
});

it("help says there is no Undo wherever an action's words promise one", () => {
  const promising = CAPABILITIES.filter((c) =>
    /undo_(last_change|learned_answer)/.test(`${c.name} ${c.description}`)
  ).map((c) => c.name);
  expect(promising).toContain("change_schedule_cell");
  for (const name of promising)
    expect(said("help", "schedule", name).out).toContain(noUndo);
  expect(said("help", "schedule", "undo_last_change").out).toContain(instead);
  // Restoring a version takes back neither a learned answer nor a special day's own schedule.
  for (const name of ["undo_learned_answer", "change_special_schedule_cell"])
    expect(said("help", "schedule", name).out).not.toContain(instead);
  expect(said("help", "schedule", "publish_week").out).not.toContain(noUndo);
});

/*
 * Everything the connector does, `shoresh schedule` does (Greg, 2027-01-02: the connector goes off
 * on this Mac). The known differences, each with its reason:
 * - run_script is the connector's only: a person at a shell runs several commands, or a Node script
 *   that requires connect/code.js.
 * - undo_last_change and undo_learned_answer are there but can't work: each command is its own
 *   run, so nothing is held to undo (API-1.14, API-1.97, connect/cli.js NO_UNDO_HERE).
 * - Asking first: the connector asks on the person's screen; the command line answers with a
 *   `confirm` to show them, so it takes one more input.
 * - A PDF named by its place: the connector asks the person before reading it (API-1.160); the
 *   command line reads it without asking, as any file the shell can open.
 * - The week's picture beside a schedule read (API-1.26) is the chat app's; the command line has
 *   the words and the link.
 */
const CONNECTOR_ONLY = ["run_script"];
const tools = mcp.tools().filter((t) => !CONNECTOR_ONLY.includes(t.name));

/** A value of the kind the input takes, as typed. */
const typedAs = ({ type, enum: one }) =>
  one?.[0] ??
  { string: "x", array: "[]", object: "{}", boolean: "true", number: "1" }[
    type
  ] ??
  "1";

it("every action the connector registers is a schedule command, with its help", () => {
  const listed = said("schedule").out.match(/(?<=^ {2})[a-z]+_[a-z_]+/gm);
  expect(
    mcp
      .tools()
      .map((t) => t.name)
      .filter((name) => !listed.includes(name))
  ).toEqual(CONNECTOR_ONLY);
  for (const { name, description, inputSchema } of tools) {
    const full = CAPABILITIES.find((c) => c.name === name);
    const { status, out } = said("help", "schedule", name);
    expect([name, status]).toEqual([name, 0]);
    // An ask-first action's words differ: the command line's say to send `confirm`.
    expect(out).toContain(full.asksFirst ? full.description : description);
    const inputs = Object.keys(inputSchema.properties);
    for (const input of inputs) expect(out).toContain(`--${input} <`);
    const extra = Object.keys(full.inputSchema.properties).filter(
      (input) => !inputs.includes(input)
    );
    expect([name, extra]).toEqual([name, full.asksFirst ? ["confirm"] : []]);
    // The command line takes each input the connector's tool takes.
    const words = Object.entries(inputSchema.properties).flatMap(
      ([input, of]) => [`--${input}`, typedAs(of)]
    );
    expect(Object.keys(parse([name, ...words]).input)).toEqual(inputs);
    expect(started([name]).ran[1].args[1]).toBe(name);
  }
});

it("help says which inputs are typed as text", () => {
  expect(said("help", "schedule", "publish_week").out).toContain(
    "--week <text> (needed)"
  );
});

it("before any action, says the rules the connector sends every AI", () => {
  expect(goldenRules()).toBeTruthy();
  for (const argv of [["schedule"], ["help", "schedule", "publish_week"]])
    expect(said(...argv).out).toContain(goldenRules());
});

it.each([
  ["health", ["health"]],
  ["the connector's build", ["schedule", "list_seasons"]]
])("%s stopped by a signal ends the command the same way", (_, argv) => {
  const stopped = [];
  const status = run(argv, {
    root: made,
    actions: () => CAPABILITIES,
    err: { write: () => {} },
    spawn: () => ({ status: null, signal: "SIGKILL" }),
    stop: (signal) => stopped.push(signal)
  });
  expect(stopped[0]).toBe("SIGKILL");
  expect(status).not.toBe(0);
});

/** What a command printed, run in this process with nothing allowed to start. */
function said(...argv) {
  let out = "";
  let err = "";
  const status = run(argv, {
    out: { write: (text) => (out += text) },
    err: { write: (text) => (err += text) },
    spawn: () => {
      throw new Error("nothing should start");
    }
  });
  return { status, out, err };
}

it("alone, lists every command once and runs nothing", () => {
  const { status, out } = said();
  expect(status).toBe(0);
  for (const name of Object.keys(PAGES))
    expect(out).toMatch(new RegExp(`^  shoresh ${name}\\b`, "m"));
});

it("help prints each command's own page, whole", () => {
  for (const [name, page] of Object.entries(PAGES)) {
    const { status, out } = said("help", name);
    expect(status).toBe(0);
    expect(out).toContain(fs.readFileSync(path.join(REPO, page), "utf8"));
  }
});

it("every script and page the command names exists", () => {
  for (const file of [...Object.values(SCRIPTS), ...Object.values(PAGES)])
    expect([file, fs.existsSync(path.join(REPO, file))]).toEqual([file, true]);
  for (const name of said("dev").out.match(/(?<=^ {2})[a-z-]+$/gm))
    expect(said("dev", name).out).toContain(
      fs.readFileSync(path.join(REPO, "skills", name, "SKILL.md"), "utf8")
    );
});

it("dev names the six building pages", () => {
  expect(said("dev").out.match(/(?<=^ {2})[a-z-]+$/gm)).toEqual([
    "architecture-check",
    "change-a-scheduling-rule",
    "engine-proof",
    "helper-brief",
    "style-drift",
    "walk-the-screens"
  ]);
});

it("schedule alone lists every action once, under a heading", () => {
  const { status, out } = said("schedule");
  expect(status).toBe(0);
  const listed = out
    .slice(out.indexOf("shoresh help schedule"))
    .match(/(?<=^ {2})[a-z]+_[a-z_]+/gm);
  expect(listed.sort()).toEqual(CAPABILITIES.map((c) => c.name).sort());
  // An action no heading takes would be listed here: give it one.
  expect(out).not.toMatch(/^Other$/m);
});

it.each([
  [["instal"], "install"],
  [["helth"], "health"],
  // Letters too many are counted one each.
  [["mendme"], "mend."],
  [["help", "schedule", "publish_weeks"], "publish_week."],
  [["help", "updat"], "update"],
  [["dev", "engine-prof"], "engine-proof"],
  [["schedule", "publish_weeks"], "publish_week"]
])("%j names the closest and ends 1", (argv, near) => {
  const { status, err, out } = said(...argv);
  expect(status).toBe(1);
  expect(err).toContain(near);
  expect(out).toBe("");
});

it("an AI here is listed one skill, and no old one", () => {
  const tracked = execFileSync("git", ["ls-files"], {
    cwd: REPO,
    encoding: "utf8"
  })
    .split("\n")
    .filter((file) => /(^|\/)\.claude\/skills(\/|$)/.test(file));
  expect(tracked).toEqual([".claude/skills/shoresh/SKILL.md"]);
  expect(fs.readdirSync(path.join(REPO, ".claude/skills"))).toEqual([
    "shoresh"
  ]);
});

it("every Salesforce page something names is there", () => {
  const named = [
    ".claude/rules/salesforce-pages.md",
    ".claude/agents/salesforce-reviewer.md"
  ].flatMap((file) =>
    fs
      .readFileSync(path.join(REPO, file), "utf8")
      .match(/\.claude\/salesforce\/[\w-]+\/SKILL\.md/g)
  );
  expect(new Set(named).size).toBe(17);
  for (const file of named)
    expect([file, fs.existsSync(path.join(REPO, file))]).toEqual([file, true]);
});
