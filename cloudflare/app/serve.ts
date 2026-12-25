/** Gives out built/ on this computer only, with the headers in built/_headers. `node app/serve.ts` */
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { BUILT, buildApp } from "./build.ts";

/** Which of a file's kept forms a browser gets: the smallest it says it can open. */
export function kept(accepts: string, has: (end: string) => boolean): string {
  const opens = accepts
    .toLowerCase()
    .split(",")
    .map((one) => one.trim())
    .filter((one) => !/;\s*q=0(?:\.0*)?$/.test(one))
    .map((one) => one.split(";")[0]?.trim());
  return (
    (
      [
        ["br", ".br"],
        ["gzip", ".gz"]
      ] as const
    ).find(([name, end]) => opens.includes(name) && has(end))?.[1] ?? ""
  );
}

const KINDS: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".woff2": "font/woff2",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
    const { pathname, search } = new URL(request.url ?? "/", "http://here");
    // An address is a folder's, with its last slash added: a page's own links need it.
    if (!pathname.endsWith("/") && path.extname(pathname) === "") {
      const there = existsSync(path.join(folder, pathname, "index.html"));
      reply
        .writeHead(
          there ? 307 : 404,
          there
            ? { location: `${path.posix.normalize(pathname)}/${search}` }
            : {}
        )
        .end();
      return;
    }
    const file = path.join(
      folder,
      pathname.endsWith("/") ? `${pathname}index.html` : pathname
    );
    const kind = KINDS[path.extname(file)];
    if (!file.startsWith(folder + path.sep) || kind === undefined) {
      reply.writeHead(404).end();
      return;
    }
    const end = kept(
      request.headers["accept-encoding"]?.toString() ?? "",
      (one) => existsSync(file + one)
    );
    readFile(file + end).then(
      (content) => {
        reply
          .writeHead(200, {
            ...headers,
            "content-type": kind,
            vary: "accept-encoding",
            ...(end !== "" && {
              "content-encoding": end === ".br" ? "br" : "gzip"
            })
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
    `Ready: ${url}try/  Ctrl+C stops it (it stops by itself after an hour).`
  );
  setTimeout(() => void stop(), 3_600_000).unref();
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
}
