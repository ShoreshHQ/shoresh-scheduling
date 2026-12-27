/**
 * The update that keeps the build before it (cloudflare/app/keep-last.ts): what an upload holds, that the
 * old build's files are the same bytes, and what stops it. Nothing here touches an account or the network.
 */
import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  BIGGEST_FILE,
  checkedKept,
  MOST_FILES,
  Refusal,
  remember,
  stage
} from "../app/keep-last.ts";
import { headersFor } from "../build/trial.ts";
import { CAMPS, makeBuild } from "./keep-build.ts";

let dir: string;
let upload: string;
let kept: string;
let out: string;
let oldId: string;
let newId: string;

const tree = (root: string, from = root): Record<string, string> =>
  Object.fromEntries(
    readdirSync(root, { withFileTypes: true }).flatMap((one) =>
      one.isDirectory()
        ? Object.entries(tree(path.join(root, one.name), from))
        : [
            [
              path.relative(from, path.join(root, one.name)),
              readFileSync(path.join(root, one.name)).toString("base64")
            ]
          ]
    )
  );
const refuses = (why: RegExp, run: () => unknown): void => {
  assert.throws(run, (error) => {
    assert.ok(error instanceof Refusal, String(error));
    assert.match(error.message, why);
    return true;
  });
};
const builds = (root: string): string[] => readdirSync(path.join(root, "v"));

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "keep-last-"));
  upload = path.join(dir, "upload");
  kept = path.join(dir, "kept");
  out = path.join(dir, "out");
  // What is live now, kept from its upload; and the new build, as `npm run app:online` made it.
  const was = path.join(dir, "was");
  oldId = makeBuild(was, "old");
  remember(was, kept);
  newId = makeBuild(upload, "new");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the upload of an update", () => {
  it("holds both builds, the new pages, and rules that name both, and nothing else", () => {
    const done = stage(upload, kept, out, "new");
    assert.deepEqual(done, { added: oldId, id: newId });
    assert.deepEqual(builds(out).sort(), [newId, oldId].sort());
    assert.deepEqual(readdirSync(out).sort(), [
      "_headers",
      "blank",
      "index.html",
      "small",
      "v"
    ]);
    assert.equal(
      readFileSync(path.join(out, "_headers"), "utf8"),
      headersFor("", CAMPS, [newId, oldId])
    );
    for (const page of ["index.html", ...CAMPS.map((c) => `${c}/index.html`)]) {
      const html = readFileSync(path.join(out, page), "utf8");
      assert.ok(html.includes(`v/${newId}/`), page);
      assert.ok(!html.includes(oldId), page);
    }
  });

  it("has the old build's files as the same bytes that were kept, and the new build's as built", () => {
    stage(upload, kept, out, "new");
    assert.deepEqual(
      tree(path.join(out, "v", oldId)),
      tree(path.join(kept, "v", oldId))
    );
    assert.deepEqual(
      tree(path.join(out, "v", newId)),
      tree(path.join(upload, "v", newId))
    );
  });

  it("has the old pages when the first of two steps is asked for, with both builds' files", () => {
    stage(upload, kept, out, "old");
    assert.deepEqual(builds(out).sort(), [newId, oldId].sort());
    for (const page of ["index.html", ...CAMPS.map((c) => `${c}/index.html`)]) {
      assert.equal(
        readFileSync(path.join(out, page), "utf8"),
        readFileSync(path.join(kept, page), "utf8"),
        page
      );
    }
    assert.equal(
      readFileSync(path.join(out, "_headers"), "utf8"),
      headersFor("", CAMPS, [newId, oldId])
    );
  });

  it("is the upload as it is when nothing is live yet (a first deploy)", () => {
    const done = stage(upload, undefined, out, "new");
    assert.deepEqual(done, { added: undefined, id: newId });
    assert.deepEqual(tree(out), tree(upload));
    refuses(/nothing to stage first/, () =>
      stage(upload, undefined, out, "old")
    );
  });

  it("keeps one build when the new one is the one that is live", () => {
    rmSync(kept, { recursive: true });
    remember(upload, kept);
    assert.deepEqual(stage(upload, kept, out, "new"), {
      added: undefined,
      id: newId
    });
    assert.deepEqual(builds(out), [newId]);
  });

  it("drops the oldest at the third update: only the new build and the one before it", () => {
    stage(upload, kept, out, "new");
    remember(upload, kept);
    assert.deepEqual(builds(kept), [newId]);
    const third = path.join(dir, "third");
    const thirdId = makeBuild(third, "third");
    stage(third, kept, out, "new");
    assert.deepEqual(builds(out).sort(), [newId, thirdId].sort());
    assert.ok(!existsSync(path.join(out, "v", oldId)));
    assert.equal(
      readFileSync(path.join(out, "_headers"), "utf8"),
      headersFor("", CAMPS, [thirdId, newId])
    );
  });

  it("is not made of an upload with two builds, or with rules that are not for its one build", () => {
    cpSync(path.join(kept, "v", oldId), path.join(upload, "v", oldId), {
      recursive: true
    });
    refuses(/exactly one build's folder/, () =>
      stage(upload, kept, out, "new")
    );
    rmSync(path.join(upload, "v", oldId), { recursive: true });
    writeFileSync(
      path.join(upload, "_headers"),
      headersFor("", CAMPS, [newId, oldId])
    );
    refuses(/_headers are not the rules for its one build/, () =>
      stage(upload, kept, out, "new")
    );
  });

  it("is refused when the pages name another build than the folder it holds", () => {
    const page = path.join(upload, "small/index.html");
    writeFileSync(page, readFileSync(page, "utf8").replaceAll(newId, oldId));
    refuses(/small\/index\.html names/, () => stage(upload, kept, out, "new"));
  });

  it("is refused when it would hold more files than a Worker may, or a file that is too big", () => {
    const big = path.join(dir, "big");
    makeBuild(big, "big", { extra: MOST_FILES });
    refuses(/more than the 20000 a Worker may hold/, () =>
      stage(big, kept, out, "new")
    );
    makeBuild(big, "big", { big: BIGGEST_FILE + 1 });
    refuses(/big\.bin is larger than the 25 MiB/, () =>
      stage(big, kept, out, "new")
    );
    makeBuild(big, "big", { big: BIGGEST_FILE });
    assert.equal(stage(big, kept, out, "new").added, oldId);
  });
});

describe("a kept copy that can't be trusted stops the update, with a sentence, and the upload is not made", () => {
  const stops = (why: RegExp): void => {
    refuses(why, () => stage(upload, kept, out, "new"));
    refuses(why, () => checkedKept(kept));
    assert.ok(
      !existsSync(path.join(out, "v", oldId)),
      "nothing of the old build went into the upload"
    );
  };

  it("is missing", () => {
    rmSync(kept, { recursive: true });
    stops(/There is no kept copy of the build that is live/);
  });

  it("is empty of builds", () => {
    rmSync(path.join(kept, "v"), { recursive: true });
    stops(/There is no kept copy/);
  });

  it("has a file changed by a byte, in a script or in the engine", () => {
    for (const file of ["app.js", "engine.wasm"]) {
      const at = path.join(kept, "v", oldId, file);
      const was = readFileSync(at);
      appendFileSync(at, " ");
      stops(/not the files that build was made of/);
      writeFileSync(at, was);
    }
    assert.equal(checkedKept(kept), oldId);
  });

  it("lacks a file", () => {
    unlinkSync(path.join(kept, "v", oldId, "licences.txt"));
    stops(/not the files that build was made of/);
  });

  it("has a file more", () => {
    writeFileSync(path.join(kept, "v", oldId, "extra.js"), "x");
    stops(/not the files that build was made of/);
  });

  it("has a file renamed", () => {
    cpSync(
      path.join(kept, "v", oldId, "app.css"),
      path.join(kept, "v", oldId, "other.css")
    );
    unlinkSync(path.join(kept, "v", oldId, "app.css"));
    stops(/not the files that build was made of/);
  });

  it("holds two builds", () => {
    cpSync(path.join(upload, "v", newId), path.join(kept, "v", newId), {
      recursive: true
    });
    stops(/exactly one build's folder/);
  });

  it("has pages that name another build", () => {
    const page = path.join(kept, "index.html");
    writeFileSync(page, readFileSync(page, "utf8").replaceAll(oldId, newId));
    stops(/names/);
  });
});
