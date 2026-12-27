#!/usr/bin/env node
/**
 * `npm run rulebook:regenerate`: makes every file derived from the engines again, in a temporary
 * copy of the repository, and shows what would change. Nothing in the repository is written.
 * `npm run rulebook:regenerate -- --write` then writes exactly what was shown, provided the tree
 * is the one that was looked at (same HEAD, same files); otherwise it says to look again.
 * The recipe is skills/change-a-scheduling-rule.
 *
 * The look keeps its result in the git folder (so it is never committed): plan.json, files/, the
 * log of the steps, and written.json (what the last write left, so a second look is not refused
 * for the files the first write changed).
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
// Follows the Node's Unicode version, not any rule: shown, never written.
const LETTERS = "core/engine/src/letters.rs";

const npm = (script) => ["npm", "run", script];
const makeJest = (names) => [
  "npx",
  "sfdx-lwc-jest",
  "--",
  "--maxWorkers=2",
  "--testRegex",
  `rulebook/harvest/make(${names})\\.js$`
];
const step = (name, cmd, harvest, clear) => ({ name, cmd, harvest, clear });

/**
 * In the order that works: make empties cases/week, so the rest come after it. Each Jest start
 * costs about a minute, so makers that do not read each other's files share one. A harvest needs
 * a folder of its own, empty (the week's and the seats').
 */
const STEPS = [
  step("harvest", npm("rulebook:harvest"), "week"),
  step("make", npm("rulebook:make"), "week"),
  step(
    "synthetic, patterns, learnedScreen",
    makeJest("Synthetic|Patterns|LearnedScreen")
  ),
  step(
    "steps, why, progress, work, runs",
    makeJest("Steps|Why|Progress|Work|Runs")
  ),
  step("learned", npm("rulebook:learned")),
  step("letters", npm("rulebook:letters")),
  step("setTimes", npm("rulebook:setTimes")),
  step("seats harvest", npm("rulebook:seats:harvest"), "seats"),
  step("seats", npm("rulebook:seats"), "seats", "rulebook/cases/seats"),
  step("seatChoices", npm("rulebook:seatChoices")),
  step("apex", npm("rulebook:apex"))
];

/** The paths the steps write; a difference anywhere else stops the look. */
function generatedPaths() {
  const { AREAS } = require("./js/apexCases");
  const tests = [...new Set(AREAS.map((a) => a.test))];
  return [
    "rulebook/cases",
    "core/engine/src/headings.rs",
    LETTERS,
    ...tests.map((t) => `force-app/main/default/classes/${t}.cls`)
  ];
}

const isGenerated = (file, generated) =>
  generated.some((g) => file === g || file.startsWith(`${g}/`));
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file) : null);
const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, maxBuffer: 1 << 28 }).toString();

/** What git knows of or would add, as paths from the root that exist now. */
function treeFiles(root) {
  const names = git(
    root,
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard"
  );
  return [...new Set(names.split("\0").filter(Boolean))]
    .filter((f) =>
      fs.lstatSync(path.join(root, f), { throwIfNoEntry: false })?.isFile()
    )
    .sort();
}

/** The hash of every working file, by path. */
function treeHashes(root) {
  return new Map(
    treeFiles(root).map((f) => [f, sha(fs.readFileSync(path.join(root, f)))])
  );
}

/** HEAD and every working file's hash: the tree a look saw. */
function fingerprint(root, hashes) {
  const h = crypto.createHash("sha256").update(git(root, "rev-parse", "HEAD"));
  for (const [f, s] of [...hashes].sort(([a], [b]) => (a < b ? -1 : 1))) {
    h.update(`\0${f}\0${s}`);
  }
  return h.digest("hex");
}

/** A write cut off leaves `<file>.regenerating`; they are ours and only ever copies. */
function clearTemps(root, plan) {
  for (const f of Object.keys(plan?.files || {})) {
    fs.rmSync(`${path.join(root, f)}.regenerating`, { force: true });
  }
}

function filesIn(dir, base = "") {
  return fs
    .readdirSync(path.join(dir, base), { withFileTypes: true })
    .filter((e) => base || e.name !== "node_modules")
    .flatMap((e) => {
      const rel = path.join(base, e.name);
      return e.isDirectory() ? filesIn(dir, rel) : [rel];
    });
}

const keepDir = (root) =>
  path.resolve(
    root,
    git(root, "rev-parse", "--git-path", "rulebook-regenerate").trim()
  );
const readJson = (file) =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
/** Written to a temporary name and renamed, so a file cut off is never half a file. */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value));
  fs.renameSync(`${file}.tmp`, file);
}

/** The generated files that differ from the commit. */
const uncommitted = (root, generated) =>
  git(root, "status", "--porcelain", "-uall", "--", ...generated)
    .split("\n")
    .filter(Boolean)
    .map((l) => l.slice(3));

/** Edits in the generated paths that the last write did not leave there: someone's own. */
function handEdits(root, generated, keep) {
  const written = readJson(path.join(keep, "written.json")) || {};
  const dirty = uncommitted(root, generated);
  // Only files still differing from the commit can be a write's: forget the rest.
  const kept = Object.fromEntries(
    dirty.filter((f) => f in written).map((f) => [f, written[f]])
  );
  writeJson(path.join(keep, "written.json"), kept);
  return dirty.filter((f) => {
    const now = read(path.join(root, f));
    return (now ? sha(now) : null) !== written[f];
  });
}

/* ---------- making the files in the copy ---------- */

function runSteps(work, copy, log, steps) {
  const folders = {};
  for (const step of steps) {
    const env = { ...process.env };
    delete env.RULEBOOK_STEPS;
    delete env.RULEBOOK_HARVEST_OUT;
    if (step.harvest) {
      folders[step.harvest] ||= fs.mkdtempSync(
        path.join(work, `harvest-${step.harvest}-`)
      );
      env.RULEBOOK_HARVEST_OUT = folders[step.harvest];
    }
    if (step.clear) {
      fs.rmSync(path.join(copy, step.clear), { recursive: true, force: true });
    }
    const started = Date.now();
    const run = spawnSync(step.cmd[0], step.cmd.slice(1), {
      cwd: copy,
      env,
      encoding: "utf8",
      maxBuffer: 1 << 28
    });
    fs.appendFileSync(log, `== ${step.name}\n${run.stdout}${run.stderr}\n`);
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log(
      `  ${step.name}: ${run.status === 0 ? "" : "FAILED, "}${seconds}s`
    );
    if (run.status !== 0) {
      throw new Error(`"${step.name}" failed. Its whole log: ${log}`);
    }
  }
}

/* ---------- showing what changed ---------- */

/** The area a file belongs to, for the one line that names them. */
const areaOf = (file) => {
  const m = /^rulebook\/cases\/([^/]+?)(\.json)?(\/|$)/.exec(file);
  return m ? m[1] : path.basename(file);
};

/** Old and new line, cut to the stretch where they differ. */
function window(a, b) {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a.at(-1 - end) === b.at(-1 - end)
  )
    end += 1;
  const cut = (s) => {
    const mid = s.slice(Math.max(start - 40, 0), s.length - end + 20);
    return `${start > 40 ? "..." : ""}${mid.length > 120 ? `${mid.slice(0, 120)}...` : mid}`;
  };
  return `${cut(a)}\n      ->  ${cut(b)}`;
}

function describe(file, before, after) {
  const diff = spawnSync(
    "git",
    [
      "diff",
      "--no-index",
      "--unified=0",
      "--no-color",
      "--",
      before || "/dev/null",
      after || "/dev/null"
    ],
    { encoding: "utf8", maxBuffer: 1 << 28 }
  ).stdout.split("\n");
  const gone = diff
    .filter((l) => l.startsWith("-") && !l.startsWith("---"))
    .map((l) => l.slice(1));
  const made = diff
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1));
  const ids = (made.length ? made : gone)
    .map((l) => /"([A-Za-z]+-\d+)"/.exec(l)?.[1])
    .filter(Boolean);
  const lines = [
    `  ${file}: ${gone.length} lines out, ${made.length} lines in`
  ];
  if (ids.length) {
    lines.push(
      `    ids: ${ids.slice(0, 12).join(", ")}${ids.length > 12 ? ` and ${ids.length - 12} more` : ""}`
    );
  }
  for (let i = 0; i < Math.min(2, gone.length, made.length); i += 1) {
    lines.push(`    ${window(gone[i], made[i])}`);
  }
  return lines.join("\n");
}

/* ---------- look and write ---------- */

/** Makes the files in a copy, keeps what would change, prints it. Returns { changed, stopped }. */
function look(
  root = ROOT,
  { steps = STEPS, generated = generatedPaths() } = {}
) {
  const keep = keepDir(root);
  const old = readJson(path.join(keep, "plan.json"));
  clearTemps(root, old);
  // Uncommitted only: a file that reached the plan's text through a commit is nobody's cut-off write.
  const half = uncommitted(root, generated).filter((f) => {
    const now = read(path.join(root, f));
    return old?.files[f] && (now ? sha(now) : null) === old.files[f].after;
  });
  if (half.length) {
    console.log(
      `Stopped: a write was cut off (already written: ${half.join(", ")}). ` +
        "Run npm run rulebook:regenerate -- --write to finish it. If that refuses, or to start over, git checkout those files (delete one that is new) and look again."
    );
    return { stopped: "cut off" };
  }
  const edits = handEdits(root, generated, keep);
  if (edits.length) {
    console.log(
      `Stopped: these generated files hold edits that are not a write's: ${edits.join(", ")}.\n` +
        "Put them back with git (git checkout -- <file>; delete a file that is new) and look again: this tool never keeps a hand edit."
    );
    return { stopped: "edits" };
  }
  fs.rmSync(path.join(keep, "files"), { recursive: true, force: true });
  fs.rmSync(path.join(keep, "plan.json"), { force: true });
  fs.mkdirSync(path.join(keep, "files"), { recursive: true });
  const log = path.join(keep, "log.txt");
  fs.writeFileSync(log, "");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "rulebook-regenerate-"));
  const gone = () => fs.rmSync(work, { recursive: true, force: true });
  const started = Date.now();
  try {
    const copy = path.join(work, "tree");
    const stamp = fingerprint(root, treeHashes(root));
    for (const f of treeFiles(root)) {
      fs.mkdirSync(path.dirname(path.join(copy, f)), { recursive: true });
      fs.copyFileSync(path.join(root, f), path.join(copy, f));
    }
    if (fs.existsSync(path.join(root, "node_modules"))) {
      fs.symlinkSync(
        fs.realpathSync(path.join(root, "node_modules")),
        path.join(copy, "node_modules")
      );
    }
    console.log(`Making every derived file again in ${work}:`);
    runSteps(work, copy, log, steps);
    if (fingerprint(root, treeHashes(root)) !== stamp) {
      console.log(
        "Stopped, nothing kept: the tree changed while the look ran. Look again."
      );
      return { stopped: "changed" };
    }

    const names = [...new Set([...treeFiles(root), ...filesIn(copy)])].sort();
    const changed = names
      .map((file) => ({
        file,
        before: read(path.join(root, file)),
        after: read(path.join(copy, file))
      }))
      .filter((c) => !(c.before && c.after && c.before.equals(c.after)));
    const strays = changed.filter((c) => !isGenerated(c.file, generated));
    if (strays.length) {
      console.log(
        `Stopped, nothing kept: the steps changed files that are not generated: ${strays.map((c) => c.file).join(", ")}.`
      );
      return { stopped: "outside", strays: strays.map((c) => c.file) };
    }
    const letters = changed.filter((c) => c.file === LETTERS);
    const toWrite = changed.filter((c) => c.file !== LETTERS);
    for (const c of toWrite.filter((x) => x.after)) {
      fs.mkdirSync(path.dirname(path.join(keep, "files", c.file)), {
        recursive: true
      });
      fs.writeFileSync(path.join(keep, "files", c.file), c.after);
    }
    const files = {};
    for (const c of toWrite) {
      files[c.file] = {
        before: c.before && sha(c.before),
        after: c.after && sha(c.after)
      };
    }
    writeJson(path.join(keep, "plan.json"), { fingerprint: stamp, files });
    for (const c of changed) {
      console.log(
        `\n${describe(c.file, c.before && path.join(root, c.file), c.after && path.join(copy, c.file))}`
      );
    }
    const areas = [...new Set(toWrite.map((c) => areaOf(c.file)))];
    console.log(
      `\nAreas changed: ${areas.join(", ") || "none"}. Compare them with what the rule should reach.`
    );
    if (letters.length) {
      console.log(
        `${LETTERS} differs (this Node's Unicode version): not written.`
      );
    }
    console.log(
      `${toWrite.length} of ${names.length} files would be written. Took ${Math.round((Date.now() - started) / 1000)}s.`
    );
    console.log(
      toWrite.length
        ? "Nothing was written. To write exactly this: npm run rulebook:regenerate -- --write"
        : "Nothing to write."
    );
    return {
      changed: toWrite.map((c) => c.file),
      areas,
      letters: letters.length > 0
    };
  } finally {
    gone();
  }
}

/**
 * Writes what the last look kept, if the tree is still the one it looked at, or that one with
 * part of this same plan already written (a write cut off): the plan is then finished.
 */
function write(root = ROOT) {
  const keep = keepDir(root);
  const plan = readJson(path.join(keep, "plan.json"));
  clearTemps(root, plan);
  const again = () => {
    console.log(
      "Nothing written: there is no look of this tree (it changed since, or none was made). Run npm run rulebook:regenerate again."
    );
    return { stopped: "look again" };
  };
  if (!plan) return again();
  // The tree as the look saw it: each planned file as it was before, whether or not written yet.
  const hashes = treeHashes(root);
  for (const [f, { before, after }] of Object.entries(plan.files)) {
    const now = hashes.get(f) ?? null;
    if (now === after) {
      if (before === null) hashes.delete(f);
      else hashes.set(f, before);
    } else if (now !== before) {
      return again();
    }
  }
  if (fingerprint(root, hashes) !== plan.fingerprint) return again();

  const put = Object.entries(plan.files).filter(([, v]) => v.after !== null);
  const remove = Object.entries(plan.files).filter(([, v]) => v.after === null);
  const temp = (f) => `${path.join(root, f)}.regenerating`;
  try {
    for (const [f] of put) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.copyFileSync(path.join(keep, "files", f), temp(f));
    }
  } catch (e) {
    clearTemps(root, plan);
    throw e;
  }
  for (const [f] of put) fs.renameSync(temp(f), path.join(root, f));
  for (const [f] of remove) fs.rmSync(path.join(root, f), { force: true });
  const written = readJson(path.join(keep, "written.json")) || {};
  for (const [f, { after }] of Object.entries(plan.files)) written[f] = after;
  writeJson(path.join(keep, "written.json"), written);
  fs.rmSync(path.join(keep, "plan.json"));
  console.log(
    `Wrote ${put.length} files and removed ${remove.length}. Read the diff before you commit.`
  );
  return { wrote: put.map(([f]) => f), removed: remove.map(([f]) => f) };
}

if (require.main === module) {
  const flag = process.argv[2];
  try {
    if (flag && flag !== "--write")
      throw new Error("Usage: npm run rulebook:regenerate [-- --write]");
    const result = flag ? write() : look();
    process.exitCode = result.stopped ? 1 : 0;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

module.exports = { look, write, STEPS, generatedPaths };
