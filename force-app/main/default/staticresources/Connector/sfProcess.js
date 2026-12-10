/**
 * The Salesforce command line (sf) as a process: found and started apart, stopped with everything
 * it started when it takes too long or says too much, and Ctrl-C passed on to it (API-1.168). The
 * client (client.js) asks Salesforce through it; what a request says and what its answer means
 * are the client's.
 */
// spawn too, for runSf alone: execFile can't start sf in its own process group (it drops
// `detached`), which stopping all of sf needs (API-1.168). No shell, as the rules ask.
// eslint-disable-next-line no-restricted-syntax
const { execFile, spawn } = require("child_process");
const path = require("path");

// What runSf answers when sf was stopped for taking too long: no status line, and not a sign-in.
const NO_TIME = "Shoresh stopped waiting for Salesforce.";
// What runSf answers when sf's output passed what Shoresh reads.
const TOO_MUCH = "Salesforce's answer was more than Shoresh reads.";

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

module.exports = {
  NO_TIME,
  TOO_MUCH,
  runSf,
  sfPath,
  sfCommand,
  sfEnv,
  stopTree,
  listProcesses
};
