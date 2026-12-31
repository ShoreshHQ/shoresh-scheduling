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
 * The kept copy's folder is only ever used when it is missing, empty or holds nothing but a kept copy
 * (`keptPath`), so a folder of anything else, named by mistake, is never emptied.
 *
 *   node keep-last.ts safe <kept> [<repo>]                          refuses a folder that is not for a kept copy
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
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { headersFor } from "../build/trial.ts";
import { nameOf } from "./build.ts";
import { BUILD_ID } from "./page/assets.ts";

/** Cloudflare's limits for a Worker's static files on the free plan (the same on paid, for one file). */
export const MOST_FILES = 20_000;
export const BIGGEST_FILE = 25 * 1024 * 1024;

/** A sentence for the person deploying: what is wrong and what to do. */
export class Refusal extends Error {}

/** The words of each refusal that says which one it is. */
export const NO_KEPT_COPY = "There is no kept copy of the build that is live";
export const NOT_THOSE_FILES = "not the files that build was made of";
export const NOT_KEPT_COPY = "not part of a kept copy";
export const NOT_FULL_PATH = "must be a full path";
export const LEADS_NOWHERE = "link that leads nowhere";
export const NOT_OWN_FOLDER = "root, the home folder or a repository";
export const ONE_BUILD = "exactly one build's folder";
export const OTHER_RULES = "_headers are not the rules for its one build";

const BUILD_NAME = /^[0-9a-f]{12}$/;
/** The files that carry the build's name (build.ts puts it in them), which are put back to hash them. */
const NAMED = /\.(?:js|css|html|txt|json)$/;
/** macOS leaves these in any folder it has shown; they are never part of a build. */
const JUNK = ".DS_Store";
const COPY = {
  recursive: true,
  filter: (source: string): boolean => path.basename(source) !== JUNK
} as const;
const REPO = path.resolve(import.meta.dirname, "../..");

const filesIn = (folder: string, from = folder): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((one) => one.name !== JUNK)
    .flatMap((one) =>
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
  return existsSync(at)
    ? readdirSync(at)
        .filter((one) => one !== JUNK)
        .sort()
    : [];
}

const isLink = (at: string): boolean => {
  try {
    return lstatSync(at).isSymbolicLink();
  } catch {
    return false;
  }
};

/** A path with every link in it followed, as far as it exists (the rest is added on as written). */
function real(wanted: string): string {
  const rest: string[] = [];
  let at = path.resolve(wanted);
  while (!existsSync(at) && path.dirname(at) !== at) {
    if (isLink(at)) {
      throw new Refusal(
        `${at} is a ${LEADS_NOWHERE}, so it can't be used as a folder.`
      );
    }
    rest.unshift(path.basename(at));
    at = path.dirname(at);
  }
  return path.join(realpathSync(at), ...rest);
}

const inside = (inner: string, outer: string): boolean =>
  inner === outer || inner.startsWith(outer + path.sep);

/** What in a folder is not part of a kept copy (its pages, `_headers` and `v/<build>/`), if anything. */
function stray(folder: string, whole: boolean): string | undefined {
  if (!statSync(folder).isDirectory()) {
    return "something that is not a folder";
  }
  // A kept copy that is whole has `_headers` and a build; one being made (`.next`) may have less.
  const entries = readdirSync(folder).filter((one) => one !== JUNK);
  if (
    whole &&
    entries.length > 0 &&
    !(
      entries.includes("_headers") &&
      entries.includes("index.html") &&
      existsSync(path.join(folder, "v")) &&
      readdirSync(path.join(folder, "v")).some((one) => BUILD_NAME.test(one))
    )
  ) {
    return `${entries.join(", ")} but no _headers, pages and v/<build>/ together`;
  }
  for (const one of readdirSync(folder, { withFileTypes: true })) {
    const at = path.join(folder, one.name);
    if (one.name === JUNK) {
      continue;
    }
    if (
      one.isFile() &&
      (one.name === "index.html" || one.name === "_headers")
    ) {
      continue;
    }
    if (one.isDirectory() && one.name === "v") {
      const odd = readdirSync(at, { withFileTypes: true }).find(
        (build) =>
          build.name !== JUNK &&
          !(build.isDirectory() && BUILD_NAME.test(build.name))
      );
      if (odd === undefined) {
        continue;
      }
      return `v/${odd.name}`;
    }
    if (
      one.isDirectory() &&
      readdirSync(at, { withFileTypes: true }).every(
        (inner) =>
          inner.name === JUNK || (inner.isFile() && inner.name === "index.html")
      )
    ) {
      continue;
    }
    return one.name;
  }
  return undefined;
}

/**
 * The folder the kept copy lives in, judged and ready: absolute, with its links followed, not the
 * root, the home folder or anything in a repository, and missing, empty or holding only a kept copy.
 * A copy half moved by an earlier stop is put back. Anything else stops with a sentence, and nothing is
 * deleted or moved.
 */
export function keptPath(
  wanted: string,
  repos: readonly string[] = []
): string {
  if (!path.isAbsolute(wanted)) {
    throw new Refusal(
      `The folder for the kept copy (PREVIEW_KEEP) ${NOT_FULL_PATH}, and "${wanted}" is not.`
    );
  }
  const kept = real(wanted);
  const home = real(homedir());
  const where = [REPO, ...repos].map((one) => real(one));
  if (
    kept === path.parse(kept).root ||
    inside(home, kept) ||
    where.some((one) => inside(one, kept) || inside(kept, one))
  ) {
    throw new Refusal(
      `The folder for the kept copy (PREVIEW_KEEP) is ${kept}, which is the ${NOT_OWN_FOLDER}, or holds one. Name a folder of its own.`
    );
  }
  const old = `${kept}.old`;
  const next = `${kept}.next`;
  for (const one of [kept, old, next]) {
    const odd = existsSync(one) ? stray(one, one !== next) : undefined;
    if (odd !== undefined) {
      throw new Refusal(
        `${one} holds ${odd}, which is ${NOT_KEPT_COPY}, so it is not used or emptied. Name a folder of its own for PREVIEW_KEEP.`
      );
    }
  }
  // A stop between the two moves of `remember` leaves the whole old copy beside; it is put back.
  if (!existsSync(kept) && existsSync(old)) {
    renameSync(old, kept);
  }
  return kept;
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
      `${what} should hold ${ONE_BUILD} under v/, and holds ${
        builds.length === 0 ? "none" : builds.join(", ")
      }.`
    );
  }
  const folder = path.join(root, "v", id);
  const files = new Map<string, string | Uint8Array>();
  for (const file of filesIn(folder)) {
    const bytes = readFileSync(path.join(folder, file));
    if (NAMED.test(file) && bytes.toString("utf8").includes(BUILD_ID)) {
      throw new Refusal(
        `${what}'s file ${file} still holds the build's placeholder name, so it was not finished by the build.`
      );
    }
    files.set(
      file,
      NAMED.test(file)
        ? bytes.toString("utf8").replaceAll(id, BUILD_ID)
        : new Uint8Array(bytes)
    );
  }
  if (nameOf(files) !== id) {
    throw new Refusal(
      `${what}'s files for build ${id} are ${NOT_THOSE_FILES} (they are missing one, have one more, or one was changed), so they are not trusted.`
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
 * The camps' pages in the order the build's own `_headers` gives them (the build's order, not the
 * alphabet's), which must be the camps there are pages for. A new upload's rules must also be exactly
 * today's rules for its one build (`exact`); a kept copy's are only read, so a change in the rules
 * since it was kept never blocks an update.
 */
function campOrder(
  root: string,
  id: string,
  what: string,
  exact: boolean
): string[] {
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
    (exact && text !== headersFor("", order, id))
  ) {
    throw new Refusal(`${what}'s ${OTHER_RULES}.`);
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
export function checkedKept(
  wanted: string,
  repos: readonly string[] = []
): string {
  const kept = keptPath(wanted, repos);
  if (
    !existsSync(path.join(kept, "index.html")) ||
    buildsIn(kept).length === 0
  ) {
    throw new Refusal(
      `${NO_KEPT_COPY} (looked in ${kept}). Make it once: in a separate worktree at the commit that is live now, run npm ci in its cloudflare/ folder, build its core (core/build-wasm.sh --features live --target-dir target/live) and run npm run app:online in cloudflare/; then, from the checkout you deploy from, run: node <this checkout>/cloudflare/app/keep-last.ts remember <that worktree>/cloudflare/trial/built-app ${kept}`
    );
  }
  const id = checkedBuild(kept, "The kept copy");
  checkPagesName(kept, id, "The kept copy");
  campOrder(kept, id, "The kept copy", false);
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
 * ones), the new build's folder, the kept build's folder, and a `_headers` that names both builds
 * (today's rules, so the first step puts them on the old pages too).
 */
export function stage(
  upload: string,
  wantedKept: string | undefined,
  out: string,
  pages: "new" | "old"
): { added: string | undefined; id: string } {
  const id = checkedBuild(upload, "The upload");
  checkPagesName(upload, id, "The upload");
  const newCamps = campOrder(upload, id, "The upload", true);
  const kept = wantedKept === undefined ? undefined : keptPath(wantedKept);
  const old = kept === undefined ? undefined : checkedKept(kept);
  if (old === id) {
    throw new Refusal(
      `This build (${id}) is already live, so there is nothing to update. Build the new version first.`
    );
  }
  if (pages === "old" && (kept === undefined || old === undefined)) {
    throw new Refusal(
      "There is no earlier build whose pages could stay, so there is nothing to stage first."
    );
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(path.join(upload, "v", id), path.join(out, "v", id), COPY);
  if (old !== undefined && kept !== undefined) {
    cpSync(path.join(kept, "v", old), path.join(out, "v", old), COPY);
  }
  const from = pages === "old" && kept !== undefined ? kept : upload;
  copyPages(from, out);
  const camps =
    pages === "old" && kept !== undefined
      ? campOrder(kept, old ?? id, "The kept copy", false)
      : newCamps;
  const builds = old === undefined ? [id] : [id, old];
  writeFileSync(path.join(out, "_headers"), headersFor("", camps, builds));
  // Never more than the new build and the one before it, and the pages name one of them.
  const here = buildsIn(out);
  if (here.join() !== [...builds].sort().join()) {
    throw new Refusal(
      `The upload holds builds ${here.join(", ")}, not ${builds.join(", ")}.`
    );
  }
  checkPagesName(
    out,
    pages === "old" && old !== undefined ? old : id,
    "The upload"
  );
  checkLimits(out);
  return { added: old, id };
}

/**
 * Keeps the upload's pages and build, and only those, as the copy the next update trusts. The new copy is
 * made whole beside, the old one moved aside, the new one moved in, and only then the old one removed: a
 * stop at any point leaves one whole copy, which `keptPath` finds again.
 */
export function remember(upload: string, wantedKept: string): void {
  const kept = keptPath(wantedKept);
  const id = checkedBuild(upload, "The upload");
  checkPagesName(upload, id, "The upload");
  const next = `${kept}.next`;
  const old = `${kept}.old`;
  rmSync(next, { recursive: true, force: true });
  rmSync(old, { recursive: true, force: true });
  copyPages(upload, next);
  cpSync(path.join(upload, "v", id), path.join(next, "v", id), COPY);
  cpSync(path.join(upload, "_headers"), path.join(next, "_headers"));
  campOrder(next, id, "The upload", false);
  mkdirSync(path.dirname(kept), { recursive: true });
  if (existsSync(kept)) {
    renameSync(kept, old);
  }
  renameSync(next, kept);
  rmSync(old, { recursive: true, force: true });
}

function main(argv: readonly string[]): void {
  const [command, a = "", b = "", c = "", d = ""] = argv;
  if (command === "safe" && a !== "") {
    keptPath(a, b === "" ? [] : [b]);
  } else if (command === "check" && a !== "") {
    console.log(checkedKept(a));
  } else if (command === "stage" && d !== "" && (d === "new" || d === "old")) {
    const { added, id } = stage(a, b === "-" ? undefined : b, c, d);
    console.log(`${id} ${added ?? "-"}`);
  } else if (command === "remember" && b !== "") {
    remember(a, b);
  } else {
    throw new Refusal(
      "Use: safe <kept> [<repo>] | check <kept> | stage <upload> <kept|-> <out> <new|old> | remember <upload> <kept>"
    );
  }
}

// Run by its own path or through a link to it, but not when another file only imports it.
const started = process.argv[1] === undefined ? "" : real(process.argv[1]);
if (started === real(import.meta.filename)) {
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
