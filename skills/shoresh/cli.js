#!/usr/bin/env node
/**
 * `shoresh`: one front door (docs/adr/0037). It only picks the script that already does the thing
 * and hands it the words typed; that script's questions, output and ending are passed through
 * untouched, so every guard stays where it was.
 */
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const CAMP = "skills/install-cloudflare";
const SCRIPTS = {
  deploy: `${CAMP}/deploy-camp.sh`,
  health: `${CAMP}/camp-health.sh`,
  remove: `${CAMP}/take-down.sh`,
  preview: "skills/put-trial-online/deploy-preview.sh",
  previewCheck: "skills/put-trial-online/check-live.sh",
  build: "scripts/build-connect.js"
};
// The connector's built copy. Only it builds weeks and makes or imports files: connect/ run as it
// is lacks the screens' modules.
const BUILT = "force-app/main/default/staticresources/Connector/cli.js";

// The written steps behind each command.
const PAGES = {
  install: `${CAMP}/SKILL.md`,
  health: `${CAMP}/health.md`,
  update: `${CAMP}/update.md`,
  mend: `${CAMP}/update.md`,
  "undo-update": `${CAMP}/update.md`,
  remove: `${CAMP}/remove.md`,
  schedule: "connect/skill/camp-scheduling/SKILL.md",
  preview: "skills/put-trial-online/SKILL.md",
  dev: "skills/helper-brief/SKILL.md"
};

// Command: [script, the words that go in front of the person's].
const COMMANDS = {
  install: ["deploy"],
  update: ["deploy", "update"],
  mend: ["deploy", "mend"],
  "undo-update": ["deploy", "back"],
  health: ["health"],
  remove: ["remove"],
  preview: ["preview"]
};

const LIST = `Look after a camp
  shoresh install <address>        put Shoresh on a camp's Cloudflare
  shoresh health                   check that it's well
  shoresh update <camp file>       put a newer version online
  shoresh mend <camp file>         the same, for a camp that won't open
  shoresh undo-update              put the version before back
  shoresh remove camp-scheduling   take it down
Schedule
  shoresh schedule [action]        read and change schedules
Preview
  shoresh preview                  update the try-it site
Building Shoresh
  shoresh dev [name]               our building tools

shoresh help <command> prints its steps. Read them before using it.
Nothing online changes until the person has said yes to what a look printed.
`;

const DEV = [
  "architecture-check",
  "change-a-scheduling-rule",
  "engine-proof",
  "helper-brief",
  "style-drift",
  "walk-the-screens"
];

// The first heading whose words an action's name holds.
const GROUPS = [
  ["What Shoresh has learned", /learned/],
  ["Electives and campers' choices", /elective|seat|choice|linked/],
  ["Special days and rainy days", /special|rainy/],
  ["Bringing files in and taking them out", /^(import_|download_)|import/],
  ["Seasons and the camp", /season|create_camp|camp_words/],
  [
    "Weeks: build, check, publish, versions",
    /week|version|build_|option|accept_line|open_cells/
  ],
  [
    "The schedule: read and change cells",
    /cell|clear_day|undo_last|_schedule$/
  ],
  ["Camp setup", /setup|set_it_up|delete|activity|location|looks_right/],
  ["When something went wrong", /failed_sends|support_code/]
];

/**
 * What the connector's words promise and this can't do: each command is its own run, so neither
 * Undo holds anything (API-1.14, API-1.97). Said in the command line's own sentence.
 */
const UNDOES = ["undo_last_change", "undo_learned_answer"];
function noUndo(root, { name, description }) {
  const { NO_UNDO_HERE } = require(path.join(root, "connect/cli"));
  const [why, restore] = NO_UNDO_HERE.split(" Nothing was changed. ");
  const about = `${name} ${description}`;
  if (!UNDOES.some((undo) => about.includes(undo))) return "";
  // A version restores a week: never a special day's own schedule, nor what Shoresh has learned.
  const ofAWeek =
    about.includes(UNDOES[0]) && !name.includes("special_schedule");
  return ofAWeek ? `${why} ${restore}` : why;
}

function actionList(root, actions) {
  const by = new Map(
    [...GROUPS.map(([heading]) => heading), "Other"].map((h) => [h, []])
  );
  for (const action of actions) {
    const { name, title } = action;
    const group = GROUPS.find(([, holds]) => holds.test(name));
    const lines = by.get(group ? group[0] : "Other");
    lines.push(`  ${name.padEnd(34)}${title}`);
    // The sentence alone: how to restore is in the action's help.
    if (UNDOES.includes(name))
      lines.push(
        `      ${noUndo(root, { name, description: "" }).split(" To take")[0]}`
      );
  }
  return [...by]
    .filter(([, lines]) => lines.length)
    .map(([heading, lines]) => [heading, ...lines].join("\n"))
    .join("\n");
}

/** One input as typed: its flag, what goes after it, and what it is for. */
function inputLine(name, { type, enum: one, description = "" }, needed) {
  const what = one
    ? one.join("|")
    : type === "string"
      ? "text"
      : `JSON ${type}`;
  return `  --${name} <${what}>${needed ? " (needed)" : ""}  ${description}`.trimEnd();
}

function actionHelp(root, action) {
  const { name, title, description, inputSchema } = action;
  const cannot = noUndo(root, action);
  const { properties = {}, required = [] } = inputSchema;
  const inputs = Object.entries(properties).map(([field, of]) =>
    inputLine(field, of, required.includes(field))
  );
  return [
    `shoresh schedule ${name}: ${title}`,
    "",
    description,
    "",
    ...(cannot ? [cannot, ""] : []),
    inputs.length ? "Inputs:" : "No inputs.",
    ...inputs
  ].join("\n");
}

/** How many letters to add, drop or change to turn one word into the other. */
function distance(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    row = next;
  }
  return row[b.length];
}

function unknown(word, known, err) {
  const far = known.map((name) => [distance(word, name), name]);
  const nearest = Math.min(...far.map(([d]) => d));
  const near = far.filter(([d]) => d === nearest).map(([, name]) => name);
  err.write(`No "${word}" here. Closest: ${near.join(", ")}.\n`);
  return 1;
}

function run(
  argv,
  {
    root = path.resolve(__dirname, "../.."),
    out = process.stdout,
    err = process.stderr,
    spawn = childProcess.spawnSync,
    stop = (signal) => process.kill(process.pid, signal),
    actions = () =>
      require(path.join(root, "connect/capabilities")).CAPABILITIES
  } = {}
) {
  const [command, ...rest] = argv;
  const start = (program, script, words) => {
    const ended = spawn(program, [path.join(root, script), ...words], {
      stdio: "inherit"
    });
    if (ended.error) err.write(`${ended.error.message}\n`);
    // Stopped by a signal: end the same way, so nothing reads it as done.
    if (ended.signal) stop(ended.signal);
    return ended.status ?? 1;
  };
  const print = (page) => {
    // The page's own links are to the files beside it.
    out.write(
      `From ${page} (files it names are in ${path.join(root, path.dirname(page))})\n\n`
    );
    out.write(fs.readFileSync(path.join(root, page), "utf8"));
    return 0;
  };

  // The connector's rules for every AI (API-1.165), which nothing else says once it is off.
  const rules = () => require(path.join(root, "connect/skills")).goldenRules();
  // Builds the connector's copy and runs that. Where it can't be built, or isn't what its version
  // names, the build says why and nothing runs.
  const schedule = (words) => {
    const built = spawn(process.execPath, [path.join(root, SCRIPTS.build)], {
      stdio: ["ignore", "ignore", "inherit"]
    });
    if (built.signal) stop(built.signal);
    if (built.status === 0) return start(process.execPath, BUILT, words);
    err.write("Shoresh: nothing was done.\n");
    return 1;
  };

  if (
    command === undefined ||
    command === "--help" ||
    command === "-h" ||
    (command === "help" && !rest.length)
  ) {
    out.write(LIST);
    return 0;
  }
  if (command === "help" && rest[0] === "schedule" && rest.length > 1) {
    const action = actions().find((one) => one.name === rest[1]);
    if (!action)
      return unknown(
        rest[1],
        actions().map((one) => one.name),
        err
      );
    out.write(`${rules()}\n\n${actionHelp(root, action)}\n`);
    return 0;
  }
  if (command === "help")
    return Object.hasOwn(PAGES, rest[0])
      ? print(PAGES[rest[0]])
      : unknown(rest[0], Object.keys(PAGES), err);
  if (command === "dev") {
    if (!rest.length) {
      out.write(`shoresh dev <name> prints its page:\n  ${DEV.join("\n  ")}\n`);
      return 0;
    }
    return DEV.includes(rest[0])
      ? print(`skills/${rest[0]}/SKILL.md`)
      : unknown(rest[0], DEV, err);
  }
  if (command === "schedule") {
    if (!rest.length) {
      out.write(
        `${rules()}\n\nshoresh schedule <action> [--<input> <value> ...]\nshoresh help schedule <action> says what it does and takes.\n\n${actionList(root, actions())}\n`
      );
      return 0;
    }
    const names = actions().map((one) => one.name);
    return names.includes(rest[0]) || rest[0].startsWith("-")
      ? schedule(rest)
      : unknown(rest[0], names, err);
  }
  if (command === "preview" && rest[0] === "check")
    return start("sh", SCRIPTS.previewCheck, rest.slice(1));
  if (!Object.hasOwn(COMMANDS, command))
    return unknown(command, Object.keys(PAGES), err);
  const [script, ...first] = COMMANDS[command];
  return start("sh", SCRIPTS[script], [...first, ...rest]);
}

if (require.main === module) process.exitCode = run(process.argv.slice(2));

module.exports = { run, PAGES, SCRIPTS };
