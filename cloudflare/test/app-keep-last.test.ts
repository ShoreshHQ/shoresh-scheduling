/**
 * The update that keeps the build before it (cloudflare/app/keep-last.ts): what an upload holds, that the
 * old build's files are the same bytes, and what stops it. Nothing here touches an account or the network.
 */
import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  BIGGEST_FILE,
  checkedKept,
  keptPath,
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

  it("refuses to update to the build that is already live, which would drop the old build early", () => {
    rmSync(kept, { recursive: true });
    remember(upload, kept);
    refuses(/already live/, () => stage(upload, kept, out, "new"));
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

  it("has no build left in it", () => {
    rmSync(path.join(kept, "v"), { recursive: true });
    stops(/not part of a kept copy/);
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

describe("the folder of the kept copy is only ever used when it is for one", () => {
  const precious = (): string => {
    const folder = path.join(dir, "precious");
    mkdirSync(folder);
    writeFileSync(path.join(folder, "precious.txt"), "keep me");
    return folder;
  };
  const stillThere = (folder: string): void => {
    assert.equal(
      readFileSync(path.join(folder, "precious.txt"), "utf8"),
      "keep me"
    );
  };

  it("is never emptied when it holds anything else: a stray file is a refusal, and nothing is deleted", () => {
    const folder = precious();
    refuses(/precious\.txt.*which is not part of a kept copy/, () => {
      remember(upload, folder);
    });
    refuses(/precious\.txt/, () => keptPath(folder));
    stillThere(folder);
    // A kept copy with something stray added is not used either, for an update or for the next keeping.
    writeFileSync(path.join(kept, "precious.txt"), "keep me");
    refuses(/not part of a kept copy/, () => checkedKept(kept));
    refuses(/not part of a kept copy/, () => stage(upload, kept, out, "new"));
    refuses(/not part of a kept copy/, () => {
      remember(upload, kept);
    });
    stillThere(kept);
    // Nor a folder inside of v/ or a camp's folder with more than its page.
    rmSync(path.join(kept, "precious.txt"));
    writeFileSync(path.join(kept, "small/notes.txt"), "x");
    refuses(/small/, () => keptPath(kept));
  });

  it("is a folder of its own: a relative path, the root, the home folder, a repository, or one with links to those, is refused", () => {
    refuses(/must be a full path/, () => keptPath("kept"));
    refuses(/root, the home folder or a repository/, () => keptPath("/"));
    const home = path.join(dir, "home");
    mkdirSync(home);
    const was = process.env["HOME"];
    process.env["HOME"] = home;
    try {
      refuses(/root, the home folder or a repository/, () => keptPath(home));
      refuses(/root, the home folder or a repository/, () => keptPath(dir));
      const link = path.join(dir, "link-to-home");
      symlinkSync(home, link);
      refuses(/root, the home folder or a repository/, () => keptPath(link));
      refuses(/root, the home folder or a repository/, () => {
        remember(upload, `${link}/`);
      });
    } finally {
      if (was === undefined) {
        delete process.env["HOME"];
      } else {
        process.env["HOME"] = was;
      }
    }
    const repo = path.resolve(import.meta.dirname, "../..");
    refuses(/root, the home folder or a repository/, () =>
      keptPath(path.join(repo, "cloudflare/trial/kept"))
    );
    refuses(/root, the home folder or a repository/, () => keptPath(repo));
    refuses(/root, the home folder or a repository/, () =>
      keptPath(path.join(dir, "some"), [path.join(dir, "some")])
    );
    // A link to a folder holding something else is judged by where it leads.
    const link = path.join(dir, "link-to-precious");
    symlinkSync(precious(), link);
    refuses(/precious\.txt/, () => {
      remember(upload, link);
    });
  });

  it("is never a small website of someone's: pages alone don't make a kept copy, and nothing of it is deleted", () => {
    const site = path.join(dir, "site");
    mkdirSync(path.join(site, "about"), { recursive: true });
    writeFileSync(path.join(site, "index.html"), "<html>mine</html>");
    writeFileSync(path.join(site, "about/index.html"), "<html>about</html>");
    refuses(
      /(index\.html, about|about, index\.html) but no _headers, pages and v\/<build>\/ together/,
      () => {
        remember(upload, site);
      }
    );
    refuses(/not part of a kept copy/, () => keptPath(site));
    refuses(/not part of a kept copy/, () => checkedKept(site));
    assert.equal(
      readFileSync(path.join(site, "index.html"), "utf8"),
      "<html>mine</html>"
    );
    assert.ok(existsSync(path.join(site, "about/index.html")));
    // The same for the copy left aside, but a copy still being made may have less.
    renameSyncOver(site, `${kept}.old`);
    rmSync(kept, { recursive: true });
    refuses(/not part of a kept copy/, () => keptPath(kept));
    rmSync(`${kept}.old`, { recursive: true });
    mkdirSync(`${kept}.next/small`, { recursive: true });
    writeFileSync(`${kept}.next/index.html`, "half");
    remember(upload, kept);
    assert.equal(checkedKept(kept), newId);
  });

  it("refuses a link that leads nowhere, before anything is made", () => {
    const hanging = path.join(dir, "hanging");
    symlinkSync(path.join(dir, "not-there"), hanging);
    refuses(/link that leads nowhere/, () => keptPath(hanging));
    refuses(/link that leads nowhere/, () => {
      remember(upload, hanging);
    });
    refuses(/link that leads nowhere/, () =>
      keptPath(path.join(hanging, "inside"))
    );
    assert.equal(existsSync(path.join(dir, "not-there")), false);
  });

  it("takes a missing or empty folder, with or without a last slash, and leaves one copy whole", () => {
    const fresh = path.join(dir, "fresh");
    remember(upload, `${fresh}/`);
    assert.deepEqual(
      readdirSync(dir).filter((one) => one.startsWith("fresh")),
      ["fresh"]
    );
    assert.deepEqual(builds(fresh), [newId]);
    assert.equal(checkedKept(fresh), newId);
    const empty = path.join(dir, "empty");
    mkdirSync(empty);
    remember(upload, `${empty}//`);
    assert.equal(checkedKept(empty), newId);
    // A second keeping, with a last slash, replaces the copy and leaves nothing beside it or inside it.
    const third = path.join(dir, "third");
    const thirdId = makeBuild(third, "third");
    remember(third, `${fresh}/`);
    assert.equal(checkedKept(fresh), thirdId);
    assert.deepEqual(builds(fresh), [thirdId]);
    assert.deepEqual(
      readdirSync(dir).filter((one) => one.startsWith("fresh")),
      ["fresh"]
    );
    assert.ok(
      !readdirSync(fresh).some(
        (one) => one.endsWith(".next") || one.endsWith(".old")
      )
    );
  });

  it("finds one whole copy again after a stop at any point of keeping a new one", () => {
    // Stopped after the old copy was moved aside and before the new one was moved in.
    renameSyncOver(kept, `${kept}.old`);
    assert.equal(existsSync(kept), false);
    assert.equal(checkedKept(kept), oldId);
    assert.equal(existsSync(`${kept}.old`), false);
    // Stopped while the new copy was being made: half a copy beside, the old one whole.
    mkdirSync(`${kept}.next/v`, { recursive: true });
    writeFileSync(`${kept}.next/index.html`, "half");
    assert.equal(checkedKept(kept), oldId);
    remember(upload, kept);
    assert.equal(checkedKept(kept), newId);
    assert.ok(!existsSync(`${kept}.next`) && !existsSync(`${kept}.old`));
    // Stopped after the new copy was moved in and before the old one was removed.
    cpSync(kept, `${kept}.old`, { recursive: true });
    assert.equal(checkedKept(kept), newId);
    remember(upload, kept);
    assert.ok(!existsSync(`${kept}.old`));
    // Something of someone else's called by the same name with .old is not touched.
    mkdirSync(`${kept}.old`);
    writeFileSync(`${kept}.old/precious.txt`, "keep me");
    refuses(/precious\.txt/, () => {
      remember(upload, kept);
    });
    stillThere(`${kept}.old`);
  });
});

/** Moves a folder to a name that is free. */
function renameSyncOver(from: string, to: string): void {
  cpSync(from, to, { recursive: true });
  rmSync(from, { recursive: true });
}

describe("what the kept copy is allowed to have changed since", () => {
  it("is not held to today's rules: its _headers only say which pages there are, and the new upload's must be today's", () => {
    const rules = path.join(kept, "_headers");
    writeFileSync(
      rules,
      `${readFileSync(rules, "utf8")}\n/extra/*\n  x-old-rule: yes\n`
    );
    assert.equal(checkedKept(kept), oldId);
    stage(upload, kept, out, "new");
    stage(upload, kept, out, "old");
    assert.equal(
      readFileSync(path.join(out, "_headers"), "utf8"),
      headersFor("", CAMPS, [newId, oldId]),
      "the first step puts today's rules on the old pages"
    );
    // The pages it names must still be the pages there are.
    writeFileSync(rules, headersFor("", ["small"], oldId));
    refuses(/_headers are not the rules/, () => checkedKept(kept));
    // And the new upload's own are held to today's, exactly.
    writeFileSync(
      path.join(upload, "_headers"),
      `${headersFor("", CAMPS, newId)}\n/extra/*\n  x: y\n`
    );
    refuses(/_headers are not the rules for its one build/, () =>
      stage(upload, kept, out, "new")
    );
  });
});

describe("what a build is made of", () => {
  it("is refused when a file still holds the build's placeholder name", () => {
    const at = path.join(kept, "v", oldId, "app.css");
    appendFileSync(at, " build-id-here");
    refuses(/placeholder name/, () => checkedKept(kept));
    refuses(/placeholder name/, () => stage(upload, kept, out, "new"));
  });

  it("leaves out the junk macOS leaves in a folder, and never copies it", () => {
    for (const at of [
      path.join(kept, ".DS_Store"),
      path.join(kept, "v/.DS_Store"),
      path.join(kept, "v", oldId, ".DS_Store"),
      path.join(kept, "small/.DS_Store"),
      path.join(upload, "v", newId, ".DS_Store"),
      path.join(upload, "v/.DS_Store")
    ]) {
      writeFileSync(at, "junk");
    }
    assert.equal(checkedKept(kept), oldId);
    stage(upload, kept, out, "new");
    const found = (root: string): string[] =>
      Object.keys(tree(root)).filter((one) => one.endsWith(".DS_Store"));
    assert.deepEqual(found(out), []);
    remember(upload, kept);
    assert.deepEqual(found(kept), []);
  });
});
