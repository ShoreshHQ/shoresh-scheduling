/** Gives out built/ on this computer only, with the headers in built/_headers. `node app/serve.ts` */
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { BUILT, buildApp } from "./build.ts";

type Headed = Readonly<Record<string, string>>;

/** The headers `_headers` gives an address, each rule for it in turn; `/*` is everything under it. */
function headersIn(text: string): (address: string) => Headed {
  const rules = text.split(/\n(?=\/)/).map((rule) => {
    const [where = "", ...lines] = rule.split("\n");
    const headers = lines.flatMap((line) => {
      const at = line.indexOf(": ");
      return at < 0
        ? []
        : [[line.slice(0, at).trim(), line.slice(at + 2)] as const];
    });
    return { where: where.trim(), headers };
  });
  return (address) =>
    Object.fromEntries(
      rules
        .filter(({ where }) =>
          where.endsWith("*")
            ? address.startsWith(where.slice(0, -1))
            : address === where
        )
        .flatMap(({ headers }) => headers)
    );
}

/** How each file was squeezed, once: a browser asks for the same ones again and again. */
const squeezed = new Map<string, Buffer>();
/** Brotli where the browser takes it (as Cloudflare gives it), else gzip. */
function squeeze(
  file: string,
  content: Buffer,
  wanted: string
): [string, Buffer] {
  const how = /\bbr\b/.test(wanted) ? "br" : "gzip";
  const key = `${how} ${file}`;
  let done = squeezed.get(key);
  if (done === undefined) {
    done =
      how === "br"
        ? brotliCompressSync(content, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 4 }
          })
        : gzipSync(content, { level: 1 });
    squeezed.set(key, done);
  }
  return [how, done];
}

/** What Cloudflare squeezes on its way to a browser that opens it, unless told to change nothing. */
const SQUEEZED = /^(?:text\/|application\/(?:json|wasm))/;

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
  const headersOf = headersIn(
    readFileSync(path.join(folder, "_headers"), "utf8")
  );
  // A 404 carries the headers the rules give its address, as Cloudflare's header rules go by address and
  // not by whether a file is there: a made-up file in this build's own folder is 404 and 'kept a year'.
  const server = createServer((request, reply) => {
    const { pathname, search } = new URL(request.url ?? "/", "http://here");
    // An address is a folder's, with its last slash added: a page's own links need it.
    if (!pathname.endsWith("/") && path.extname(pathname) === "") {
      const there = existsSync(path.join(folder, pathname, "index.html"));
      reply
        .writeHead(
          there ? 307 : 404,
          there
            ? {
                ...headersOf(pathname),
                location: `${path.posix.normalize(pathname)}/${search}`
              }
            : headersOf(pathname)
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
      reply.writeHead(404, headersOf(pathname)).end();
      return;
    }
    const headers = headersOf(pathname);
    const wanted = request.headers["accept-encoding"]?.toString() ?? "";
    const isSqueezed =
      SQUEEZED.test(kind) &&
      headers["cache-control"]?.includes("no-transform") !== true &&
      /\b(?:gzip|br)\b/.test(wanted);
    readFile(file).then(
      (content) => {
        const [how, body] = isSqueezed
          ? squeeze(file, content, wanted)
          : ["", content];
        reply
          .writeHead(200, {
            ...headers,
            "content-type": kind,
            ...(isSqueezed && {
              "content-encoding": how,
              vary: "accept-encoding"
            })
          })
          .end(body);
      },
      () => reply.writeHead(404, headersOf(pathname)).end()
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
