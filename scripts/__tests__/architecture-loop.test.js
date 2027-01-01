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
const mode = process.env.STAND_MODE;
if (args[0] === "auth") process.exit(mode === "nologin" ? 1 : 0);
fs.writeFileSync(log, JSON.stringify(args));
fs.writeFileSync(log + ".env", JSON.stringify(process.env));
const tools = process.env.STAND_TOOLS || "Glob,Grep,Read,Skill,Write";
const init = () => console.log(JSON.stringify({ type: "system", subtype: "init", tools: tools.split(",") }));
const out = args[args.indexOf("--add-dir") + 1];
fs.copyFileSync(path.join(out, "history.txt"), log + ".history");
const write = (name, text) => fs.writeFileSync(path.join(out, name), text);
if (mode === "hang" || process.env.STAND_TOOLS) {
  const child = spawn("sleep", ["60"], { stdio: "ignore" });
  fs.writeFileSync(log + ".pids", JSON.stringify([process.pid, child.pid]));
  init();
  setInterval(() => {}, 1000);
} else {
  init();
  // What it looked at, as the real program writes it: each call, then how it went.
  const looked = JSON.parse(process.env.STAND_LOOKED || '[["Read",{"file_path":"area/code.js"}]]');
  looked.forEach(([name, input, failed], i) => {
    const say = (type, block) => console.log(JSON.stringify({ type, message: { content: [block] } }));
    say("assistant", { type: "tool_use", id: "t" + i, name, input });
    say("user", { type: "tool_result", tool_use_id: "t" + i, content: "x", is_error: Boolean(failed) });
  });
  console.error("a line that is not a message");
  if (mode === "edit") fs.appendFileSync("area/code.js", "// changed\\n");
  if (mode === "commit") {
    require("child_process").execFileSync("git", ["commit", "-qm", "x", "--allow-empty"]);
  }
  if (mode === "meanwhile") {
    fs.writeFileSync("skills/architecture-check/reviews.json", process.env.STAND_MEANWHILE);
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
/** A piece as listed once it is finished: its branch and, if there is one, its last commit. */
const piece = (name) => {
  const tip = spawnSync("git", ["rev-parse", "-q", "--verify", name], {
    cwd: repo,
    encoding: "utf8",
    env
  }).stdout.trim();
  return { branch: name, commit: tip || null };
};
const modules = (pieces, folders = ["area"]) => {
  write(
    "skills/architecture-check/modules.json",
    JSON.stringify({
      area: {
        folders,
        pieces: pieces.map((p) => (typeof p === "string" ? piece(p) : p))
      }
    })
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
const answer = (finds) => JSON.stringify({ finds });
const review = (finds, mode = "", more = {}) =>
  loop(["area"], {
    STAND_FINDS: typeof finds === "string" ? finds : answer(finds),
    STAND_MODE: mode,
    ...more
  });
/** Makes the script's half-hour limit two seconds, without a setting of its own for it. */
const shortLimit = () => {
  write(
    "../short.js",
    "const real = setTimeout; global.setTimeout = (f, ms, ...a) => real(f, ms === 1800000 ? 2000 : ms, ...a);"
  );
  return { NODE_OPTIONS: `--require ${path.join(at, "short.js")}` };
};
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
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  env = {
    HOME: at,
    TMPDIR: path.join(at, "tmp"),
    // Not node's own folder: a computer may keep its real claude there too.
    PATH: [bin, "/usr/bin", "/bin"].join(":"),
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
afterEach(() => {
  // A stand-in left hanging (its test failed) is stopped before its folder goes.
  const left = `${env.STAND_LOG}.pids`;
  if (fs.existsSync(left)) {
    JSON.parse(fs.readFileSync(left))
      .filter(alive)
      .forEach((pid) => process.kill(pid, "SIGKILL"));
  }
  fs.rmSync(at, { recursive: true, force: true });
});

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
    expect(due()).toContain('DUE area: npm run architecture:loop -- "area"');
  });

  it("is never due while a piece's commit is not written", () => {
    branch("one");
    merge("one");
    modules([{ branch: "one", commit: null }]);
    expect(due()).toContain("not merged into origin/main: one");
  });

  it("is due for a piece fast-forwarded in, its branch since deleted", () => {
    branch("one");
    const done = piece("one");
    git("merge", "-q", "--ff-only", "one");
    git("branch", "-qd", "one");
    publish();
    modules([done]);
    expect(due()).toContain('DUE area: npm run architecture:loop -- "area"');
  });

  it("is not due for a piece whose commit git does not know", () => {
    modules([{ branch: "one", commit: "0".repeat(40) }]);
    expect(due()).toContain("not merged into origin/main: one");
  });

  it.each([
    ["a bare name", "one"],
    ["a short hash", { branch: "one", commit: "abc1234" }]
  ])("refuses a piece listed as %s", (_, listed) => {
    write(
      "skills/architecture-check/modules.json",
      JSON.stringify({ area: { folders: ["area"], pieces: [listed] } })
    );
    expect(due()).toContain('each with a "branch" and a "commit"');
  });

  it("asks for a module's folders only once its pieces are all in", () => {
    branch("one", "new/code.js");
    modules(["one"], ["area", "new"]);
    expect(due()).toContain("not merged into origin/main: one");
    merge("one");
    expect(due()).toContain("DUE area");
  });

  it("fails loudly on a folder origin/main has not", () => {
    branch("one");
    merge("one");
    modules(["one"], ["area", "gone"]);
    const r = loop(["--due"]);
    expect(r.status).toBe(1);
    expect(r.said).toContain("names gone, which origin/main has not");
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

  it("gives the program only reading and its two answer files", () => {
    review([]);
    const args = asked();
    const after = (flag) => {
      const from = args.indexOf(flag) + 1;
      const to = args.findIndex((a, i) => i >= from && a.startsWith("--"));
      return args.slice(from, to < 0 ? undefined : to);
    };
    const out = after("--add-dir")[0];
    expect(out.startsWith(repo)).toBe(false);
    expect(after("--tools")).toEqual(["Read,Glob,Grep,Write,Skill"]);
    expect(after("--allowedTools")).toEqual([
      "Skill",
      "Read(~/.claude/skills/**)",
      `Edit(/${out}/report.html)`,
      `Edit(/${out}/findings.json)`
    ]);
    expect(args.join(" ")).not.toContain("Bash");
    expect(after("--permission-mode")).toEqual(["dontAsk"]);
    expect(after("--permission-prompts")).toEqual(["none"]);
    expect(after("--setting-sources")).toEqual(["user"]);
    expect(args).toContain("--strict-mcp-config");
    expect(args).toContain("--no-chrome");
    expect(args).toContain("--no-session-persistence");
    expect(args.join(" ")).not.toMatch(/dangerously|--mcp-config /);
    expect(args[1]).toMatch(/^\/improve-codebase-architecture area\n/);
    expect(args[1]).toContain("nobody can answer");
  });

  it("hands the run the module's history, which it cannot ask git for", () => {
    review([]);
    const history = fs.readFileSync(`${env.STAND_LOG}.history`, "utf8");
    expect(history).toContain("add area/code.js");
    expect(history).toMatch(/area\/code\.js \|/);
    expect(asked()[1]).toContain("history.txt");
  });

  it("does not pass on that it runs inside a Claude session", () => {
    review([], "", { CLAUDECODE: "1" });
    const given = JSON.parse(fs.readFileSync(`${env.STAND_LOG}.env`, "utf8"));
    expect(given.CLAUDECODE).toBeUndefined();
  });

  it("stops at once when the program lacks a tool it needs", async () => {
    const r = review([], "", { STAND_TOOLS: "Read,Skill,Write" });
    expect(r.status).toBe(1);
    expect(r.said).toContain("wrong tools (no Glob, no Grep)");
    expect(
      await gone(JSON.parse(fs.readFileSync(`${env.STAND_LOG}.pids`)))
    ).toBe(true);
    expect(reviews()).toEqual({});
  });

  it("stops at once when the program has a tool it must not", () => {
    const r = review([], "", {
      STAND_TOOLS: "Bash,Glob,Grep,Read,Skill,Write",
      ...shortLimit()
    });
    expect(r.status).toBe(1);
    expect(r.said).toContain("wrong tools (an extra Bash)");
    expect(reviews()).toEqual({});
  });

  it.each([
    ["nothing", []],
    [
      "only a file elsewhere",
      [["Read", { file_path: "skills/architecture-check/reviews.json" }]]
    ],
    [
      "only a read that failed",
      [["Read", { file_path: "area/code.js" }, true]]
    ],
    ["only a folder searched", [["Grep", { pattern: "o", path: "area" }]]],
    ["only the module's files listed", [["Glob", { pattern: "area/*" }]]]
  ])(
    "fails loudly when the run looked at %s, whatever it says",
    (_, looked) => {
      const r = review('{"finds":[],"read":["area/code.js"]}', "", {
        STAND_LOOKED: JSON.stringify(looked)
      });
      expect(r.status).toBe(1);
      expect(r.said).toContain("read no file in area");
      expect(reviews()).toEqual({});
    }
  );

  it("counts a search of one of the module's files, by its full path", () => {
    const looked = [["Grep", { pattern: "one", path: file("area/code.js") }]];
    const r = review([], "", { STAND_LOOKED: JSON.stringify(looked) });
    expect(r.status).toBe(0);
  });

  it.each([
    [
      "a blank text",
      answer([{ ...find("x"), trouble: "  " }]),
      "",
      "wrong in: trouble"
    ],
    ["a commit made meanwhile", '{"finds":[]}', "commit", "repository changed"],
    ["not JSON", "Here are the finds: none", "", "can't be read"],
    ["no finds list", "{}", "", 'no "finds" list'],
    ["a find missing its proof", answer([{ title: "x" }]), "", "proof"],
    [
      "a strength of its own",
      answer([find("x", "strong")]),
      "",
      "wrong in: strength"
    ],
    ["no findings file", "", "nofile", "can't be read"],
    ["no report", answer([]), "noreport", "no report.html"],
    ["a failed program", answer([]), "exit", "exit 3"],
    ["a changed file", answer([]), "edit", "repository changed"]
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
    const r = review([], "meanwhile", {
      STAND_MEANWHILE: '{"other":{"rounds":[]}}'
    });
    expect(r.status).toBe(0);
    expect(Object.keys(reviews())).toEqual(["other", "area"]);
  });

  it("adds to a round of the same module recorded while it ran", () => {
    const other = { round: 1, commit: "c", finds: [] };
    review([], "meanwhile", {
      STAND_MEANWHILE: JSON.stringify({ area: { rounds: [other] } })
    });
    expect(reviews().area.rounds.map((r) => r.round)).toEqual([1, 2]);
  });

  it("will not run while a listed piece is unmerged", () => {
    branch("one");
    modules(["one"]);
    const r = review([]);
    expect(r.status).toBe(1);
    expect(r.said).toContain("not merged into origin/main: one");
    expect(fs.existsSync(env.STAND_LOG)).toBe(false);
  });

  it("says first, and only, how to sign in", () => {
    branch("one");
    modules(["one"]); // unmerged: still not the first thing to say
    const r = review([], "nologin");
    const program = env.CLAUDE_CODE_EXECPATH;
    expect(r.status).toBe(1);
    expect(r.said).toBe(
      [
        "Claude isn't signed in, so no review ran. To sign in:",
        "1. Open the Terminal app.",
        `2. Paste this and press Return: "${program}" auth login`,
        "3. A web page opens: sign in and approve.",
        `4. Paste this and press Return: cd "${repo}" && CLAUDE_CODE_EXECPATH="${program}" npm run architecture:loop -- "area"`,
        ""
      ].join("\n")
    );
    expect(fs.existsSync(env.STAND_LOG)).toBe(false);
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
      STAND_FINDS: answer([])
    });
    expect(r.status).toBe(0);
  });
});

describe("a run that hangs", () => {
  const pids = () => JSON.parse(fs.readFileSync(`${env.STAND_LOG}.pids`));

  it("is stopped at the time limit, with what it started", async () => {
    const r = loop(["area"], { STAND_MODE: "hang", ...shortLimit() });
    expect(r.status).toBe(1);
    expect(r.said).toContain("ran past 30 minutes");
    expect(await gone(pids())).toBe(true);
  }, 30000);

  it.each([
    ["ended", "SIGTERM"],
    ["interrupted with Ctrl-C", "SIGINT"],
    ["closed with its terminal", "SIGHUP"]
  ])(
    "is stopped when the command is %s",
    async (_, signal) => {
      const child = spawn(process.execPath, [SCRIPT, "area"], {
        cwd: repo,
        env: { ...env, STAND_MODE: "hang" },
        stdio: "ignore"
      });
      const ended = new Promise((done) => child.on("exit", done));
      for (let i = 0; i < 200 && !fs.existsSync(`${env.STAND_LOG}.pids`); i++) {
        await new Promise((done) => setTimeout(done, 50));
      }
      const started = pids();
      child.kill(signal);
      expect(await ended).toBe(130);
      expect(await gone(started)).toBe(true);
    },
    30000
  );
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
    decide({ status: "taken", branch: "fix-x", commit: null });
    branch("fix-x", "area/x.js");
    merge("fix-x");
    expect(review([]).said).toContain("taken finds not merged yet: fix-x");
    const all = reviews();
    all.area.rounds[0].finds[0].commit = piece("fix-x").commit;
    write("skills/architecture-check/reviews.json", JSON.stringify(all));
    git("commit", "-qam", "finished");
    publish();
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

  it("tells the next round everything refused, and matches a repeat by title", () => {
    review([find("x")]);
    decide({ status: "refused", reason: "Greg said no" });
    review([find("w")]);
    decide({ status: "refused", reason: "no" });
    const r = review([
      find("X"),
      find("other trouble", "Strong", ["area/x.js"])
    ]);
    expect(asked()[1]).toContain("x (area/x.js): Greg said no");
    expect(asked()[1]).toContain("w (area/w.js): no");
    expect(r.said).toMatch(/X \(refused before, as \w+-1\.1\)/);
    expect(
      reviews().area.rounds[2].finds.map((f) => [f.title, f.status])
    ).toEqual([
      ["X", "noted"],
      ["other trouble", "open"]
    ]);
  });

  it("is not finished by a Strong find it left out", () => {
    review([find("x")]);
    decide({ status: "refused", reason: "no" });
    const r = review([find("x")]);
    expect(r.said).toContain("Loop not finished");
    expect(reviews().area.rounds[1].finds[0].status).toBe("noted");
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
    branch("on"); // a new branch, though an old one's name begins with it
    modules(["one", "on"]);
    merge("on");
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
  const list = require("../../skills/architecture-check/modules.json");

  it("holds the modules", () => {
    expect(Object.keys(list)).toEqual(
      expect.arrayContaining([
        "screens/week",
        "core/engine",
        "The camp's records online",
        "The app on a camp's own site"
      ])
    );
  });

  it("names folders that are there, once a module's pieces are in", () => {
    for (const { folders, pieces } of Object.values(list)) {
      if (pieces.some((p) => !p.commit)) continue;
      for (const folder of folders) {
        expect(fs.existsSync(path.join(__dirname, "../..", folder))).toBe(true);
      }
    }
  });
});
