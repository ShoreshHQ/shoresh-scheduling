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
import { HEADERS, POLICY } from "../src/page/policy.ts";
import {
  contents,
  fonts,
  LICENCES,
  coreForPage,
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
  /^(page\/(?!where\.)[\w-]+\.ts|\.\.\/force-app\/main\/default\/lwc\/dotField\/field\.js|trial\/(where|choice)\.ts|src\/core\/core\.ts|\.\.\/screens\/(records\/(?!web\.)|week\/)[\w-]+\.ts)$/;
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
export const escaped = (text: string): string =>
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

/** Today's tent, as the blank state draws it: read from its own file, so it is the same picture. */
const TENT = (/<svg[\s\S]*?<\/svg>/.exec(
  readFileSync(
    path.join(
      FOLDER,
      "../force-app/main/default/lwc/emptyState/emptyState.html"
    ),
    "utf8"
  )
) ?? [""])[0]
  .replace(/\s+/g, " ")
  .replace(/ class="empty-icon" data-id="empty-icon"/, ' class="empty-icon"');

/** What the choice offers: a made-up camp, or one with nothing in it yet, which has no size. */
type Choice = Pick<TrialCamp, "key" | "name"> & {
  readonly camp?: Pick<TrialCamp["camp"], "groups" | "activities">;
};

/** Where a camp is chosen. app/build.ts gives the same page, with a camp to start from blank. */
export function choicePage(
  camps: readonly Choice[],
  assets = "",
  /** One quiet line under the choices, for a page that has something to say before one is chosen. */
  note?: string,
  /** What only this preview's first page says of itself, for a deploy to tell it from any other page. */
  marker?: string
): string {
  const choices = camps
    .map(({ key, name, camp }) => {
      const size =
        camp === undefined
          ? ""
          : `
            <span class="choice-size"><b>${String(camp.groups.length)}</b> Groups · <b>${String(camp.activities.length)}</b> Activities</span>`;
      return `<li>
          <a class="scheduler-item choice" href="${key}/">
            <span class="choice-name">${escaped(name)}</span>${size}
          </a>
        </li>`;
    })
    .join("\n        ");
  return `<!doctype html>
<html lang="en">
  <head>
    ${HEAD("Choose a Camp", assets)}${
      marker === undefined
        ? ""
        : `
    <meta name="preview-of" content="${escaped(marker)}" />`
    }
    <script src="${assets}choice.js" defer></script>
  </head>
  <body>
    <main class="choosing">
      <div class="empty-state">
        ${TENT}
        <h1 class="empty-title">Choose a Camp</h1>
      </div>
      <ul class="choices">
        ${choices}
      </ul>${
        note === undefined
          ? ""
          : `
      <p class="starts-over" id="starts-over">${escaped(note)}</p>`
      }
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
export function headersFor(
  base: string,
  camps: readonly string[],
  /**
   * The app's files are all in one folder for each build (`/v/<build>/`), and never change once given
   * out: the one year's rule is for that folder alone, never for `/v/` at large, so a file missing for a
   * moment in a deploy is not remembered as missing. An update that keeps the build before it (the
   * preview, skills/put-trial-online) names both: one rule each, never more than the builds given.
   */
  build?: string | readonly string[]
): string {
  const all: Record<string, string> = {
    "content-security-policy": POLICY,
    "x-frame-options": "DENY",
    ...HEADERS
  };
  const every = `${base}/*\n${Object.entries(all)
    .map(([name, value]) => `  ${name}: ${value}`)
    .join("\n")}\n`;
  // The pages only, one rule each: Cloudflare must add no script to a page. Not on every file, which
  // would stop it compressing the core.
  const pages = [`${base}/`, ...camps.map((key) => `${base}/${key}/`)];
  const builds = build === undefined ? [] : [build].flat();
  const kept = builds
    .map(
      (one) =>
        `\n${base}/v/${one}/*\n  cache-control: public, max-age=31536000, immutable\n`
    )
    .join("");
  return `${every}${kept}${pages.map((page) => `\n${page}\n  cache-control: public, max-age=0, must-revalidate, no-transform\n`).join("")}`;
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
  put("choice.js", await pageScript('import "../trial/choice.ts";', VARIANT));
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
  put("engine.wasm", coreForPage());
  for (const name of fonts().files) {
    put(name, contents(name));
  }
  for (const name of LICENCES) {
    put(`files/${name}`, contents(name));
  }
  writeFileSync(
    path.join(BUILT, "_headers"),
    headersFor(
      base,
      camps.map(({ key }) => key)
    )
  );
}

if (process.argv[1] === import.meta.filename) {
  await buildTrial(process.argv[2]);
}
