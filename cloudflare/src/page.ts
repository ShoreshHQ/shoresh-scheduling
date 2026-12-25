/**
 * The page's own files, carried inside the Worker (build/page.ts). They are answered only by
 * requests.ts, after its sign-in and role checks like everything else: nothing on Cloudflare serves
 * them on its own, so no setting can open a way past sign-in.
 */
import built from "../page/built/page.bin";
import { unpack, type PageFile } from "./packed.ts";

const { files, refusal } = unpack(built);

/**
 * What a browser lets the page do. Nothing unless named: its own scripts, styles, fonts and
 * addresses, and compiling the core's WebAssembly. No script or style written into the page runs,
 * no other site can show it in a frame, and it can send a form nowhere.
 */
const NOTHING_ELSE =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const POLICY = `${NOTHING_ELSE}; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src data:`;

const HEADERS = {
  "x-content-type-options": "nosniff",
  // Which week is open is in the address: no other site is told it.
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy":
    "camera=(), geolocation=(), microphone=(), payment=(), usb=()"
};

/** The page's addresses, each with its reply. */
export const PAGE_FILES: ReadonlyMap<string, (request: Request) => Response> =
  new Map(files.map((file) => [file.address, replyWith(file)]));

function replyWith(file: PageFile): (request: Request) => Response {
  return (request) => {
    const { pathname, search } = new URL(request.url);
    if (file.address === "/" && !pathname.endsWith("/")) {
      // At /try the page's own files would be looked for beside it, not inside it.
      return new Response(null, {
        status: 302,
        headers: {
          ...HEADERS,
          "cache-control": "no-store",
          location: `${pathname}/${search}`
        }
      });
    }
    const headers = {
      ...HEADERS,
      "content-security-policy": POLICY,
      "content-type": file.type,
      // The page itself is never kept, so Back can't show a camp's week after signing out. Its
      // files, which say nothing of any camp, are kept but asked about each time: sign-in is
      // checked, and an update is seen at once.
      "cache-control": file.address === "/" ? "no-store" : "private, no-cache",
      etag: file.etag
    };
    // Cloudflare marks the tag weak when it compresses the answer on its way.
    const known = request.headers.get("if-none-match")?.replace(/^W\//, "");
    return known === file.etag
      ? new Response(null, { status: 304, headers })
      : new Response(file.body, { headers });
  };
}

/** Whether a person is opening an address in a browser, rather than a page asking for data. */
export function opensPage({ method, headers }: Request): boolean {
  return (
    method === "GET" && (headers.get("accept") ?? "").includes("text/html")
  );
}

const ESCAPED: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;"
};

/** A refusal as a page that says why, and nothing about the camp. */
export function refusalPage(status: number, words: string): Response {
  const page = refusal.html.replace("{{words}}", () =>
    words.replace(/[&<>"]/g, (letter) => ESCAPED[letter] ?? "")
  );
  return new Response(page, {
    status,
    headers: {
      ...HEADERS,
      "content-security-policy": `${NOTHING_ELSE}; style-src 'sha256-${refusal.styleHash}'; img-src data:`,
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
