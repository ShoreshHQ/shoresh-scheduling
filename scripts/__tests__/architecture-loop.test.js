/**
 * The architecture review loop (skills/architecture-check/loop.js), each test in a throwaway
 * repository with a stand-in claude program: the real one is never on its PATH.
 */
const { execFileSync, spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "../../skills/architecture-check/loop.js");

// What it does is named by STAND_MODE; what it was asked is kept in STAND_LOG.
const STAND_IN = `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const args = process.argv.slice(2);
const log = process.env.STAND_LOG;
fs.writeFileSync(log, JSON.stringify(args));
const out = args[args.indexOf("--add-dir") + 1];
const mode = process.env.STAND_MODE;
const write = (name, text) => fs.writeFileSync(path.join(out, name), text);
if (mode === "nologin") {
  console.log("Not logged in. Please run /login");
  process.exit(1);
} else if (mode === "hang") {
  const child = spawn("sleep", ["60"], { stdio: "ignore" });
  fs.writeFileSync(log + ".pids", JSON.stringify([process.pid, child.pid]));
  setInterval(() => {}, 1000);
} else {
  if (mode === "edit") fs.appendFileSync("area/code.js", "// changed\\n");
  if (mode === "meanwhile") {
    fs.writeFileSync("skills/architecture-check/reviews.json", '{"other":{"rounds":[]}}');
  }
  if (mode !== "noreport") write("report.html", "<p>report</p>");
  if (mode !== "nofile") write("findings.json", process.env.STAND_FINDS);
  if (mode === "exit") process.exit(3);
}
`;

const find = (title, strength = "Strong", files = [`area/${title}.js`]) => ({
  title,
  files,
  trouble: "t",
  before: "b",
  after: "a",
  proof: "p",
  size: "small",
  camp: "none",
  strength
});

let at;
let repo;
let env;

const git = (...args) =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", env }).trim();
const file = (name) => path.join(repo, name);
const write = (name, text) => {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), text);
};
const commit = (name, text) => {
  write(name, text);
  git("add", "-A");
  git("commit", "-qm", `add ${name}`);
};
const publish = () => git("update-ref", "refs/remotes/origin/main", "main");
/** A branch with one commit, not merged. */
const branch = (name, where = `${name}.txt`) => {
  git("checkout", "-qb", name, "main");
  commit(where, `${name}\n`);
  git("checkout", "-q", "main");
};
const merge = (name, message = `Join ${name}`) => {
  git("merge", "-q", "--no-ff", name, "-m", message);
  publish();
};
const modules = (pieces) => {
  write(
    "skills/architecture-check/modules.json",
    JSON.stringify({ area: { folders: ["area"], pieces } })
  );
  git("commit", "-qam", "pieces", "--allow-empty");
  publish();
};
const reviews = () =>
  JSON.parse(
    fs.readFileSync(file("skills/architecture-check/reviews.json"), "utf8")
  );
/** The coordinator's answer to the last round's Strong finds. */
const decide = (answer) => {
  const all = reviews();
  all.area.rounds
    .at(-1)
    .finds.filter((f) => f.status === "open")
    .forEach((f) => Object.assign(f, answer));
  write("skills/architecture-check/reviews.json", JSON.stringify(all));
  git("commit", "-qam", "decided");
  publish();
};
const loop = (args, more = {}) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    encoding: "utf8",
    env: { ...env, ...more },
    timeout: 15000
  });
  return { status: r.status, said: r.stdout + r.stderr };
};
const review = (finds, mode = "") =>
  loop(["area"], {
    STAND_FINDS: typeof finds === "string" ? finds : JSON.stringify({ finds }),
    STAND_MODE: mode
  });
const asked = () => JSON.parse(fs.readFileSync(env.STAND_LOG, "utf8"));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const gone = async (pids) => {
  for (let i = 0; i < 100 && pids.some(alive); i += 1) {
    await new Promise((done) => setTimeout(done, 50));
  }
  return !pids.some(alive);
};

beforeEach(() => {
  at = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "arch-loop-")));
  repo = path.join(at, "repo");
  const bin = path.join(at, "bin");
  fs.mkdirSync(repo);
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(at, "tmp"));
  fs.writeFileSync(path.join(bin, "claude"), STAND_IN, { mode: 0o755 });
  env = {
    HOME: at,
    TMPDIR: path.join(at, "tmp"),
    PATH: [bin, path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
    CLAUDE_CODE_EXECPATH: path.join(bin, "claude"),
    STAND_LOG: path.join(at, "asked.json"),
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
    GIT_CONFIG_NOSYSTEM: "1"
  };
  git("init", "-qb", "main");
  write("skills/architecture-check/reviews.json", "{}");
  write(
    "skills/architecture-check/modules.json",
    JSON.stringify({ area: { folders: ["area"], pieces: [] } })
  );
  commit("area/code.js", "one\n");
  publish();
});
afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

describe("--due never guesses a module finished", () => {
  const due = () => loop(["--due"]).said;

  it("is not due with no pieces listed", () => {
    expect(due()).toContain("area: no pieces listed");
    expect(due()).toContain("No module is due.");
  });

  it("is due only when every piece was merged", () => {
    branch("one");
    branch("two");
    modules(["one", "two"]);
    merge("one");
    expect(due()).toContain("not merged into origin/main: two");
    merge("two");
    expect(due()).toContain("DUE area: npm run architecture:loop -- area");
  });

  it("is not due for a branch that does not exist", () => {
    modules(["never-made"]);
    expect(due()).toContain("not merged into origin/main: never-made");
  });

  it("is not due for a branch with no commit of its own", () => {
    // Even after another branch merges main, which makes that commit a merge's second parent.
    branch("other");
    commit("area/more.js", "more\n");
    git("branch", "fresh");
    git("checkout", "-q", "other");
    git("merge", "-q", "--no-ff", "main", "-m", "Merge main into other");
    git("checkout", "-q", "main");
    modules(["fresh"]);
    merge("other");
    expect(due()).toContain("not merged into origin/main: fresh");
  });

  it("is not due when a merged branch has gained a commit since", () => {
    branch("one");
    modules(["one"]);
    merge("one");
    // The pushed copy is merged; the local one has moved on.
    git("update-ref", "refs/remotes/origin/one", "one");
    git("checkout", "-q", "one");
    commit("later.txt", "later\n");
    git("checkout", "-q", "main");
    expect(due()).toContain("not merged into origin/main: one");
  });

  it("takes a deleted branch's merged pull request as proof, and no other message", () => {
    branch("feat/one", "one.txt");
    branch("feat/two", "two.txt");
    merge("feat/one", "Merge pull request #7 from Org/feat/one");
    merge("feat/two", "Join feat/two");
    git("branch", "-qD", "feat/one", "feat/two");
    modules(["feat/one"]);
    expect(due()).toContain("DUE area");
    modules(["feat/two"]);
    expect(due()).toContain("not merged into origin/main: feat/two");
  });
});

describe("one round", () => {
  it("runs read-only, prints the Strong finds and records them", () => {
    const r = review([find("x"), find("y", "Speculative")]);
    expect(r.status).toBe(0);
    expect(r.said).toContain("PIECES TO BRIEF");
    expect(r.said).toContain("Loop not finished");
    const [round] = reviews().area.rounds;
    expect(round.commit).toBe(git("rev-parse", "origin/main"));
    expect(round.finds.map((f) => f.status)).toEqual(["open", "noted"]);
    expect(git("status", "--porcelain")).toBe(
      "M skills/architecture-check/reviews.json"
    );
  });

  it("gives the program only reading, three git reads and its own folder", () => {
    review([]);
    const args = asked();
    const after = (flag) => {
      const from = args.indexOf(flag) + 1;
      const to = args.findIndex((a, i) => i >= from && a.startsWith("--"));
      return args.slice(from, to < 0 ? undefined : to);
    };
    const out = after("--add-dir")[0];
    expect(out.startsWith(repo)).toBe(false);
    expect(after("--tools")).toEqual(["Read,Glob,Grep,Bash,Write,Skill"]);
    expect(after("--allowedTools")).toEqual([
      "Skill",
      "Bash(git log:*)",
      "Bash(git show:*)",
      "Bash(git diff:*)",
      "Read(~/.claude/skills/**)",
      `Edit(/${out}/**)`
    ]);
    expect(after("--disallowedTools")).toEqual(["Bash(git *--output*)"]);
    expect(after("--permission-mode")).toEqual(["dontAsk"]);
    expect(after("--permission-prompts")).toEqual(["none"]);
    expect(after("--setting-sources")).toEqual(["user"]);
    expect(args).toContain("--strict-mcp-config");
    expect(args.join(" ")).not.toMatch(/dangerously|--mcp-config /);
    expect(args[1]).toMatch(/^\/improve-codebase-architecture area\n/);
    expect(args[1]).toContain("nobody can answer");
  });

  it.each([
    ["not JSON", "Here are the finds: none", "", "can't be read"],
    ["no finds list", "{}", "", 'no "finds" list'],
    ["a find missing its proof", '{"finds":[{"title":"x"}]}', "", "proof"],
    [
      "a strength of its own",
      JSON.stringify({ finds: [find("x", "strong")] }),
      "",
      "wrong in: strength"
    ],
    ["no findings file", "", "nofile", "can't be read"],
    ["no report", '{"finds":[]}', "noreport", "no report.html"],
    ["a failed program", '{"finds":[]}', "exit", "exit 3"],
    ["a changed file", '{"finds":[]}', "edit", "repository changed"]
  ])("fails loudly on %s, never as nothing found", (_, finds, mode, words) => {
    const r = review(finds, mode);
    expect(r.status).toBe(1);
    expect(r.said).toContain(words);
    expect(r.said).not.toContain("LOOP FINISHED");
    expect(reviews()).toEqual({});
  });

  it("will not review a checkout that differs from origin/main", () => {
    write("area/code.js", "local\n");
    expect(review([]).said).toContain("not what origin/main holds");
    expect(fs.existsSync(env.STAND_LOG)).toBe(false);
  });

  it("will not review commits origin/main does not have", () => {
    commit("area/code.js", "local\n");
    expect(review([]).said).toContain("not what origin/main holds");
    expect(fs.existsSync(env.STAND_LOG)).toBe(false);
  });

  it("keeps what was recorded for another module while it ran", () => {
    write("skills/architecture-check/reviews.json", "{ }");
    expect(review([], "meanwhile").status).toBe(0);
    expect(Object.keys(reviews())).toEqual(["other", "area"]);
  });

  it("will not run while a listed piece is unmerged", () => {
    branch("one");
    modules(["one"]);
    const r = review([]);
    expect(r.status).toBe(1);
    expect(r.said).toContain("not merged into origin/main: one");
    expect(fs.existsSync(env.STAND_LOG)).toBe(false);
  });

  it("says plainly that claude is not signed in", () => {
    const r = review([], "nologin");
    expect(r.status).toBe(1);
    expect(r.said).toContain("claude is not signed in here");
    expect(reviews()).toEqual({});
  });

  it("says one plain line when there is no claude anywhere", () => {
    fs.rmSync(path.join(at, "bin", "claude"));
    const r = loop(["area"]);
    expect(r.status).toBe(1);
    expect(r.said).toContain("No claude program");
  });

  it("uses claude on the PATH when the app's program is not named", () => {
    const r = loop(["area"], {
      CLAUDE_CODE_EXECPATH: "",
      STAND_FINDS: '{"finds":[]}'
    });
    expect(r.status).toBe(0);
  });
});

describe("a run that hangs", () => {
  const pids = () => JSON.parse(fs.readFileSync(`${env.STAND_LOG}.pids`));

  it("is stopped at the time limit, with what it started", async () => {
    const r = loop(["area"], {
      STAND_MODE: "hang",
      ARCHITECTURE_LOOP_SECONDS: "2"
    });
    expect(r.status).toBe(1);
    expect(r.said).toContain("ran past 2 seconds");
    expect(await gone(pids())).toBe(true);
  }, 30000);

  it("is stopped when the command is", async () => {
    const child = spawn(process.execPath, [SCRIPT, "area"], {
      cwd: repo,
      env: { ...env, STAND_MODE: "hang", ARCHITECTURE_LOOP_SECONDS: "20" },
      stdio: "ignore"
    });
    const ended = new Promise((done) => child.on("exit", done));
    for (let i = 0; i < 200 && !fs.existsSync(`${env.STAND_LOG}.pids`); i++) {
      await new Promise((done) => setTimeout(done, 50));
    }
    const started = pids();
    child.kill("SIGTERM");
    expect(await ended).toBe(130);
    expect(await gone(started)).toBe(true);
  }, 30000);
});

describe("the loop", () => {
  const due = () => loop(["--due"]).said;
  beforeEach(() => {
    branch("one");
    modules(["one"]);
    merge("one");
  });

  it("waits for every Strong find to be taken or refused, then for the taken branch", () => {
    review([find("x")]);
    expect(review([]).said).toContain("not yet taken or refused");
    decide({ status: "taken", branch: "fix-x" });
    branch("fix-x", "area/x.js");
    expect(review([]).said).toContain("taken finds not merged yet: fix-x");
    merge("fix-x");
    expect(due()).toContain("DUE area");
    expect(review([]).said).toContain("Round 2 of 3");
  });

  it("is not due again while no code changed", () => {
    review([find("x")]);
    decide({ status: "refused", reason: "not worth it" });
    expect(due()).toContain("no code changed since its last review");
    commit("area/more.js", "more\n");
    publish();
    expect(due()).toContain("DUE area");
  });

  it.each([
    ["no branch", { status: "taken" }],
    ["no reason", { status: "refused" }],
    ["another word", { status: "later" }]
  ])("refuses a find marked with %s", (_, answer) => {
    review([find("x")]);
    decide(answer);
    expect(review([]).said).toContain('must be "open", "taken"');
  });

  it("tells the next round what was refused, and leaves a repeat out", () => {
    review([find("x")]);
    decide({ status: "refused", reason: "Greg said no" });
    const r = review([
      find("X"),
      find("renamed", "Strong", ["area/x.js"]),
      find("new")
    ]);
    expect(asked()[1]).toContain("x (area/x.js): Greg said no");
    expect(r.said).toContain('Left out "X"');
    expect(r.said).toContain('Left out "renamed"');
    expect(reviews().area.rounds[1].finds.map((f) => f.title)).toEqual(["new"]);
  });

  it("finishes when a round gives no Strong find, and stays finished", () => {
    const r = review([find("y", "Worth exploring")]);
    expect(r.said).toContain(
      "LOOP FINISHED for area: a round gave no Strong find"
    );
    commit("area/more.js", "more\n");
    publish();
    expect(due()).toContain("its loop finished");
    expect(review([]).status).toBe(1);
    branch("next");
    modules(["one", "next"]);
    merge("next");
    expect(due()).toContain("DUE area");
    expect(review([]).said).toContain("Round 1 of 3");
  });

  it("finishes after three rounds", () => {
    for (const name of ["a", "b"]) {
      expect(review([find(name)]).said).toContain("Loop not finished");
      decide({ status: "refused", reason: "no" });
    }
    const third = review([find("c")]);
    expect(third.said).toContain("PIECES TO BRIEF");
    expect(third.said).toContain("LOOP FINISHED for area: three rounds");
    decide({ status: "refused", reason: "no" });
    expect(review([find("d")]).said).toContain("its loop finished");
  });

  it("takes three Strong finds at most", () => {
    review(["a", "b", "c", "d"].map((t) => find(t)));
    expect(reviews().area.rounds[0].finds.map((f) => f.status)).toEqual([
      "open",
      "open",
      "open",
      "noted"
    ]);
  });
});

describe("the committed list", () => {
  it("names folders that are there", () => {
    const list = require("../../skills/architecture-check/modules.json");
    for (const { folders } of Object.values(list)) {
      for (const folder of folders) {
        expect(fs.existsSync(path.join(__dirname, "../..", folder))).toBe(true);
      }
    }
  });
});
