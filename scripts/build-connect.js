/**
 * Makes Shoresh's connector (connect/*.js and the screens' modules it runs) into the package's
 * Connector static resource, beside its manifest.json, so it ships and is versioned with the
 * package and each camp gets it from its own Salesforce (API-1.15). Salesforce serves the folder as
 * one zip file, which is also a Claude desktop extension (.mcpb: a zip with manifest.json at its
 * top, API-1.17). The folder isn't in git: tests, a deploy and a package each build it first
 * (jest/build-connector.js, ci-org.yml, scripts/try-in-test-org.sh). Run:
 *   node scripts/build-connect.js          build, and fail if connect/extension/version.json is behind
 *   node scripts/build-connect.js --bump   after a change to what ships: its new version
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const FROM = path.resolve(__dirname, "../connect");
const RESOURCE = path.resolve(
  __dirname,
  "../force-app/main/default/staticresources/Connector"
);
// Flat, no folders: Claude's extension installer stops at a folder entry in the zip.
const TO = RESOURCE;

/** The connector's own files: every .js in connect/, tests aside. */
function connectorFiles() {
  return fs
    .readdirSync(FROM)
    .filter((f) => f.endsWith(".js"))
    .sort();
}

const LWC = path.resolve(__dirname, "../force-app/main/default/lwc");
// The screens' own modules each tool family works with (connect/families.js), as their files:
// "terms.terms" is terms/terms.js. The same lists the connector loads,
// so what ships and what is used can't drift apart (API-1.19).
const { FAMILIES } = require("../connect/families");
const entriesOf = (family) =>
  FAMILIES[family].modules.map((name) => `${name.replace(".", "/")}.js`);
const ENTRIES = [
  ...new Set(Object.keys(FAMILIES).flatMap((family) => entriesOf(family)))
];
const SCHEMA = "engine.salesforce-schema.mjs";
// SheetJS, the package's own copy the screens save Excel files with, run by the connector too.
const SHEETJS = path.resolve(
  __dirname,
  "../force-app/main/default/staticresources/SheetJS.js"
);
const SHEETJS_FILE = "engine.SheetJS.cjs";
// pdf.js (pdfjs-dist's legacy build for Node, unchanged), which connect/pdfPages.js reads a
// schedule PDF with (INGEST-1.11, ADR 0032), and the worker it runs its parsing in.
const PDFJS_FILES = {
  "engine.pdfjs.mjs": "pdf.min.mjs",
  "engine.pdfjs.worker.mjs": "pdf.worker.min.mjs"
};

/** A component's module as its flat file name: c/engine/week.js -> engine.engine.week.mjs */
function flatName(file) {
  return `engine.${file.replace(/\.js$/, "").replace("/", ".")}.mjs`;
}

/**
 * The screens' own modules as the connector runs them in Node (API-1.19, API-1.30, API-1.32,
 * API-1.38 and on): every family's (ENTRIES) and everything they import, each copied unchanged
 * but for where its imports point, flat beside the connector. Node has no c/<component>,
 * @salesforce/schema or @salesforce/apex, so c/x becomes x's own file, a field's name comes from
 * SCHEMA (the package's prefix, once it has one, added as Salesforce adds it on a screen), and a
 * screen's server call, never made here, refuses if it ever were. Answers { name: text }.
 */
function engineFiles() {
  const out = {
    [SCHEMA]: [
      "// What @salesforce/schema gives a screen: the names, with the package's prefix (if any).",
      "export function schemaName(name) {",
      '  const prefix = globalThis.PACKAGE_NAMESPACE ? `${globalThis.PACKAGE_NAMESPACE}__` : "";',
      '  const [objectApiName, fieldApiName] = name.split(".").map((n) => (/__(c|r)$/.test(n) ? prefix + n : n));',
      "  return fieldApiName ? { objectApiName, fieldApiName } : { objectApiName };",
      "}",
      ""
    ].join("\n")
  };
  const todo = [...ENTRIES];
  while (todo.length) {
    const file = todo.pop();
    if (out[flatName(file)] !== undefined) continue;
    const dir = path.dirname(file);
    let schema = false;
    let text = fs
      .readFileSync(path.join(LWC, file), "utf8")
      .replace(
        /^import (\w+) from "@salesforce\/schema\/([^"]+)";$/gm,
        (all, name, field) => {
          schema = true;
          return `const ${name} = schemaName(${JSON.stringify(field)});`;
        }
      )
      // The person's Salesforce settings (their time zone): none in Node, so a screen's
      // module falls back as it does without them (c/campClock: this computer's clock).
      .replace(
        /^import (\w+) from "@salesforce\/i18n\/[^"]+";$/gm,
        (all, name) => `const ${name} = undefined;`
      )
      .replace(
        /^import (\w+) from "@salesforce\/apex\/([^"]+)";$/gm,
        (all, name, method) =>
          `const ${name} = () => Promise.reject(new Error(${JSON.stringify(`${method} runs only on Shoresh's screens.`)}));`
      )
      .replace(
        /^((?:import|export)\b[^\n]* from |\} from |import )"([^"]+)";$/gm,
        (all, lead, spec) => {
          const target = spec.startsWith("c/")
            ? `${spec.slice(2)}/${spec.slice(2)}.js`
            : spec.startsWith("./")
              ? `${dir}/${spec.slice(2)}.js`
              : null;
          if (!target) throw new Error(`${file}: can't run "${spec}" in Node`);
          todo.push(target);
          return `${lead}"./${flatName(target)}";`;
        }
      );
    if (schema) text = `import { schemaName } from "./${SCHEMA}";\n${text}`;
    out[flatName(file)] = text;
  }
  return out;
}

// The week view an AI chat shows (API-1.26): Shoresh's own components compiled for a plain page.
const VIEW = path.join(FROM, "view");
const VIEW_FILE = "week-view.html";

/** Every c/<component> by its own file, as Salesforce finds them, and the view's own wrapper. */
function viewModules() {
  const modules = fs
    .readdirSync(LWC)
    .map((name) =>
      ["js", "css"]
        .map((ext) => path.join(LWC, name, `${name}.${ext}`))
        .find((file) => fs.existsSync(file))
    )
    .filter(Boolean)
    .map((file) => ({
      name: `c/${path.basename(path.dirname(file))}`,
      path: file
    }));
  modules.push({
    name: "view/weekView",
    path: path.join(VIEW, "lwc", "weekView", "weekView.js")
  });
  return modules;
}

/**
 * The week view as one page (API-1.26): the Schedules screen's own grid component
 * (c/scheduleGrid, its template and styles and the design tokens) and view module
 * (c/scheduleViews), compiled unchanged by Salesforce's own LWC compiler with the LWC
 * engine, inside view/week.html, which talks to the chat app (MCP Apps).
 */
async function viewFile() {
  const code = await compiled(path.join(VIEW, "entry.js"));
  return fs
    .readFileSync(path.join(VIEW, "week.html"), "utf8")
    .replace("/* VIEW */", () => code);
}

/**
 * A package's folder as Node finds it from a folder: the nearest node_modules holding it, walking
 * up. Written out because Jest replaces require.resolve with its own resolver when a test loads
 * this file.
 */
function packageDir(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const here = path.join(dir, "node_modules", name);
    if (fs.existsSync(path.join(here, "package.json"))) return here;
    if (path.dirname(dir) === dir)
      throw new Error(
        `${name} isn't installed: run \`npm ci\` first, the connector's copy is built with the project's packages`
      );
  }
}
// The LWC engine the views are built with: the one the project's `lwc` package names.
const VIEW_ENGINE = path.join(
  packageDir(
    "@lwc/engine-dom",
    packageDir("lwc", path.resolve(__dirname, ".."))
  ),
  "dist",
  "index.js"
);

/** One entry and the components it uses, compiled into one script for a plain page. */
async function compiled(input) {
  const { rollup } = require("rollup");
  const lwc = require("@lwc/rollup-plugin").default;
  const bundle = await rollup({
    input,
    plugins: [
      lwc({
        rootDir: path.resolve(__dirname, ".."),
        modules: viewModules(),
        disableSyntheticShadowSupport: true,
        // The views carry their own engine: the project's `lwc` (package.json), never whichever
        // @lwc/engine-dom npm left at the top of node_modules (the Jest engine, which follows
        // Salesforce's release; docs/ci-setup.md).
        defaultModules: [{ name: "lwc", path: VIEW_ENGINE }]
      }),
      // A field's or server call's name, as engineFiles gives them: the printout's modules name
      // fields (c/schema) but read none, and never call the server.
      {
        name: "salesforce",
        resolveId: (id) =>
          /^@salesforce\/(schema|apex|i18n)\//.test(id) ? `\0${id}` : null,
        load(id) {
          // The person's Salesforce settings: none on a plain page (as engineFiles).
          if (id.startsWith("\0@salesforce/i18n/")) {
            return "export default undefined;";
          }
          const [, kind, name] =
            /^\0@salesforce\/(schema|apex)\/(.+)$/.exec(id) || [];
          if (!kind) return null;
          if (kind === "apex") {
            return `export default () => Promise.reject(new Error(${JSON.stringify(`${name} runs only on Shoresh's screens.`)}));`;
          }
          const [objectApiName, fieldApiName] = name.split(".");
          return `export default ${JSON.stringify(fieldApiName ? { objectApiName, fieldApiName } : { objectApiName })};`;
        }
      },
      // The LWC engine as Salesforce runs it for people: its production build.
      {
        name: "production",
        transform: (code) =>
          code.includes("process.env.NODE_ENV")
            ? code.replace(/process\.env\.NODE_ENV/g, '"production"')
            : null
      }
    ],
    onwarn(warning) {
      throw new Error(
        `${path.basename(input)} can't be built: ${warning.message}`
      );
    }
  });
  const { output } = await bundle.generate({ format: "iife", compact: true });
  return output[0].code.replace(/<\/(script)/gi, "<\\/$1");
}

// The printout a schedule or rosters are saved as (API-1.86, API-1.88): the screens' own printout
// components compiled for a plain page, as the week view is.
const PRINT_FILE = "print-view.html";

/**
 * The printout page: Schedules' and Elective seats' own printout components
 * (c/schedulePrint, c/rosterPrint, their templates and styles), compiled unchanged
 * by Salesforce's own LWC compiler with the LWC engine, inside view/print.html, where the
 * connector puts the pages to print.
 */
async function printViewFile() {
  const code = await compiled(path.join(VIEW, "print-entry.js"));
  return fs
    .readFileSync(path.join(VIEW, "print.html"), "utf8")
    .replace("/* PRINTOUT_CODE */", () => code);
}

// The skill a camp's AI reads (API-1.163): connect/skill/<name>/, in the open Agent Skills format.
// The resource stays flat (a folder entry stops Claude's extension installer), so each file ships
// as skill.<its path, "/" as ".">: skill.camp-scheduling.reference.camp-words.md.
const SKILL = path.join(FROM, "skill");

/**
 * The skill's files, { flat name in the resource: its path in connect/skill }. A file with a dot
 * in its path but its .md ending stops the build, so no two files (a/b.md and a.b.md) flatten to
 * one name and the connector reads each name back as the path it came from.
 */
function skillFiles(root = SKILL, dir = root, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      skillFiles(root, full, out);
      continue;
    }
    const parts = path.relative(root, full).split(path.sep);
    // The connector turns every dot but the last back into a "/", so only plain names ship.
    if (
      parts.slice(0, -1).some((p) => p.includes(".")) ||
      !/^[^.]+\.md$/.test(parts[parts.length - 1])
    )
      throw new Error(
        `Skill file ${parts.join("/")} can't ship: every skill file is a .md, with no other dot in its path. Rename or remove it.`
      );
    out[`skill.${parts.join(".")}`] = full;
  }
  return out;
}

// Shoresh's licence and NOTICE, carried in the extension (a zip a camp downloads on its own),
// with the licence texts of what the views bundle, the LWC engine (MIT) and tslib (0BSD), and of
// pdf.js (Apache-2.0), which it reads PDFs with (API-1.157).
const ROOT = path.resolve(__dirname, "..");
const LICENSE_FILE = "LICENSE.txt";
const NOTICE_FILE = "NOTICE.txt";
const BUNDLED_LICENCES = [
  "LWC-MIT.txt",
  "tslib-0BSD.txt",
  "pdfjs-Apache-2.0.txt"
];

function noticeFile() {
  return [
    fs.readFileSync(path.join(ROOT, "NOTICE"), "utf8"),
    ...BUNDLED_LICENCES.map((f) =>
      fs.readFileSync(path.join(ROOT, "docs/licenses", f), "utf8")
    )
  ].join("\n\n");
}

// What the camp downloads is made here, from connect/ and the screens, and is not kept in git:
// connect/extension/version.json holds the version it is shipped as and a hash of its contents, the one
// small thing committed (API-1.156). The version moves only when the shipped contents do, since
// a copy a camp downloaded refuses every action once its version differs from the camp's.
const EXTENSION = path.join(FROM, "extension");
const MANIFEST_SOURCE = path.join(EXTENSION, "manifest.json");
const VERSION_FILE = path.join(EXTENSION, "version.json");
const BUMP_COMMAND = "node scripts/build-connect.js --bump";

/** The folder as { file name: text or bytes }, made from the sources and written nowhere. */
async function builtFiles() {
  const files = {};
  for (const f of connectorFiles()) {
    files[f] = fs.readFileSync(path.join(FROM, f));
  }
  Object.assign(files, engineFiles());
  files[SHEETJS_FILE] = fs.readFileSync(SHEETJS);
  for (const [f, built] of Object.entries(PDFJS_FILES)) {
    files[f] = fs.readFileSync(
      require.resolve(`pdfjs-dist/legacy/build/${built}`)
    );
  }
  files[VIEW_FILE] = await viewFile();
  files[PRINT_FILE] = await printViewFile();
  for (const [f, from] of Object.entries(skillFiles())) {
    files[f] = fs.readFileSync(from);
  }
  files[LICENSE_FILE] = fs.readFileSync(path.join(ROOT, "LICENSE"));
  files[NOTICE_FILE] = noticeFile();
  return files;
}

/**
 * A hash of everything the extension holds: every file, the manifest without its version (the
 * one thing in it that follows the hash). File names and bytes, in
 * name order, with Windows line endings as Unix ones, so the same sources give the same hash on
 * every computer.
 */
function contentsHash(files) {
  const hash = crypto.createHash("sha256");
  const all = { ...files, "manifest.json": manifestText("") };
  for (const name of Object.keys(all).sort()) {
    // Every file is text; one checked out with Windows line endings is the same file (git's
    // autocrlf, or a licence text that was saved that way).
    const bytes = Buffer.from(
      all[name].toString("utf8").replace(/\r\n/g, "\n")
    );
    hash.update(`${name}\0${bytes.length}\0`);
    hash.update(bytes);
  }
  return hash.digest("hex");
}

function committedVersion() {
  return JSON.parse(fs.readFileSync(VERSION_FILE, "utf8"));
}

/** manifest.json as shipped: connect/extension/manifest.json with the version in connect/extension/version.json. */
function manifestText(version) {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_SOURCE, "utf8"));
  manifest.version = version;
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * The version in the static resource's description too, where the connector reads it with the
 * person's sign-in (connect/camp.js): a download older or newer than the camp's then says so (API-1.156).
 */
const META = `${RESOURCE}.resource-meta.xml`;
function describedWith(version) {
  return fs
    .readFileSync(META, "utf8")
    .replace(
      /( Version [\d.]+\.)?<\/description>/,
      ` Version ${version}.</description>`
    );
}

/** What disagrees between the sources and the committed version, as sentences. Empty: all agree. */
function disagreements(files) {
  const problems = [];
  const { version, contents } = committedVersion();
  if (contentsHash(files) !== contents) {
    problems.push(
      `connect/extension/version.json (version ${version}) doesn't match what the connector now ships`
    );
  }
  if (fs.readFileSync(META, "utf8") !== describedWith(version)) {
    problems.push(
      `Connector.resource-meta.xml's description doesn't name version ${version}`
    );
  }
  return problems;
}

/** A new version when what ships has changed, written into connect/extension/version.json and the meta file. */
function bump(files) {
  const committed = committedVersion();
  const contents = contentsHash(files);
  let { version } = committed;
  if (contents !== committed.contents) {
    const [major, minor, patch] = version.split(".").map(Number);
    version = `${major}.${minor}.${patch + 1}`;
  }
  fs.writeFileSync(
    VERSION_FILE,
    `${JSON.stringify({ version, contents }, null, 2)}\n`
  );
  fs.writeFileSync(META, describedWith(version));
  return version;
}

/** The mode a file ships with: the one it has in connect/ (connector.js is executable). */
function modeOf(name) {
  const source = path.join(FROM, name);
  return fs.existsSync(source) ? fs.statSync(source).mode & 0o777 : 0o644;
}

/** Whether the folder already holds exactly `files`, bytes and (off Windows, which has none) modes. */
function holds(files, to) {
  if (!fs.existsSync(to)) return false;
  const names = fs.readdirSync(to).sort();
  if (names.join("\0") !== Object.keys(files).sort().join("\0")) return false;
  return names.every((f) => {
    const file = path.join(to, f);
    return (
      (process.platform === "win32" ||
        (fs.statSync(file).mode & 0o777) === modeOf(f)) &&
      fs.readFileSync(file).equals(Buffer.from(files[f]))
    );
  });
}

/** Where a build works: beside the repo's folders, outside force-app, which sf reads whole. */
function workFolder(to) {
  return to === TO
    ? path.join(ROOT, ".connector-build")
    : path.join(path.dirname(to), ".connector-build");
}

const sleep = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const LOCK_LIFE = 10 * 60 * 1000;

/** The lock's note of who took it and when, or null when it has none (or it went while we looked). */
function lockNote(lock) {
  try {
    const note = JSON.parse(
      fs.readFileSync(path.join(lock, "note.json"), "utf8")
    );
    return Number.isInteger(note.pid) ? note : null;
  } catch {
    return null;
  }
}

/**
 * Whether a lock was left by a build that is gone: its process isn't running, or it is older than
 * ten minutes (a build takes seconds, and a process id can by now belong to another program), or
 * it names nobody and is more than a few seconds old.
 */
function lockIsDead(lock) {
  const note = lockNote(lock);
  if (!note) return Date.now() - fs.statSync(lock).mtimeMs > 5000;
  if (Date.now() - note.started > LOCK_LIFE) return true;
  try {
    process.kill(note.pid, 0);
    return false;
  } catch (e) {
    return e.code === "ESRCH";
  }
}

/**
 * Takes the lock: a folder made whole with its note inside and renamed into place, so nobody
 * ever sees it empty. One that is dead is taken over by renaming it away, which only one build
 * can do. Waits for a live one, and says which folder to delete if it never goes.
 */
function takeLock(work, patience) {
  const lock = path.join(work, "lock");
  const started = Date.now();
  for (;;) {
    fs.mkdirSync(work, { recursive: true });
    const mine = path.join(work, `lock-${process.pid}-${started}`);
    fs.rmSync(mine, { recursive: true, force: true });
    fs.mkdirSync(mine);
    fs.writeFileSync(
      path.join(mine, "note.json"),
      JSON.stringify({ pid: process.pid, started: Date.now() })
    );
    try {
      fs.renameSync(mine, lock);
      return lock;
    } catch (e) {
      fs.rmSync(mine, { recursive: true, force: true });
      // Held (the code differs by system), or the work folder went while we worked: look again.
      if (
        !["EEXIST", "ENOTEMPTY", "EPERM", "ENOENT", "EACCES"].includes(e.code)
      ) {
        throw e;
      }
    }
    try {
      if (lockIsDead(lock)) {
        const dead = path.join(work, `dead-${process.pid}-${Date.now()}`);
        fs.renameSync(lock, dead);
        fs.rmSync(dead, { recursive: true, force: true });
        continue;
      }
    } catch {
      // It went (or another build took it over) while we looked: look again, in a moment.
    }
    if (Date.now() - started > patience) {
      const note = lockNote(lock);
      throw new Error(
        `${lock} is held by another build${note ? ` (process ${note.pid}, started ${new Date(note.started).toISOString()})` : ""}. If no build is running, delete the folder ${lock} and run it again.`
      );
    }
    sleep(50);
  }
}

/**
 * Makes the folder hold `files` and nothing else. A folder that already does is left alone, so a
 * second build in step with this one (another Jest run) touches nothing. Otherwise the new
 * folder is written whole in the work folder (`.connector-build/`, ignored by git, outside
 * force-app: sf takes anything named Connector.<something> inside staticresources/ for the
 * Connector resource itself, the last overwriting the real copy) and swapped in, one build at a
 * time. A build stopped half way leaves the old folder, or none (sf stops on none), never half
 * of a new one; the next build clears what it left, before it looks at the folder. The work
 * folder itself is never removed: a build waiting on it would find it gone.
 */
function writeFolder(files, to = TO, { patience = 120000 } = {}) {
  const work = workFolder(to);
  const lock = takeLock(work, patience);
  // Each build's own folders, so none is ever another's.
  const fresh = path.join(work, `new-${process.pid}`);
  const old = path.join(work, `old-${process.pid}`);
  try {
    // What stopped builds left, whichever way they stopped: their work folders (the lock is ours,
    // so no build is using one), and any Connector.<something> folder beside the real one. The
    // lock-* and dead-* folders stay: a build waiting its turn may be using one this moment.
    for (const entry of fs.readdirSync(work)) {
      if (/^(new|old)-/.test(entry)) {
        fs.rmSync(path.join(work, entry), { recursive: true, force: true });
      }
    }
    const name = path.basename(to);
    for (const entry of fs.readdirSync(path.dirname(to))) {
      if (
        entry.startsWith(`${name}.`) &&
        !entry.endsWith(".resource-meta.xml")
      ) {
        fs.rmSync(path.join(path.dirname(to), entry), {
          recursive: true,
          force: true
        });
      }
    }
    if (holds(files, to)) return;
    fs.mkdirSync(fresh);
    for (const [f, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(fresh, f), Buffer.from(data), {
        mode: modeOf(f)
      });
      fs.chmodSync(path.join(fresh, f), modeOf(f));
    }
    const hadOld = fs.existsSync(to);
    if (hadOld) fs.renameSync(to, old);
    try {
      fs.renameSync(fresh, to);
    } catch (e) {
      // The old folder goes back, so a failed swap leaves what was there.
      if (hadOld) fs.renameSync(old, to);
      throw e;
    }
    fs.rmSync(old, { recursive: true, force: true });
  } finally {
    // Only a lock that is still ours: one taken over as dead is another build's now.
    if (lockNote(lock)?.pid === process.pid) {
      fs.rmSync(lock, { recursive: true, force: true });
    }
  }
}

/**
 * Builds the whole Connector folder from connect/ and the screens, and answers what disagrees
 * with the committed version (see `disagreements`). The folder is written either way, so tests
 * run on it while a change is still being made; a deploy or a package stops on a disagreement.
 */
async function build({ log = false } = {}) {
  const files = await builtFiles();
  files["manifest.json"] = manifestText(committedVersion().version);
  writeFolder(files);
  if (log) {
    console.log(
      `Built ${Object.keys(files).length} files into ${path.relative(ROOT, TO)}`
    );
  }
  return disagreements(files);
}

async function main(args) {
  if (args.includes("--bump")) {
    const files = await builtFiles();
    const version = bump(files);
    files["manifest.json"] = manifestText(version);
    writeFolder(files);
    console.log(`The connector ships as version ${version}.`);
    return;
  }
  const problems = await build({ log: true });
  if (problems.length) {
    throw new Error(
      `${problems.join(". ")}. Run \`${BUMP_COMMAND}\` and commit connect/extension/version.json and Connector.resource-meta.xml.`
    );
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}

module.exports = {
  build,
  builtFiles,
  contentsHash,
  disagreements,
  writeFolder,
  manifestText,
  BUMP_COMMAND,
  connectorFiles,
  engineFiles,
  skillFiles,
  SKILL,
  viewFile,
  VIEW_ENGINE,
  packageDir,
  VIEW_FILE,
  printViewFile,
  PRINT_FILE,
  SHEETJS_FILE,
  PDFJS_FILES,
  LICENSE_FILE,
  NOTICE_FILE,
  flatName,
  ENTRIES,
  entriesOf,
  FROM,
  TO,
  RESOURCE
};
