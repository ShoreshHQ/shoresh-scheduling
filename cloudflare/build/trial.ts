/**
 * What the preview's first page is made of (app/build.ts): the choice of camp, and the headers a static
 * host gives every file, which are the real page's own.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { HEADERS, POLICY } from "../src/page/policy.ts";
import type { TrialCamp } from "./trial-camps.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
export const DEFAULT_BASE = "/try";

/**
 * What may be in the choice's script: the page's files, its own (trial/choice.ts), and what screens
 * share but the records behind a web address (`web.ts`).
 */
export const CHOICE_ALLOWED =
  /^(page\/[\w-]+\.ts|\.\.\/force-app\/main\/default\/lwc\/dotField\/field\.js|trial\/choice\.ts|src\/core\/core\.ts|\.\.\/screens\/(records\/(?!web\.)|week\/)[\w-]+\.ts)$/;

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

/** At the bottom of every page, small and quiet, and the only thing the preview says about itself. */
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

/** Where a camp is chosen. */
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
