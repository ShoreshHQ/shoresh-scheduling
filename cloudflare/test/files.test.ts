/**
 * The page's own files from the Worker: only to someone signed in whom Shoresh knows, each with what
 * a browser is told about it, and a refusal a person can read.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, before, describe, it } from "node:test";
import { BUILT, pageScript } from "../build/page.ts";
import { startLocal, type LocalServer } from "../local/server.ts";
import { unpack } from "../src/page/packed.ts";

/** What the page may do, whole: a change to it is a change here. */
const POLICY =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src data:";
const OTHERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy":
    "camera=(), geolocation=(), microphone=(), payment=(), usb=()"
};
const TYPES: Readonly<Record<string, string>> = {
  "/": "text/html; charset=utf-8",
  "/page.css": "text/css; charset=utf-8",
  "/page.js": "text/javascript; charset=utf-8",
  "/core-worker.js": "text/javascript; charset=utf-8",
  "/engine.wasm": "application/wasm",
  "/files/OFL-Inter.txt": "text/plain; charset=utf-8",
  "/files/OFL-JetBrainsMono.txt": "text/plain; charset=utf-8"
};

/** The whole app's files (/app/, /v/<build>/), by how their names end. */
const BY_END: Readonly<Record<string, string>> = {
  "/": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".woff2": "font/woff2",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

function typeOf(address: string): string {
  if (!/^\/(?:app\/$|v\/)/.test(address)) {
    return TYPES[address] ?? "font/woff2";
  }
  return BY_END[/(?:\/|\.\w+)$/.exec(address)?.[0] ?? ""] ?? "no such kind";
}

function holds(headers: Headers, want: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(want)) {
    assert.equal(headers.get(name), value, name);
  }
}

for (const basePath of ["/", "/try"]) {
  describe(`the page's files, living at ${basePath}`, () => {
    const base = basePath === "/" ? "" : basePath;
    let server: LocalServer;
    before(async () => {
      server = await startLocal({ minutes: 3, basePath });
    });
    after(() => server.stop());

    const get = (
      address: string,
      headers: Record<string, string> = {}
    ): Promise<Response> =>
      fetch(`${server.url}${base}${address}`, {
        headers,
        redirect: "manual"
      });
    const as = (email: string): Record<string, string> => ({
      "cf-access-jwt-assertion": server.access.signIn(email)
    });
    const files = (): ReturnType<typeof unpack>["files"] => {
      const { buffer, byteOffset, byteLength } = readFileSync(BUILT);
      return unpack(buffer.slice(byteOffset, byteOffset + byteLength)).files;
    };

    it("each comes whole, with its type and the policy; the page is never kept, its files only to be asked about again", async () => {
      assert.ok(files().length > Object.keys(TYPES).length);
      for (const { address, body } of files()) {
        const got = await get(address, as("scheduler@camp.example"));
        assert.equal(got.status, 200, address);
        assert.deepEqual(new Uint8Array(await got.arrayBuffer()), body);
        holds(got.headers, {
          ...OTHERS,
          "content-security-policy": POLICY,
          "content-type": typeOf(address),
          "cache-control": address.endsWith("/")
            ? "no-store"
            : "private, no-cache"
        });
        assert.equal(got.headers.get("access-control-allow-origin"), null);
        const etag = got.headers.get("etag") ?? "";
        for (const known of [etag, `W/${etag}`]) {
          const again = await get(address, {
            ...as("scheduler@camp.example"),
            "if-none-match": known
          });
          assert.equal(again.status, 304, address);
          assert.equal(again.headers.get("content-security-policy"), POLICY);
        }
      }
    });

    it("a kept copy that is an older one is answered with the new one, whole", async () => {
      for (const { address, body } of files()) {
        for (const older of ['"older"', 'W/"older"', "older"]) {
          const got = await get(address, {
            ...as("scheduler@camp.example"),
            "if-none-match": older
          });
          assert.equal(got.status, 200, address);
          assert.deepEqual(new Uint8Array(await got.arrayBuffer()), body);
        }
      }
    });

    it("none comes without a sign-in, or to someone Shoresh doesn't know, even one already kept", async () => {
      for (const { address, etag } of files()) {
        for (const [headers, says] of [
          [{}, "signInNeeded"],
          [as("stranger@camp.example"), "notOnTheList"],
          [as("helper@camp.example"), "notOnTheList"]
        ] as const) {
          const got = await get(address, { ...headers, "if-none-match": etag });
          assert.equal(got.status, 403, address);
          assert.match(await got.text(), new RegExp(`"says":"${says}"`));
          assert.equal(got.headers.get("cache-control"), "no-store");
        }
      }
    });

    it("a refusal in the browser is a page with the reason, one style and no script", async () => {
      const html = { accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
      for (const [headers, address, status, words] of [
        [{}, "/", 403, "Sign in to use Shoresh."],
        [as("stranger@camp.example"), "/?week=w", 403, "you don&#39;t|don't"],
        [server.headers, "/nowhere", 404, "nothing at this address"],
        [server.headers, "/week", 405, "can't be used here"]
      ] as const) {
        const got = await get(address, { ...headers, ...html });
        const text = await got.text();
        assert.equal(got.status, status, address);
        assert.match(text, new RegExp(words));
        assert.doesNotMatch(text, /<script|\{\{/);
        const style = /<style>([^]*)<\/style>/.exec(text)?.[1] ?? "";
        const hash = createHash("sha256").update(style).digest("base64");
        holds(got.headers, {
          ...OTHERS,
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy": `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'sha256-${hash}'; img-src data:`
        });
      }
    });

    it("can only be asked for, never sent to", async () => {
      const got = await fetch(`${server.url}${base}/page.js`, {
        method: "POST",
        headers: server.headers,
        body: "{}"
      });
      assert.equal(got.status, 405);
      assert.equal(got.headers.get("allow"), "GET");
    });

    it("the address without its last / goes to the one with it, once signed in", async () => {
      if (base === "") {
        const app = await get("/app?week=w", server.headers);
        assert.equal(app.status, 302);
        assert.equal(app.headers.get("location"), "/app/?week=w");
        assert.equal((await get("/app")).status, 403);
        return;
      }
      const app = await get("/app?week=w", server.headers);
      assert.equal(app.status, 302);
      assert.equal(app.headers.get("location"), "/try/app/?week=w");
      const out = await get("?week=w");
      assert.equal(out.status, 403);
      const got = await get("?week=w", server.headers);
      assert.equal(got.status, 302);
      assert.equal(got.headers.get("location"), "/try/?week=w");
      assert.equal(got.headers.get("cache-control"), "no-store");
    });
  });
}

describe("what goes in the page's scripts", () => {
  it("only the page's own code, the core's doorway and the screens'", async () => {
    for (const theirs of [
      "./page.ts",
      "../src/core/core.ts",
      "../../screens/week/open-week.ts"
    ]) {
      const made = await pageScript(`import ${JSON.stringify(theirs)};`);
      assert.ok(made instanceof Uint8Array, theirs);
    }
  });
  for (const other of [
    "../local/tables.ts",
    "../src/access/roles.ts",
    "../src/log.ts"
  ]) {
    it(`never ${other}`, async () => {
      await assert.rejects(
        pageScript(
          `import * as all from ${JSON.stringify(other)}; console.log(all);`
        ),
        /Not for the page: /
      );
    });
  }
});

it("a refusal's words are only ever words", async () => {
  // As wrangler gives a Worker a .bin file: its bytes.
  registerHooks({
    load: (url, context, next) =>
      url.endsWith(".bin")
        ? {
            format: "module",
            shortCircuit: true,
            source: `import { readFileSync } from "node:fs";
              export default new Uint8Array(readFileSync(new URL(${JSON.stringify(url)}))).buffer;`
          }
        : next(url, context)
  });
  const { refusalPage } = await import("../src/page/page.ts");
  const html = await refusalPage(
    403,
    `<img src=x onerror="alert(1)"> & <script>$&</script>`
  ).text();
  assert.ok(
    html.includes(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &lt;script&gt;$&amp;&lt;/script&gt;"
    ),
    html
  );
  assert.doesNotMatch(html, /<img|<script/);
});
