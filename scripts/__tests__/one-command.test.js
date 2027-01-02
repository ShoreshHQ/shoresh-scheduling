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
  fs.chmodSync(path.join(made, "skills/shoresh/cli.js"), 0o755);
  fs.symlinkSync("skills/shoresh/cli.js", path.join(made, "shoresh"));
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

it("preview check looks at the site", () => {
  const ran = typed("preview", "check", "try.example.org");
  expect(ran.stdout.split("\n").slice(0, 2)).toEqual([
    "skills/put-trial-online/check-live.sh",
    "try.example.org"
  ]);
});

it("schedule hands an action to the connector's command line and ends as it does", () => {
  const rest = ["read_group_schedule", "--week", "Week 2", "--csv"];
  // The real actions, beside the stand-in command line.
  const out = [];
  const status = run(["schedule", ...rest], {
    root: made,
    actions: () => CAPABILITIES,
    spawn: (program, args, how) => {
      out.push([program, args, how.stdio]);
      return { status: 3 };
    }
  });
  expect(out).toEqual([
    [process.execPath, [path.join(made, "connect/cli.js"), ...rest], "inherit"]
  ]);
  expect(status).toBe(3);
});

it("a script stopped by a signal is not a success", () => {
  const status = run(["health"], {
    root: made,
    spawn: () => ({ status: null, signal: "SIGKILL" }),
    stop: () => {}
  });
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
  const listed = out.match(/(?<=^ {2})[a-z]+_[a-z_]+/gm);
  expect(listed.sort()).toEqual(CAPABILITIES.map((c) => c.name).sort());
  // An action no heading takes would be listed here: give it one.
  expect(out).not.toMatch(/^Other$/m);
});

it.each([
  [["instal"], "install"],
  [["helth"], "health"],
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
  expect(tracked).toEqual([".claude/skills/shoresh"]);
  expect(fs.readdirSync(path.join(REPO, ".claude/skills"))).toEqual([
    "shoresh"
  ]);
  expect(
    fs.existsSync(path.join(REPO, ".claude/skills/shoresh/SKILL.md"))
  ).toBe(true);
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
