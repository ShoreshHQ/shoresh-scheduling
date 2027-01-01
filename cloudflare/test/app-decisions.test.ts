/**
 * What Greg decided about the preview that goes online (2026-12-25), each said once, in words a camp
 * person would check: what the first page offers and says, how long a chosen camp lives and what
 * does not end it, how big the made-up camps are, the ten-week limit that is the preview's alone,
 * and the address with nothing to sign in to or pay for. The browser walks (app/test) show the same on a real
 * screen; this is the part that needs no browser.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { appCamps, testCamps } from "../app/camps.ts";
import { buildApp, everythingButCamps, laidOut } from "../app/build.ts";
import {
  DAY,
  endDay,
  isDayOver,
  nameOf,
  STARTS_OVER
} from "../app/door/shared/tab.ts";
import { choicePage } from "../build/trial.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
const text = (...parts: string[]): string =>
  readFileSync(path.join(REPO, ...parts), "utf8");
const filesUnder = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
    one.isDirectory()
      ? filesUnder(path.join(folder, one.name))
      : [path.join(folder, one.name)]
  );

describe("the first page", () => {
  const page = choicePage(appCamps(), "v/x/");
  const links = [
    ...page.matchAll(
      /<a class="scheduler-item choice" href="([^"]+)">\s*<span class="choice-name">([^<]+)</g
    )
  ].map(([, to, name]) => [to, name]);

  it("offers Small, Medium and Start From Blank, in that order, and nothing else", () => {
    assert.deepEqual(links, [
      ["small/", "Small Camp"],
      ["medium/", "Medium Camp"],
      ["blank/", "Start From Blank"]
    ]);
  });

  it("says only 'This is a preview' at the bottom", () => {
    const footer = [...page.matchAll(/<footer[^>]*>([\s\S]*?)<\/footer>/g)];
    assert.equal(footer.length, 1);
    assert.equal(
      footer[0]?.[1]?.replace(/<[^>]+>/g, "").trim(),
      "This is a preview"
    );
  });

  it("says 'The preview starts over after a day.' on the page itself, every time, once, below the choices", () => {
    assert.equal(STARTS_OVER, "The preview starts over after a day.");
    const built = choicePage(appCamps(), "v/x/", STARTS_OVER);
    assert.equal(built.split(STARTS_OVER).length - 1, 1);
    assert.ok(
      built.indexOf(STARTS_OVER) >
        built.lastIndexOf('class="scheduler-item choice"') &&
        built.indexOf(STARTS_OVER) < built.indexOf("<footer"),
      "after the choices, before the footer"
    );
    // The choice's page alone has nothing to add, and another page says only the preview line.
    assert.ok(!choicePage(appCamps(), "v/x/").includes(STARTS_OVER));
  });

  it("is on the first page the build gives out, and on no other page of it", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "decisions-"));
    try {
      await buildApp(folder);
      const pages = filesUnder(folder).filter((one) => one.endsWith(".html"));
      assert.ok(pages.length > 3);
      for (const file of pages) {
        const words = readFileSync(file, "utf8").split(STARTS_OVER).length - 1;
        assert.equal(
          words,
          path.relative(folder, file) === "try/index.html" ? 1 : 0,
          file
        );
        assert.equal(
          (/<footer[^>]*>([\s\S]*?)<\/footer>/.exec(
            readFileSync(file, "utf8")
          ) ?? [])[1]
            ?.replace(/<[^>]+>/g, "")
            .trim(),
          "This is a preview"
        );
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("is not added a second time by the script for a visitor whose day is up", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "decisions-"));
    try {
      const id = await buildApp(folder);
      const choice = readFileSync(
        path.join(folder, "try/v", id, "choice.js"),
        "utf8"
      );
      assert.ok(
        !choice.includes(STARTS_OVER),
        "the page says it; the script only reads it out"
      );
      assert.ok(choice.includes("starts-over"), "and reads that one out");
      assert.ok(
        readFileSync(path.join(folder, "try/index.html"), "utf8").includes(
          "choice.js"
        )
      );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("how long a chosen camp lives", () => {
  let store: Record<string, string>;
  const keep = (camp: string, startedAgo: number): void => {
    store[nameOf(camp)] = JSON.stringify({
      id: camp,
      started: Date.now() - startedAgo
    });
  };
  beforeEach(() => {
    store = {};
    Object.defineProperties(store, {
      getItem: { value: (key: string) => store[key] ?? null },
      setItem: { value: (key: string, value: string) => (store[key] = value) },
      removeItem: {
        value: (key: string) => {
          Reflect.deleteProperty(store, key);
        }
      }
    });
    Object.assign(globalThis, {
      sessionStorage: store,
      location: { hash: "", pathname: "/" },
      history: { replaceState: (): void => undefined }
    });
  });
  afterEach(() => {
    mock.restoreAll();
  });

  it("is one day, as the clock says", () => {
    assert.equal(DAY, 24 * 60 * 60 * 1000);
  });

  it("is erased once a day has gone by from when it was chosen, and not a minute before", () => {
    keep("small", DAY - 60_000);
    keep("medium", DAY);
    assert.deepEqual(endDay(), [nameOf("medium")]);
    assert.ok(
      nameOf("small") in store,
      "a minute short of a day it is still there"
    );
    assert.ok(!(nameOf("medium") in store), "at a day it is gone");
  });

  it("is erased whether or not the tab was ever opened again: the first page finds it and says why", () => {
    keep("small", DAY + 1);
    assert.equal(isDayOver(), true);
    assert.deepEqual(Object.keys(store), []);
  });

  it("is not erased by closing a tab: nothing in the page runs on closing", () => {
    // The one thing that listens as a page is left asks the browser's question while a camp's own save is
    // on its way (page/saving.ts). It keeps nothing, so it can erase nothing: it brings in types only, so
    // nothing it could erase with.
    const asks = path.join(REPO, "cloudflare/app/page/saving.ts");
    for (const file of filesUnder(path.join(REPO, "cloudflare/app")).filter(
      (one) => one.endsWith(".ts") && !one.includes("/test/")
    )) {
      assert.doesNotMatch(
        readFileSync(file, "utf8"),
        file === asks
          ? /["'](?:pagehide|unload)["']|Storage|indexedDB|\.cookie|^\s*import\b(?!\s+type\b|\s*:)|\bimport\s*\(|\bexport\b[^;=(]*\bfrom\b|\brequire\s*\(/m
          : /["'](?:pagehide|unload|beforeunload)["']/,
        file
      );
    }
    keep("small", 60_000);
    assert.deepEqual(endDay(), []);
    assert.deepEqual(Object.keys(store), [nameOf("small")]);
  });
});

describe("the made-up camps", () => {
  /** The camps a build gives out, by their pages. */
  const offered = (folder: string): string[] =>
    readdirSync(path.join(folder, "try"), { withFileTypes: true })
      .filter((one) => one.isDirectory() && one.name !== "v")
      .map(({ name }) => name)
      .sort();

  it("are Small and Medium and a blank one for a visitor; a camp with two programs is only the tests'", async () => {
    assert.deepEqual(
      appCamps().map(({ key }) => key),
      ["small", "medium", "blank"]
    );
    assert.ok(testCamps().some(({ key }) => key === "two-programs"));
    const visitors = mkdtempSync(path.join(tmpdir(), "decisions-"));
    const walks = mkdtempSync(path.join(tmpdir(), "decisions-"));
    try {
      await buildApp(visitors, undefined, walks);
      assert.deepEqual(offered(visitors), ["blank", "medium", "small"]);
      assert.ok(offered(walks).includes("two-programs"));
      for (const file of filesUnder(visitors)) {
        assert.ok(!/two-programs/i.test(path.relative(visitors, file)), file);
        if (/\.(?:html|json|js)$/.test(file)) {
          assert.ok(
            !/two-programs|Two Programs/.test(readFileSync(file, "utf8")),
            file
          );
        }
      }
      // The tests' camps are the small ones the walks know cell by cell, not a visitor's real-sized ones.
      const size = (folder: string): number =>
        readFileSync(
          path.join(
            folder,
            "try/v",
            readdirSync(path.join(folder, "try/v"))[0] ?? "",
            "camps/medium.json"
          )
        ).length;
      assert.ok(size(visitors) > 5 * size(walks));
    } finally {
      rmSync(visitors, { recursive: true, force: true });
      rmSync(walks, { recursive: true, force: true });
    }
  });
});

describe("a build's name", () => {
  it("is what its files are, camps included: a change to a camp alone makes another address", async () => {
    const { kept } = await everythingButCamps();
    const [first, ...rest] = appCamps();
    assert.ok(first);
    const changed = [
      {
        ...first,
        file: { ...first.file, rows: first.file.rows.slice(1) }
      },
      ...rest
    ];
    const folders = [0, 1, 2].map(() =>
      mkdtempSync(path.join(tmpdir(), "decisions-"))
    );
    try {
      const [same, again, other] = [
        laidOut(kept, folders[0] ?? "", "/try", appCamps()),
        laidOut(kept, folders[1] ?? "", "/try", appCamps()),
        laidOut(kept, folders[2] ?? "", "/try", changed)
      ];
      assert.equal(same, again, "the same files are the same build");
      assert.notEqual(same, other, "a camp's change is a new build");
    } finally {
      for (const one of folders) {
        rmSync(one, { recursive: true, force: true });
      }
    }
  });
});

describe("the ten-week limit", () => {
  it("is the preview's own: no real site, Worker, Salesforce class or the engine has it", () => {
    for (const folder of [
      "force-app",
      "core",
      "screens",
      "cloudflare/src",
      "cloudflare/page",
      "cloudflare/build",
      "cloudflare/local"
    ]) {
      for (const file of filesUnder(path.join(REPO, folder)).filter(
        (one) =>
          /\.(?:ts|js|cls|rs|html|json)$/.test(one) &&
          !/\/(?:node_modules|target|built)\//.test(one)
      )) {
        assert.doesNotMatch(
          readFileSync(file, "utf8"),
          /PREVIEW_WEEKS|The preview holds up to/,
          file
        );
      }
    }
  });
});

describe("the address", () => {
  const skill = text("skills/put-trial-online/SKILL.md");
  const settings = readFileSync(
    path.join(import.meta.dirname, "../trial/wrangler.app.jsonc"),
    "utf8"
  )
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");

  it("sends /try on the main site, and only that, to the preview's own address", () => {
    assert.match(
      skill,
      /the host is `\$MAIN_HOST` and\s+the path is exactly `\/try` or exactly `\/try\/`, redirect \(static\) to `https:\/\/\$PREVIEW_HOST\/`/
    );
    assert.match(skill, /Never "starts with \/try"/);
    assert.match(text("skills/put-trial-online/check-live.sh"), /MAIN/);
  });

  it("is a Worker of static files with nothing to sign in to and nothing paid for", () => {
    const keys = Object.keys(JSON.parse(settings) as object).sort();
    assert.deepEqual(keys, [
      "$schema",
      "assets",
      "compatibility_date",
      "name",
      "preview_urls",
      "send_metrics",
      "workers_dev"
    ]);
    // No address of Cloudflare's own, and none for a build's preview: the only way in is the one name.
    const settingsOf = JSON.parse(settings) as Record<string, unknown>;
    assert.equal(settingsOf["workers_dev"], false);
    assert.equal(settingsOf["preview_urls"], false);
    assert.match(skill, /Nothing here needs a paid plan/);
  });

  it("has no sign-in on any page of the app", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "decisions-"));
    try {
      await buildApp(folder, "");
      for (const file of filesUnder(folder).filter((one) =>
        one.endsWith(".html")
      )) {
        const page = readFileSync(file, "utf8");
        assert.doesNotMatch(
          page,
          /type="password"|sign[ -]?in|log[ -]?in/i,
          file
        );
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
