#!/usr/bin/env node
/**
 * The architecture review as a loop: skills/architecture-check/SKILL.md says how it is used and what
 * modules.json and reviews.json hold. It runs the improve-codebase-architecture skill with nobody
 * there, read-only, and prints its Strong finds for the coordinator to brief as pieces.
 */
const { execFileSync, spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROUNDS = 3;
const MINUTES = 30;
const TOOLS = ["Read", "Glob", "Grep", "Write", "Skill"];
// stream-json: the output's first line lists the tools the program really has.
const FLAGS =
  `--permission-mode dontAsk --permission-prompts none --setting-sources user --strict-mcp-config
  --no-chrome --no-session-persistence --output-format stream-json --verbose`.split(
    /\s+/
  );
const STRENGTHS = ["Strong", "Worth exploring", "Speculative"];
const TEXTS = ["title", "trouble", "before", "after", "proof", "size", "camp"];
const HERE = "skills/architecture-check";

class Stop extends Error {}

const git = (args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
/** Whether the folders hold the same at both, or (one given) there and in this checkout. */
function unchanged(folders, ...commits) {
  const args = ["diff", "--quiet", ...commits, "--", ...folders];
  const { status, stderr } = spawnSync("git", args, { encoding: "utf8" });
  if (status === 0 || status === 1) return status === 0;
  throw new Stop(`git ${args.join(" ")} failed: ${String(stderr).trim()}`);
}
/** A piece, or a taken find, is done only when the commit written for it is in origin/main. */
const isIn = ({ commit }) =>
  Boolean(commit) &&
  spawnSync("git", ["merge-base", "--is-ancestor", commit, "origin/main"])
    .status === 0;
const sha = (commit) => commit == null || /^[0-9a-f]{40}$/.test(commit);

function readJson(file, what) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("not a JSON object");
    }
    return value;
  } catch (e) {
    throw new Stop(`${what} (${file}) can't be read: ${e.message}`);
  }
}

function load() {
  const root = git(["rev-parse", "--show-toplevel"]);
  process.chdir(root); // git reads a folder's path from where it is run
  const at = (name) => path.join(root, HERE, name);
  const modules = readJson(at("modules.json"), "The list of modules");
  for (const [name, m] of Object.entries(modules)) {
    if (
      !Array.isArray(m.folders) ||
      !m.folders.length ||
      !Array.isArray(m.pieces) ||
      !m.pieces.every((p) => p?.branch && sha(p.commit))
    ) {
      throw new Stop(
        `modules.json: ${name} needs "folders", and "pieces" each with a "branch" and a "commit" (a full hash, or null).`
      );
    }
  }
  const reviews = readJson(at("reviews.json"), "The record of reviews");
  for (const [name, review] of Object.entries(reviews)) {
    for (const find of review.rounds.flatMap((r) => r.finds)) {
      const bad =
        !["open", "taken", "refused", "noted"].includes(find.status) ||
        (find.status === "taken" && !(find.branch && sha(find.commit))) ||
        (find.status === "refused" && !find.reason);
      if (bad) {
        throw new Stop(
          `reviews.json: ${name} find ${find.id} must be "open", "taken" with its "branch" (and "commit": a full hash, or null), or "refused" with its "reason".`
        );
      }
    }
  }
  return { modules, reviews, reviewsFile: at("reviews.json") };
}

function checkFolders(name, folders) {
  const gone = folders.find(
    (f) => spawnSync("git", ["cat-file", "-e", `origin/main:${f}`]).status !== 0
  );
  if (gone) {
    throw new Stop(
      `modules.json: ${name} names ${gone}, which origin/main has not.`
    );
  }
}

/** Where a module's loop stands, and why a round can't run now (nothing: it can). */
function standing(name, { modules, reviews }) {
  const module = modules[name];
  const last = reviews[name]?.rounds.at(-1);
  const waits = [];
  const branches = (list) => list.map((p) => p.branch).join(", ");
  const unmerged = module.pieces.filter((p) => !isIn(p));
  if (unmerged.length) {
    waits.push(`not merged into origin/main: ${branches(unmerged)}`);
  } else {
    checkFolders(name, module.folders); // a piece still out may be what adds one
  }
  if (last?.ended) {
    if (module.pieces.every((p) => last.pieces.includes(p.branch))) {
      waits.push(
        `its loop finished (${last.ended}); add a new branch to its pieces to start another`
      );
    }
  } else if (last) {
    const open = last.finds.filter((f) => f.status === "open");
    if (open.length) {
      waits.push(
        `finds not yet taken or refused in reviews.json: ${open.map((f) => f.id).join(", ")}`
      );
    }
    const building = last.finds.filter((f) => f.status === "taken" && !isIn(f));
    if (building.length) {
      waits.push(`taken finds not merged yet: ${branches(building)}`);
    }
  }
  return { module, last, waits };
}

function due(state) {
  const lines = [];
  let found = 0;
  for (const name of Object.keys(state.modules)) {
    const { module, last, waits } = standing(name, state);
    if (!module.pieces.length) {
      waits.push("no pieces listed");
    } else if (
      last &&
      !waits.length &&
      unchanged(module.folders, last.commit, "origin/main")
    ) {
      waits.push("no code changed since its last review");
    }
    if (waits.length) {
      lines.push(`  ${name}: ${waits.join("; ")}`);
    } else {
      found += 1;
      console.log(`DUE ${name}: npm run architecture:loop -- "${name}"`);
    }
  }
  if (!found) console.log("No module is due.");
  if (lines.length) console.log(`Not due:\n${lines.join("\n")}`);
}

function prompt(name, folders, out, refused) {
  return [
    `/improve-codebase-architecture ${name}`,
    "",
    `The module is ${name}: ${folders.join(", ")}. Look only for deepening there (read its callers as you need).`,
    "",
    "Nobody is there and nobody can answer. These replace the skill's own steps where they differ:",
    "- Explore yourself; there is no sub-agent tool and no shell. You may only read, search, and write the two files below.",
    `- For the history, read ${path.join(out, "history.txt")}: the module's last 200 commits.`,
    "- Do not open a browser or any program. Do not ask which to explore, and do not start the grilling loop. Stop once both files are written.",
    "- Respect docs/adr/. Desktop only: nothing about phone or tablet sizes.",
    "- Mark at most three finds Strong: the ones that most help the next work. No finds at all is a good answer.",
    '- Greg decides anything a camp would notice: say it in that find\'s "camp".',
    "",
    `Write the HTML report to ${path.join(out, "report.html")}.`,
    `Write ${path.join(out, "findings.json")}, JSON only, best first, exactly this shape (every text non-empty):`,
    `{"finds":[{"title":"","files":["path"],"trouble":"with a real example","before":"","after":"","proof":"how we would show it gives the same answers","size":"","camp":"none, or what a camp would see change","strength":"${STRENGTHS.join(" | ")}"}]}`,
    ...(refused.length
      ? [
          "",
          "Already refused. Do not raise these again:",
          ...refused.map(
            (f) => `- ${f.title} (${f.files.join(", ")}): ${f.reason}`
          )
        ]
      : [])
  ].join("\n");
}

/** Read and search, and writing the two answers alone. No shell, MCP or web, nothing asked. */
function claudeArgs(text, out) {
  return [
    "-p",
    text,
    "--tools",
    TOOLS.join(","),
    "--allowedTools",
    "Skill",
    "Read(~/.claude/skills/**)",
    // An Edit rule is what governs the Write tool's paths; a leading // is an absolute path.
    `Edit(/${out}/report.html)`,
    `Edit(/${out}/findings.json)`,
    "--add-dir",
    out,
    ...FLAGS
  ];
}

function claudeEnv() {
  const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
  delete env.CLAUDECODE;
  return env;
}

/** The program's full path, once it has said it is signed in. */
function signedIn(name) {
  const program = [
    process.env.CLAUDE_CODE_EXECPATH,
    ...process.env.PATH.split(":").map((dir) => path.resolve(dir, "claude"))
  ].find((p) => p && fs.existsSync(p));
  if (!program) {
    throw new Stop(
      "No claude program: CLAUDE_CODE_EXECPATH is not set and there is no claude on the PATH. Run this from a Claude session."
    );
  }
  const { status, error } = spawnSync(program, ["auth", "status"], {
    env: claudeEnv(),
    stdio: "ignore",
    timeout: 60000
  });
  if (status === 0) return program;
  if (status !== 1) {
    throw new Stop(
      `"${program}" auth status failed (${error?.message || `exit ${status}`}), so no review ran.`
    );
  }
  const folder = git(["rev-parse", "--show-toplevel"]);
  throw new Stop(
    [
      "Claude isn't signed in, so no review ran. To sign in:",
      "1. Open the Terminal app.",
      `2. Paste this and press Return: "${program}" auth login`,
      "3. A web page opens: sign in and approve.",
      `4. Paste this and press Return: cd "${folder}" && CLAUDE_CODE_EXECPATH="${program}" npm run architecture:loop -- "${name}"`
    ].join("\n")
  );
}

/** Runs the program in its own process group, which is killed at the time limit or when we are. */
function run(program, args, log) {
  const fd = fs.openSync(log, "w");
  return new Promise((done, fail) => {
    const child = spawn(program, args, {
      detached: true,
      env: claudeEnv(),
      stdio: ["ignore", "pipe", fd]
    });
    const kill = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    let said = "";
    let off; // how its tools differ from ours; unknown until it has listed them
    child.stdout.on("data", (chunk) => {
      fs.writeSync(fd, chunk);
      if (off) return;
      said += chunk;
      const first = said
        .split("\n")
        .slice(0, -1)
        .find((line) => line.includes('"subtype":"init"'));
      if (!first) return;
      const has = JSON.parse(first).tools;
      off = [
        ...TOOLS.filter((t) => !has.includes(t)).map((t) => `no ${t}`),
        ...has.filter((t) => !TOOLS.includes(t)).map((t) => `an extra ${t}`)
      ];
      if (off.length) kill();
    });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      kill();
    }, MINUTES * 60000);
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
    const stopped = () => {
      kill();
      process.exit(130);
    };
    signals.forEach((s) => process.on(s, stopped));
    child.on("error", (e) =>
      fail(new Stop(`claude could not start: ${e.message}`))
    );
    child.on("exit", kill); // anything it left running
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      signals.forEach((s) => process.off(s, stopped));
      fs.closeSync(fd);
      const wrong =
        (late && `The review ran past ${MINUTES} minutes and was stopped.`) ||
        (off?.length &&
          `The review's program has the wrong tools (${off.join(", ")}), so it was stopped.`) ||
        (code !== 0 && `The review failed (${signal || `exit ${code}`}).`) ||
        (!off && "The review's program never listed its tools.");
      if (wrong) fail(new Stop(wrong));
      else done();
    });
  });
}

/** Whether the run's saved output shows a Read or Grep of one of the module's files that worked. */
function looked(log, folders) {
  const blocks = fs
    .readFileSync(log, "utf8")
    .split("\n")
    .flatMap((line) => {
      try {
        const { content } = JSON.parse(line).message;
        return Array.isArray(content) ? content : [];
      } catch {
        return []; // not a message
      }
    });
  const worked = new Set(
    blocks
      .filter((b) => b.type === "tool_result" && !b.is_error)
      .map((b) => b.tool_use_id)
  );
  return blocks.some((b) => {
    if (b.type !== "tool_use" || !worked.has(b.id)) return false;
    const file = { Read: b.input?.file_path, Grep: b.input?.path }[b.name];
    return (
      typeof file === "string" &&
      folders.some((dir) => !path.relative(dir, file).startsWith("..")) &&
      fs.existsSync(file) &&
      fs.statSync(file).isFile()
    );
  });
}

/** The findings, or a Stop: a file that can't be read is never "nothing found". */
function findings(out) {
  const file = path.join(out, "findings.json");
  if (!fs.existsSync(path.join(out, "report.html"))) {
    throw new Stop("The review wrote no report.html.");
  }
  const { finds } = readJson(file, "The findings file");
  const text = (v) => typeof v === "string" && v.trim() !== "";
  if (!Array.isArray(finds)) {
    throw new Stop(`${file} has no "finds" list.`);
  }
  const list = (v) => Array.isArray(v) && v.length > 0 && v.every(text);
  finds.forEach((find, i) => {
    const wrong = TEXTS.filter((key) => !text(find?.[key]));
    if (!list(find?.files)) wrong.push("files");
    if (!STRENGTHS.includes(find?.strength)) wrong.push("strength");
    if (wrong.length) {
      throw new Stop(
        `${file}: find ${i + 1} is missing or wrong in: ${wrong.join(", ")}.`
      );
    }
  });
  return finds;
}

const title = (find) => find.title.trim().toLowerCase();

/** The commit and every change, but for the record another module's round may write meanwhile. */
const tree = () =>
  `${git(["rev-parse", "HEAD"])}\n${git(["status", "--porcelain", "--", ".", `:(exclude)${HERE}/reviews.json`])}`;

const roundNumber = (rounds) => {
  const last = rounds.at(-1);
  return !last || last.ended ? 1 : last.round + 1;
};

async function round(name, state, program) {
  if (!Object.hasOwn(state.modules, name)) {
    throw new Stop(
      `No module "${name}". Modules: "${Object.keys(state.modules).join('", "')}".`
    );
  }
  const { module, waits } = standing(name, state);
  if (waits.length) {
    throw new Stop(`No round for ${name}: ${waits.join("; ")}.`);
  }
  const commit = git(["rev-parse", "origin/main"]);
  if (
    !unchanged(module.folders, commit) ||
    git(["status", "--porcelain", "--", ...module.folders])
  ) {
    throw new Stop(
      `This checkout's ${module.folders.join(", ")} is not what origin/main holds: run from an up-to-date worktree.`
    );
  }
  const rounds = state.reviews[name]?.rounds ?? [];
  const refused = rounds
    .flatMap((r) => r.finds)
    .filter((f) => f.status === "refused");
  const out = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "architecture-review-"))
  );
  const log = path.join(out, "claude.log");
  fs.writeFileSync(
    path.join(out, "history.txt"),
    git(["log", "--stat", "-n", "200", commit, "--", ...module.folders])
  );
  console.log(
    `Round ${roundNumber(rounds)} of ${ROUNDS} for ${name} at ${commit}. Output: ${out}`
  );
  const before = tree();
  const began = Date.now();
  let found;
  try {
    const text = prompt(name, module.folders, out, refused);
    await run(program, claudeArgs(text, out), log);
    if (tree() !== before) {
      throw new Stop(
        "The repository changed while the review ran; it may only read. Look at git status."
      );
    }
    if (!looked(log, module.folders)) {
      throw new Stop(
        `The review read no file in ${module.folders.join(", ")}, so the module wasn't looked at.`
      );
    }
    found = findings(out);
  } catch (e) {
    if (e instanceof Stop && fs.existsSync(log)) {
      const said = fs.readFileSync(log, "utf8");
      const tail = said.trim().split("\n").slice(-15);
      const short = tail.map((line) => line.slice(0, 500)).join("\n");
      e.message += `\nNothing was recorded. The end of ${log}:\n${short}`;
    }
    throw e;
  }

  // Read again: rounds, of this module or another, may have been recorded while this one ran.
  const all = readJson(state.reviewsFile, "The record of reviews");
  const recorded = all[name]?.rounds ?? [];
  const number = roundNumber(recorded);
  let strong = 0;
  const finds = found.map((find, i) => {
    const again = refused.find((f) => title(f) === title(find));
    const open = !again && find.strength === "Strong" && strong < 3;
    if (open) strong += 1;
    return {
      id: `${commit.slice(0, 7)}-${number}.${i + 1}`,
      ...Object.fromEntries(
        [...TEXTS, "files", "strength"].map((key) => [key, find[key]])
      ),
      status: open ? "open" : "noted",
      ...(again ? { repeats: again.id } : {})
    };
  });
  // A Strong find left out as refused is still a Strong find: the loop goes on.
  const ended = !found.some((f) => f.strength === "Strong")
    ? "a round gave no Strong find"
    : number >= ROUNDS
      ? "three rounds"
      : null;
  all[name] = {
    rounds: [
      ...recorded,
      {
        round: number,
        commit,
        date: new Date().toISOString().slice(0, 10),
        finds,
        ...(ended ? { ended, pieces: module.pieces.map((p) => p.branch) } : {})
      }
    ]
  };
  fs.writeFileSync(state.reviewsFile, `${JSON.stringify(all, null, 2)}\n`);

  const seconds = Math.round((Date.now() - began) / 1000);
  console.log(
    `Reviewed in ${seconds} seconds. Report: ${path.join(out, "report.html")}`
  );
  const pieces = finds.filter((f) => f.status === "open");
  if (pieces.length) console.log("\nPIECES TO BRIEF (Strong):");
  for (const f of pieces) {
    console.log(
      `\n${f.id}  ${f.title}\n  Files: ${f.files.join(", ")}\n  Trouble: ${f.trouble}\n  Before: ${f.before}\n  After: ${f.after}\n  Proof: ${f.proof}\n  Size: ${f.size}\n  A camp would see: ${f.camp}`
    );
  }
  const others = finds
    .filter((f) => f.status === "noted")
    .map((f) => {
      const before = f.repeats ? ` (refused before, as ${f.repeats})` : "";
      return `\n  ${f.id}  [${f.strength}] ${f.title}${before}`;
    });
  if (others.length) {
    console.log(
      `\nAlso found, not pieces (docs/conversion/register.md):${others.join("")}`
    );
  }
  console.log(
    `\nRecorded in ${HERE}/reviews.json.${pieces.length ? ' Set each Strong find to "taken" with its "branch" and "commit": null, or "refused" with its "reason".' : ""}`
  );
  console.log(
    ended
      ? `LOOP FINISHED for ${name}: ${ended}.`
      : `Loop not finished: run it again once any taken pieces have merged (round ${number + 1} of ${ROUNDS}).`
  );
}

const USAGE = `npm run architecture:loop -- --due       which modules are due for review
npm run architecture:loop -- <module>    one round of review for a module
A loop ends when a round gives no Strong find, or after three rounds.`;

async function main([arg, ...more]) {
  if (!arg || more.length || (arg.startsWith("-") && arg !== "--due")) {
    console.log(USAGE);
    if (arg !== "--help") process.exitCode = 2;
    return;
  }
  const program = arg === "--due" ? null : signedIn(arg); // said before anything else
  const state = load();
  if (arg === "--due") due(state);
  else await round(arg, state, program);
}

main(process.argv.slice(2)).catch((e) => {
  console.error(e instanceof Stop ? e.message : e.stack);
  process.exitCode = 1;
});
