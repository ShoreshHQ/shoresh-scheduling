/**
 * An update of the online preview keeps the build that is live beside the new one, so a page that
 * names the old build still finds its files while Cloudflare's machines catch up with each other
 * (skills/put-trial-online, part F). Only the one build before is kept, never more.
 *
 * The old build's files come from a kept copy of what was last put online (`remember`), and are
 * trusted only as far as they check: a build's name is a hash of its files (`nameOf`), so a copy
 * whose files hash to the name the live page gives is exactly the bytes that were built. A missing or
 * altered copy stops the update with a sentence, never goes on.
 *
 *   node keep-last.ts check <kept>                                  prints the kept build's name
 *   node keep-last.ts stage <upload> <kept|-> <out> <new|old>        lays out what an upload holds
 *   node keep-last.ts remember <upload> <kept>                      keeps the upload's build for next time
 *
 * `<upload>` is what `npm run app:online` made. `stage` makes `<out>` hold the pages of `new` (the
 * upload's) or `old` (the kept copy's), both builds' files, and rules that name both. With `-` for the
 * kept copy there is nothing before (a first deploy): the upload is laid out as it is.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { headersFor } from "../build/trial.ts";
import { nameOf } from "./build.ts";
import { BUILD_ID } from "./page/assets.ts";

/** Cloudflare's limits for a Worker's static files on the free plan (the same on paid, for one file). */
export const MOST_FILES = 20_000;
export const BIGGEST_FILE = 25 * 1024 * 1024;

/** A sentence for the person deploying: what is wrong and what to do. */
export class Refusal extends Error {}

const BUILD_NAME = /^[0-9a-f]{12}$/;
/** The files that carry the build's name (build.ts puts it in them), which are put back to hash them. */
const NAMED = /\.(?:js|css|html|txt|json)$/;

const filesIn = (folder: string, from = folder): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
    one.isDirectory()
      ? filesIn(path.join(folder, one.name), from)
      : [
          path
            .relative(from, path.join(folder, one.name))
            .split(path.sep)
            .join("/")
        ]
  );

/** The builds' folders under `v/` of an upload or a kept copy. */
function buildsIn(root: string): string[] {
  const at = path.join(root, "v");
  return existsSync(at) ? readdirSync(at).sort() : [];
}

/**
 * The one build in a folder, checked: its name is the hash of its files (with its name taken out of
 * the scripts and styles again, as `nameOf` saw them when the build was made).
 */
export function checkedBuild(root: string, what: string): string {
  const builds = buildsIn(root);
  const [id, ...more] = builds;
  if (id === undefined || more.length > 0 || !BUILD_NAME.test(id)) {
    throw new Refusal(
      `${what} should hold exactly one build's folder under v/, and holds ${
        builds.length === 0 ? "none" : builds.join(", ")
      }.`
    );
  }
  const folder = path.join(root, "v", id);
  const files = new Map<string, string | Uint8Array>();
  for (const file of filesIn(folder)) {
    const bytes = readFileSync(path.join(folder, file));
    files.set(
      file,
      NAMED.test(file)
        ? bytes.toString("utf8").replaceAll(id, BUILD_ID)
        : new Uint8Array(bytes)
    );
  }
  if (nameOf(files) !== id) {
    throw new Refusal(
      `${what}'s files for build ${id} are not the files that build was made of (they are missing one, have one more, or one was changed), so they are not trusted.`
    );
  }
  return id;
}

/** The camps' page folders of an upload or a kept copy: every folder with an index.html but `v`. */
function campsOf(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter(
      (one) =>
        one.isDirectory() &&
        one.name !== "v" &&
        existsSync(path.join(root, one.name, "index.html"))
    )
    .map((one) => one.name)
    .sort();
}

/**
 * The camps' pages in the order the build's own `_headers` gives them (the build's order, not the alphabet's),
 * checked to be the camps there are pages for, and the rules to be the ones for its one build.
 */
function campOrder(root: string, id: string, what: string): string[] {
  const file = path.join(root, "_headers");
  if (!existsSync(file)) {
    throw new Refusal(`${what} has no _headers.`);
  }
  const text = readFileSync(file, "utf8");
  const order = [...text.matchAll(/^\/([^/\n]+)\/$/gm)].map(
    ([, one = ""]) => one
  );
  if (
    order.slice().sort().join() !== campsOf(root).join() ||
    text !== headersFor("", order, id)
  ) {
    throw new Refusal(
      `${what}'s _headers are not the rules for its one build.`
    );
  }
  return order;
}

/** The pages (the choice and each camp's) are copied from one folder to another, and no more. */
function copyPages(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  cpSync(path.join(from, "index.html"), path.join(to, "index.html"));
  for (const camp of campsOf(from)) {
    mkdirSync(path.join(to, camp), { recursive: true });
    cpSync(
      path.join(from, camp, "index.html"),
      path.join(to, camp, "index.html")
    );
  }
}

/** Every page of a folder names its own build's folder and no other build's. */
function checkPagesName(root: string, id: string, what: string): void {
  const pages = ["index.html", ...campsOf(root).map((c) => `${c}/index.html`)];
  for (const page of pages) {
    const named = new Set(
      [
        ...readFileSync(path.join(root, page), "utf8").matchAll(
          /v\/([0-9a-f]{12})\//g
        )
      ].map(([, one = ""]) => one)
    );
    if (named.size !== 1 || !named.has(id)) {
      throw new Refusal(
        `${what}'s page ${page} names ${[...named].join(", ") || "no build"}, not only build ${id}.`
      );
    }
  }
}

/** The kept copy, checked: pages that name its build only, and a build whose files hash to its name. */
export function checkedKept(kept: string): string {
  if (
    !existsSync(path.join(kept, "index.html")) ||
    buildsIn(kept).length === 0
  ) {
    throw new Refusal(
      `There is no kept copy of the build that is live (looked in ${kept}). Build the commit that is live now (npm run app:online), copy trial/built-app there (without _headers), then try again.`
    );
  }
  const id = checkedBuild(kept, "The kept copy");
  checkPagesName(kept, id, "The kept copy");
  campOrder(kept, id, "The kept copy");
  return id;
}

function checkLimits(out: string): void {
  const files = filesIn(out);
  if (files.length > MOST_FILES) {
    throw new Refusal(
      `Both builds together are ${String(files.length)} files, more than the ${String(MOST_FILES)} a Worker may hold.`
    );
  }
  for (const file of files) {
    if (statSync(path.join(out, file)).size > BIGGEST_FILE) {
      throw new Refusal(
        `${file} is larger than the 25 MiB a Worker's file may be.`
      );
    }
  }
}

/**
 * Lays `out` out for Wrangler: the pages of `pages` (the upload's new ones, or the kept copy's old
 * ones), the new build's folder, the kept build's folder, and a `_headers` that names both builds.
 */
export function stage(
  upload: string,
  kept: string | undefined,
  out: string,
  pages: "new" | "old"
): { added: string | undefined; id: string } {
  const id = checkedBuild(upload, "The upload");
  checkPagesName(upload, id, "The upload");
  const newCamps = campOrder(upload, id, "The upload");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const old = kept === undefined ? undefined : checkedKept(kept);
  const before = old === id ? undefined : old;
  if (pages === "old" && (kept === undefined || before === undefined)) {
    throw new Refusal(
      "There is no earlier build whose pages could stay, so there is nothing to stage first."
    );
  }
  cpSync(path.join(upload, "v", id), path.join(out, "v", id), {
    recursive: true
  });
  if (before !== undefined && kept !== undefined) {
    cpSync(path.join(kept, "v", before), path.join(out, "v", before), {
      recursive: true
    });
  }
  const from = pages === "old" && kept !== undefined ? kept : upload;
  copyPages(from, out);
  const camps =
    pages === "old" && kept !== undefined
      ? campOrder(kept, before ?? id, "The kept copy")
      : newCamps;
  writeFileSync(
    path.join(out, "_headers"),
    headersFor("", camps, before === undefined ? [id] : [id, before])
  );
  // Never more than the new build and the one before it, and the pages name one of them.
  const here = buildsIn(out);
  const expected = (before === undefined ? [id] : [id, before]).sort();
  if (here.join() !== expected.join()) {
    throw new Refusal(
      `The upload holds builds ${here.join(", ")}, not ${expected.join(", ")}.`
    );
  }
  checkPagesName(
    out,
    pages === "old" && before !== undefined ? before : id,
    "The upload"
  );
  checkLimits(out);
  return { added: before, id };
}

/** Keeps the upload's pages and build, and only those, as the copy the next update trusts. */
export function remember(upload: string, kept: string): void {
  const id = checkedBuild(upload, "The upload");
  checkPagesName(upload, id, "The upload");
  const next = `${kept}.next`;
  rmSync(next, { recursive: true, force: true });
  copyPages(upload, next);
  cpSync(path.join(upload, "v", id), path.join(next, "v", id), {
    recursive: true
  });
  cpSync(path.join(upload, "_headers"), path.join(next, "_headers"));
  campOrder(next, id, "The upload");
  rmSync(kept, { recursive: true, force: true });
  mkdirSync(path.dirname(kept), { recursive: true });
  renameSync(next, kept);
}

function main(argv: readonly string[]): void {
  const [command, a = "", b = "", c = "", d = ""] = argv;
  if (command === "check" && a !== "") {
    console.log(checkedKept(a));
  } else if (command === "stage" && d !== "" && (d === "new" || d === "old")) {
    const { added, id } = stage(a, b === "-" ? undefined : b, c, d);
    console.log(`${id} ${added ?? "-"}`);
  } else if (command === "remember" && b !== "") {
    remember(a, b);
  } else {
    throw new Refusal(
      "Use: check <kept> | stage <upload> <kept|-> <out> <new|old> | remember <upload> <kept>"
    );
  }
}

if (process.argv[1] === import.meta.filename) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}
