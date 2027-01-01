/**
 * Every address the page asks for by hand (its engine, its camp, the reader of Excel files, its fonts and
 * licences) is a file the build really wrote, from the page that asks. It looks at the built folder and
 * never at what the code says the address is, so a wrong address can't agree with itself.
 */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it, mock } from "node:test";
import { appCamps, testCamps } from "../app/camps.ts";
import { buildApp, campSite, RESOURCES } from "../app/build.ts";
import { STARTS_OVER } from "../app/door/shared/tab.ts";
import { readWorkbook } from "../app/page/read-workbook.ts";

const APP = path.resolve(import.meta.dirname, "../app");
const sourcesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
    one.isDirectory()
      ? one.name === "test" ||
        one.name === "built" ||
        one.name.startsWith("built-")
        ? []
        : sourcesIn(path.join(folder, one.name))
      : /\.(?:ts|js|html)$/.test(one.name)
        ? [path.join(folder, one.name)]
        : []
  );

describe("the addresses the page asks for", () => {
  let visitors: string;
  let walks: string;
  let all: string[] | undefined;
  before(async () => {
    visitors = mkdtempSync(path.join(tmpdir(), "addresses-"));
    walks = mkdtempSync(path.join(tmpdir(), "addresses-"));
    await buildApp(visitors, undefined, walks);
  });
  after(() => {
    rmSync(visitors, { recursive: true, force: true });
    rmSync(walks, { recursive: true, force: true });
  });

  /** What the page asks for from its build's folder, as its sources and its hand-made workers say. */
  async function asked(): Promise<string[]> {
    const wanted = new Set<string>(Object.values(RESOURCES));
    for (const file of sourcesIn(APP)) {
      const text = readFileSync(file, "utf8");
      for (const [, address = ""] of text.matchAll(
        /\$\{ASSETS\}([^`"'\s]+)/g
      )) {
        if (address.includes("${RESOURCES")) {
          continue;
        }
        if (address.includes("${key}")) {
          for (const { key } of appCamps()) {
            wanted.add(address.replace("${key}", key));
          }
        } else {
          wanted.add(address);
        }
      }
      for (const [, address = ""] of text.matchAll(
        /v\/build-id-here\/([\w./-]+)/g
      )) {
        wanted.add(address);
      }
    }
    // The reader of Excel files, as the page starts it.
    const { Worker: before } = globalThis;
    const started: string[] = [];
    Object.assign(globalThis, {
      Worker: class extends EventTarget {
        constructor(address: string) {
          super();
          started.push(address);
        }
        readonly terminate = (): undefined => undefined;
      }
    });
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      void readWorkbook(new File(["x"], "a.xlsx")).catch(() => undefined);
      await new Promise(setImmediate);
    } finally {
      mock.timers.reset();
      globalThis.Worker = before;
    }
    assert.equal(started.length, 1);
    return [...wanted, ...started.map((one) => `\0${one}`)];
  }

  /** What the page's workers fetch with importScripts: beside the worker's own file, in the build's folder. */
  const importedByWorkers = (): string[] =>
    sourcesIn(APP).flatMap((file) =>
      [
        ...readFileSync(file, "utf8").matchAll(/importScripts\(\s*"([^"]+)"/g)
      ].map(([, address = ""]) => address)
    );

  for (const [which, folder] of [
    ["a visitor's", () => visitors],
    ["the tests'", () => walks]
  ] as const) {
    it(`each file a worker imports is beside the worker, in ${which} build`, () => {
      const root = folder();
      const [id = ""] = readdirSync(path.join(root, "try/v"));
      const imported = importedByWorkers();
      assert.ok(
        imported.includes("sheetjs.js"),
        "the check looks at something"
      );
      for (const address of imported) {
        assert.ok(
          existsSync(path.join(root, "try/v", id, address)),
          `a worker imports ${address}, and the build wrote no such file beside it`
        );
      }
    });
  }

  it("is looked at by the live check too: every file it asks for is in the build, and the workers' files are among them", () => {
    const script = readFileSync(
      path.resolve(APP, "../../skills/put-trial-online/check-live.sh"),
      "utf8"
    );
    const [, list = ""] = /for file in ([^;]+); do/.exec(script) ?? [];
    const files = list.trim().split(/\s+/);
    for (const needed of [
      "file-worker.js",
      "sheetjs.js",
      ...importedByWorkers()
    ]) {
      assert.ok(
        files.includes(needed),
        `check-live.sh doesn't ask for ${needed}`
      );
    }
    const root = visitors;
    const [id = ""] = readdirSync(path.join(root, "try/v"));
    for (const file of files) {
      assert.ok(
        existsSync(path.join(root, "try/v", id, file)),
        `check-live.sh asks for ${file}, and the build wrote none`
      );
    }
  });

  for (const [which, folder, camps] of [
    ["a visitor's", () => visitors, appCamps],
    ["the tests'", () => walks, testCamps]
  ] as const) {
    it(`each is there, from every camp's page, in ${which} build`, async () => {
      const root = folder();
      const [id = "", ...others] = readdirSync(path.join(root, "try/v"));
      assert.equal(others.length, 0);
      const wanted = (all ??= await asked());
      assert.ok(wanted.length > 10, "the check looks at something");
      for (const { key } of camps()) {
        const page = path.join(root, "try", key);
        for (const one of wanted) {
          // A bare address is from the build's folder; one from a worker is from the page's own.
          const address = (
            one.startsWith("\0") ? one.slice(1) : `../v/build-id-here/${one}`
          ).replaceAll("build-id-here", id);
          assert.ok(
            existsSync(path.resolve(page, address)),
            `${key}'s page asks for ${address}, and the build wrote no such file`
          );
        }
      }
    });
  }

  it("each is there from a camp's own page, at its site's front, and stays inside it", async () => {
    // A site that lives under a path (BASE_PATH): nothing the page asks for may climb out of it.
    const front = "http://camp.example/try/";
    const site = await campSite();
    const [, id = ""] =
      /\/v\/([0-9a-f]{12})\//.exec([...site.keys()].join()) ?? [];
    const wanted = (all ??= await asked()).filter(
      // The preview's alone: its made-up camps' files.
      (one) => !one.startsWith("camps/")
    );
    assert.ok(wanted.length > 10, "the check looks at something");
    for (const one of wanted) {
      const address = (
        one.startsWith("\0")
          ? one.slice(1).replace(/^\.\.\//, "")
          : `v/build-id-here/${one}`
      ).replaceAll("build-id-here", id);
      const { pathname } = new URL(address, front);
      assert.ok(pathname.startsWith("/try/"), address);
      const inside = pathname.slice("/try".length);
      // A file, or a folder of files (the fonts'), as in the builds on disk above.
      assert.ok(
        site.has(inside) ||
          [...site.keys()].some((one) => one.startsWith(`${inside}/`)),
        `the page asks for ${address}, which the Worker doesn't carry`
      );
    }
    for (const [address, content] of site) {
      if (typeof content === "string") {
        assert.ok(!content.includes("build-id-here"), address);
        // One folder up from the page at the front is outside the site.
        assert.ok(!content.includes("../v/"), address);
      }
    }
  });

  it("none of a camp's own files says it is made up, or starts over", async () => {
    const said = [...(await campSite())].flatMap(([address, content]) =>
      typeof content === "string" ? [[address, content] as const] : []
    );
    for (const [address, content] of said) {
      for (const words of ["This camp is made up", STARTS_OVER]) {
        assert.ok(!content.includes(words), `${address} says: ${words}`);
      }
    }
    // Its About is there all the same.
    assert.ok(
      said.some(([, content]) => content.includes("The purpose of Shoresh is"))
    );
  });
});
