/**
 * The open trial is a build of its own, and it and the real page have nothing of each other
 * (README.md, "The open trial"): the trial has no records address, no sign-in and no Worker of ours;
 * the real page has nothing that keeps a camp in a visitor's browser. Its files and its settings,
 * built and read here with nothing started and nothing sent anywhere.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import ts from "typescript";
import { pageScript } from "../build/page.ts";
import { BUILT, buildTrial, headersFor, VARIANT } from "../build/trial.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { HEADERS, POLICY } from "../src/page/policy.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
const SETTINGS = "trial/wrangler.jsonc";

/** Every file under a folder, as a path from it. */
function filesUnder(folder: string, from = folder): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(path.join(folder, entry.name), from)
      : [path.relative(from, path.join(folder, entry.name))]
  );
}

const text = (file: string): string =>
  readFileSync(path.join(BUILT, "try", file), "utf8");

describe("the trial's files", () => {
  before(async () => {
    await buildTrial("/try");
  });

  it("are the page, its scripts, the core and the camps, and nothing else", () => {
    const keys = trialCamps().map(({ key }) => key);
    const files = filesUnder(path.join(BUILT, "try"))
      .filter((file) => !file.startsWith("files/") && !file.endsWith(".woff2"))
      .sort();
    assert.deepEqual(
      files,
      [
        "choice.js",
        "core-worker.js",
        "engine.wasm",
        "index.html",
        "page.css",
        "page.js",
        ...keys.flatMap((key) => [`${key}/index.html`, `camps/${key}.json`])
      ].sort()
    );
    // And nothing above the base path but the headers.
    assert.deepEqual(readdirSync(BUILT).sort(), ["_headers", "try"]);
  });

  it("style the choice with the app's own tokens, and no colour, size or shadow of their own", () => {
    const css = readFileSync(
      new URL("../trial/trial.css", import.meta.url),
      "utf8"
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    // Forced colours (the last block) must name the system's colours and widths itself.
    const own = css.split("@media (forced-colors")[0] ?? "";
    assert.doesNotMatch(own, /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i, "a colour");
    assert.doesNotMatch(own, /\d\.?\d*(?:px|rem|em)\b/, "a size");
    assert.match(css, /--scheduler-color-highlight/);
    assert.match(css, /--scheduler-card-lift/);
  });

  it("name no one's computer or folder, in any file", () => {
    const names = (folder: string): string[] =>
      readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
        one.isDirectory()
          ? names(path.join(folder, one.name))
          : [path.join(folder, one.name)]
      );
    for (const file of names(BUILT)) {
      const content = readFileSync(file).toString("latin1");
      assert.doesNotMatch(content, /\/(?:Users|home)\//, file);
    }
  });

  it("say what language they are in, for a screen reader", () => {
    for (const file of [
      "index.html",
      ...trialCamps().map(({ key }) => `${key}/index.html`)
    ]) {
      assert.match(text(file), /^<!doctype html>\s*<html lang="en"[ >]/i, file);
    }
  });

  it("have no records address, no sign-in and no Worker of ours", () => {
    for (const file of ["page.js", "choice.js", "core-worker.js"]) {
      const script = text(file);
      // The address the real records are asked at (screens/records/web.ts), and sign-in's header.
      assert.doesNotMatch(
        script,
        /\/records\/|cf-access|cf_authorization/i,
        file
      );
      assert.doesNotMatch(script, /credentials:\s*"include"|\.cookie/, file);
    }
    assert.match(text("page.js"), /trial-camp-/);
  });

  it("have no script inside a page, and no link or file outside the base path", () => {
    for (const file of [
      "index.html",
      ...trialCamps().map(({ key }) => `${key}/index.html`)
    ]) {
      const page = text(file);
      assert.doesNotMatch(page, /<script(?![^>]*\ssrc=)/, file);
      assert.doesNotMatch(page, /\son\w+=/, file);
      for (const [, address] of page.matchAll(
        /\b(?:href|src|action)="([^"]*)"/g
      )) {
        assert.ok(address !== undefined);
        // The page's own empty icon is the one thing that is not a file.
        assert.doesNotMatch(
          address,
          /^(?:(?!data:,$)[a-z]+:|\/)/i,
          `${file}: ${address}`
        );
      }
    }
    // A picture written into the styles names its own format (xmlns): a name, never fetched.
    const styles = text("page.css").replaceAll(
      "xmlns='http://www.w3.org/2000/svg'",
      ""
    );
    assert.doesNotMatch(styles, /https?:\/\/|url\(\s*["']?\//);
  });

  it("say, at the bottom of every page, only that it is a preview", () => {
    for (const file of [
      "index.html",
      ...trialCamps().map(({ key }) => `${key}/index.html`)
    ]) {
      assert.match(
        text(file),
        /<footer class="preview"><p>This is a preview<\/p><\/footer>\s*<\/body>/,
        file
      );
    }
  });

  it("are given the real page's headers, and the strict policy", () => {
    const headers = readFileSync(path.join(BUILT, "_headers"), "utf8");
    const keys = trialCamps().map(({ key }) => key);
    assert.equal(headers, headersFor("/try", keys));
    const [every = "", ...pages] = headers.trimEnd().split("\n\n");
    assert.deepEqual(
      pages,
      ["/try/", ...keys.map((key) => `/try/${key}/`)].map(
        (page) =>
          `${page}\n  cache-control: public, max-age=0, must-revalidate, no-transform`
      ),
      "no-transform on each page, and on nothing else"
    );
    const [first, ...rest] = every.split("\n");
    assert.equal(first, "/try/*");
    const given = new Map(
      rest.map((line) => {
        const [name, ...value] = line.trim().split(": ");
        return [name, value.join(": ")];
      })
    );
    assert.equal(given.get("content-security-policy"), POLICY);
    assert.equal(given.get("x-frame-options"), "DENY");
    for (const [name, value] of Object.entries(HEADERS)) {
      assert.equal(given.get(name), value, name);
    }
    assert.equal(given.get("x-content-type-options"), "nosniff");
    assert.match(given.get("referrer-policy") ?? "", /same-origin|no-referrer/);
    // Nothing the page may do widens past its own files.
    assert.match(POLICY, /default-src 'none'/);
    assert.match(POLICY, /connect-src 'self'/);
    assert.match(POLICY, /frame-ancestors 'none'/);
    assert.doesNotMatch(POLICY, /'unsafe-(?:inline|eval)'|https?:|\*/);
    assert.ok(headers.split("\n").every((line) => line.length < 2000));
  });

  it("are as small as measured, and the camps hold under the most a save may", () => {
    const size = (file: string): number =>
      statSync(path.join(BUILT, "try", file)).size;
    assert.ok(size("engine.wasm") < 3 * 1024 * 1024);
    assert.ok(size("page.js") < 200 * 1024);
    for (const { key } of trialCamps()) {
      assert.ok(size(`camps/${key}.json`) < 256 * 1024, key);
    }
  });

  it("are the same under another base path, and the base is checked", async () => {
    await buildTrial("/play");
    try {
      assert.ok(existsSync(path.join(BUILT, "play/index.html")));
      assert.ok(!existsSync(path.join(BUILT, "try")));
      assert.match(
        readFileSync(path.join(BUILT, "_headers"), "utf8"),
        /^\/play\/\*\n/
      );
      const [first] = trialCamps();
      assert.ok(
        existsSync(path.join(BUILT, `play/${first?.key ?? ""}/index.html`))
      );
    } finally {
      await buildTrial("/try");
    }
    for (const base of ["", "try", "/", "/try/", "/try/*", "/a b", "//x"]) {
      await assert.rejects(buildTrial(base), /is not a path/, base);
    }
  });
});

describe("the trial's script and the real page's", () => {
  it("the trial's holds only what it may: no records over the web, no real page code", async () => {
    await assert.rejects(
      pageScript('import "../../screens/records/web.ts";', VARIANT),
      /Not for the page: .*records\/web\.ts/
    );
    await assert.rejects(
      pageScript('import "../src/requests/records-door.ts";', VARIANT),
      /Not for the page: .*src\/requests\/records-door\.ts/
    );
  });

  it("the real page's holds none of the trial's: not its records, not its camps", async () => {
    await assert.rejects(
      pageScript('import "../../screens/records/in-browser.ts";'),
      /Not for the page: .*in-browser\.ts/
    );
    await assert.rejects(
      pageScript('import "../../screens/records/camp-in-browser.ts";'),
      /Not for the page: .*records\/in-browser\.ts/
    );
    await assert.rejects(
      pageScript('import "../trial/where.ts";'),
      /Not for the page: .*trial\/where\.ts/
    );
    const real = Buffer.from(await pageScript('import "./page.ts";')).toString(
      "utf8"
    );
    assert.doesNotMatch(real, /trial-camp-|sessionStorage/);
  });
});

describe("the trial's settings", () => {
  const { config } = ts.parseConfigFileTextToJson(
    SETTINGS,
    readFileSync(path.join(FOLDER, SETTINGS), "utf8")
  ) as { config: Record<string, unknown> };
  const raw = readFileSync(path.join(FOLDER, SETTINGS), "utf8");

  it("are exactly this list of settings, so a new one (a route, a binding, a variable) is seen", () => {
    assert.deepEqual(config, {
      $schema: "../node_modules/wrangler/config-schema.json",
      name: "open-trial",
      compatibility_date: "2026-12-17",
      assets: {
        directory: "./built",
        html_handling: "force-trailing-slash",
        not_found_handling: "none"
      },
      workers_dev: false,
      preview_urls: false,
      send_metrics: false
    });
  });

  it("are for static files only, with no web address of their own", () => {
    assert.equal(config["workers_dev"], false);
    assert.equal(config["preview_urls"], false);
    assert.equal(config["main"], undefined);
    for (const key of [
      "durable_objects",
      "migrations",
      "kv_namespaces",
      "d1_databases",
      "r2_buckets",
      "services",
      "queues",
      "vars",
      "env",
      "routes",
      "route",
      "account_id",
      "zone_id",
      "wasm_modules",
      "browser",
      "ai"
    ]) {
      assert.equal(config[key], undefined, key);
    }
    const assets = config["assets"] as Record<string, unknown>;
    assert.deepEqual(Object.keys(assets).sort(), [
      "directory",
      "html_handling",
      "not_found_handling"
    ]);
    assert.equal(assets["not_found_handling"], "none");
    assert.equal(assets["directory"], "./built");
    assert.equal(assets["binding"], undefined);
    assert.equal(assets["run_worker_first"], undefined);
  });

  it("hold no account, domain, address or secret (the repository is public)", () => {
    assert.doesNotMatch(raw, /[\w.+-]+@[\w-]+\.[\w.]+/);
    assert.doesNotMatch(raw, /https?:\/\//);
    assert.doesNotMatch(raw, /\b[0-9a-f]{32}\b/);
    assert.doesNotMatch(raw, /(?:token|secret|password|api[_-]?key)/i);
  });

  it("may be put online, which the real Worker's settings may not (test/not-online.test.ts runs those)", () => {
    // The trial is static files made up for anyone to see: Greg decides when, by skills/put-trial-online.
    assert.equal(config["build"], undefined, "nothing here stops an upload");
    const worker = readFileSync(path.join(FOLDER, "wrangler.jsonc"), "utf8");
    assert.match(worker, /"command": "node local\/only-local\.ts"/);
  });

  it("are not the Worker's, and the Worker's don't change", () => {
    const worker = readFileSync(path.join(FOLDER, "wrangler.jsonc"), "utf8");
    assert.match(worker, /"main": "src\/worker\.ts"/);
    assert.doesNotMatch(worker, /trial/);
  });
});
