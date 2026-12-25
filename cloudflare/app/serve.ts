/** Gives out built/ on this computer only, with the headers in built/_headers. `node app/serve.ts` */
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { BUILT, buildApp } from "./build.ts";

const KINDS: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2"
};

export async function serveApp(
  port = 0,
  folder = BUILT
): Promise<{ readonly url: string; readonly stop: () => Promise<void> }> {
  const headers = Object.fromEntries(
    readFileSync(path.join(folder, "_headers"), "utf8")
      .split("\n")
      .slice(1)
      .flatMap((line) => {
        const at = line.indexOf(": ");
        return at < 0 ? [] : [[line.slice(0, at).trim(), line.slice(at + 2)]];
      })
  ) as Record<string, string>;
  const server = createServer((request, reply) => {
    const { pathname } = new URL(request.url ?? "/", "http://here");
    const file = path.join(folder, pathname === "/" ? "index.html" : pathname);
    const kind = KINDS[path.extname(file)];
    if (!file.startsWith(folder + path.sep) || kind === undefined) {
      reply.writeHead(404).end();
      return;
    }
    readFile(file).then(
      (content) => {
        // Not squeezed: `no-transform` stops Cloudflare from doing it too.
        reply
          .writeHead(200, {
            ...headers,
            "content-type": kind
          })
          .end(content);
      },
      () => reply.writeHead(404).end()
    );
  });
  await new Promise<void>((ready) => server.listen(port, "127.0.0.1", ready));
  const { port: at } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(at)}/`,
    stop: () =>
      new Promise((done) => {
        server.close(() => {
          done();
        });
        server.closeAllConnections();
      })
  };
}

if (process.argv[1] === import.meta.filename) {
  await buildApp();
  const { url, stop } = await serveApp(8790);
  console.log(
    `Ready: ${url}  Ctrl+C stops it (it stops by itself after an hour).`
  );
  setTimeout(() => void stop(), 3_600_000).unref();
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
}
