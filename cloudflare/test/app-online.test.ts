/**
 * The full app as the `open-preview` Worker would give it out (cloudflare/app/build.ts, "online", at the
 * root of its own address; here also under /try/, as the walks use it), built and read here, and given out
 * by the one server that imitates that Worker's rules (app/serve.ts),
 * with nothing put online and no account touched. What this can't show, that Cloudflare itself does the
 * same, is checked by hand after it is online (skills/put-trial-online, parts D and F).
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { appCamps } from "../app/camps.ts";
import { buildApp, nameOf, ONLINE } from "../app/build.ts";
import { serveApp } from "../app/serve.ts";
import { headersFor } from "../build/trial.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { HEADERS, POLICY } from "../src/policy.ts";

const files = (folder: string, from = folder): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
    one.isDirectory()
      ? files(path.join(folder, one.name), from)
      : [path.relative(from, path.join(folder, one.name))]
  );

const TEXT = /\.(?:js|css|html|txt|json)$/;

describe("the app, built to be given out at /try/", () => {
  let folder: string;
  let id: string;
  let server: Awaited<ReturnType<typeof serveApp>>;
  const keys = appCamps().map(({ key }) => key);
  const read = (file: string): string =>
    readFileSync(path.join(folder, file), "utf8");
  const get = (address: string, init?: RequestInit): Promise<Response> =>
    fetch(new URL(address, server.url), { redirect: "manual", ...init });

  before(async () => {
    folder = mkdtempSync(path.join(tmpdir(), "app-online-"));
    id = await buildApp(folder);
    server = await serveApp(0, folder);
  });
  after(async () => {
    await server.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  it("are the choice, a page for each camp (small, medium and a blank one) and one folder of everything else", () => {
    assert.deepEqual(keys, [...trialCamps().map(({ key }) => key), "blank"]);
    assert.deepEqual(readdirSync(folder).sort(), ["_headers", "try"]);
    assert.deepEqual(
      readdirSync(path.join(folder, "try")).sort(),
      [...keys, "index.html", "v"].sort()
    );
    assert.deepEqual(readdirSync(path.join(folder, "try/v")), [id]);
    for (const key of keys) {
      assert.deepEqual(readdirSync(path.join(folder, "try", key)), [
        "index.html"
      ]);
    }
  });

  it("are Cloudflare's to take only as the Worker's own folder says", () => {
    const settings = readFileSync(
      path.resolve(import.meta.dirname, "../trial/wrangler.app.jsonc"),
      "utf8"
    );
    assert.match(settings, /"name":\s*"open-preview"/);
    assert.equal(
      path.resolve(
        path.resolve(import.meta.dirname, "../trial"),
        /"directory":\s*"([^"]+)"/.exec(settings)?.[1] ?? ""
      ),
      ONLINE
    );
    assert.match(settings, /"html_handling":\s*"force-trailing-slash"/);
    assert.match(settings, /"not_found_handling":\s*"none"/);
    assert.match(settings, /"workers_dev":\s*false/);
    assert.doesNotMatch(
      settings,
      /^\s*"(main|routes|route|vars|kv_namespaces|account_id)"/m
    );
    // The present trial's own settings stay as they were, and serve another folder.
    assert.notEqual(
      /"name":\s*"([^"]+)"/.exec(
        readFileSync(
          path.resolve(import.meta.dirname, "../trial/wrangler.jsonc"),
          "utf8"
        )
      )?.[1],
      "open-preview"
    );
  });

  it("is given out at the root of an address of its own, the same build, with the same strict rules", async () => {
    const own = mkdtempSync(path.join(tmpdir(), "app-root-"));
    try {
      const again = await buildApp(own, "");
      assert.equal(
        again,
        id,
        "the build's name doesn't depend on where it is given out"
      );
      assert.deepEqual(readdirSync(own).sort(), [
        "_headers",
        "blank",
        "index.html",
        "medium",
        "small",
        "v"
      ]);
      const rules = readFileSync(path.join(own, "_headers"), "utf8");
      assert.match(rules, /^\/\*\n/);
      assert.doesNotMatch(rules, /\/try/);
      assert.match(
        rules,
        new RegExp(
          `\\n/v/${again}/\\*\\n {2}cache-control: public, max-age=31536000, immutable`
        )
      );
      assert.doesNotMatch(rules, /\n\/v\/\*/, "never for /v/ at large");
      for (const page of ["/", "/small/", "/medium/", "/blank/"]) {
        assert.match(
          rules,
          new RegExp(
            `\\n${page}\\n {2}cache-control: public, max-age=0, must-revalidate, no-transform`
          )
        );
      }
      const server = await serveApp(0, own);
      try {
        const home = await fetch(server.url);
        assert.equal(home.status, 200);
        assert.equal(home.headers.get("content-security-policy"), POLICY);
        assert.equal(
          (await fetch(`${server.url}small`, { redirect: "manual" })).status,
          307
        );
        assert.equal((await fetch(`${server.url}try/`)).status, 404);
        assert.equal((await fetch(`${server.url}nothing/`)).status, 404);
        assert.equal(
          (await fetch(`${server.url}v/${id}/app.js`)).headers.get(
            "cache-control"
          ),
          "public, max-age=31536000, immutable"
        );
      } finally {
        await server.stop();
      }
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  });

  it("name their build in every place a file is asked for, and leave none of its own words behind", () => {
    for (const file of files(folder).filter((one) => TEXT.test(one))) {
      assert.doesNotMatch(read(file), /build-id-here/, file);
    }
    const app = read(`try/v/${id}/app.js`);
    assert.ok(app.includes(`../v/${id}/`));
    for (const wanted of ["engine.wasm", "core-worker.js", "camps/"]) {
      assert.ok(app.includes(wanted), wanted);
    }
    // Nothing is asked for at an address that every version shares.
    for (const unshared of ["../engine.wasm", "../core-worker.js"]) {
      assert.ok(!app.includes(unshared), unshared);
    }
  });

  it("are asked for by each page only inside its own build, and every one is there", () => {
    const pages = ["index.html", ...keys.map((key) => `${key}/index.html`)];
    for (const page of pages) {
      const html = read(`try/${page}`);
      // No script or style written into the page: its policy refuses them.
      assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|<style|\sstyle=/, page);
      const asked = [...html.matchAll(/(?:src|href)="([^"]*)"/g)]
        .map(([, address = ""]) => address)
        .filter((one) => one !== "" && !one.startsWith("data:"));
      for (const address of asked) {
        const there = path.posix.normalize(
          path.posix.join("try", path.posix.dirname(page), address)
        );
        const target = there.endsWith("/") ? `${there}index.html` : there;
        assert.ok(
          files(folder).includes(target),
          `${page} asks for ${address}`
        );
        if (address.includes("v/")) {
          assert.ok(address.includes(`v/${id}/`), address);
        }
      }
    }
    // The scripts, styles and fonts of a camp's page, and its camp.
    for (const file of [
      "app.js",
      "opening.js",
      "app.css",
      "engine.wasm",
      "core-worker.js",
      "camps/blank.json"
    ]) {
      assert.ok(files(folder).includes(`try/v/${id}/${file}`), file);
    }
  });

  it("are the same build when they are the same, and another when any one differs", async () => {
    const other = mkdtempSync(path.join(tmpdir(), "app-online-"));
    try {
      assert.equal(await buildApp(other), id);
      for (const file of files(folder)) {
        assert.deepEqual(
          readFileSync(path.join(other, file)),
          readFileSync(path.join(folder, file)),
          file
        );
      }
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
    const one = new Map<string, string | Uint8Array>([
      ["a.js", "one"],
      ["b.bin", new Uint8Array([1, 2])]
    ]);
    const name = nameOf(one);
    assert.equal(nameOf(new Map(one)), name);
    for (const changed of [
      new Map(one).set("a.js", "two"),
      new Map(one).set("b.bin", new Uint8Array([1, 3])),
      new Map(one).set("c.js", "one"),
      new Map([
        ["b.bin", one.get("b.bin") ?? ""],
        ["a.js", "one"],
        ["x", ""]
      ])
    ]) {
      assert.notEqual(nameOf(changed), name);
    }
    // A file renamed with the same words is another build too.
    assert.notEqual(
      nameOf(
        new Map<string, string | Uint8Array>([
          ["z.js", "one"],
          ["b.bin", new Uint8Array([1, 2])]
        ])
      ),
      name
    );
  });

  it("have the trial's strict headers on everything, and a year's keeping only for what a build named", () => {
    const text = read("_headers");
    assert.equal(text, headersFor("/try", keys, id));
    const [every = "", kept = "", ...pages] = text.trimEnd().split("\n\n");
    // The strict rule is the trial's own, word for word.
    assert.equal(every, headersFor("/try", []).trimEnd().split("\n\n")[0]);
    assert.equal(
      kept,
      `/try/v/${id}/*\n  cache-control: public, max-age=31536000, immutable`
    );
    assert.deepEqual(
      pages,
      ["/try/", ...keys.map((key) => `/try/${key}/`)].map(
        (page) =>
          `${page}\n  cache-control: public, max-age=0, must-revalidate, no-transform`
      )
    );
    assert.match(
      every,
      new RegExp(`content-security-policy: ${POLICY.replace(/[()]/g, "\\$&")}`)
    );
    assert.doesNotMatch(POLICY, /'unsafe-(?:inline|eval)'|https?:|\*/);
  });

  it("are given out with those headers, each as what it is, squeezed only where it may be", async () => {
    const KINDS: Readonly<Record<string, RegExp>> = {
      ".html": /^text\/html/,
      ".js": /^text\/javascript/,
      ".css": /^text\/css/,
      ".json": /^application\/json/,
      ".wasm": /^application\/wasm$/,
      ".woff2": /^font\/woff2$/,
      ".txt": /^text\/plain/
    };
    const everything = files(path.join(folder, "try"));
    assert.ok(everything.length > 40);
    for (const file of everything) {
      const address = file.endsWith("index.html")
        ? `/try/${file.slice(0, -"index.html".length)}`
        : `/try/${file}`;
      const reply = await get(address, {
        headers: { "accept-encoding": "gzip" }
      });
      const body = await reply.arrayBuffer();
      assert.equal(reply.status, 200, address);
      assert.equal(
        reply.headers.get("content-security-policy"),
        POLICY,
        address
      );
      assert.equal(reply.headers.get("x-frame-options"), "DENY", address);
      for (const [name, value] of Object.entries(HEADERS)) {
        assert.equal(reply.headers.get(name), value, `${address} ${name}`);
      }
      const kind = KINDS[path.extname(file)];
      if (kind !== undefined) {
        assert.match(reply.headers.get("content-type") ?? "", kind, address);
      }
      assert.equal(reply.headers.get("set-cookie"), null, address);
      const isPage = file.endsWith("index.html");
      assert.equal(
        reply.headers.get("cache-control"),
        isPage
          ? "public, max-age=0, must-revalidate, no-transform"
          : "public, max-age=31536000, immutable",
        address
      );
      const squeezed = reply.headers.get("content-encoding") === "gzip";
      // Pages are never changed on the way; the scripts, styles and the core are made smaller.
      assert.equal(
        squeezed,
        !isPage && /\.(?:js|css|json|txt|csv|wasm)$/.test(file),
        address
      );
      assert.ok(body.byteLength > 0, address);
    }
  });

  it("send /try and each camp to their own last slash, and give nothing else, not even by a way round", async () => {
    for (const where of ["/try", ...keys.map((key) => `/try/${key}`)]) {
      const reply = await get(where);
      assert.equal(reply.status, 307, where);
      assert.equal(reply.headers.get("location"), `${where}/`, where);
    }
    for (const nothing of [
      "/",
      "/try/nothing-here",
      "/try/nothing-here/",
      "/try/small/nothing.js",
      "/try/v/",
      `/try/v/${id}/`,
      "/try/v/0123456789ab/app.js",
      `/try/v/${id}/missing.js`,
      "/try/_headers",
      "/_headers",
      "/try/%2e%2e/_headers",
      "/try/..%2f_headers",
      `/try/v/${id}/app.js/`
    ]) {
      const missing = await get(nothing);
      assert.equal(missing.status, 404, nothing);
      // A file missing for a moment in a deploy must not be remembered as missing, except that one
      // address in this build's own folder, where the header rules (by address) say "a year".
      const own = nothing.startsWith(`/try/v/${id}/`);
      assert.equal(
        (missing.headers.get("cache-control") ?? "").includes("immutable"),
        own,
        nothing
      );
    }
  });

  it("opens every link that leaves its own tab with noopener, in the screens and in the pages", () => {
    const lwc = path.resolve(
      import.meta.dirname,
      "../../force-app/main/default/lwc"
    );
    const templates = readdirSync(lwc, { withFileTypes: true })
      .filter((one) => one.isDirectory())
      .flatMap((one) =>
        readdirSync(path.join(lwc, one.name))
          .filter((name) => name.endsWith(".html"))
          .map((name) => path.join(lwc, one.name, name))
      );
    const pages = files(folder).filter((name) => name.endsWith(".html"));
    let seen = 0;
    for (const [where, text] of [
      ...templates.map((one) => [one, readFileSync(one, "utf8")] as const),
      ...pages.map(
        (one) => [one, readFileSync(path.join(folder, one), "utf8")] as const
      )
    ]) {
      for (const tag of text.match(/<a\b[^>]*>/g) ?? []) {
        if (/\btarget=/.test(tag) && !tag.includes('target="_self"')) {
          seen++;
          assert.match(tag, /rel="[^"]*noopener/, `${where}: ${tag}`);
        }
      }
    }
    assert.ok(seen > 0, "the check looks at something");
  });

  it("keeps the real web address out of this public repo", () => {
    const repo = path.resolve(import.meta.dirname, "../..");
    const skip = new Set([
      ".git",
      "node_modules",
      "target",
      "built",
      "built-app",
      ".wrangler",
      "worktrees"
    ]);
    const walk = (folder: string): string[] =>
      readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
        skip.has(one.name)
          ? []
          : one.isDirectory()
            ? walk(path.join(folder, one.name))
            : [path.join(folder, one.name)]
      );
    const texts = walk(repo).filter((one) =>
      /\.(md|ts|js|json|jsonc|sh|yml|yaml|html|css|txt|toml)$/.test(one)
    );
    // By value: the addresses that must stay out, said in the environment of whoever runs this (comma apart).
    for (const kept of (process.env["KEEP_OUT_OF_REPO"] ?? "")
      .split(",")
      .map((one) => one.trim().toLowerCase())
      .filter((one) => one !== "")) {
      for (const file of texts) {
        assert.ok(
          !readFileSync(file, "utf8").toLowerCase().includes(kept),
          `${file} names an address that is kept out of this repo`
        );
      }
    }
    // By shape: where the steps and the settings give an address, it is a placeholder or an example.
    const allowed =
      /^(?:example\.(?:org|com)|localhost|127\.0\.0\.1|(?:[\w-]+\.)*(?:cloudflare\.com|github\.com|mozilla\.org|w3\.org|schema\.org|json-schema\.org))$/i;
    for (const file of texts.filter((one) =>
      /\/(?:skills\/put-trial-online|cloudflare\/trial)\/|cloudflare\/app\/README\.md$/.test(
        one
      )
    )) {
      for (const [, host = ""] of readFileSync(file, "utf8").matchAll(
        /https?:\/\/([a-z0-9.-]+)/gi
      )) {
        assert.match(
          host.replace(/^(?:try|www)\./i, ""),
          allowed,
          `${file}: ${host}`
        );
      }
    }
  });
});
