/**
 * Makes the page's files (page/) into the one file the Worker carries, page/built/page.bin, which
 * src/page.ts reads.
 * `npm run page` runs it; `npm run dev`, the tests and the measuring do it themselves.
 *
 * How the page looks has one source, today's screens: their tokens, their styles for the grid, the
 * rail, the counter and the progress bar, and their fonts are read from force-app as they are.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build, transform } from "esbuild";
import { pack, type PageFile } from "../src/packed.ts";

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
export const BUILT = path.join(PAGE, "built/page.bin");

/** Today's styles the page takes, and what stands for each component's own element. */
const STYLES: readonly (readonly [file: string, host: string])[] = [
  ["tokens", ":root"],
  ["scheduleScreen", ".week-editor"],
  ["weekEditor", ".week-editor"],
  ["generatedSchedule", ".week-editor"],
  ["scheduleGrid", ".week-grid"],
  ["railPop", ".rail-pop"],
  ["weekChecks", ".week-checks"]
];
const SCRIPT = "text/javascript; charset=utf-8";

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
 * share. Everything else stays out of a browser, this computer's stand-ins (local/) above all.
 */
const ALLOWED =
  /^(page\/[\w-]+\.ts|src\/core\.ts|\.\.\/screens\/(records|week)\/[\w-]+\.ts)$/;
/** What esbuild calls the code it is given here. */
const GIVEN = "<stdin>";

/** A script for the page, made from this code, which is read as if it were in page/. */
export async function pageScript(code: string): Promise<Uint8Array> {
  const { metafile, outputFiles } = await build({
    absWorkingDir: FOLDER,
    stdin: { contents: code, resolveDir: PAGE },
    metafile: true,
    bundle: true,
    format: "iife",
    target: "es2024",
    minify: true,
    write: false
  });
  const others = Object.keys(metafile.inputs).filter(
    (file) => file !== GIVEN && !ALLOWED.test(file)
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

const contents = (file: string): Buffer => readFileSync(path.join(FONTS, file));

export async function buildPage(): Promise<void> {
  const fonts = contents("fonts.css").toString();
  const styles = STYLES.map(([name, host]) => todays(name, host));
  const refusal = await small(todays("tokens", ":root") + own("refusal.css"));
  // The policy allows this one style by the hash of exactly what is between its tags.
  const refusalPage = own("refusal.html").replace(
    /<style>[^]*<\/style>/,
    () => `<style>${refusal}</style>`
  );
  const file = (
    address: string,
    type: string,
    content: Uint8Array | string
  ): PageFile => {
    const body = new Uint8Array(Buffer.from(content));
    const hash = createHash("sha256").update(body).digest("base64url");
    return { address, type, etag: `"${hash}"`, body };
  };
  const packed = pack({
    files: [
      file("/", "text/html; charset=utf-8", own("index.html")),
      file(
        "/page.css",
        "text/css; charset=utf-8",
        await small([fonts, ...styles, own("page.css")].join("\n"))
      ),
      file("/page.js", SCRIPT, await pageScript('import "./page.ts";')),
      file(
        "/core-worker.js",
        SCRIPT,
        await pageScript('import "./core-worker.ts";')
      ),
      file("/engine.wasm", "application/wasm", readFileSync(LIVE_CORE)),
      ...[...fonts.matchAll(/url\("(files\/[\w-]+\.woff2)"\)/g)].map(
        ([, name = ""]) => file(`/${name}`, "font/woff2", contents(name))
      ),
      // The fonts' licence goes wherever they do.
      ...["OFL-Inter.txt", "OFL-JetBrainsMono.txt"].map((name) =>
        file(`/files/${name}`, "text/plain; charset=utf-8", contents(name))
      )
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
  await buildPage();
}
