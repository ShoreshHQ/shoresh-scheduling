/**
 * The one small client the MCP server and the command line share. Each action is made by the
 * Salesforce command line itself (`sf api request rest`), signed in as the person through its own
 * sign-in store (`sf org login web` once), so it has exactly that person's access (API-1.7). This
 * code never sees, keeps or shows the sign-in (API-1.8).
 */
// spawn too, for runSf alone: execFile can't start sf in its own process group (it drops
// `detached`), which stopping all of sf needs (API-1.168). No shell, as the rules ask.
// eslint-disable-next-line no-restricted-syntax
const { execFile, spawn } = require("child_process");
const path = require("path");
const { byName } = require("./capabilities");
const {
  FAMILIES,
  loadFamily,
  loadViews,
  importModules,
  exportModules
} = require("./families");
const undoHeld = require("./undo");
const { forAi } = require("./screenWords");
const {
  campOf,
  salesforceOf,
  notCampsOwn,
  read,
  send,
  requestFor
} = require("./camp");
const {
  supportSaid,
  scriptError,
  scriptDetail,
  NOTHING_HAPPENED
} = require("./support");

/** The sf command line's words for one request; the body goes in on standard input. */
function sfArgs(request, org) {
  if (org && (!/^[\w.@-]+$/.test(org) || org.startsWith("-"))) {
    throw new Error("That isn't a Salesforce sign-in name.");
  }
  const args = [
    "api",
    "request",
    "rest",
    request.path,
    "--method",
    request.method,
    "--include"
  ];
  if (request.body !== undefined) args.push("--body", "-");
  if (org) args.push("--target-org", org);
  return args;
}

/**
 * Where sf is looked for: the PATH it was given, then the folders the Salesforce installer,
 * Homebrew and npm use, since a desktop app starts the connector with a short PATH. Node's own
 * folder too, for an sf installed with npm. On Windows, the Salesforce installer's folder and
 * npm's.
 */
function sfPath(
  env = process.env,
  node = process.execPath,
  platform = process.platform
) {
  if (platform === "win32") {
    const win = path.win32;
    return [
      env.PATH ?? env.Path,
      win.dirname(node),
      env.ProgramFiles && win.join(env.ProgramFiles, "sf", "bin"),
      env.APPDATA && win.join(env.APPDATA, "npm")
    ]
      .filter(Boolean)
      .join(win.delimiter);
  }
  const home = env.HOME || env.USERPROFILE || "";
  return [
    env.PATH,
    path.dirname(node),
    "/usr/local/bin",
    "/opt/homebrew/bin",
    home && path.posix.join(home, ".npm-global", "bin"),
    "/usr/bin",
    "/bin"
  ]
    .filter(Boolean)
    .join(path.posix.delimiter);
}

/**
 * The program to start for sf, and its words. On Windows sf is a .cmd file, which Node can only
 * start through cmd.exe, where camp data in a request could be read as commands. So the node
 * script that sf.cmd starts (bin\run.js) is started directly instead, with the node it would use,
 * as Salesforce's own sf.cmd picks them: an update `sf update` put in
 * %LOCALAPPDATA%\sf\client\<version>\bin first; then, for the Salesforce installer
 * (bin\sf.cmd), its client\bin\node.exe and run.js, or node.exe and run.js beside sf.cmd; or, for
 * npm (sf.cmd beside node_modules\@salesforce\cli), the node.exe beside it or on the PATH, else
 * this one. Elsewhere, sf itself. Not found: sf, which then isn't there (ENOENT).
 */
function sfCommand(
  args,
  {
    platform = process.platform,
    env = process.env,
    dirs = sfPath(env, process.execPath, platform),
    exists = require("fs").existsSync,
    read = (f) => require("fs").readFileSync(f, "utf8"),
    node = process.execPath
  } = {}
) {
  if (platform !== "win32") return { file: "sf", args };
  const win = path.win32;
  const start = (bin) => {
    const run = win.join(bin, "run.js");
    return exists(run) && exists(win.join(bin, "node.exe"))
      ? {
          file: win.join(bin, "node.exe"),
          args: ["--no-deprecation", run, ...args]
        }
      : null;
  };
  // An update: client\bin\sf.cmd hands over to "%~dp0..\<version>\bin\sf.cmd".
  const client = env.LOCALAPPDATA && win.join(env.LOCALAPPDATA, "sf", "client");
  const updated = client && win.join(client, "bin", "sf.cmd");
  if (updated && exists(updated)) {
    let said = "";
    try {
      said = read(updated);
    } catch {
      // unreadable: the installed copy, as below
    }
    const version = /%~dp0\.\.\\([\w.-]+)\\bin\\sf\.cmd/.exec(said);
    const found = version && start(win.join(client, version[1], "bin"));
    if (found) return found;
  }
  const folders = dirs.split(win.delimiter).filter(Boolean);
  const nodeOnPath =
    folders.map((d) => win.join(d, "node.exe")).find((f) => exists(f)) || node;
  for (const dir of folders) {
    if (!exists(win.join(dir, "sf.cmd"))) continue;
    const installed = start(win.join(dir, "..", "client", "bin")) || start(dir);
    if (installed) return installed;
    const npm = win.join(
      dir,
      "node_modules",
      "@salesforce",
      "cli",
      "bin",
      "run.js"
    );
    if (exists(npm)) {
      const beside = win.join(dir, "node.exe");
      return {
        file: exists(beside) ? beside : nodeOnPath,
        args: ["--no-deprecation", npm, ...args]
      };
    }
  }
  return { file: "sf", args };
}

/** The environment sf runs in: this one, with the PATH it is looked for on (one, on Windows). */
function sfEnv(env = process.env, platform = process.platform) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() !== "PATH") out[k] = v;
  }
  out.PATH = sfPath(env, process.execPath, platform);
  out.SF_DISABLE_AUTOUPDATE = "true";
  return out;
}

/**
 * sf runs in its own process group (runSf), so Ctrl-C, closing the terminal, or the AI app
 * stopping the connector no longer reaches it by itself. While one runs, those are passed on to
 * every sf group running, then the connector ends as it would have: its own handler goes and the
 * same signal is raised again. Not on Windows, where sf isn't started apart.
 */
const PASSED_ON = ["SIGINT", "SIGTERM", "SIGHUP"];
const groupsRunning = new Set();
let holding = 0; // sf runs that have started or are starting: listened for while any
const listen = (on) =>
  PASSED_ON.forEach((sig) =>
    on ? process.on(sig, passOn[sig]) : process.removeListener(sig, passOn[sig])
  );
const passOn = Object.fromEntries(
  PASSED_ON.map((sig) => [
    sig,
    () => {
      for (const pid of groupsRunning) {
        try {
          process.kill(-pid, sig);
          // A group being frozen by stopTree right now must not stay stopped.
          process.kill(-pid, "SIGCONT");
        } catch {
          // already gone
        }
      }
      groupsRunning.clear();
      holding = 0;
      listen(false);
      process.kill(process.pid, sig);
    }
  ])
);
// Listened for before sf starts, so none comes between its start and the listening; one that
// comes while it starts is answered after, when its group is known.
function holdSignals() {
  if (holding++ === 0) listen(true);
}
function letGo(pid) {
  groupsRunning.delete(pid);
  if (holding > 0 && --holding === 0) listen(false);
}

/**
 * Runs sf; answers its standard output, or, when that has no answer in it, what sf said went wrong
 * (so a sign-in that is gone can be told from Salesforce not answering, API-1.126). Past `timeout`
 * (none when 0) sf and everything it started is stopped and the answer is NO_TIME; past
 * `maxBuffer` of output, the same, and the answer is TOO_MUCH (API-1.168). Everything it started
 * goes too (a wrapper script's node, say), none left running (stopTree). Ctrl-C and the like reach
 * it too (above). Stopping it here can't take back a request Salesforce already has.
 */
function runSf(args, stdin, timeout = 0, maxBuffer = 16 * 1024 * 1024) {
  return new Promise((resolve) => {
    const env = sfEnv();
    const sf = sfCommand(args, { dirs: env.PATH });
    let why = null; // "time" or "size": Shoresh stopped it
    let size = 0;
    let timer = null;
    // spawn, not execFile: execFile drops `detached`. Elsewhere than Windows sf leads its own
    // process group, so stopTree can stop all of it. The output limit is kept here, so it stops
    // everything sf started, not sf alone.
    const apart = process.platform !== "win32";
    if (apart) holdSignals();
    let child;
    try {
      child = spawn(sf.file, sf.args, {
        env,
        windowsHide: true,
        detached: apart
      });
    } catch (e) {
      if (apart) letGo();
      throw e;
    }
    if (apart && child.pid) groupsRunning.add(child.pid);
    const out = [];
    const err = [];
    let failed = null;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      // Only once output closes: very rarely, an ended group's number may go to a stranger before.
      if (apart) letGo(child.pid);
      if (why === "time") return resolve(NO_TIME);
      if (why === "size") return resolve(TOO_MUCH);
      const stdout = Buffer.concat(out).toString("utf8");
      const stderr = Buffer.concat(err).toString("utf8");
      // As execFile said it: why it couldn't start, the code it ended with, or what stopped it.
      const said = failed
        ? (failed.code ?? failed.message)
        : child.exitCode ||
          (child.signalCode &&
            `Command failed: ${[sf.file, ...sf.args].join(" ")}\n${stderr}`);
      resolve(
        /^HTTP\//m.test(stdout)
          ? stdout
          : [stdout, stderr, said].filter(Boolean).join("\n")
      );
    };
    child.on("error", (e) => {
      failed = e;
      end();
    });
    child.on("close", end);
    const stop = (reason) => {
      if (why) return;
      why = reason;
      // Already ended: its number may be another program's by now.
      if (child.exitCode !== null || child.signalCode) return;
      stopTree(child.pid);
    };
    const count = (chunk) => {
      size += chunk.length;
      if (size > maxBuffer) stop("size");
    };
    child.stdout?.on("data", (chunk) => {
      out.push(chunk);
      count(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      err.push(chunk);
      count(chunk);
    });
    if (timeout > 0) timer = setTimeout(() => stop("time"), timeout);
    child.stdin.on("error", () => {}); // sf missing: answered by the callback
    child.stdin.end(stdin ?? "");
  });
}

/**
 * Stops a process and every process under it, leaving none running, even one started while it is
 * being stopped or one whose starter has already ended (API-1.168).
 *
 * Elsewhere than Windows sf leads its own process group (runSf starts it so): the whole group is
 * frozen at once, so nothing in it can start anything more; then which processes each started is
 * read (ps), and any found under one of them, in the group or not, is frozen too, again until a
 * reading finds no new one (at most STOP_ROUNDS); then the group and every one found is stopped.
 * If ps can't be read, what is frozen so far is stopped then, never left frozen.
 *
 * On Windows, which can't freeze a process: every process is read first (PowerShell: its number,
 * its starter's, when it was made), while sf still runs, since what it started can't be known once
 * it is stopped; that reading costs a moment before the stop. If it can't be read, or sf isn't in
 * it, sf's tree is stopped with taskkill /T, as before. Otherwise taskkill /T stops sf's tree, and
 * readings after it find any that outlived its starter, one of these, and stop it the same way,
 * until a reading finds none (at most STOP_ROUNDS). Windows reuses numbers, so one is taken only
 * when its starter is one of these, has ended, and was made before it.
 *
 * `sys` stands in for the system in tests: { execFile, kill, exists }.
 */
const STOP_ROUNDS = 10;
function stopTree(pid, platform = process.platform, sys = {}) {
  if (!pid) return;
  const run = sys.execFile || execFile;
  const signal =
    sys.kill ||
    ((p, sig) => {
      try {
        process.kill(p, sig);
      } catch {
        // already gone
      }
    });
  if (platform === "win32") {
    const taskkill = (p, done) =>
      run(
        "taskkill",
        ["/pid", String(p), "/T", "/F"],
        { windowsHide: true },
        () => done && done()
      );
    // Read while sf still runs: what it started can only be known before it is stopped, and when
    // it can't be read (PowerShell blocked, say) sf's tree is stopped as taskkill /T stops it.
    listProcesses(run, (first) => {
      const sf = first.find(({ pid: p }) => p === pid);
      if (!sf) return taskkill(pid);
      // Each one of sf's and when it was made: what it had started, by this reading.
      const made = new Map([[pid, sf.created]]);
      const under = (all) => {
        let grew = true;
        while (grew) {
          grew = false;
          for (const { pid: p, parent, created } of all) {
            if (
              made.has(parent) &&
              !made.has(p) &&
              created >= made.get(parent)
            ) {
              made.set(p, created);
              grew = true;
            }
          }
        }
      };
      under(first);
      let round = 0;
      const next = () =>
        listProcesses(run, (now) => {
          const living = new Set(now.map(({ pid: p }) => p));
          const left = now.filter(
            ({ pid: p, parent, created }) =>
              made.has(parent) &&
              !made.has(p) &&
              !living.has(parent) &&
              created >= made.get(parent)
          );
          if (left.length === 0 || ++round > STOP_ROUNDS) return;
          left.forEach(({ pid: p, created }) => made.set(p, created));
          under(now);
          let waiting = left.length;
          left.forEach(({ pid: p }) =>
            taskkill(p, () => --waiting === 0 && next())
          );
        });
      taskkill(pid, next);
    });
    return;
  }
  const exists = sys.exists || require("fs").existsSync;
  const ps = ["/bin/ps", "/usr/bin/ps"].find((f) => exists(f)) || "/bin/ps";
  const found = new Set([pid]);
  const stopAll = () => {
    signal(-pid, "SIGKILL");
    found.forEach((p) => signal(p, "SIGKILL"));
  };
  // Frozen first, all at once: from here nothing in the group can start anything.
  signal(-pid, "SIGSTOP");
  signal(pid, "SIGSTOP");
  let round = 0;
  const read = () => {
    try {
      run(ps, ["-A", "-o", "pid=,ppid="], (error, stdout) => {
        try {
          if (error) return stopAll();
          let grew = false;
          let more = true;
          const pairs = readPairs(stdout);
          while (more) {
            more = false;
            for (const [p, parent] of pairs) {
              if (found.has(parent) && !found.has(p)) {
                found.add(p);
                signal(p, "SIGSTOP");
                grew = more = true;
              }
            }
          }
          // One frozen after this reading began may have started another first: read again.
          if (grew && ++round < STOP_ROUNDS) return read();
          stopAll();
        } catch {
          stopAll();
        }
      });
    } catch {
      // ps couldn't even start (ENOEXEC, say): never leave the group frozen.
      stopAll();
    }
  };
  read();
}

// "pid ppid" a line, as ps answers it.
function readPairs(stdout) {
  const pairs = [];
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const [p, parent] = line.trim().split(/\s+/).map(Number);
    if (p) pairs.push([p, parent]);
  }
  return pairs;
}

/**
 * Windows: every process, as { pid, parent, created } (created: when it was made, ms since 1970;
 * 0 when Windows doesn't say), read with PowerShell; none when it can't be read.
 */
const WINDOWS_LISTING =
  'Get-CimInstance Win32_Process | ForEach-Object { $c = 0; if ($_.CreationDate) { $c = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; "$($_.ProcessId) $($_.ParentProcessId) $c" }';
function listProcesses(run, then) {
  const answered = (error, stdout) => {
    const all = [];
    for (const line of String(stdout ?? "").split(/\r?\n/)) {
      const [p, parent, created] = line.trim().split(/\s+/).map(Number);
      if (p) all.push({ pid: p, parent, created: created || 0 });
    }
    then(all);
  };
  try {
    run(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_LISTING],
      { windowsHide: true },
      answered
    );
  } catch {
    then([]);
  }
}

/**
 * sf's `--include` output: "HTTP/1.1 <status>", its headers ("name: value", one a line), maybe a
 * blank line, then Shoresh's answer. Only the status and the answer are kept; a line sf prints
 * before the status (a warning) is passed over.
 */
function readResponse(stdout) {
  const at = stdout.search(/^HTTP\/[\d.]+ \d{3}/m);
  if (at < 0) return null;
  const from = stdout.slice(at);
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(from);
  const lines = from.split(/\r?\n/).slice(1);
  let start = 0;
  while (start < lines.length && /^[A-Za-z0-9-]+:( |$)/.test(lines[start]))
    start++;
  if (lines[start] === "") start++;
  return { status: Number(status[1]), body: lines.slice(start).join("\n") };
}

/**
 * Do one action as the person. Answers { ok, status, text }: text is Shoresh's own answer, so a
 * conflict or a refusal reaches the agent as the same plain sentence a person sees (API-1.9).
 * A read's answer also has about (what the answer is and is not, API-1.27), and a schedule
 * read's has weekView: what Shoresh's own view of the week draws (API-1.26), when it could be read,
 * and specialDays: the special days it names over a day (API-1.149), null when it couldn't be read.
 */
async function call(name, input, options = {}) {
  // Which season Shoresh used (API-1.108): the last one any of the call's requests said.
  let season;
  const run = options.run ?? runSf;
  const done = await callOnce(name, input, {
    ...options,
    run: async (...args) => {
      const out = await run(...args);
      const said = seasonIn(readResponse(out)?.body);
      if (said) season = said;
      return out;
    }
  });
  const said = withSeasonNamed(
    season && done && !done.season ? { ...done, season } : done,
    input
  );
  // Shoresh asked first and did nothing yet (API-1.106): never mistaken for done (API-1.115).
  return said?.ok && said.asks ? { ...said, asksFirst: true } : said;
}

/**
 * A season named and found: Shoresh refuses one it doesn't have (API-1.25), so a done answer that
 * doesn't name its season (one the connector made itself: checks, versions, files, CSV) used the
 * one named (API-1.108, API-1.110).
 */
function withSeasonNamed(answer, input) {
  return answer?.ok && !answer.season && typeof input?.season === "string"
    ? { ...answer, season: input.season }
    : answer;
}

/** The season an answer says it used, if it says one. */
function seasonIn(body) {
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.season === "string" ? parsed.season : undefined;
  } catch {
    return undefined;
  }
}

async function callOnce(
  name,
  input,
  {
    org,
    run = runSf,
    camp = campFor,
    folder,
    mayRead,
    namesSalesforce = false,
    ...loaders
  } = {}
) {
  const capability = byName(name);
  if (!capability) throw new Error(`Shoresh has no action called "${name}".`);
  // What a change's answer leaves for its Undo is held here, while the connector runs (undo.js);
  // a hand edit's is held with its runs back by editCells, which knows them.
  // Whether a change Shoresh did in this call answered done (its support code aside), so a script
  // error after it never says nothing happened (API-1.126, API-1.166).
  let changed = false;
  const asked = async (request) => {
    let got;
    try {
      got = await ask(request, org, run);
    } catch (e) {
      // A read before any change was done: nothing was changed, so it says so (API-1.126).
      throw request.method === "GET" && !changed ? asARead(e) : e;
    }
    const { response, undo } = undoHeld.takeUndo(got);
    if (
      request.method !== "GET" &&
      response.status === 200 &&
      !askedIn(response.body) &&
      !/\/v1\/keep_support_code$/.test(request.path)
    ) {
      changed = true;
    }
    if (undo && undo.kind !== "edit" && undo.kind !== "lock") {
      undoHeld.hold(org, undo);
    }
    return undo ? { ...response, undo } : response;
  };
  // Where a support code is kept: through the camp's Shoresh once it is known (API-1.166).
  let keep = (api, body) => keepThrough(org, run, api, body);
  try {
    // The camp read sends nothing: Salesforce not answering it, or answering with a page of its
    // own, is said as nothing changed (API-1.155), not as can't tell.
    const said = await camp(org, async (request) => {
      try {
        return await asked(request);
      } catch (e) {
        if (e.noAnswer) return e.response ?? { status: 0, body: "" };
        throw e;
      }
    });
    // Not read: where Shoresh is (its namespace) isn't known, so nothing is sent (API-1.155).
    if (said.read === false) return campUnread(said.response);
    const old = notCampsOwn(said);
    if (old) return { ok: false, status: 400, text: old };
    const { namespace } = said;
    const at = {
      read: (api, fields) => asked(read(namespace, api, fields)),
      send: (api, body) => asked(send(namespace, api, body)),
      answer
    };
    keep = at.send;
    const done = await actAs(capability, input, {
      at,
      asked,
      namespace,
      org,
      folder,
      mayRead,
      loaders
    });
    // Shoresh asks first, and the person is asked on their screen (namesSalesforce, over MCP):
    // which Salesforce, read fresh each time, so their Yes names the one this sign-in reaches now
    // (API-1.171).
    if (namesSalesforce && done?.ok && done.asks) {
      let where = null;
      try {
        where = await salesforceOf(asked);
      } catch {
        where = null;
      }
      if (where) return { ...done, salesforce: where };
    }
    return done;
  } catch (e) {
    // The connector's own script failing (a bug), which Salesforce never saw: said as the screens
    // say it, with a support code when it could be kept (support.js, CORE-6.15, API-1.166). Only
    // after a change Shoresh answered done can't it tell; before, nothing was changed.
    if (!scriptError(e)) throw e;
    return {
      ok: false,
      status: 500,
      text: await supportSaid(
        changed ? CANT_TELL : NOTHING_HAPPENED,
        scriptDetail(name, e),
        { send: keep }
      )
    };
  }
}

/** A support code kept through the camp's Shoresh, read as campFor reads it (API-1.166). */
async function keepThrough(org, run, api, body) {
  const said = await campFor(org, (request) => ask(request, org, run));
  if (said.read === false) return null;
  return ask(send(said.namespace, api, body), org, run);
}

/** One action done as the person, once where Shoresh is (its namespace) is known. */
async function actAs(
  capability,
  input,
  { at, asked, namespace, org, folder, mayRead, loaders }
) {
  const request = requestFor(capability, input, namespace);
  if (capability.family) {
    // A family's modules, its own unless another is named; a test hands in its own by family.
    const load = (family = capability.family) =>
      loaders[family]
        ? loaders[family](namespace)
        : loadFamily(family, namespace);
    return FAMILIES[capability.family].handle(capability, input, {
      at,
      asked,
      request,
      org,
      folder,
      mayRead,
      load
    });
  }
  const done = answer(await asked(request), capability.noAccess);
  if (!done.ok || !capability.about) return done;
  const named =
    capability.api === "group_schedule" ||
    capability.api === "activity_schedule";
  if (input.as_csv && !named) return done;
  let weekView;
  if (capability.showsWeek) {
    // The view is extra: the read stands without it.
    try {
      const view = await asked(
        requestFor(WEEK_VIEW, { ...input, as_csv: undefined }, namespace)
      );
      if (view.status === 200) weekView = JSON.parse(view.body);
    } catch {
      // no view this time
    }
  }
  if (named) {
    const views = () => (loaders.views ?? loadViews)(namespace);
    const by =
      capability.api === "group_schedule" ? twinsNamed : activityTwinsNamed;
    try {
      done.text = await by(done.text, weekView, input.as_csv, views);
    } catch {
      // Any shape it can't read: the rows as they came (DIV-1.4).
    }
  }
  if (input.as_csv) return done;
  done.about = capability.about;
  if (capability.showsWeek) {
    if (weekView) done.weekView = weekView;
    done.specialDays = specialDaysOf(weekView);
  }
  return done;
}

/**
 * DIV-1.4: a group schedule's rows, JSON or CSV, with two groups of one name each named with its
 * division, "Bunk 4 (Hilltop)", by the screens' own rule (shoreshScheduleViews withDivisionsOf),
 * on the published week's groups by id and their divisions (/v1/week_view, groupDivisions), program
 * by program as the week view counts them. The rows carry no group id, so a row is matched by its name
 * and division: groups the rule names alike share both. One in no division, and every group whose
 * name no other shares, keeps its name. Without the week view, or on any other answer, the rows
 * stay as they came, as they go out to a camp's other systems.
 */
async function twinsNamed(text, weekView, asCsv, loadViews) {
  const shown = await shownWeeks(weekView, loadViews);
  if (!shown) return text;
  const shownAs = new Map();
  for (const week of shown.weeks) {
    for (const day of week.days) {
      for (const grp of day?.groups || []) {
        if (grp.twin)
          shownAs.set(twinKey(grp.twin.name, grp.twin.division), grp.name);
      }
    }
  }
  if (!shownAs.size) return text;
  return asCsv ? csvTwinsNamed(text, shownAs) : jsonTwinsNamed(text, shownAs);
}

/**
 * The published week's programs as the screens show them, program by program as the week view
 * and the screens tell twins apart: each its days with two groups of one name named with their
 * divisions (grp.twin keeps the plain name), and its own days as published (regular), under any
 * special day. Null without the week view or the screens' rule.
 */
async function shownWeeks(weekView, loadViews) {
  if (!weekView || !Array.isArray(weekView.programs)) return null;
  let views;
  try {
    views = await loadViews();
  } catch {
    return null;
  }
  const divisionOf = new Map(Object.entries(weekView.groupDivisions || {}));
  const weeks = weekView.programs.map((program) => {
    const week = { days: views.withSpecials(program?.view || {})?.days || [] };
    return {
      days: views.withDivisionsOf(week, divisionOf).days,
      regular: program?.view?.days || []
    };
  });
  return { views, weeks };
}

/**
 * DIV-1.4: an activity schedule's rows, JSON or CSV, with its groups named as the screens name
 * them, "Cedar (Juniors), Oak". Each row's groups come from the week view, matched as
 * OutgoingActivitySchedule groups them (date, time block, times and activity), in program order
 * then the schedule's: never by splitting the text, as a name can hold a comma. A special day is
 * read as OutgoingSpecialDay sends it: its plan's lines for the program's own groups only, then
 * each of them with no line in it as a row named for the special day, with no times. A row is renamed
 * only when the view's plain names, joined, are its groups exactly; any other row, and every
 * row without the week view, stays as it came, as it goes out to a camp's other systems.
 */
async function activityTwinsNamed(text, weekView, asCsv, loadViews) {
  const shown = await shownWeeks(weekView, loadViews);
  if (!shown) return text;
  const byKey = new Map();
  let twins = false;
  const add = (key, grp) => {
    twins = twins || !!grp.twin;
    const at = byKey.get(key) || { plain: [], shown: [] };
    at.plain.push(grp.twin ? grp.twin.name : grp.name);
    at.shown.push(grp.name);
    byKey.set(key, at);
  };
  for (const week of shown.weeks) {
    // Each group as the screens name it, by id, for one a special day's plan has no line for.
    const named = new Map();
    for (const day of week.days) {
      for (const grp of day?.groups || []) {
        if (!named.has(grp.id)) named.set(grp.id, grp);
      }
    }
    week.days.forEach((day, d) => {
      if (day.problem) return;
      const own = day.special ? week.regular[d].groups : null;
      const ownIds = own && new Set(own.map((grp) => grp.id));
      const inPlan = new Set();
      day.groups.forEach((grp, g) => {
        if (ownIds && !ownIds.has(grp.id)) return;
        inPlan.add(grp.id);
        for (const c of shown.views.groupCells(day, g)) {
          const first = day.blocks[c.blockIndex];
          const last = day.blocks[c.blockIndex + c.length - 1];
          if (!c.item || !first || !last) continue;
          add(
            activityKey(
              day.dateValue,
              c.item.name,
              first.name,
              first.startTime,
              last.endTime
            ),
            grp
          );
        }
      });
      for (const grp of own || []) {
        if (inPlan.has(grp.id)) continue;
        const { name } = day.special;
        add(
          activityKey(day.dateValue, name, name, "", ""),
          named.get(grp.id) || grp
        );
      }
    });
  }
  if (!twins) return text;
  const shownOf = (row) => {
    const at = byKey.get(
      activityKey(
        row.date,
        row.activity,
        row.time_block,
        row.start_time,
        row.end_time
      )
    );
    return at && at.plain.join(", ") === row.groups
      ? at.shown.join(", ")
      : null;
  };
  return asCsv ? csvGroupsNamed(text, shownOf) : jsonGroupsNamed(text, shownOf);
}

/** One activity at one time, as OutgoingActivitySchedule groups its rows. */
const activityKey = (date, activity, block, start, end) =>
  [date, String(activity ?? "").toLowerCase(), block, start, end].join(
    "\u0000"
  );

function jsonGroupsNamed(text, shownOf) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(parsed?.records)) return text;
  return JSON.stringify({
    ...parsed,
    records: parsed.records.map((row) => {
      const shown = shownOf(row);
      return shown ? { ...row, groups: shown } : row;
    })
  });
}

/** The activity schedule's CSV file with its groups cells renamed; every other cell as it came. */
function csvGroupsNamed(text, shownOf) {
  const lines = csvLines(text);
  const header = (lines[0] || []).map(csvValue);
  const at = (f) => header.indexOf(f);
  const fields = [
    "date",
    "activity",
    "time_block",
    "start_time",
    "end_time",
    "groups"
  ];
  if (fields.some((f) => at(f) < 0)) return text;
  return lines
    .map((cells, i) => {
      if (i === 0 || cells.length < header.length) return cells.join(",");
      // A cell kept as text with a leading ' (one a spreadsheet would run) is read without it.
      const plain = (f) => {
        const v = csvValue(cells[at(f)]);
        return /^'[=+\-@\t\r\n]/.test(v) ? v.slice(1) : v;
      };
      const row = Object.fromEntries(fields.map((f) => [f, plain(f)]));
      const shown = shownOf(row);
      if (!shown) return cells.join(",");
      const kept = csvValue(cells[at("groups")]) === row.groups ? "" : "'";
      const out = [...cells];
      out[at("groups")] = csvCell(kept + shown);
      return out.join(",");
    })
    .join("\n");
}

/** One group as its name and division. */
const twinKey = (name, division) => `${name}\u0000${division ?? ""}`;

function jsonTwinsNamed(text, shownAs) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(parsed?.records)) return text;
  return JSON.stringify({
    ...parsed,
    records: parsed.records.map((row) => {
      const shown =
        row.division && shownAs.get(twinKey(row.group, row.division));
      return shown ? { ...row, group: shown } : row;
    })
  });
}

/**
 * The CSV file Shoresh sends (OutgoingRows.csvOf) with its group cells renamed; every other cell
 * as it came. A cell kept as text with a leading ' (one a spreadsheet would run) keeps it.
 */
function csvTwinsNamed(text, shownAs) {
  const lines = csvLines(text);
  const header = (lines[0] || []).map(csvValue);
  const g = header.indexOf("group");
  const d = header.indexOf("division");
  if (g < 0 || d < 0) return text;
  return lines
    .map((cells, i) => {
      if (i === 0 || cells.length <= Math.max(g, d)) return cells.join(",");
      let name = csvValue(cells[g]);
      const kept = /^'[=+\-@\t\r\n]/.test(name) ? "'" : "";
      if (kept) name = name.slice(1);
      const shown = shownAs.get(twinKey(name, csvValue(cells[d]) || null));
      if (!shown || !csvValue(cells[d])) return cells.join(",");
      const out = [...cells];
      out[g] = csvCell(kept + shown);
      return out.join(",");
    })
    .join("\n");
}

/** A CSV file's lines, each its cells as written (quotes kept), quoted line breaks inside. */
function csvLines(text) {
  const lines = [];
  let cells = [];
  let cell = "";
  let quoted = false;
  for (const ch of text) {
    if (quoted) {
      cell += ch;
      if (ch === '"') quoted = false;
    } else if (ch === '"') {
      cell += ch;
      quoted = true;
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n") {
      cells.push(cell);
      lines.push(cells);
      cells = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  lines.push(cells);
  return lines;
}

/** A cell as written, read as its text. */
function csvValue(cell) {
  return cell.startsWith('"') ? cell.slice(1, -1).replace(/""/g, '"') : cell;
}

/** A text written as a cell, as OutgoingRows.csvOf writes it. */
function csvCell(text) {
  return /[,"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The days a special day replaced in the published week, as the Schedules screen names them over
 * the day (API-1.149): {date, day, special_day} by date, or null when the view couldn't be read.
 * Each program publishes on its own and carries the special days it had then, so with several
 * programs each day also names its program.
 */
function specialDaysOf(view) {
  if (!view || !Array.isArray(view.programs)) return null;
  const several = view.programs.length > 1;
  const days = new Map();
  for (const program of view.programs) {
    const replaced = program?.view?.specials?.days;
    for (const d of Array.isArray(replaced) ? replaced : []) {
      const key = `${d.dateValue}|${d.name}|${several ? program.program : ""}`;
      if (!days.has(key)) {
        days.set(key, {
          date: d.dateValue,
          day: d.day,
          special_day: d.name,
          ...(several ? { program: program.program } : {})
        });
      }
    }
  }
  return [...days.values()].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );
}

/** What Shoresh's own view of a week draws: the Schedules screen's published week (API-1.26). */
const WEEK_VIEW = { api: "week_view", method: "GET" };

/**
 * What Salesforce says of the camp's Shoresh (camp.js), kept once read for each sign-in while the
 * connector runs: its namespace doesn't change under a running connector.
 */
const camps = new Map();
async function campFor(org, asked) {
  if (!camps.has(org)) {
    const camp = await campOf(asked);
    if (camp.read === false) return camp;
    camps.set(org, camp);
  }
  return camps.get(org);
}

/**
 * An error a tool call met outside its own work (a bug, or the computer refusing something), not
 * one of Shoresh's sentences (API-1.166): said as the screens say it, with a support code only
 * when the camp's org kept it, its detail in the connector's log. Only after a change Shoresh
 * answered done (`changed`) can't it tell whether it was done (API-1.126); otherwise it didn't
 * work, and nothing was changed.
 */
async function supportFor(name, e, { org, run = runSf, changed = false } = {}) {
  return supportSaid(
    changed ? CANT_TELL : NOTHING_HAPPENED,
    scriptDetail(String(name), e),
    { send: (api, body) => keepThrough(org, run, api, body) }
  );
}

/**
 * Why nothing was sent when the camp couldn't be read (API-1.155): Salesforce's own refusal (a
 * sign-in or access it refused) as any answer says it; otherwise it didn't answer.
 */
function campUnread(response) {
  const status = response ? response.status : 0;
  if (status === 401 || status === 403) return answer(response);
  return { ok: false, status: 503, text: CAMP_UNREAD };
}

/**
 * One request as the person; Salesforce's status and Shoresh's answer. Each has REQUEST_TIME to be
 * answered (API-1.168). Salesforce answering for itself with a 5xx (a 502, 503 or 504, its own
 * SERVER_UNAVAILABLE, or a page that isn't Shoresh's) is Salesforce not answering: whether a
 * change was done can't be told (API-1.126). Thrown with that response, so the camp read, which
 * sends nothing, can say nothing was changed (API-1.155).
 */
async function ask(request, org, run) {
  const out = await run(sfArgs(request, org), request.body, REQUEST_TIME);
  const response = readResponse(out);
  if (!response) {
    // The camp's Salesforce lets only admins sign in with the command line until it is installed.
    if (APP_NOT_INSTALLED_SAID.test(out)) throw new Error(APP_NOT_INSTALLED);
    // Told to sign in only when sf says the sign-in isn't there (or sf itself isn't, ENOENT).
    if (SIGNED_OUT.test(out)) {
      throw new Error(
        `Couldn't reach Salesforce${org ? ` as "${org}"` : ""}. Sign in once with: sf org login web${org ? ` --alias ${org}` : ""}`
      );
    }
    // The answer came but was too big to read: said as it is, never as no answer.
    if (out === TOO_MUCH) {
      const e = new Error(ANSWER_TOO_BIG);
      e.tooBig = true;
      throw e;
    }
    throw noAnswer();
  }
  if (stoppedByLimit(response)) {
    return {
      status: response.status,
      body: JSON.stringify({ message: TOO_BIG })
    };
  }
  if (notShoreshsAnswer(response)) throw noAnswer(response);
  return response;
}

/**
 * A read's own words for Salesforce not answering it, or answering too much (API-1.126,
 * API-1.168): nothing was changed, so it never says it can't tell. Other errors as they are.
 */
function asARead(e) {
  if (!e?.noAnswer && !e?.tooBig) return e;
  const read = new Error(e.tooBig ? READ_TOO_BIG : READ_NO_ANSWER);
  Object.assign(read, { noAnswer: e.noAnswer, tooBig: e.tooBig });
  if (e.response) read.response = e.response;
  return read;
}

/**
 * Salesforce didn't answer (API-1.126), marked so a request that sent nothing (the camp read) can
 * say nothing was changed (API-1.155); with Salesforce's own response when it gave one.
 */
function noAnswer(response) {
  const e = new Error(NO_ANSWER);
  e.noAnswer = true;
  if (response) e.response = response;
  return e;
}

/**
 * A 5xx Shoresh didn't answer itself (API-1.126): any 502, 503 or 504 (a gateway or Salesforce
 * down), and any other 5xx whose body isn't Shoresh's own { message } (AgentRequest's 500 is).
 */
function notShoreshsAnswer(response) {
  if (response.status < 500) return false;
  if ([502, 503, 504].includes(response.status)) return true;
  try {
    const parsed = JSON.parse(response.body);
    return !(
      parsed &&
      !Array.isArray(parsed) &&
      typeof parsed.message === "string" &&
      Object.keys(parsed)
        .filter((key) => key !== "season")
        .join() === "message"
    );
  } catch {
    return true;
  }
}

// How long one request may take before sf is stopped and the person is told Salesforce didn't
// answer (API-1.168): generous, so a big import's save still fits.
const REQUEST_TIME = 3 * 60 * 1000;
// What runSf answers when sf was stopped for taking too long: no status line, and not a sign-in.
const NO_TIME = "Shoresh stopped waiting for Salesforce.";
// A read Salesforce didn't answer, or answered with more than Shoresh reads: nothing was changed.
const READ_NO_ANSWER =
  "Salesforce didn't answer just now. Nothing was changed. Try again in a moment.";
const READ_TOO_BIG =
  "Salesforce's answer was too big for Shoresh to read at once, so trying again won't help. Nothing was changed. Open Help in Settings, or write to imshoresh@gmail.com.";
// What runSf answers when sf's output passed what Shoresh reads.
const TOO_MUCH = "Salesforce's answer was more than Shoresh reads.";
// Said for it (API-1.168): the answer came, so a change may have been done; it would be as big again.
const ANSWER_TOO_BIG =
  "Salesforce's answer was too big for Shoresh to read, so trying again won't help, and Shoresh can't tell whether this was done. If it was a change, read first to see whether it went through. Open Help in Settings, or write to imshoresh@gmail.com.";

// Salesforce refusing a person who isn't an admin until the camp installs the command line's own
// app (Salesforce Help 005132365): "OAUTH_APPROVAL_ERROR_GENERIC", "app must be installed into org".
const APP_NOT_INSTALLED_SAID =
  /OAUTH_APPROVAL_ERROR_GENERIC|app must be installed into org/i;
// Said in the camp's words, with the admin's clicks (API-1.169, API-1.162).
const APP_NOT_INSTALLED =
  "Your Salesforce lets only its admins connect an AI until an admin allows it. Ask your Salesforce admin to connect their own AI to Shoresh once, then click Setup, Connected Apps OAuth Usage, Salesforce CLI, Install, Install. Then ask again.";

// What sf says when its sign-in is missing, expired or refused (API-1.126): a refresh that failed
// for the network ("due to: connect ETIMEDOUT") is not one. A sign-in whose org is gone is one:
// Salesforce answers that org's address with a web page and status 420 (sf says it either way,
// as html content or as ERROR_HTTP_420); any other page (a 503 while Salesforce is down) is
// Salesforce not answering.
const SIGNED_OUT =
  /ENOENT|NamedOrgNotFound|NoOrgFound|NoDefaultEnv|No authorization information|No default (target|environment)|expired access\/refresh token|invalid_grant|inactive user|authentication failure|INVALID_SESSION_ID|Session expired|HTTP status code: 420\b|ERROR_HTTP_420\b/i;

// Signed in, but Salesforce didn't answer (API-1.126): never a sign-in, and never "nothing changed".
const NO_ANSWER =
  "Salesforce didn't answer just now, so Shoresh can't tell whether this was done. Try again in a moment; if it was a change, read first to see whether it went through.";

// A change was done in this call, then the connector's own script failed: whether all of it was
// done can't be told (API-1.126, API-1.166).
const CANT_TELL =
  "Shoresh can't tell whether this was done. Read first to see whether it went through before trying again.";

// Salesforce didn't say where Shoresh is, so the action was never sent (API-1.155).
const CAMP_UNREAD =
  "Salesforce didn't answer just now. Try again in a moment; nothing was changed.";

// The screens' own sentence for it (shoreshErrors TOO_BIG; connect.test.js keeps the two the same).
const TOO_BIG =
  "This camp is bigger than Salesforce lets Shoresh handle in one go, so trying again won't help. Open Help in Settings, or write to imshoresh@gmail.com.";

/**
 * A Salesforce limit stopped the request (a big import, undo or copy): Apex can't catch that, so
 * Salesforce answers it itself. Said as the screens say it (shoreshErrors).
 */
function stoppedByLimit(response) {
  return (
    response.status === 500 &&
    /^System\.LimitException:/.test(answerText(response.body))
  );
}

/**
 * Shoresh's answer as { ok, status, text }; noAccess: the tool's own words for Salesforce refusing
 * its class (a tool only Shoresh Scheduler opens, API-1.167), instead of NO_PERMISSION_SET.
 */
function answer(response, noAccess) {
  const ok = response.status >= 200 && response.status < 300;
  const asks = askedIn(response.body);
  return asks
    ? { ok, status: response.status, text: withConfirm(asks, ok), asks }
    : {
        ok,
        status: response.status,
        text: answerText(response.body, noAccess)
      };
}

/**
 * Shoresh asking first (API-1.106), from the parts of its answer: what it said (that nothing was
 * done), its preview and its confirm; null when it didn't ask.
 */
function askedIn(body) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const { message, preview, confirm } = parsed ?? {};
  return typeof preview === "string" && typeof confirm === "string"
    ? { said: String(message ?? ""), preview, confirm }
    : null;
}

/**
 * What the command line and code mode answer when Shoresh asks first: its words and the confirm
 * to send after the person's yes (API-1.112). Over MCP the confirm never reaches the AI (yes.js).
 * first: Shoresh asked; otherwise an old confirm was refused, so the person is asked again.
 */
function withConfirm({ said, confirm }, first) {
  return first
    ? `${said} Show the person exactly this and ask. Only if they say yes, send the same request again with confirm: "${confirm}".`
    : `${said} Show the person this and ask again; only if they say yes, send it with confirm: "${confirm}".`;
}

/**
 * Said to an AI after every refusal and conflict (API-1.105): what is wrong is the person's to
 * decide, so the AI tells them instead of changing something else to get around it.
 */
const PERSON_DECIDES =
  "Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it.";
// After a refusal that already says nothing was changed, "Nothing else" would say it twice.
const PERSON_DECIDES_ONLY = PERSON_DECIDES.replace(
  /^Nothing else was changed\. /,
  ""
);

/**
 * An answer as an AI hears it, in the screens' words (screenWords.js); a refusal or conflict
 * ends with PERSON_DECIDES.
 */
function toAgent(answer) {
  const text = forAi(answer.text);
  return answer.ok
    ? { ...answer, text }
    : {
        ...answer,
        text: `${text} ${/nothing was changed\.\s*$|can't tell whether this was done/i.test(text) ? PERSON_DECIDES_ONLY : PERSON_DECIDES}`
      };
}

const NO_PERMISSION_SET =
  "Your Salesforce account doesn't have the Shoresh permission set for this, so nothing was done. A Salesforce admin can give it to you: Shoresh Scheduler for a person, or the one Send or Read permission set for a connection.";

/** Shoresh's answer as text; a refusal's sentence on its own. */
function answerText(text, noAccess = NO_PERMISSION_SET) {
  try {
    const parsed = JSON.parse(text);
    // Salesforce's own refusal names Shoresh's insides: said in words a person can act on (API-1.105).
    if (
      Array.isArray(parsed) &&
      /access to the Apex class/.test(String(parsed[0]?.message))
    ) {
      return noAccess;
    }
    if (
      parsed &&
      !Array.isArray(parsed) &&
      Object.keys(parsed)
        .filter((key) => key !== "season")
        .join() === "message"
    ) {
      return parsed.message;
    }
    if (Array.isArray(parsed) && parsed[0] && parsed[0].errorCode) {
      return parsed.map((p) => p.message).join("\n");
    }
  } catch {
    // not JSON (a CSV file): as it came
  }
  return text.trim();
}

/** Whether sf answers at all (installed and found). */
async function sfInstalled(run = runSf) {
  return /@salesforce\/cli/.test(await run(["--version"]));
}

/**
 * Opens the person's browser at Salesforce's own sign-in page and waits (up to five minutes)
 * while they sign in; sf keeps the sign-in under `org`. Nothing it prints is kept (API-1.8): it is
 * only looked at for whether the sign-in was made (sf says "Successfully authorized"), and if not,
 * why, which rejects with that sentence (API-1.17): Salesforce refusing a person until the camp
 * installs the command line's app (API-1.169), sign-in's own port in use, five minutes gone, or
 * anything else. An address that isn't Salesforce's rejects before the browser opens.
 * host: the camp's My Domain host; without one, Salesforce's usual sign-in page.
 */
async function signIn(org, host, run = runSf) {
  const args = ["org", "login", "web", "--alias", org];
  if (host) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.salesforce\.com$/i.test(host)) {
      throw new Error(
        "That isn't a Salesforce address, like camp.my.salesforce.com."
      );
    }
    args.push("--instance-url", `https://${host}`);
  }
  const out = String((await run(args, "", SIGN_IN_TIME)) ?? "");
  if (/Successfully authorized/i.test(out)) return;
  if (APP_NOT_INSTALLED_SAID.test(out)) throw new Error(APP_NOT_INSTALLED);
  if (/EADDRINUSE|Cannot start the OAuth redirect server on port/i.test(out)) {
    throw new Error(SIGN_IN_PORT);
  }
  if (out === NO_TIME) throw new Error(SIGN_IN_SLOW);
  throw new Error(SIGN_IN_FAILED);
}

// How long a browser sign-in may take (API-1.17).
const SIGN_IN_TIME = 5 * 60 * 1000;
// Why a browser sign-in didn't finish, as the person hears it on the next call (API-1.17).
const SIGN_IN_FAILED =
  "Salesforce's sign-in didn't finish, so Shoresh isn't connected yet. Check that the Salesforce address in Shoresh's settings in Claude is your camp's (or leave it empty), then ask me again.";
const SIGN_IN_SLOW =
  "Salesforce's sign-in page waited five minutes without a sign-in, so Shoresh isn't connected yet. Ask me again to open it once more.";
const SIGN_IN_PORT =
  "Salesforce's sign-in couldn't start, because another sign-in to Salesforce is already open on this computer. Finish or close it (or the program using it), then ask me again.";

/**
 * The test read the setup ends with (API-1.15): one read as the person, answered as one plain
 * sentence. Reading with no season reaches Shoresh's own checks (signed in, Shoresh there, the
 * person's permission) without needing a season's name.
 */
async function check({ org, run = runSf } = {}) {
  const asked = async (request) =>
    readResponse(
      await run(sfArgs(request, org), request.body, REQUEST_TIME)
    ) ?? {
      status: 0,
      body: ""
    };
  const said = await campOf(asked);
  // Salesforce answered, but not with where Shoresh is: the test can't say Shoresh isn't there.
  if (said.read === false && said.response && said.response.status >= 500) {
    return {
      ok: false,
      text: "Salesforce didn't answer just now. Try the test again in a moment."
    };
  }
  const old = notCampsOwn(said);
  if (old) return { ok: false, text: old };
  const request = requestFor(byName("read_group_schedule"), {}, said.namespace);
  const out = await run(sfArgs(request, org), undefined, REQUEST_TIME);
  const response = readResponse(out);
  if (!response) {
    if (APP_NOT_INSTALLED_SAID.test(out)) {
      return { ok: false, text: APP_NOT_INSTALLED };
    }
    return {
      ok: false,
      text: SIGNED_OUT.test(out)
        ? "Not signed in to Salesforce yet, or the Salesforce command line isn't installed."
        : "Salesforce didn't answer just now. Try the test again in a moment."
    };
  }
  if (response.status === 403) {
    return { ok: false, text: `Not ready yet: ${answerText(response.body)}` };
  }
  if (response.status === 404) {
    return {
      ok: false,
      text: "Shoresh isn't in this Salesforce, or your account can't see it. Ask your Salesforce admin."
    };
  }
  if (response.status === 400 || response.status === 200) {
    return {
      ok: true,
      text: "Connected: your AI can now see and change your camp's schedules, with the same access you have in Salesforce."
    };
  }
  return { ok: false, text: answerText(response.body) };
}

module.exports = {
  TOO_BIG,
  NO_ANSWER,
  APP_NOT_INSTALLED,
  REQUEST_TIME,
  SIGN_IN_FAILED,
  SIGN_IN_SLOW,
  SIGN_IN_PORT,
  ANSWER_TOO_BIG,
  READ_NO_ANSWER,
  READ_TOO_BIG,
  runSf,
  supportFor,
  PERSON_DECIDES,
  toAgent,
  answer,
  importModules,
  exportModules,
  requestFor,
  sfArgs,
  readResponse,
  call,
  check,
  sfPath,
  sfCommand,
  sfEnv,
  sfInstalled,
  signIn,
  stopTree,
  listProcesses
};
