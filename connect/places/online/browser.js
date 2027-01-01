/**
 * The person's own browser: opening the sign-in page in it, and hearing its one answer on this
 * computer (RFC 8252, a loopback address).
 */
const http = require("http");
const { execFile } = require("child_process");

/** Opens an https page in the person's browser; answers whether it could. */
function openBrowser(
  page,
  { run = execFile, platform = process.platform, env = process.env } = {}
) {
  if (new URL(page).protocol !== "https:") return Promise.resolve(false);
  const [file, ...args] =
    platform === "darwin"
      ? ["/usr/bin/open", page]
      : platform === "win32"
        ? [
            `${env.SystemRoot || env.SYSTEMROOT || "C:\\Windows"}\\System32\\rundll32.exe`,
            "url.dll,FileProtocolHandler",
            page
          ]
        : ["xdg-open", page];
  return new Promise((resolve) => {
    // Some openers live as long as the browser does: one still running after a moment has opened it.
    const opened = setTimeout(() => resolve(true), 3000);
    const child = run(file, args, { maxBuffer: Infinity }, (error) => {
      clearTimeout(opened);
      resolve(!error);
    });
    child?.unref?.();
  });
}

const escaped = (words) =>
  words.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function pageOf(title, sentences) {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escaped(title)}</title></head>
<body><main><h1>${escaped(title)}</h1>
${sentences.map((s) => `<p>${escaped(s)}</p>`).join("\n")}
</main></body>
</html>
`;
}

/**
 * Listens on 127.0.0.1, on a port the computer picks, for the one answer that carries `state`.
 * Anything else that knocks is turned away and the wait goes on, so a stray page can neither
 * answer nor end it. `answer` gives { params, show } once, or null when the time is up; `show` puts
 * the page the person is left with, and the browser waits for it. `close` stops listening.
 */
function listenForAnswer(state, limit) {
  let waiting = null;
  let hear;
  const answer = new Promise((resolve) => {
    hear = resolve;
  });
  const reply = (response, status, title, sentences) => {
    if (response.destroyed) return Promise.resolve(); // the page was closed meanwhile
    response.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      Connection: "close"
    });
    return new Promise((done) => {
      response.on("close", done);
      response.end(pageOf(title, sentences));
    });
  };
  const server = http.createServer((request, response) => {
    const here = `127.0.0.1:${server.address()?.port}`;
    const url = URL.canParse(request.url, `http://${here}`)
      ? new URL(request.url, `http://${here}`)
      : null;
    const theAnswer =
      url &&
      !waiting &&
      request.method === "GET" &&
      request.headers.host === here &&
      url.pathname === "/answer" &&
      url.searchParams.getAll("state").length === 1 &&
      url.searchParams.get("state") === state;
    if (!theAnswer) {
      reply(response, 404, "Nothing here", ["This isn't a page of Shoresh's."]);
      return;
    }
    waiting = response;
    hear({
      params: url.searchParams,
      show: (title, sentences) => reply(response, 200, title, sentences)
    });
  });
  const timer = setTimeout(() => hear(null), limit);
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () =>
      resolve({
        address: `http://127.0.0.1:${server.address().port}/answer`,
        answer,
        close() {
          clearTimeout(timer);
          server.close();
          server.closeAllConnections();
        }
      })
    );
  });
}

module.exports = { openBrowser, listenForAnswer };
