/**
 * The Worker that would be uploaded is the real one: src/worker.ts, with none of local/ in it. It
 * is built here as wrangler builds it (esbuild) and run in workerd (miniflare), both of them
 * wrangler's own, since wrangler itself is stopped from building it (local/only-local.ts). What it
 * asks the internet comes to this test instead, and goes no further.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { build, type BuildResult } from "esbuild";
import { Miniflare, Response as Answer } from "miniflare";
import ts from "typescript";
import { BUILT } from "../build/page.ts";
import { buildCarried } from "../build/carried.ts";
import { published, startAccess } from "../local/access.ts";
import { fromOwnPage } from "../src/access/own-page.ts";
import { unpack } from "../src/page/packed.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
/** Where the built files would be, if they were written. */
const OUT = path.join(FOLDER, "never-written");
const OWNER = "owner@camp.example";
const SITE = "https://week.camp.example";

const { config } = ts.parseConfigFileTextToJson(
  "wrangler.jsonc",
  readFileSync(path.join(FOLDER, "wrangler.jsonc"), "utf8")
) as {
  config: {
    main: string;
    assets?: unknown;
    compatibility_date: string;
    exports: { Camp: { type: "durable-object"; storage: "sqlite" } };
  };
};

const TYPES: Readonly<Record<string, "wasm" | "data">> = {
  ".wasm": "wasm",
  ".bin": "data"
};

/** What wrangler.jsonc names, built. The core and the page come out as files beside it, as they are. */
function built(): Promise<BuildResult<{ write: false; metafile: true }>> {
  return build({
    absWorkingDir: FOLDER,
    entryPoints: { worker: config.main },
    bundle: true,
    external: ["cloudflare:workers"],
    format: "esm",
    loader: { ".wasm": "copy", ".bin": "copy" },
    metafile: true,
    outdir: OUT,
    write: false
  });
}

describe("the Worker that would be uploaded", () => {
  let worker: Miniflare;
  let bundle: Awaited<ReturnType<typeof built>>;
  const asked: string[] = [];
  let access: Awaited<ReturnType<typeof startAccess>>;

  before(async () => {
    access = await startAccess();
    await buildCarried();
    bundle = await built();
    const vars = {
      RUNS_ON: "this computer",
      BASE_PATH: "/",
      ACCESS_TEAM_DOMAIN: access.team,
      ACCESS_AUD: access.audience,
      OWNER_EMAIL: OWNER
    };
    worker = new Miniflare({
      // Nothing is asked of Cloudflare or told to it.
      cf: false,
      telemetry: { enabled: false },
      workers: [
        {
          config: {
            name: "uploaded",
            compatibilityDate: config.compatibility_date,
            manifest: {
              mainModule: "worker.js",
              modulesRoot: OUT,
              modules: Object.fromEntries(
                bundle.outputFiles.map((file) => [
                  path.relative(OUT, file.path),
                  {
                    type: TYPES[path.extname(file.path)] ?? "esm",
                    contents: new Uint8Array(file.contents)
                  }
                ])
              )
            },
            exports: config.exports,
            env: {
              ...Object.fromEntries(
                Object.entries(vars).map(([name, value]) => [
                  name,
                  { type: "text", value }
                ])
              ),
              CAMP: {
                type: "durable-object",
                worker: "uploaded",
                exportName: "Camp"
              }
            }
          },
          dev: {
            outboundService: {
              type: "fetcher",
              handler: (request) => {
                asked.push(request.url);
                const keys = [published(access.pair)];
                return new Answer(JSON.stringify({ keys }));
              }
            }
          }
        }
      ]
    });
    await worker.ready;
  });
  after(async () => {
    access.stop();
    await worker.dispose();
  });

  const send = async (
    address: string,
    token: string | undefined,
    headers: Record<string, string> = {},
    body?: string
  ): Promise<{ status: number; type: string | null; text: string }> => {
    const response = await worker.dispatchFetch(`${SITE}${address}`, {
      headers: {
        ...(token !== undefined && { "cf-access-jwt-assertion": token }),
        ...headers
      },
      ...(body === undefined ? {} : { method: "POST", body })
    });
    return {
      status: response.status,
      type: response.headers.get("content-type"),
      text: await response.text()
    };
  };

  it("is src/worker.ts", () => {
    assert.equal(config.main, "src/worker.ts");
  });

  it("has nothing in it but src/, what a screen asks and the page: no core", () => {
    const inside = Object.keys(bundle.metafile.inputs);
    assert.ok(inside.includes("src/requests/requests.ts"));
    assert.deepEqual(
      inside.filter(
        (file) =>
          !/^(?:src(?:\/(?:storage|access|page|requests))?|\.\.\/screens\/(?:records|setup))\/[\w-]+\.ts$/.test(
            file
          )
      ),
      ["page/built/page.bin"]
    );
  });

  it("lets the owner in, as the only person on the list", async () => {
    const me = await send("/me", access.signIn(OWNER));
    assert.match(me.text, /"email":"owner@camp\.example","role":"admin"/);
    assert.equal(me.status, 200);
    const people = await send("/people", access.signIn(OWNER));
    assert.deepEqual(JSON.parse(people.text), {
      answer: [{ email: OWNER, role: "admin" }]
    });
  });

  it("gives none of the page's files to someone signed out or not on the list, and all to the owner", async () => {
    const { files } = unpack(new Uint8Array(readFileSync(BUILT)).buffer);
    assert.ok(files.length > 5);
    for (const { address, type, etag } of files) {
      for (const token of [undefined, access.signIn("stranger@camp.example")]) {
        const got = await send(address, token, { "if-none-match": etag });
        assert.equal(got.status, 403, address);
        assert.match(got.text, /"signInNeeded"|"notOnTheList"/);
      }
      const got = await send(address, access.signIn(OWNER));
      assert.deepEqual([got.status, got.type], [200, type], address);
    }
    // Nor does Cloudflare serve any file by itself, before the Worker is asked.
    assert.equal(config.assets, undefined);
  });

  it("gives the signed-in owner the whole app at /, and nobody else it or any of its files", async () => {
    const page = await send("/", access.signIn(OWNER));
    assert.equal(page.status, 200);
    assert.equal(page.type, "text/html; charset=utf-8");
    // One camp of its own: no other to choose, and nothing that says it is a preview.
    assert.doesNotMatch(page.text, /All Camps|preview|href="\.\.\/"/i);
    const named = [...page.text.matchAll(/(?:src|href)="(v\/[^"]+)"/g)];
    assert.ok(named.length >= 4, page.text);
    // The page, what it names, and what those ask for as the app runs.
    const folder = /v\/[0-9a-f]{12}\//.exec(page.text)?.[0] ?? "";
    const wanted = [
      "/",
      ...named.map(([, file = ""]) => `/${file}`),
      ...[
        "app.js",
        "core-worker.js",
        "engine.wasm",
        "file-worker.js",
        "sheetjs.js",
        "licences.txt",
        "fonts/fonts.css",
        "sample-camp/sample-camp.xlsx"
      ].map((file) => `/${folder}${file}`)
    ];
    for (const address of wanted) {
      const got = await send(address, access.signIn(OWNER));
      assert.equal(got.status, 200, address);
      for (const token of [undefined, access.signIn("stranger@camp.example")]) {
        const refused = await send(address, token);
        assert.equal(refused.status, 403, address);
        assert.match(refused.text, /"signInNeeded"|"notOnTheList"/);
      }
    }
    // It has this one address, and no other page is packed beside it.
    assert.equal((await send("/app/", access.signIn(OWNER))).status, 404);
    // No made-up camp's file and no choice of camps came with it.
    const { files } = unpack(new Uint8Array(readFileSync(BUILT)).buffer);
    assert.deepEqual(
      files
        .map(({ address }) => address)
        .filter((address) => /camps\/|choice\.js/.test(address)),
      []
    );
    // Nothing of the older one-week page: the app's page, and its build's own folder.
    assert.deepEqual(
      files
        .map(({ address }) => address)
        .filter((address) => !/^\/v\/[0-9a-f]{12}\//.test(address)),
      ["/"]
    );
  });

  it("asks the camp's own records, once signed in", async () => {
    const page = { origin: SITE, "content-type": "application/json" };
    const read = (token: string): ReturnType<typeof send> =>
      send("/camp/read", token, page, '{"what":"camp"}');
    assert.match((await read(access.signIn(OWNER))).text, /"revision":0/);
    const stranger = await read(access.signIn("stranger@camp.example"));
    assert.match(stranger.text, /"notOnTheList"/);
    const door = await send("/local/run", access.signIn(OWNER), page, "[]");
    assert.equal(door.status, 404);
  });

  it("reaches the camp's object and its ways back alone, whatever a request says", async () => {
    for (const [query, header] of [
      ["", {}],
      ["?camp=other", {}],
      ["?camp=other", { "x-local-camp": "other", "x-camp": "other" }]
    ] as const) {
      const got = await send(
        `/camp/read${query}`,
        access.signIn(OWNER),
        { origin: SITE, "content-type": "application/json", ...header },
        '{"what":"camp"}'
      );
      assert.match(got.text, /"revision":0/);
    }
    const objects = await worker.getDurableObjectNamespace("CAMP");
    // The second holds the ways back from a restore, and is asked as the camp starts (storage/camp.ts).
    assert.deepEqual(
      (await worker.listDurableObjectIds("Camp")).toSorted(),
      ["camp", "way-back"]
        .map((name) => objects.idFromName(name).toString())
        .toSorted()
    );
  });

  it("refuses everyone else, and a sign-in Access didn't make", async () => {
    for (const email of ["admin@camp.example", "scheduler@camp.example"]) {
      const got = await send("/me", access.signIn(email));
      assert.match(got.text, /"says":"notOnTheList"/);
      assert.equal(got.status, 403);
    }
    const stranger = await startAccess();
    stranger.stop();
    const got = await send("/me", stranger.signIn(OWNER));
    assert.match(got.text, /"says":"signInNeeded"/);
  });

  it("goes by the real time, whatever the local tests' clock header says", async () => {
    const clock = (seconds: number): Record<string, string> => ({
      "x-local-seconds-later": String(seconds)
    });
    const old = await send("/me", access.signIn(OWNER, -60), clock(-3600));
    assert.match(old.text, /"says":"signInNeeded"/);
    const good = await send("/me", access.signIn(OWNER), clock(7200));
    assert.equal(good.status, 200);
  });

  it("asks nobody but the camp's Access team, and only for its keys", () => {
    assert.ok(asked.length > 0);
    for (const url of asked) {
      assert.equal(url, `${access.team}/cdn-cgi/access/certs`);
    }
  });

  // Here as well as in sign-in.test.ts: wrangler's local server changes the Origin on its way in.
  const origins: [string, string, boolean][] = [
    ["its own page", SITE, true],
    ["its own address without https", SITE.replace("https", "http"), false],
    ["an address that starts with its own", `${SITE}.evil.example`, false],
    ["its own address on another port", `${SITE}:8443`, false],
    ["an address its own ends with", "https://camp.example", false],
    ["a page that hides where it is", "null", false],
    ["nowhere named", "", false]
  ];
  for (const [name, origin, own] of origins) {
    it(`a change from ${name} is ${own ? "taken" : "refused"}`, async () => {
      const headers = { origin, "content-type": "application/json" };
      const got = await send("/camp/read", access.signIn(OWNER), headers, "{}");
      assert.match(got.text, own ? /"kind":"refused"/ : /fromAnotherSite/);
      if (own) {
        assert.doesNotMatch(got.text, /fromAnotherSite/);
      }
      const request = new Request(`${SITE}/camp/read`, {
        method: "POST",
        headers
      });
      assert.equal(fromOwnPage(request), own);
    });
  }

  it("http is told from https the other way round too", () => {
    const headers = { origin: SITE, "content-type": "application/json" };
    const url = `${SITE.replace("https", "http")}/camp/read`;
    assert.equal(fromOwnPage(new Request(url, { headers })), false);
  });
});
