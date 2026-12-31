#!/usr/bin/env node
/**
 * The architecture review as a loop (skills/architecture-check/SKILL.md). It runs the
 * improve-codebase-architecture skill with nobody there, read-only, and changes no product code:
 * its Strong finds are printed for the coordinator to brief as pieces.
 *
 *   npm run architecture:loop -- --due      modules whose pieces are all merged and whose code
 *                                           changed since their last review
 *   npm run architecture:loop -- <module>   one round for that module
 *
 * modules.json: each module's folders, and the branches ("pieces") it waits for.
 * reviews.json: every round: commit reviewed, finds, and for each Strong one "open", then
 *               "taken" (with "branch") or "refused" (with "reason"), written by the coordinator.
 * The loop ends when a round gives no Strong find, or after three rounds. It starts again only
 * when a branch is added to the module's pieces.
 *
 * The program is $CLAUDE_CODE_EXECPATH, else `claude` on the PATH. ARCHITECTURE_LOOP_SECONDS
 * changes the time limit (30 minutes).
 */
const { execFileSync, spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROUNDS = 3;
const SECONDS = 30 * 60;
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
/** True for exit 0, false for exit 1, a Stop for anything else. */
function asks(args) {
  const { status, stderr } = spawnSync("git", args, { encoding: "utf8" });
  if (status === 0 || status === 1) return status === 0;
  throw new Stop(`git ${args.join(" ")} failed: ${String(stderr).trim()}`);
}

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
      !Array.isArray(m.pieces)
    ) {
      throw new Stop(`modules.json: ${name} needs "folders" and "pieces".`);
    }
  }
  const reviews = readJson(at("reviews.json"), "The record of reviews");
  for (const [name, review] of Object.entries(reviews)) {
    for (const find of review.rounds.flatMap((r) => r.finds)) {
      const bad =
        !["open", "taken", "refused", "noted"].includes(find.status) ||
        (find.status === "taken" && !find.branch) ||
        (find.status === "refused" && !find.reason);
      if (bad) {
        throw new Stop(
          `reviews.json: ${name} find ${find.id} must be "open", "taken" with its "branch", or "refused" with its "reason".`
        );
      }
    }
  }
  return { modules, reviews, reviewsFile: at("reviews.json") };
}

/**
 * Whether a branch's work is in origin/main, on proof only: its tip was brought in by a merge (a
 * branch with no commit of its own sits on main's own line and proves nothing), or, once the
 * branch is deleted, main holds the merge of its pull request.
 */
function mergeProof() {
  const own = new Set(
    git(["rev-list", "--first-parent", "origin/main"]).split("\n")
  );
  const merges = git(["log", "--merges", "--format=%P%x09%s", "origin/main"])
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"));
  const broughtIn = new Set(
    merges.flatMap(([parents]) => parents.split(" ").slice(1))
  );
  return (branch) => {
    const tips = [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]
      .map((ref) =>
        spawnSync("git", ["rev-parse", "-q", "--verify", ref], {
          encoding: "utf8"
        }).stdout.trim()
      )
      .filter(Boolean);
    if (tips.length) {
      return (
        tips.every((tip) =>
          asks(["merge-base", "--is-ancestor", tip, "origin/main"])
        ) && tips.some((tip) => broughtIn.has(tip) && !own.has(tip))
      );
    }
    return merges.some(([, subject]) => {
      const pr = /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/.exec(subject);
      return pr !== null && pr[1] === branch;
    });
  };
}

/** Where a module's loop stands, and why a round can't run now (nothing: it can). */
function standing(name, { modules, reviews }, merged) {
  const module = modules[name];
  const last = reviews[name]?.rounds.at(-1);
  const waits = [];
  const unmerged = module.pieces.filter((b) => !merged(b));
  if (unmerged.length) {
    waits.push(`not merged into origin/main: ${unmerged.join(", ")}`);
  }
  if (last?.ended) {
    if (module.pieces.every((b) => last.pieces.includes(b))) {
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
    const building = last.finds
      .filter((f) => f.status === "taken" && !merged(f.branch))
      .map((f) => f.branch);
    if (building.length) {
      waits.push(`taken finds not merged yet: ${building.join(", ")}`);
    }
  }
  return { module, last, waits };
}

function checkFolders(name, folders) {
  for (const folder of folders) {
    if (
      spawnSync("git", ["cat-file", "-e", `origin/main:${folder}`]).status !== 0
    ) {
      throw new Stop(
        `modules.json: ${name} names ${folder}, which origin/main has not.`
      );
    }
  }
}

function due(state) {
  const merged = mergeProof();
  const lines = [];
  let found = 0;
  for (const name of Object.keys(state.modules)) {
    const { module, last, waits } = standing(name, state, merged);
    checkFolders(name, module.folders);
    if (!module.pieces.length) {
      waits.push("no pieces listed");
    } else if (
      last &&
      !waits.length &&
      asks([
        "diff",
        "--quiet",
        last.commit,
        "origin/main",
        "--",
        ...module.folders
      ])
    ) {
      waits.push("no code changed since its last review");
    }
    if (waits.length) {
      lines.push(`  ${name}: ${waits.join("; ")}`);
    } else {
      found += 1;
      console.log(`DUE ${name}: npm run architecture:loop -- ${name}`);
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
    "- Explore yourself; there is no sub-agent tool. You may only read, search, run git log, git show and git diff, and write in the output folder.",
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
          "Already refused. Do not raise these again, under any title:",
          ...refused.map(
            (f) => `- ${f.title} (${f.files.join(", ")}): ${f.reason}`
          )
        ]
      : [])
  ].join("\n");
}

/** Read and search, three git reads, and writing in `out` alone. No MCP, no web, nothing asked. */
function claudeArgs(text, out) {
  return [
    "-p",
    text,
    "--tools",
    "Read,Glob,Grep,Bash,Write,Skill",
    "--allowedTools",
    "Skill",
    "Bash(git log:*)",
    "Bash(git show:*)",
    "Bash(git diff:*)",
    "Read(~/.claude/skills/**)",
    // An Edit rule is what governs the Write tool's paths; a leading // is an absolute path.
    `Edit(/${out}/**)`,
    "--disallowedTools",
    // git's own way of writing a file from a "read".
    "Bash(git *--output*)",
    "--add-dir",
    out,
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--setting-sources",
    "user",
    "--strict-mcp-config",
    "--no-chrome",
    "--no-session-persistence"
  ];
}

/** Runs the program in its own process group, which is killed at the time limit or when we are. */
function run(args, log) {
  const own = process.env.CLAUDE_CODE_EXECPATH;
  const program = own && fs.existsSync(own) ? own : "claude";
  const seconds = Number(process.env.ARCHITECTURE_LOOP_SECONDS) || SECONDS;
  const env = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
  delete env.CLAUDECODE;
  const fd = fs.openSync(log, "w");
  return new Promise((done, fail) => {
    const child = spawn(program, args, {
      detached: true,
      env,
      stdio: ["ignore", fd, fd]
    });
    const kill = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      kill();
    }, seconds * 1000);
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
    const stopped = () => {
      kill();
      process.exit(130);
    };
    signals.forEach((s) => process.on(s, stopped));
    const over = () => {
      clearTimeout(timer);
      signals.forEach((s) => process.off(s, stopped));
      fs.closeSync(fd);
    };
    child.on("error", (e) => {
      over();
      fail(
        new Stop(
          e.code === "ENOENT"
            ? "No claude program: CLAUDE_CODE_EXECPATH is not set and there is no claude on the PATH. Run this from a Claude session."
            : `claude could not start: ${e.message}`
        )
      );
    });
    child.on("exit", (code, signal) => {
      kill(); // anything it left running
      over();
      if (late) {
        fail(
          new Stop(`The review ran past ${seconds} seconds and was stopped.`)
        );
      } else if (code !== 0) {
        fail(new Stop(`The review failed (${signal || `exit ${code}`}).`));
      } else {
        done();
      }
    });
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
  finds.forEach((find, i) => {
    const wrong = [
      ...TEXTS.filter((key) => !text(find?.[key])),
      ...(Array.isArray(find?.files) &&
      find.files.length &&
      find.files.every(text)
        ? []
        : ["files"]),
      ...(STRENGTHS.includes(find?.strength) ? [] : ["strength"])
    ];
    if (wrong.length) {
      throw new Stop(
        `${file}: find ${i + 1} is missing or wrong in: ${wrong.join(", ")}.`
      );
    }
  });
  return finds;
}

const same = (a, b) =>
  a.title.trim().toLowerCase() === b.title.trim().toLowerCase() ||
  [...a.files].sort().join("\n") === [...b.files].sort().join("\n");

const tree = () =>
  `${git(["rev-parse", "HEAD"])}\n${git(["status", "--porcelain"])}`;

async function round(name, state) {
  if (!Object.hasOwn(state.modules, name)) {
    throw new Stop(
      `No module "${name}". Modules: ${Object.keys(state.modules).join(", ")}.`
    );
  }
  const { module, last, waits } = standing(name, state, mergeProof());
  if (waits.length) {
    throw new Stop(`No round for ${name}: ${waits.join("; ")}.`);
  }
  checkFolders(name, module.folders);
  const commit = git(["rev-parse", "origin/main"]);
  if (
    !asks(["diff", "--quiet", commit, "--", ...module.folders]) ||
    git(["status", "--porcelain", "--", ...module.folders])
  ) {
    throw new Stop(
      `This checkout's ${module.folders.join(", ")} is not what origin/main holds: run from an up-to-date worktree.`
    );
  }
  const number = !last || last.ended ? 1 : last.round + 1;
  const rounds = state.reviews[name]?.rounds ?? [];
  const refused = rounds
    .flatMap((r) => r.finds)
    .filter((f) => f.status === "refused");
  const out = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "shoresh-architecture-"))
  );
  const log = path.join(out, "claude.log");
  console.log(
    `Round ${number} of ${ROUNDS} for ${name} at ${commit}. Output: ${out}`
  );
  const before = tree();
  const began = Date.now();
  let found;
  try {
    await run(claudeArgs(prompt(name, module.folders, out, refused), out), log);
    if (tree() !== before) {
      throw new Stop(
        "The repository changed while the review ran; it may only read. Look at git status."
      );
    }
    found = findings(out);
  } catch (e) {
    if (e instanceof Stop && fs.existsSync(log)) {
      const said = fs.readFileSync(log, "utf8");
      if (said.includes("Not logged in")) {
        e.message =
          "claude is not signed in here: a program started from a Claude app session can't use the app's sign-in. Run this from a terminal where claude is signed in.";
      }
      const tail = said.trim().split("\n").slice(-15);
      e.message += `\nNothing was recorded. The end of ${log}:\n${tail.join("\n")}`;
    }
    throw e;
  }

  const finds = [];
  let strong = 0;
  for (const find of found) {
    const again = refused.find((f) => same(f, find));
    if (again) {
      console.log(
        `Left out "${find.title}": it repeats refused find ${again.id} (${again.reason}).`
      );
      continue;
    }
    const open = find.strength === "Strong" && strong < 3;
    if (open) strong += 1;
    finds.push({
      id: `${commit.slice(0, 7)}-${number}.${finds.length + 1}`,
      ...Object.fromEntries(
        [...TEXTS, "files", "strength"].map((key) => [key, find[key]])
      ),
      status: open ? "open" : "noted"
    });
  }
  const ended = !strong
    ? "a round gave no Strong find"
    : number === ROUNDS
      ? "three rounds"
      : null;
  // Read again: another module's round may have been recorded while this one ran.
  const all = readJson(state.reviewsFile, "The record of reviews");
  all[name] = {
    rounds: [
      ...rounds,
      {
        round: number,
        commit,
        date: new Date().toISOString().slice(0, 10),
        finds,
        ...(ended ? { ended, pieces: module.pieces } : {})
      }
    ]
  };
  fs.writeFileSync(state.reviewsFile, `${JSON.stringify(all, null, 2)}\n`);

  console.log(
    `Reviewed in ${Math.round((Date.now() - began) / 1000)} seconds. Report: ${path.join(out, "report.html")}`
  );
  const pieces = finds.filter((f) => f.status === "open");
  if (pieces.length) console.log("\nPIECES TO BRIEF (Strong):");
  for (const f of pieces) {
    console.log(
      `\n${f.id}  ${f.title}\n  Files: ${f.files.join(", ")}\n  Trouble: ${f.trouble}\n  Before: ${f.before}\n  After: ${f.after}\n  Proof: ${f.proof}\n  Size: ${f.size}\n  A camp would see: ${f.camp}`
    );
  }
  const others = finds.filter((f) => f.status === "noted");
  if (others.length) {
    console.log("\nAlso found, not pieces (docs/conversion/register.md):");
    others.forEach((f) => console.log(`  ${f.id}  [${f.strength}] ${f.title}`));
  }
  console.log(
    `\nRecorded in ${HERE}/reviews.json.${pieces.length ? ' Set each Strong find to "taken" with its "branch", or "refused" with its "reason".' : ""}`
  );
  console.log(
    ended
      ? `LOOP FINISHED for ${name}: ${ended}.`
      : `Loop not finished: run it again once the taken pieces have merged (round ${number + 1} of ${ROUNDS}).`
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
  const state = load();
  if (arg === "--due") due(state);
  else await round(arg, state);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Stop ? e.message : e.stack);
    process.exitCode = 1;
  });
}

module.exports = { claudeArgs };
