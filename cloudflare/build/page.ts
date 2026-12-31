/**
 * Makes the page's files (page/) into the one file the Worker carries, page/built/page.bin, which
 * src/page/page.ts reads.
 * `npm run page` runs it; `npm run dev`, the tests and the measuring do it themselves.
 *
 * It carries two pages: the one-week page (page/) at `/`, and the whole app (../app, `campSite`) at
 * `/app/`.
 *
 * How the page looks has one source, today's screens: their tokens, their styles for the grid, the
 * rail, the counter and the progress bar, and their fonts are read from force-app as they are.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build, transform } from "esbuild";
import { pack, type PageFile } from "../src/page/packed.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
const PAGE = path.join(FOLDER, "page");
const REPO = path.resolve(FOLDER, "..");
const LWC = path.join(REPO, "force-app/main/default/lwc");
const FONTS = path.join(REPO, "force-app/main/default/staticresources/Fonts");
/** The core that says how a Generate is going (core/engine/src/wasm.rs, `live`). */
export const LIVE_CORE = path.join(
  REPO,
  "core/target/live/wasm32-unknown-unknown/release/engine.wasm"
);

/** The core, refused if it names a folder of whoever built it (it is public, and so is this page). */
export function coreForPage(): Buffer {
  const core = readFileSync(LIVE_CORE);
  if (/\/(?:Users|home)\//.test(core.toString("latin1"))) {
    throw new Error(
      "The core names a folder of whoever built it. Build it with core/build-wasm.sh."
    );
  }
  return core;
}
export const BUILT = path.join(PAGE, "built/page.bin");

/** Today's styles the page takes, and what stands for each component's own element. */
const STYLES: readonly (readonly [file: string, host: string])[] = [
  ["tokens", ":root"],
  ["scheduleScreen", ".week-editor"],
  ["weekEditor", ".week-editor"],
  ["generatedSchedule", ".week-editor"],
  ["scheduleGrid", ".week-grid"],
  ["railPop", ".rail-pop"],
  ["weekChecks", ".week-checks"],
  // The blank state, and the living dot field it sits on (page/dot-field.ts).
  ["emptyState", ".empty-state"],
  ["dotField", ".field"]
];
const SCRIPT = "text/javascript; charset=utf-8";

/** What a browser is told each kind of file is, by how its name ends. */
export const KINDS: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": SCRIPT,
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".woff2": "font/woff2",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

/** An address's kind; a folder's is its page. A kind never said here stops the build. */
function kindOf(address: string): string {
  const kind = KINDS[address.endsWith("/") ? ".html" : path.extname(address)];
  if (kind === undefined) {
    throw new Error(`Nothing says what kind of file ${address} is.`);
  }
  return kind;
}

/** The whole app, built once in a process: its build takes far longer than the rest here. */
let app: Promise<ReadonlyMap<string, string | Uint8Array>> | undefined;

function todays(name: string, host: string): string {
  return (
    readFileSync(path.join(LWC, name, `${name}.css`), "utf8")
      // Each is named above, once; a component imports the ones it needs.
      .replace(/^@import "c\/\w+";$/gm, "")
      .replaceAll(":host", host)
  );
}

const own = (name: string): string =>
  readFileSync(path.join(PAGE, name), "utf8");

async function small(css: string): Promise<string> {
  return (await transform(css, { loader: "css", minify: true })).code;
}

/**
 * What may be in a script of the page's: its own files, the doorway to the core, and what screens
 * share. Everything else stays out of a browser, this computer's stand-ins (local/) above all, and
 * so does what keeps a camp's records in a visitor's browser (the open trial's, build/trial.ts).
 */
const ALLOWED =
  /^(page\/[\w-]+\.ts|\.\.\/force-app\/main\/default\/lwc\/dotField\/field\.js|src\/core\/core\.ts|\.\.\/screens\/(records\/(?!in-browser\.)|week\/)[\w-]+\.ts)$/;
/** What esbuild calls the code it is given here. */
const GIVEN = "<stdin>";

/** What else makes a script of the page: another set that may be in it, and files put in place of others. */
export interface Variant {
  readonly allowed: RegExp;
  /** An import, as written in the page's files, and the file that stands in for it. */
  readonly instead: Readonly<Record<string, string>>;
}

/** A script for the page, made from this code, which is read as if it were in page/. */
export async function pageScript(
  code: string,
  { allowed, instead }: Variant = { allowed: ALLOWED, instead: {} }
): Promise<Uint8Array> {
  const { metafile, outputFiles } = await build({
    absWorkingDir: FOLDER,
    stdin: { contents: code, resolveDir: PAGE },
    metafile: true,
    bundle: true,
    format: "iife",
    target: "es2024",
    minify: true,
    write: false,
    plugins: [
      {
        name: "instead",
        setup: (host) => {
          host.onResolve(
            { filter: /^\.\/[\w-]+\.ts$/ },
            ({ path: asked, importer }) => {
              const stands =
                instead[
                  path.relative(
                    FOLDER,
                    path.resolve(path.dirname(importer), asked)
                  )
                ];
              return stands === undefined
                ? undefined
                : { path: path.join(FOLDER, stands) };
            }
          );
        }
      }
    ]
  });
  const others = Object.keys(metafile.inputs).filter(
    (file) => file !== GIVEN && !allowed.test(file)
  );
  if (others.length > 0) {
    throw new Error(`Not for the page: ${others.join(", ")}`);
  }
  const [file] = outputFiles;
  if (file === undefined) {
    throw new Error("the page's script was not built");
  }
  return file.contents;
}

export const contents = (file: string): Buffer =>
  readFileSync(path.join(FONTS, file));

/** The fonts' own styles, and the font files and licences they go with. */
export function fonts(): { readonly css: string; readonly files: string[] } {
  const css = contents("fonts.css").toString();
  return {
    css,
    files: [...css.matchAll(/url\("(files\/[\w-]+\.woff2)"\)/g)].map(
      ([, name = ""]) => name
    )
  };
}
export const LICENCES = ["OFL-Inter.txt", "OFL-JetBrainsMono.txt"];

/** The page's styles: today's, then the page's own and any more. */
export async function pageStyles(...more: string[]): Promise<string> {
  return small(
    [
      fonts().css,
      ...STYLES.map(([name, host]) => todays(name, host)),
      own("page.css"),
      ...more
    ].join("\n")
  );
}

export async function buildPage(): Promise<void> {
  const refusal = await small(todays("tokens", ":root") + own("refusal.css"));
  // The policy allows this one style by the hash of exactly what is between its tags.
  const refusalPage = own("refusal.html").replace(
    /<style>[^]*<\/style>/,
    () => `<style>${refusal}</style>`
  );
  const file = (
    address: string,
    content: Uint8Array | string,
    type = kindOf(address)
  ): PageFile => {
    const body = new Uint8Array(Buffer.from(content));
    const hash = createHash("sha256").update(body).digest("base64url");
    return { address, type, etag: `"${hash}"`, body };
  };
  // Imported only here: the app's build takes this file's own parts.
  app ??= import("../app/build.ts").then(({ campSite }) => campSite());
  const packed = pack({
    files: [
      file("/", own("index.html")),
      file("/page.css", await pageStyles()),
      file("/page.js", await pageScript('import "./page.ts";')),
      file("/core-worker.js", await pageScript('import "./core-worker.ts";')),
      file("/engine.wasm", coreForPage()),
      ...fonts().files.map((name) => file(`/${name}`, contents(name))),
      // The fonts' licence goes wherever they do.
      ...LICENCES.map((name) => file(`/files/${name}`, contents(name))),
      ...[...(await app)].map(([address, content]) => file(address, content))
    ],
    refusal: {
      html: refusalPage,
      styleHash: createHash("sha256").update(refusal).digest("base64")
    }
  });
  mkdirSync(path.dirname(BUILT), { recursive: true });
  writeFileSync(BUILT, packed);
}

if (process.argv[1] === import.meta.filename) {
  // Not awaited here: the app's build (buildPage) imports this file, which must have finished loading.
  void buildPage();
}
