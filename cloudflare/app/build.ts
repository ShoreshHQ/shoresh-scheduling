/**
 * Today's Lightning web components, c/app and everything it draws, as a plain web page (README.md
 * here). The components are compiled as they are by Salesforce's own compiler; only what Salesforce
 * itself would supply is ours: `lightning-*` (lwc/lightning/), its small modules (lwc/salesforce/),
 * and the answers to Apex calls (door/).
 *
 * Everything the page asks for is in built/, with the trial's own headers: nothing may rewrite a page
 * on its way (`no-transform`), and every other file is left to Cloudflare to squeeze.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build, transform } from "esbuild";
import type { Plugin } from "rollup";
import {
  contents,
  coreForPage,
  fonts,
  LICENCES,
  pageScript,
  pageStyles,
  type Variant
} from "../build/page.ts";
import {
  choicePage,
  DEFAULT_BASE,
  escaped,
  headersFor,
  VARIANT
} from "../build/trial.ts";
import { appCamps, testCamps, type AppCamp } from "./camps.ts";
import { STARTS_OVER } from "./door/shared/tab.ts";
import { ASSETS, BUILD_ID } from "./page/assets.ts";
import { asText, partsOf } from "./licences.ts";

/** What the first page says of itself in a tag, and the deploy script (skills/put-trial-online) looks for. */
export const PREVIEW_MARKER = "open-preview";
const HERE = import.meta.dirname;
const REPO = path.resolve(HERE, "../..");
const FORCE = path.join(REPO, "force-app/main/default");
const LWC = path.join(FORCE, "lwc");
interface GivesWay {
  readonly screen: string;
  readonly by?: readonly string[];
  readonly file: string;
  readonly here: string;
}
/** The one place where a screen's own file (asked for `by` some of its files) gives way to this page's, which asks the Rust core. */
const GIVE_WAY = (
  [
    // The week's builder, in place of c/engine.
    { screen: "generatedSchedule", file: "pieces", here: "core/pieces.ts" },
    // Which time each camper's choice is for, and how they ranked it, as the core answered with the run.
    {
      screen: "electiveSeats",
      by: ["asked"],
      file: "chosen",
      here: "core/chosen.ts"
    },
    // Its run matched up, and its board with every sentence of the counter.
    {
      screen: "electiveSeats",
      by: ["asked", "electiveSeats", "time"],
      file: "reading",
      here: "../../screens/seats/reading.ts"
    },
    {
      screen: "electiveSeats",
      by: ["asked", "electiveSeats"],
      file: "board",
      here: "seats/board.ts"
    },
    // The board as drawn: each elective at each time, or each camper.
    { screen: "electiveSeats", file: "boardView", here: "seats/board-view.ts" },
    // Assign Seats (seated by the core, core/place.ts), Finalize, a new version, and a seat by hand with Undo.
    {
      screen: "electiveSeats",
      by: ["clearing", "electiveSeats"],
      file: "saves",
      here: "seats/saves.ts"
    },
    // End-of-season Clear.
    { screen: "electiveSeats", file: "clearing", here: "seats/clear.ts" },
    // The elective files, and the rosters on paper.
    { screen: "electiveSeats", file: "filing", here: "seats/filing.ts" },
    // Which week, set, schedule and version is open, and reading it.
    {
      screen: "electiveSeats",
      file: "whichRun",
      here: "seats/which-run.ts"
    },
    // Roots, which shows its table before the core has counted its seats.
    { screen: "roots", file: "seats", here: "page/roots-seats.ts" }
  ] as readonly GivesWay[]
).map(({ screen, by = [screen], file, here }) => ({
  asks: by.map((asker) => path.join(LWC, screen, `${asker}.js`)),
  as: `./${file}`,
  todays: path.join(LWC, screen, `${file}.js`),
  here: path.join(HERE, here)
}));
/** Read only by a file that gives way, so out of the page with it. */
const GONE = [
  "asking",
  "choiceTimes",
  "clear",
  "downloads",
  "given",
  "linked",
  "place",
  "takeBack"
].map((file) => path.join(LWC, "electiveSeats", `${file}.js`));
export const SEATS_HTML = path.join(LWC, "electiveSeats/electiveSeats.html");
/** Parts of a screen's own html this page draws itself: what stands between the marks gives way to an empty place. */
const CUT: readonly {
  readonly html: string;
  readonly mark: string;
  readonly by: string;
}[] = [
  // The name over the seats and its pickers (seats/heading.ts), and the board (seats/board-drawn.ts).
  ...["heading", "where", "board"].map((mark) => ({
    html: SEATS_HTML,
    mark,
    by: `<div lwc:dom="manual" data-id="${mark}"></div>`
  })),
  // The bar's views, menus and main button (seats/bar-view.ts): the places between and after where it is.
  ...[
    ["bar", ""],
    ["main", "bar-part"]
  ].map(([mark = "", looks = ""]) => ({
    html: SEATS_HTML,
    mark,
    by: `<div ${looks === "" ? "" : `class="${looks}" `}lwc:dom="manual" data-id="${mark}"></div>`
  })),
  // Clear's bar and body (seats/clear-drawn.ts), which are those places themselves: the page's styles go by them.
  ...[
    ["clear-rail", "bar"],
    ["clear", "clear-body"]
  ].map(([mark = "", looks = ""]) => ({
    html: SEATS_HTML,
    mark,
    by: `<div class="${looks}" lwc:dom="manual" data-id="${mark}" onkeydown={handleClearKey}></div>`
  })),
  // The rosters on paper (seats/paper-drawn.ts), in the place of the component that draws them.
  {
    html: SEATS_HTML,
    mark: "paper",
    by: '<div lwc:dom="manual" data-id="roster-print"></div>'
  }
];
export const BUILT = path.join(HERE, "built");
/** The same app with the test camps in place of a visitor's, for the walks that know them cell by cell. */
export const BUILT_FOR_WALKS = path.join(HERE, "built-for-walks");
/** What the `open-preview` Worker serves (trial/wrangler.app.jsonc): the app at the root of its own address. */
export const ONLINE = path.join(REPO, "cloudflare/trial/built-app");

/** Salesforce's tools are the repo's own, one folder up; this folder adds none. */
const fromRepo = createRequire(path.join(REPO, "package.json"));
const { rollup } = fromRepo("rollup") as typeof import("rollup");
const lwc = (
  fromRepo("@lwc/rollup-plugin") as { default: (options: object) => Plugin }
).default;
const { packageDir } = fromRepo("./scripts/build-connect.js") as {
  packageDir: (name: string, from: string) => string;
};
/** Salesforce's engine, and its imitation of the shadow DOM, which an org's page-wide styles need. */
const engine = (name: string): string =>
  path.join(packageDir(name, packageDir("lwc", REPO)), "dist/index.js");

/**
 * The engine's three ways of writing a style that the page's policy refuses ("written into the
 * page"), each done instead through the browser's own style objects, which the policy lets a script
 * of ours use. So the policy isn't loosened at all. A new engine that no longer reads so stops the
 * build.
 */
const STYLES_BY_SCRIPT: readonly (readonly [string, string])[] = [
  // Each component's sheet, page-wide under the imitation shadow: was a <style>.
  [
    "insertStyleElement(content, document.head, cacheData, signal);",
    "insertConstructableStylesheet(content, document, cacheData, signal);"
  ],
  [
    "const cacheData = getCacheData(content, false);",
    "const cacheData = getCacheData(content, true);"
  ],
  // A template's style={…}: was the attribute's text.
  ["setAttribute(elm, 'style', newStyle);", "elm.style.cssText = newStyle;"]
];

const stylesByScript: Plugin = {
  name: "styles by script",
  transform(code, id) {
    if (id !== engine("@lwc/engine-dom")) {
      return null;
    }
    return STYLES_BY_SCRIPT.reduce((now, [from, to]) => {
      if (now.split(from).length !== 2) {
        this.error(`The engine no longer has, once: ${from}`);
      }
      return now.replace(from, to);
    }, code);
  }
};

/** Every component by its own folder: `c/…` as in an org, `lightning/…` ours. */
function modulesIn(folder: string, namespace: string): object[] {
  return readdirSync(folder)
    .flatMap((name) => ["js", "css"].map((ext) => [name, ext] as const))
    .map(([name, ext]) => ({
      name: `${namespace}/${name}`,
      path: path.join(folder, name, `${name}.${ext}`)
    }))
    .filter(({ path: file }) => existsSync(file))
    .filter(
      ({ name }, i, all) => all.findIndex((one) => one.name === name) === i
    );
}

/** A `lightning-*` we haven't made: it stops, by name, rather than draw nothing. */
const made = (name: string): boolean =>
  ["lightning", "salesforce"].some((folder) =>
    existsSync(path.join(HERE, "lwc", folder, name))
  );
/** Where such a one is said to be: a place, so the compiler finds `lwc` from it. */
const NOT_MADE = path.join(HERE, "lwc/not-made");
/** The app's own files that it asks Salesforce for by name, and where each is here, from a camp's page. */
export const RESOURCES: Readonly<Record<string, string>> = {
  Fonts: "fonts",
  // The app's own licence, and everyone else's after it (licences.ts).
  License: "licences.txt",
  Print: "print.css",
  SampleCamp: "sample-camp",
  SheetJS: "sheetjs.js",
  Table: "table.css"
};
const inForce = (resource: string): string => {
  const folder = path.join(FORCE, "staticresources");
  const name = readdirSync(folder).find(
    (file) => path.parse(file).name === resource
  );
  return path.join(folder, name ?? resource);
};

const salesforce: Plugin = {
  name: "salesforce",
  resolveId: (id) => {
    const missing = /^lightning\/(\w+)$/.exec(id)?.[1];
    if (missing !== undefined && !made(missing)) {
      return path.join(NOT_MADE, missing);
    }
    return id.startsWith("@salesforce/") ? `\0${id}` : null;
  },
  load(id) {
    if (path.dirname(id) === NOT_MADE) {
      const name = path.basename(id);
      return `import { LightningElement } from "lwc";
export default class extends LightningElement {
  constructor() { super(); throw new Error("lightning/${name} isn't made for this page yet."); }
}`;
    }
    const [, kind, name = ""] = /^\0@salesforce\/(\w+)\/(.+)$/.exec(id) ?? [];
    switch (kind) {
      case undefined:
        return null;
      case "apex":
        return `import { apexCall } from "app/calls"; export default apexCall(${JSON.stringify(name)});`;
      case "schema": {
        const [objectApiName, fieldApiName] = name.split(".");
        return `export default ${JSON.stringify(fieldApiName === undefined ? { objectApiName } : { objectApiName, fieldApiName })};`;
      }
      case "resourceUrl":
        return `export default ${JSON.stringify(RESOURCES[name] === undefined ? `not-here/${name}` : `${ASSETS}${RESOURCES[name]}`)};`;
      case "i18n":
        return "export default undefined;";
      default:
        this.error(`${id.slice(1)} has nothing to stand in for it`);
    }
  }
};

const TODAYS_WORDS: Readonly<Record<string, string>> = {
  "todays/aboutText": path.join(LWC, "about/aboutText.js"),
  "todays/electiveSeats/asked": path.join(LWC, "electiveSeats/asked.js"),
  "todays/electiveSeats/chosenWords": path.join(
    LWC,
    "electiveSeats/chosenWords.js"
  ),
  "todays/guideSteps": path.join(LWC, "guide/guideSteps.js")
};
/** Settings says only what is so on this page: which words, whose, and this page's in their place. */
const WORDS_HERE: readonly (readonly [string, string, string])[] = [
  ["./aboutText", path.join(LWC, "about/about.js"), "about.ts"],
  ["./guideSteps", path.join(LWC, "guide/guide.js"), "guide.ts"]
];
/** Nobody here can look a support code up, so none is offered; the console still has it (c/errors). */
const SUPPORT_CODE = "const forSupport = (code) => ` For support: ${code}.`;";
const noSupportCode: Plugin = {
  name: "no support code",
  transform(code, id) {
    if (id.split("?")[0] !== path.join(LWC, "errors/errors.js")) {
      return null;
    }
    if (!code.includes(SUPPORT_CODE)) {
      this.error("c/errors no longer offers a support code as it did.");
    }
    return code.replace(SUPPORT_CODE, 'const forSupport = () => "";');
  }
};

/**
 * CORE-6.25, for every screen at once: the door's answer to a save it kept and couldn't read back
 * (door/shared/errors.ts, `shownAfter`) is said as done, never as a save that failed or can't be told.
 */
const DONE_UNSHOWN =
  'if (error && error.doneUnshown) return "Done, but the screen couldn\'t show it yet. Reload the page.";';
const DONE_AT: readonly (readonly [string, string])[] = [
  ["export function reasonOf(error) {", `$& ${DONE_UNSHOWN}`],
  ["export function errorMessage(error) {", `$& ${DONE_UNSHOWN}`],
  ["export function failed(what, error) {", `$& ${DONE_UNSHOWN}`],
  // So saveFailed and saveRefusedBecause go on to failed() and refusedBecause().
  [
    "return sent && (accepted ||",
    "return !error?.doneUnshown && sent && (accepted ||"
  ]
];
export function saysDone(errors: string): string {
  return DONE_AT.reduce((now, [from, to]) => {
    if (now.split(from).length !== 2) {
      throw new Error(`c/errors no longer has, once: ${from}`);
    }
    return now.replace(from, to);
  }, errors);
}
const doneUnshownSaid: Plugin = {
  name: "done, unshown",
  transform: (code, id) =>
    id.split("?")[0] === path.join(LWC, "errors/errors.js")
      ? saysDone(code)
      : null
};

/**
 * An Excel file is read in a worker (page/read-workbook.ts), which today's reader does on the page. The
 * worker reads it as today's does, but the file's size is looked at once, as it was chosen.
 */
const READS_A_WORKBOOK = `workbookFile(
    await loadSheetJs(),
    file.name,
    new Uint8Array(await file.arrayBuffer())
  )`;
const LOOKS_AGAIN = "checkFileSize(data.byteLength ?? data.length ?? 0);";
const filesInAWorker: Plugin = {
  name: "files in a worker",
  transform(code, id) {
    if (id.split("?")[0] !== path.join(LWC, "importEngine/importEngine.js")) {
      return null;
    }
    if (
      [READS_A_WORKBOOK, LOOKS_AGAIN].some(
        (todays) => code.split(todays).length !== 2
      )
    ) {
      this.error("c/importEngine no longer reads a workbook as it did.");
    }
    return `import { readWorkbook } from "app/read-workbook";\n${code
      .replace(READS_A_WORKBOOK, "readWorkbook(file)")
      .replace(LOOKS_AGAIN, "")}`;
  }
};

const typescript: Plugin = {
  name: "typescript",
  resolveId(id, from) {
    if (id === "app/calls") {
      return path.join(HERE, "door/shared/calls.ts");
    }
    if (id === "app/read-workbook") {
      return path.join(HERE, "page/read-workbook.ts");
    }
    // Today's own words, for the ones here that begin from them.
    if (id.startsWith("todays/")) {
      return TODAYS_WORDS[id] ?? null;
    }
    const instead = WORDS_HERE.find(
      ([asked, by]) => id === asked && from?.split("?")[0] === by
    )?.[2];
    if (instead !== undefined) {
      return path.join(HERE, "words", instead);
    }
    const given = GIVE_WAY.find(
      ({ asks, as }) =>
        as === id && asks.some((asker) => asker === from?.split("?")[0])
    );
    if (given !== undefined) {
      return given.here;
    }
    return id.endsWith(".ts") && id.startsWith(".") && from !== undefined
      ? path.resolve(path.dirname(from), id)
      : null;
  },
  async transform(code, id) {
    return id.endsWith(".ts")
      ? (await transform(code, { loader: "ts", target: "es2024" })).code
      : null;
  }
};

/** On a camp's own site About doesn't say the camp is made up (words/made-up.ts). */
const itsOwnCamp: Plugin = {
  name: "its own camp",
  resolveId: (id) =>
    id === "./made-up.ts" ? path.join(HERE, "words/not-made-up.ts") : null
};

/**
 * A camp's own page is at its site's front, where a preview camp's page is one folder in: so its files
 * and the camp's addresses are beside it. One folder up would leave a site that lives under a path.
 */
const BESIDE_THE_PAGE: readonly (readonly [string, string, string])[] = [
  [path.join(HERE, "page/assets.ts"), "`../v/", "`v/"],
  [
    path.join(HERE, "page/camp-start.ts"),
    'openWebShelf("..")',
    'openWebShelf(".")'
  ]
];
const fromTheFront: Plugin = {
  name: "from the front",
  transform(code, id) {
    // Salesforce's resources, whose addresses are made as the build runs.
    if (id.startsWith("\0@salesforce/resourceUrl/")) {
      return code.replace(ASSETS, `v/${BUILD_ID}/`);
    }
    const swap = BESIDE_THE_PAGE.find(([file]) => file === id);
    if (swap === undefined) {
      return null;
    }
    const [, from, to] = swap;
    if (code.split(from).length !== 2) {
      this.error(`${id} no longer has, once: ${from}`);
    }
    return code.replace(from, to);
  }
};

/** The html of a screen, without the parts this page draws itself. */
export function cutFrom(file: string, html: string): string {
  return CUT.filter((cut) => cut.html === file).reduce((now, { mark, by }) => {
    const parts = now.split(
      new RegExp(`<!-- ${mark}:[^>]*-->[^]*?<!-- /${mark} -->`)
    );
    if (parts.length !== 2) {
      throw new Error(`${file} no longer marks, once, its ${mark}.`);
    }
    return parts.join(by);
  }, html);
}
const drawnHere: Plugin = {
  name: "drawn here",
  transform: (code, id) => cutFrom(id.split("?")[0] ?? id, code)
};

const production: Plugin = {
  name: "production",
  transform: (code) =>
    code.includes("process.env.NODE_ENV")
      ? code.replace(/process\.env\.NODE_ENV/g, '"production"')
      : null
};

interface Script {
  readonly code: string;
  /** Every file it was made from. */
  readonly from: readonly string[];
  /** The same script with every comment in it. */
  readonly whole: string;
}

/** Tests, stand-ins for this computer, build steps and the tools that run them, by repo path. */
export const TESTS_AND_TOOLS =
  /(^|\/)(test|tests|__tests__|jest|scripts|rulebook)\/|^cloudflare\/(local|bench|build)\/|^cloudflare\/app\/(build|keep-last|camps)\.ts$|(^|\/)node_modules\/(esbuild|rollup|typescript|wrangler|miniflare|@rollup|playwright[\w-]*)\//;

/** Refuses a script made from a test, a stand-in, a build step or a build tool. */
function forABrowser(input: string, from: readonly string[]): void {
  // docs/adr/0035-the-shape-of-the-codebase.md: nothing of a test or a build tool goes to a
  // browser. A page made for a test (its input in a test folder) may use test files.
  if (TESTS_AND_TOOLS.test(path.relative(REPO, input))) {
    return;
  }
  const theirs = from.filter((id) =>
    TESTS_AND_TOOLS.test(path.relative(REPO, path.resolve(HERE, "..", id)))
  );
  if (theirs.length > 0) {
    throw new Error(`Not for a browser: ${theirs.join(", ")}`);
  }
}

async function bundled(
  input: string,
  more: string[] = [],
  first: readonly Plugin[] = []
): Promise<{ readonly code: string; readonly from: string[] }> {
  const bundle = await rollup({
    input,
    plugins: [
      ...first,
      typescript,
      salesforce,
      stylesByScript,
      noSupportCode,
      doneUnshownSaid,
      filesInAWorker,
      drawnHere,
      lwc({
        rootDir: REPO,
        exclude: ["**/*.ts", "**/not-made/*"],
        modules: [
          ...modulesIn(LWC, "c"),
          ...more.flatMap((folder) => modulesIn(folder, "c")),
          ...modulesIn(path.join(HERE, "lwc/lightning"), "lightning"),
          ...modulesIn(path.join(HERE, "lwc/salesforce"), "lightning")
        ],
        // A style="…" kept as HTML is refused too; without this it is set by script.
        enableStaticContentOptimization: false,
        defaultModules: [{ name: "lwc", path: engine("@lwc/engine-dom") }]
      }),
      production
    ],
    onwarn(warning) {
      throw new Error(`The app can't be built: ${warning.message}`);
    }
  });
  const { output } = await bundle.generate({ format: "iife" });
  const from = output[0].moduleIds;
  forABrowser(input, from);
  return { code: output[0].code, from };
}
const small = async (code: string): Promise<string> =>
  (
    await transform(code, {
      minify: true,
      legalComments: "none",
      target: "es2024"
    })
  ).code;

/**
 * `more`: components beside the app's, as `c/…` (the stand-ins' own test has some). `first`: what this
 * page's build has in place of the others'.
 */
export async function script(
  input: string,
  more: string[] = [],
  first: readonly Plugin[] = []
): Promise<Script> {
  const { code: ours, from } = await bundled(input, more, first);
  for (const todays of [...GIVE_WAY.map((one) => one.todays), ...GONE]) {
    if (from.some((id) => id.startsWith(todays))) {
      throw new Error(`This page still has today's ${todays}.`);
    }
  }
  // The imitation must be in place before the engine's first line.
  const imitation = engine("@lwc/synthetic-shadow");
  const shadow = readFileSync(imitation, "utf8")
    .replace(/process\.env\.NODE_ENV/g, '"production"')
    .replace(/^export .*$/gm, "");
  const whole = `(()=>{${shadow}})();\n${ours}`;
  return {
    code: `/*! Others' work in this file, and its licences: licences.txt */\n${await small(whole)}`,
    from: [...from, imitation],
    whole
  };
}

/** The choice of camp's script: the trial's own, and what it does for the camps this app keeps. */
const CHOICE = 'import "../trial/choice.ts"; import "../app/page/first.ts";';
const WITH_KEPT: Variant = {
  ...VARIANT,
  allowed: new RegExp(
    `${VARIANT.allowed.source}|${/^app\/(page\/first|door\/shared\/(shelf|tab))\.ts$/.source}`
  )
};

const text = (file: string): string => readFileSync(file, "utf8");

/** Every file under a folder, by its path from it. */
function filesIn(folder: string, from = folder): [string, Uint8Array][] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory()
      ? filesIn(file, from)
      : [
          [path.relative(from, file), readFileSync(file)] as [
            string,
            Uint8Array
          ]
        ];
  });
}

/** The files that carry the build's name, which is put in them once it is known. */
const WORDS = /\.(?:js|css|html|txt)$/;

/**
 * The build's name: what its files are, so that two builds with any difference between them never
 * share one, and the same files are always the same build. 12 hex digits, plenty for the few that
 * are ever up at once.
 */
export function nameOf(
  files: ReadonlyMap<string, string | Uint8Array>
): string {
  const hash = createHash("sha256");
  for (const name of [...files.keys()].sort()) {
    hash
      .update(`${name}\0`)
      .update(files.get(name) ?? "")
      .update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}

/** The files of the app itself, whichever page opens it: `start` is that page's script (page/). */
async function appFiles(
  start: string,
  first: readonly Plugin[] = []
): Promise<{
  kept: Map<string, string | Uint8Array>;
  code: string;
}> {
  /** Everything but the pages: in one folder, named for the build (page/assets.ts). */
  const kept = new Map<string, string | Uint8Array>();
  const put = (name: string, content: string | Uint8Array): void => {
    kept.set(name, content);
  };
  const core = coreForPage();
  const made = await script(path.join(HERE, "page", start), [], first);
  const parts = partsOf({
    files: made.from,
    script: made.whole,
    core,
    resource: inForce
  });
  put("licences.txt", asText(parts));
  // Settings' list is of the same parts (words/about.ts).
  const [before, after, ...others] = made.code.split("PARTS_OF_THIS_PAGE");
  if (before === undefined || after === undefined || others.length > 0) {
    throw new Error("Settings' list of parts isn't there, once, to fill in.");
  }
  const code = `${before}${JSON.stringify(parts.map(({ name, under }) => `${name} (${under})`))}${after}`;
  put("app.js", code);
  const opening = path.join(HERE, "page/opening.ts");
  const { outputFiles, metafile } = await build({
    entryPoints: [opening],
    // Its inputs are named from the cloudflare folder, as forABrowser reads them.
    absWorkingDir: path.join(HERE, ".."),
    metafile: true,
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2024",
    write: false
  });
  forABrowser(opening, Object.keys(metafile.inputs));
  put("opening.js", new TextDecoder().decode(outputFiles[0]?.contents));
  put(
    "app.css",
    text(path.join(HERE, "page/page.css")) +
      text(path.join(HERE, "seats/paper.css"))
  );
  for (const name of fonts().files) {
    put(name, contents(name));
  }
  for (const name of LICENCES) {
    put(`files/${name}`, contents(name));
  }
  put("engine.wasm", core);
  put("core-worker.js", await pageScript('import "./core-worker.ts";'));
  const { code: reader } = await bundled(
    path.join(HERE, "page/file-worker.ts")
  );
  put("file-worker.js", await small(reader));
  for (const [name, as] of Object.entries(RESOURCES)) {
    if (name === "License") {
      continue;
    }
    const folder = inForce(name);
    if (statSync(folder).isDirectory()) {
      for (const [file, content] of filesIn(folder)) {
        put(path.join(as, file), content);
      }
    } else {
      put(as, readFileSync(folder));
    }
  }
  return { kept, code };
}

/** What every build of the preview has the same: the files the camps and their pages are laid beside. */
export async function everythingButCamps(): Promise<{
  kept: Map<string, string | Uint8Array>;
  code: string;
}> {
  const { kept, code } = await appFiles("start.ts");
  // The choice of camp is the trial's own page, with its own files.
  kept.set("choice.js", await pageScript(CHOICE, WITH_KEPT));
  kept.set(
    "page.css",
    await pageStyles(
      text(path.join(HERE, "../trial/trial.css")) +
        text(path.join(HERE, "page/first.css"))
    )
  );
  return { kept, code };
}

/** A file's content with the build's name put in, where it carries it. */
const named = (
  content: string | Uint8Array,
  file: string,
  id: string
): string | Uint8Array =>
  typeof content === "string" && (WORDS.test(file) || file.endsWith(".json"))
    ? content.replaceAll(BUILD_ID, id)
    : content;

/**
 * The app on a camp's own site, by its addresses inside the site: its one page at `/`, and in
 * `/v/<build>/` the files that page asks for. No choice of camps and no made-up camp's file. The
 * Worker carries these and gives each out only after sign-in (../build/carried.ts).
 */
export async function campSite(): Promise<
  ReadonlyMap<string, string | Uint8Array>
> {
  const { kept } = await appFiles("camp-start.ts", [itsOwnCamp, fromTheFront]);
  const id = nameOf(kept);
  const page = text(path.join(HERE, "page/camp.html"));
  return new Map([
    ["/", named(page, "index.html", id)],
    ...[...kept].map(([file, content]): [string, string | Uint8Array] => [
      `/v/${id}/${file.split(path.sep).join("/")}`,
      named(content, file, id)
    ])
  ]);
}

/**
 * These camps laid in a copy of the app's files: a page and a file each (in the build's folder), the choice
 * of them, and the pages' headers. Returns the build's name, which is what its files are.
 */
export function laidOut(
  shared: Map<string, string | Uint8Array>,
  into: string,
  base: string,
  camps: readonly AppCamp[],
  /** A page of the app's own address with nothing on it, which a walk goes to first: the tests' build only. */
  hasEmptyPage = false
): string {
  rmSync(into, { recursive: true, force: true });
  const out = path.join(into, base);
  const kept = new Map(shared);
  const pages = new Map<string, string>();
  const page = text(path.join(HERE, "page/index.html"));
  for (const { key, name, file } of camps) {
    pages.set(
      `${key}/index.html`,
      page.replace("CAMP_KEY", key).replace("CAMP_NAME", () => escaped(name))
    );
    kept.set(`camps/${key}.json`, JSON.stringify(file));
  }
  pages.set(
    "index.html",
    choicePage(camps, `v/${BUILD_ID}/`, STARTS_OVER, PREVIEW_MARKER)
  );
  const id = nameOf(kept);
  for (const [file, content] of kept) {
    const to = path.join(out, "v", id, file);
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, named(content, file, id));
  }
  for (const [file, content] of pages) {
    const to = path.join(out, file);
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, named(content, file, id));
  }
  if (hasEmptyPage) {
    writeFileSync(path.join(out, "empty.txt"), "");
  }
  writeFileSync(
    path.join(into, "_headers"),
    headersFor(
      base,
      camps.map(({ key }) => key),
      id
    )
  );
  return id;
}

/**
 * The app as files a static host gives out, in `into`: a folder of the app's own tests (under /try),
 * or `ONLINE`, which the `open-preview` Worker serves at the root of its own address (`base` ""). It holds
 * the camps a visitor is offered (`appCamps`), and nothing else. Built into `BUILT`, the same app is also
 * built into `BUILT_FOR_WALKS` with the tests' camps, which a visitor is never given. Returns the build's
 * name (of `into`).
 */
export async function buildApp(
  into = BUILT,
  /** The path the app is given out under: "/try" for the tests, "" for an address of its own. */
  base = DEFAULT_BASE,
  /** Where the tests' camps go, built in the same go: beside `BUILT` only, unless a test says. */
  forWalks = into === BUILT ? BUILT_FOR_WALKS : undefined
): Promise<string> {
  const { kept, code } = await everythingButCamps();
  const id = laidOut(kept, into, base, appCamps());
  if (forWalks !== undefined) {
    laidOut(kept, forWalks, base, testCamps(), true);
  }
  if (into === ONLINE) {
    // Which commit these files are of is written by `npm run app:online` after this, so none is stale.
    rmSync(`${ONLINE}.commit`, { force: true });
  }
  console.log(
    `app.js ${createHash("sha256").update(code).digest("hex").slice(0, 8)}, ${String(Math.round(code.length / 1024))} KB, build ${id}`
  );
  return id;
}

/** The folder of the build's own files, in a folder `buildApp` made. */
export function versionIn(into = BUILT, base = DEFAULT_BASE): string {
  const [one, ...more] = readdirSync(path.join(into, base, "v"));
  if (one === undefined || more.length > 0) {
    throw new Error(
      "There should be one build's files here, and there aren't."
    );
  }
  return path.join(into, base, "v", one);
}

if (process.argv[1] === import.meta.filename) {
  // `online`: into what the open-preview Worker serves, at the root of its own address.
  await (process.argv[2] === "online" ? buildApp(ONLINE, "") : buildApp(BUILT));
}
