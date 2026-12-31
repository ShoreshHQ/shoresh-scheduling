/**
 * The page's own files, carried inside the Worker (build/page.ts). They are answered only by
 * requests.ts, after its sign-in and role checks like everything else: nothing on Cloudflare serves
 * them on its own, so no setting can open a way past sign-in.
 */
import built from "../../page/built/page.bin";
import { unpack, type PageFile } from "./packed.ts";
import { HEADERS, NOTHING_ELSE, POLICY } from "./policy.ts";

const { files, refusal } = unpack(built);

/** A page is a folder's address: its own links are looked for inside it. */
const isPage = (address: string): boolean => address.endsWith("/");

/** The page's addresses, each with its reply; a page's without its last / goes to the one with it. */
export const PAGE_FILES: ReadonlyMap<string, (request: Request) => Response> =
  new Map(
    files.flatMap((file): [string, (request: Request) => Response][] => {
      const reply = replyWith(file);
      return isPage(file.address) && file.address !== "/"
        ? [
            [file.address.slice(0, -1), reply],
            [file.address, reply]
          ]
        : [[file.address, reply]];
    })
  );

function replyWith(file: PageFile): (request: Request) => Response {
  return (request) => {
    const { pathname, search } = new URL(request.url);
    if (isPage(file.address) && !pathname.endsWith("/")) {
      // At /try or /app the page's own files would be looked for beside it, not inside it.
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
      // A page itself is never kept, so Back can't show a camp's week after signing out. Its
      // files, which say nothing of any camp, are kept but asked about each time: sign-in is
      // checked, and an update is seen at once.
      "cache-control": isPage(file.address) ? "no-store" : "private, no-cache",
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
