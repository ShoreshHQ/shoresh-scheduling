/**
 * The packaged connector installs and starts from nothing (API-1.15, API-1.17): the package as
 * scripts/build-connect.js ships it, copied alone into an empty folder outside the repository and
 * started as the manifest tells an AI app to, with an empty home, a PATH holding only node and
 * stand-ins, and no other environment. The camp is made up and the Salesforce command line is a
 * stand-in, as is the person's dialog.
 *
 * Nothing real can be reached: every start loads FENCE first, which lets the connector run only
 * programs in the test's own folder. It is needed because the connector also looks for sf where
 * installers put it (API-1.168), outside any PATH it is given.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { TO } = require("../../scripts/build-connect");
const { CAPABILITIES } = require("../capabilities");
const script = require("../script");

const WINDOWS = process.platform === "win32";
// Starting Node and loading the package takes seconds on a shared Windows runner.
const LIMIT = 90000;
const ANSWERED_WITHIN = 30000;

// Loaded with node's -r. A program outside the test's folder is "not installed" (the real error,
// from a name that isn't there), and noted. The connector starts programs only with spawn and
// execFile, so every other way to start one is refused outright. Windows's dialog is the one
// program the connector starts by a full path, so its stand-in takes its place here.
const FENCE = `
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const bin = path.join(__dirname, "bin");
const inside = (f) => path.resolve(f).startsWith(bin + path.sep);
function onPath(file, env) {
  if (path.isAbsolute(file)) return file;
  for (const dir of String(env.PATH ?? env.Path ?? "").split(path.delimiter)) {
    for (const name of process.platform === "win32" ? [file, file + ".exe"] : [file]) {
      const full = path.join(dir, name);
      if (dir && fs.existsSync(full)) return full;
    }
  }
  return null;
}
function fenced(file, args, options) {
  if (/powershell\\.exe$/i.test(file) && args.join(" ").includes(".Popup(")) {
    return [process.execPath, [path.join(bin, "dialog.js"), "powershell", ...args]];
  }
  const found = onPath(file, (options && options.env) || process.env);
  const script = args.find((a) => !String(a).startsWith("-"));
  if (found && (inside(found) || (found === process.execPath && script && inside(script)))) {
    return [found, args];
  }
  fs.appendFileSync(path.join(__dirname, "refused.log"), path.basename(file) + "\\n");
  return [path.join(bin, "not-installed"), args];
}
for (const name of ["spawn", "execFile"]) {
  const real = cp[name];
  cp[name] = (file, args, options, ...rest) => {
    const [f, a] = fenced(file, args, options);
    return real(f, a, options, ...rest);
  };
}
for (const name of ["exec", "execSync", "execFileSync", "spawnSync", "fork"]) {
  cp[name] = () => {
    fs.appendFileSync(path.join(__dirname, "refused.log"), name + "\\n");
    throw new Error(name + " is refused by the test's guard");
  };
}
`;

// The person, answering each question with what the file "answer" says, as each system's own
// dialog program reports a click.
const DIALOG = `
const fs = require("fs");
const path = require("path");
const [program, ...args] = process.argv.slice(2);
const words = program === "powershell" ? process.env.CONNECTOR_QUESTION
  : program === "zenity" ? args.find((a) => a.startsWith("--text=")).slice(7)
  : args[args.length - 1];
fs.appendFileSync(path.join(__dirname, "..", "asked.log"), JSON.stringify(words) + "\\n");
const yes = fs.readFileSync(path.join(__dirname, "..", "answer"), "utf8") === "yes";
if (program === "powershell") process.stdout.write(yes ? "6" : "7");
else if (program === "zenity") process.exitCode = yes ? 0 : 1;
else if (yes) process.stdout.write("button returned:Yes, gave up:false\\n");
else {
  process.stderr.write("execution error: User canceled. (-128)\\n");
  process.exitCode = 1;
}
`;

// Salesforce's command line, over a made-up camp with one saved version of Week 1.
const SF = `
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, ...ROOT);
const args = process.argv.slice(2);
let body = "";
process.stdin.on("data", (chunk) => (body += chunk));
const say = (answer) =>
  process.stdout.write("HTTP/1.1 200\\ncontent-type: application/json\\n\\n" + JSON.stringify(answer));
process.stdin.on("end", () => {
  fs.appendFileSync(path.join(root, "sf.log"), JSON.stringify({ args, body }) + "\\n");
  if (args[0] === "--version") return process.stdout.write("@salesforce/cli/2.0.0\\n");
  if (fs.existsSync(path.join(root, "signed-out"))) {
    if (args[2] === "web") return process.stdout.write("Successfully authorized\\n");
    return process.stdout.write("Error (NoDefaultEnv): No default environment found.\\n");
  }
  const at = args[3];
  const camp = path.join(root, "versions.json");
  const versions = JSON.parse(fs.readFileSync(camp, "utf8"));
  if (/StaticResource/.test(at)) {
    const manifest = fs.readFileSync(path.join(root, "package", "manifest.json"), "utf8");
    return say({ records: [{ NamespacePrefix: "HereComesThe", Description: "Version " + JSON.parse(manifest).version + "." }] });
  }
  if (/Organization/.test(at)) {
    return say({ records: [{ Name: "Pine Hollow (made up)", IsSandbox: false }] });
  }
  if (/\\/HereComesThe\\/v1\\/versions\\?/.test(at)) {
    return say({ week: "Week 1", built: true, time_zone: "America/New_York", versions });
  }
  if (/\\/HereComesThe\\/v1\\/delete_version$/.test(at)) {
    const asked = JSON.parse(body);
    const words = 'Delete "' + asked.version + '" from Week 1?';
    if (asked.confirm !== "a1b2c3") {
      return say({ message: "Nothing has been done yet. " + words, preview: words, confirm: "a1b2c3" });
    }
    fs.writeFileSync(camp, JSON.stringify(versions.filter((v) => v.name !== asked.version)));
    return say({ message: 'Deleted "' + asked.version + '".' });
  }
  process.stdout.write("HTTP/1.1 404\\n\\n");
});
`;

/** The package alone in a new folder outside the repository, with its stand-ins beside it. */
function install({ sf = true } = {}) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "packaged-"))
  );
  const bin = path.join(root, "bin");
  const pack = path.join(root, "package");
  fs.cpSync(TO, pack, { recursive: true });
  fs.mkdirSync(path.join(root, "home"));
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(root, "fence.js"), FENCE);
  fs.writeFileSync(path.join(bin, "dialog.js"), DIALOG);
  fs.writeFileSync(
    path.join(root, "versions.json"),
    JSON.stringify([
      {
        name: "Option 2",
        origin: "Generated",
        savedAt: "2031-07-01T15:00:00Z"
      }
    ])
  );
  const program = (file, text) =>
    fs.writeFileSync(file, `#!/usr/bin/env node\n${text}`, { mode: 0o755 });
  if (WINDOWS) {
    fs.copyFileSync(process.execPath, path.join(bin, "node.exe"));
  } else {
    fs.symlinkSync(process.execPath, path.join(bin, "node"));
    for (const name of ["osascript", "zenity"]) {
      program(
        path.join(bin, name),
        `process.argv.splice(2, 0, "${name}");\nrequire(__dirname + "/dialog.js");\n`
      );
    }
  }
  if (sf && WINDOWS) {
    // As npm installs it, which the connector starts with node (sfProcess.js sfCommand).
    const run = path.join(bin, "node_modules", "@salesforce", "cli", "bin");
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(path.join(bin, "sf.cmd"), "");
    fs.writeFileSync(
      path.join(run, "run.js"),
      SF.replace("...ROOT", '"..", "..", "..", "..", ".."')
    );
  } else if (sf) {
    program(path.join(bin, "sf"), SF.replace("...ROOT", '".."'));
  }
  const lines = (name) => {
    const file = path.join(root, name);
    return fs.existsSync(file)
      ? fs.readFileSync(file, "utf8").trim().split("\n")
      : [];
  };
  return {
    root,
    pack,
    answers: (yes) => fs.writeFileSync(path.join(root, "answer"), yes),
    asked: () => lines("asked.log").map((l) => JSON.parse(l)),
    refused: () => lines("refused.log"),
    sfCalls: () => lines("sf.log").map((l) => JSON.parse(l)),
    versions: () =>
      JSON.parse(fs.readFileSync(path.join(root, "versions.json"), "utf8")).map(
        (v) => v.name
      )
  };
}

/** The only environment the connector gets, beside what its manifest sets. */
function bareEnv(root) {
  const home = path.join(root, "home");
  return {
    PATH: path.join(root, "bin"),
    HOME: home,
    USERPROFILE: home,
    // A Linux desktop's screen, which its AI apps are started with; zenity is the stand-in.
    ...(process.platform === "linux" ? { DISPLAY: ":99" } : {})
  };
}

/** The connector started as the Claude desktop extension's manifest says, and talked to. */
function start(installed) {
  const { root, pack } = installed;
  const { server } = JSON.parse(
    fs.readFileSync(path.join(pack, "manifest.json"), "utf8")
  );
  const filled = (text) =>
    text
      .replace("${__dirname}", pack)
      .replace("${user_config.salesforce_address}", installed.address ?? "");
  const child = spawn(
    server.mcp_config.command,
    ["-r", path.join(root, "fence.js"), ...server.mcp_config.args.map(filled)],
    {
      cwd: path.join(root, "home"),
      env: {
        ...bareEnv(root),
        ...Object.fromEntries(
          Object.entries(server.mcp_config.env).map(([k, v]) => [k, filled(v)])
        )
      }
    }
  );
  const waiting = new Map();
  let out = "";
  let err = "";
  let failed = null;
  const fail = (why) => {
    failed = new Error(`${why}\n${err}`);
    waiting.forEach(({ reject }) => reject(failed));
    waiting.clear();
  };
  child.stderr.on("data", (chunk) => (err += chunk));
  child.on("error", (e) => fail(e.message));
  const ended = new Promise((resolve) => child.on("close", resolve));
  ended.then((code) => fail(`The connector ended (${code}).`));
  child.stdout.on("data", (chunk) => {
    out += chunk;
    let end;
    while ((end = out.indexOf("\n")) >= 0) {
      const answer = JSON.parse(out.slice(0, end));
      out = out.slice(end + 1);
      waiting.get(answer.id)?.resolve(answer.result);
      waiting.delete(answer.id);
    }
  });
  let id = 0;
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (failed) return reject(failed);
      const mine = ++id;
      const timer = setTimeout(
        () => fail(`No answer to ${method}.`),
        ANSWERED_WITHIN
      );
      waiting.set(mine, {
        resolve: (r) => (clearTimeout(timer), resolve(r)),
        reject: (e) => (clearTimeout(timer), reject(e))
      });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: mine, method, params })}\n`
      );
    });
  const tool = async (name, args) => {
    const result = await request("tools/call", { name, arguments: args });
    return {
      error: result.isError,
      text: result.content.map((c) => c.text).join("\n")
    };
  };
  const stop = async () => {
    child.kill();
    await ended;
  };
  return { request, tool, stop };
}

// Windows can hold a program's file (node.exe) for a moment after it ends.
const remove = (folder) =>
  fs.rmSync(folder, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100
  });

/** node run under the guard with the script, in the package: its output, or what went wrong. */
function guarded(installed, source) {
  return new Promise((resolve) => {
    const child = spawn(
      "node",
      [
        "-r",
        path.join(installed.root, "fence.js"),
        "-e",
        source,
        installed.pack
      ],
      {
        cwd: installed.pack,
        env: bareEnv(installed.root),
        timeout: ANSWERED_WITHIN
      }
    );
    let text = "";
    child.stdout.on("data", (c) => (text += c));
    let err = "";
    child.stderr.on("data", (c) => (err += c));
    child.on("error", (e) => resolve(e.message));
    child.on("close", (code) => resolve(code === 0 ? text : err));
  });
}

/** fn with the connector running; stopped, and its folder deleted, pass or fail. */
async function withConnector(options, fn) {
  const installed = install(options);
  const app = start(installed);
  try {
    await app.request("initialize", { protocolVersion: "2025-06-18" });
    await fn(app, installed);
  } finally {
    await app.stop();
    remove(installed.root);
  }
}

const WEEK = { week: "Week 1" };
const DELETE = { ...WEEK, version: "Option 2" };

describe("the packaged connector, installed from nothing", () => {
  it(
    "startsAndListsEveryAction",
    () =>
      withConnector({}, async (app) => {
        const { tools } = await app.request("tools/list");
        expect(tools.map((t) => t.name)).toEqual([
          ...CAPABILITIES.map((c) => c.name),
          script.NAME
        ]);
      }),
    LIMIT
  );

  it(
    "readsTheCamp",
    () =>
      withConnector({}, async (app, camp) => {
        const read = await app.tool("list_versions", WEEK);
        expect(read).toMatchObject({ error: false });
        expect(read.text).toContain('"name": "Option 2"');
        expect(camp.sfCalls().at(-1).args).toContain("shoresh");
        expect(camp.refused()).toEqual([]);
      }),
    LIMIT
  );

  it(
    "doesNothingOnNoAndItOnceOnYes",
    () =>
      withConnector({}, async (app, camp) => {
        const confirmed = () =>
          camp.sfCalls().filter((c) => /"confirm"/.test(c.body)).length;

        camp.answers("no");
        const no = await app.tool("delete_version", DELETE);
        expect(no.text).toContain("the person said no on their screen");
        expect(confirmed()).toBe(0);
        expect(camp.versions()).toEqual(["Option 2"]);

        camp.answers("yes");
        const yes = await app.tool("delete_version", DELETE);
        expect(yes).toMatchObject({ error: false });
        expect(yes.text).toContain('Deleted "Option 2".');
        expect(confirmed()).toBe(1);
        expect(camp.versions()).toEqual([]);

        const question =
          'In Salesforce: Pine Hollow (made up)\n\nDelete "Option 2" from Week 1?';
        expect(camp.asked()).toEqual([question, question]);
        expect(camp.refused()).toEqual([]);
      }),
    LIMIT
  );

  it(
    "signedOutOpensTheBrowserAtTheTypedAddress: as the extension's settings say",
    async () => {
      const installed = install();
      installed.address =
        "https://Maple-Grove.lightning.force.com/lightning/n/Camp_Setup";
      fs.writeFileSync(path.join(installed.root, "signed-out"), "");
      const app = start(installed);
      try {
        await app.request("initialize", { protocolVersion: "2025-06-18" });
        const read = await app.tool("list_versions", WEEK);
        expect(read.text).toMatch(/^Your browser has opened/);
        const login = () =>
          installed.sfCalls().find((c) => c.args[2] === "web");
        for (let i = 0; i < 200 && !login(); i++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        expect(login().args).toEqual([
          "org",
          "login",
          "web",
          "--alias",
          "shoresh",
          "--instance-url",
          "https://maple-grove.my.salesforce.com"
        ]);
        expect(installed.refused()).toEqual([]);
      } finally {
        await app.stop();
        remove(installed.root);
      }
    },
    LIMIT
  );

  it(
    "saysWhatToDoWithNoSalesforceCommandLine",
    () =>
      withConnector({ sf: false }, async (app, camp) => {
        const read = await app.tool("list_versions", WEEK);
        expect(read.error).toBe(true);
        expect(read.text).toBe(
          "The Salesforce command line isn't installed on this computer. Install it from https://developer.salesforce.com/tools/salesforcecli, then ask again."
        );
        // It looked, and could reach none, an installed one included.
        expect(camp.refused()).toContain("sf");
      }),
    LIMIT
  );

  it(
    "everyShippedScriptLoadsWithNothingButThePackage",
    async () => {
      const installed = install();
      try {
        // connector.js starts serving when loaded; the other tests start it.
        const load = `
          const fs = require("fs");
          const path = require("path");
          const { pathToFileURL } = require("url");
          const dir = process.argv[1];
          (async () => {
            for (const f of fs.readdirSync(dir)) {
              if (f === "connector.js" || !/\\.(js|cjs|mjs)$/.test(f)) continue;
              const file = path.join(dir, f);
              if (f.endsWith(".mjs")) await import(pathToFileURL(file).href);
              else require(file);
            }
            process.stdout.write("loaded");
          })().catch((e) => {
            process.stderr.write(e.message);
            process.exitCode = 1;
          });
        `;
        // pdf.js says on the way that it lacks the optional canvas package (pdfPages.js).
        expect(await guarded(installed, load)).toMatch(/loaded$/);
        expect(installed.refused()).toEqual([]);
      } finally {
        remove(installed.root);
      }
    },
    LIMIT
  );

  it(
    "theGuardRefusesEveryOtherWayToStartAProgram",
    async () => {
      const installed = install();
      const ways = ["exec", "execSync", "execFileSync", "spawnSync", "fork"];
      try {
        // Each would start this node, to do nothing, were it let through.
        const tries = `
          const cp = require("child_process");
          const refused = ${JSON.stringify(ways)}.filter((way) => {
            try {
              cp[way](process.execPath, []);
              return false;
            } catch (e) {
              return /refused by the test's guard/.test(e.message);
            }
          });
          process.stdout.write(refused.join());
        `;
        expect(await guarded(installed, tries)).toBe(ways.join());
        expect(installed.refused()).toEqual(ways);
      } finally {
        remove(installed.root);
      }
    },
    LIMIT
  );

  it("shipsWhatTheExtensionsManifestPromises", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(TO, "manifest.json"), "utf8")
    );
    const { entry_point: entry, mcp_config: config } = manifest.server;
    expect(fs.existsSync(path.join(TO, entry))).toBe(true);
    expect(manifest.server.type).toBe("node");
    expect(config.command).toBe("node");
    expect(config.args[0]).toBe(`\${__dirname}/${entry}`);
    for (const [, name] of JSON.stringify(config).matchAll(
      /\$\{user_config\.(\w+)\}/g
    )) {
      expect(manifest.user_config).toHaveProperty(name);
    }
  });
});
