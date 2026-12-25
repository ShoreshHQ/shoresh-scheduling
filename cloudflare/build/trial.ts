/**
 * Builds the open trial (README.md, "The open trial") into trial/built: only files a static host
 * gives out as they are. The page, its scripts, the core's WebAssembly and the made-up camps, with
 * the headers the real page has (`_headers`). No Worker, no records address, no sign-in.
 *
 * It is the real page built again, not the real page changed: the same page, its scripts built
 * with the trial's records (trial/where.ts) in place of the real ones, and a check that neither
 * has anything of the other.
 *
 *   built/_headers
 *   built/try/index.html           the choice of camp
 *   built/try/<camp>/index.html    each camp's own address
 *   built/try/page.css, page.js, core-worker.js, engine.wasm, camps/<camp>.json, files/…
 *
 * Under another base path (`buildTrial("/play")`) it is the same files under that.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HEADERS, POLICY } from "../src/policy.ts";
import {
  contents,
  fonts,
  LICENCES,
  LIVE_CORE,
  pageScript,
  pageStyles,
  type Variant
} from "./page.ts";
import { trialCamps, type TrialCamp } from "./trial-camps.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
export const BUILT = path.join(FOLDER, "trial/built");
export const DEFAULT_BASE = "/try";

/**
 * What may be in the trial's scripts: the page's files but its own `where.ts`, the trial's, and what
 * screens share but the records behind a web address (`web.ts`) and the camp's own Worker's folder.
 */
const ALLOWED =
  /^(page\/(?!where\.)[\w-]+\.ts|trial\/where\.ts|src\/core\.ts|\.\.\/screens\/(records\/(?!web\.)|week\/)[\w-]+\.ts)$/;
export const VARIANT: Variant = {
  allowed: ALLOWED,
  instead: { "page/where.ts": "trial/where.ts" }
};

const ESCAPED: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;"
};
const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (letter) => ESCAPED[letter] ?? "");

/** The fonts the first view is drawn in: asked for with the page, not when the text is first drawn. */
const PRELOADED = [
  "files/inter-latin-400-normal.woff2",
  "files/inter-latin-600-normal.woff2"
];

const HEAD = (title: string, up: string): string => `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escaped(title)} · Shoresh</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="${up}page.css" />
    ${PRELOADED.map((file) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${up}${file}" />`).join("\n    ")}`;

/** At the bottom of every page, small and quiet, and the only thing the trial says about itself. */
const PREVIEW = `<footer class="preview"><p>This is a preview</p></footer>`;

function choicePage(camps: readonly TrialCamp[]): string {
  const choices = camps
    .map(({ key, name, camp }) => {
      return `<li>
          <a class="scheduler-item choice" href="${key}/">
            <span class="choice-name">${escaped(name)}</span>
            <span class="choice-size"><b>${String(camp.groups.length)}</b> Groups · <b>${String(camp.activities.length)}</b> Activities</span>
          </a>
        </li>`;
    })
    .join("\n        ");
  return `<!doctype html>
<html lang="en">
  <head>
    ${HEAD("Choose a Camp", "")}
  </head>
  <body>
    <main class="choosing">
      <h1>Choose a Camp</h1>
      <ul class="choices">
        ${choices}
      </ul>
    </main>
    ${PREVIEW}
  </body>
</html>
`;
}

function campPage({ key, name, camp }: TrialCamp): string {
  // Which week the page opens is on the page, so each camp is a file of its own.
  const { season, program, week } = {
    season: camp.season.id,
    program: camp.program.id,
    week: camp.week.id
  };
  return `<!doctype html>
<html lang="en" data-camp="${escaped(key)}" data-season="${escaped(season)}" data-program="${escaped(program)}" data-week="${escaped(week)}">
  <head>
    ${HEAD(name, "../")}
    <script src="../page.js" defer></script>
  </head>
  <body>
    <nav class="trial-bar">
      <a class="scheduler-item" href="../">All Camps</a>
    </nav>
    <main id="week"></main>
    <p id="said" class="assistive-text" role="status"></p>
    <noscript>Shoresh needs JavaScript turned on in this browser.</noscript>
    ${PREVIEW}
  </body>
</html>
`;
}

/** The headers a static host gives every file under the base path: the real page's own. */
export function headersFor(base: string): string {
  const all: Record<string, string> = {
    "content-security-policy": POLICY,
    "x-frame-options": "DENY",
    ...HEADERS
  };
  return `${base}/*\n${Object.entries(all)
    .map(([name, value]) => `  ${name}: ${value}`)
    .join("\n")}\n`;
}

export async function buildTrial(base = DEFAULT_BASE): Promise<void> {
  if (!/^\/[\w-]+(?:\/[\w-]+)*$/.test(base)) {
    throw new Error(`"${base}" is not a path such as /try`);
  }
  rmSync(BUILT, { recursive: true, force: true });
  const out = path.join(BUILT, base);
  const put = (file: string, content: string | Uint8Array): void => {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    writeFileSync(path.join(out, file), content);
  };
  const camps = trialCamps();
  put("index.html", choicePage(camps));
  for (const one of camps) {
    put(`${one.key}/index.html`, campPage(one));
    put(`camps/${one.key}.json`, one.text);
  }
  put(
    "page.css",
    await pageStyles(readFileSync(path.join(FOLDER, "trial/trial.css"), "utf8"))
  );
  put("page.js", await pageScript('import "./page.ts";', VARIANT));
  put(
    "core-worker.js",
    await pageScript('import "./core-worker.ts";', VARIANT)
  );
  put("engine.wasm", readFileSync(LIVE_CORE));
  for (const name of fonts().files) {
    put(name, contents(name));
  }
  for (const name of LICENCES) {
    put(`files/${name}`, contents(name));
  }
  writeFileSync(path.join(BUILT, "_headers"), headersFor(base));
}

if (process.argv[1] === import.meta.filename) {
  await buildTrial(process.argv[2]);
}
