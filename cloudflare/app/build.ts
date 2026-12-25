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
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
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
import { asText, partsOf } from "./licences.ts";

const HERE = import.meta.dirname;
const REPO = path.resolve(HERE, "../..");
const FORCE = path.join(REPO, "force-app/main/default");
const LWC = path.join(FORCE, "lwc");
/** The one place where a screen's own file gives way to this page's, which asks the Rust core. */
const GIVE_WAY = [
  // The week's builder, in place of c/engine.
  { screen: "generatedSchedule", file: "pieces", here: "core/pieces.ts" },
  // Its elective seats, in place of c/electiveEngine.
  { screen: "electiveSeats", file: "place", here: "core/place.ts" },
  // Roots, which shows its table before the core has counted its seats.
  { screen: "roots", file: "seats", here: "page/roots-seats.ts" }
].map(({ screen, file, here }) => ({
  asks: path.join(LWC, screen, `${screen}.js`),
  as: `./${file}`,
  todays: path.join(LWC, screen, `${file}.js`),
  here: path.join(HERE, here)
}));
export const BUILT = path.join(HERE, "built");
/** The same app with the test camps in place of a visitor's, for the walks that know them cell by cell. */
export const BUILT_FOR_WALKS = path.join(HERE, "built-for-walks");
/** The trial's own addresses, which people have: /try/ to choose a camp, /try/<camp>/ for each. */
const APP = path.join(BUILT, DEFAULT_BASE);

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
const RESOURCES: Readonly<Record<string, string>> = {
  Fonts: "../fonts",
  // The app's own licence, and everyone else's after it (licences.ts).
  License: "../licences.txt",
  Print: "../print.css",
  SampleCamp: "../sample-camp",
  SheetJS: "../sheetjs.js",
  Table: "../table.css"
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
        return `export default ${JSON.stringify(RESOURCES[name] ?? `not-here/${name}`)};`;
      case "i18n":
        return "export default undefined;";
      default:
        this.error(`${id.slice(1)} has nothing to stand in for it`);
    }
  }
};

const TODAYS_WORDS: Readonly<Record<string, string>> = {
  "todays/aboutText": path.join(LWC, "about/aboutText.js"),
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
      return path.join(HERE, "door/calls.ts");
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
      ({ asks, as }) => as === id && asks === from?.split("?")[0]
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

async function bundled(
  input: string,
  more: string[] = []
): Promise<{ readonly code: string; readonly from: string[] }> {
  const bundle = await rollup({
    input,
    plugins: [
      typescript,
      salesforce,
      stylesByScript,
      noSupportCode,
      filesInAWorker,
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
  return { code: output[0].code, from: output[0].moduleIds };
}
const small = async (code: string): Promise<string> =>
  (
    await transform(code, {
      minify: true,
      legalComments: "none",
      target: "es2024"
    })
  ).code;

/** `more`: components beside the app's, as `c/…` (the stand-ins' own test has some). */
export async function script(
  input: string,
  more: string[] = []
): Promise<Script> {
  const { code: ours, from } = await bundled(input, more);
  for (const { todays } of GIVE_WAY) {
    if (from.some((id) => id.startsWith(todays))) {
      throw new Error(`This page still has today's ${todays}.`);
    }
  }
  // The imitation must be in place before the engine's first line.
  const imitation = engine("@lwc/synthetic-shadow");
  const first = readFileSync(imitation, "utf8")
    .replace(/process\.env\.NODE_ENV/g, '"production"')
    .replace(/^export .*$/gm, "");
  const whole = `(()=>{${first}})();\n${ours}`;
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
    `${VARIANT.allowed.source}|${/^app\/(page\/first|door\/(shelf|tab))\.ts$/.source}`
  )
};

const text = (file: string): string => readFileSync(file, "utf8");

/** Puts these camps in a built app: a page and a file each, the choice of them, and the pages' headers. */
function putCamps(built: string, camps: readonly AppCamp[]): void {
  const page = text(path.join(HERE, "page/index.html"));
  const put = (name: string, content: string): void => {
    const file = path.join(built, DEFAULT_BASE, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  for (const { key, name, file } of camps) {
    put(
      `${key}/index.html`,
      page.replace("CAMP_KEY", key).replace("CAMP_NAME", () => escaped(name))
    );
    put(`camps/${key}.json`, JSON.stringify(file));
  }
  // The choice of camp is the trial's own page, with its own files.
  put("index.html", choicePage(camps));
  writeFileSync(
    path.join(built, "_headers"),
    headersFor(
      DEFAULT_BASE,
      camps.map(({ key }) => key)
    )
  );
}

export async function buildApp(): Promise<void> {
  rmSync(BUILT, { recursive: true, force: true });
  const put = (name: string, content: string | Uint8Array): void => {
    const file = path.join(APP, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const core = coreForPage();
  const made = await script(path.join(HERE, "page/start.ts"));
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
  const { outputFiles } = await build({
    entryPoints: [path.join(HERE, "page/opening.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2024",
    write: false
  });
  put("opening.js", outputFiles[0]?.contents ?? "");
  put("app.css", text(path.join(HERE, "page/page.css")));
  put("choice.js", await pageScript(CHOICE, WITH_KEPT));
  put(
    "page.css",
    await pageStyles(
      text(path.join(HERE, "../trial/trial.css")) +
        text(path.join(HERE, "page/first.css"))
    )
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
    cpSync(inForce(name), path.join(APP, path.basename(as)), {
      recursive: true
    });
  }
  // Everything but the camps is the same file in both.
  rmSync(BUILT_FOR_WALKS, { recursive: true, force: true });
  cpSync(BUILT, BUILT_FOR_WALKS, { recursive: true });
  putCamps(BUILT, appCamps());
  putCamps(BUILT_FOR_WALKS, testCamps());
  console.log(
    `app.js ${createHash("sha256").update(code).digest("hex").slice(0, 8)}, ${String(Math.round(code.length / 1024))} KB`
  );
}

if (process.argv[1] === import.meta.filename) {
  await buildApp();
}
