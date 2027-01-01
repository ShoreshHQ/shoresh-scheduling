/**
 * How a browser reaches the camp's own Worker: posts to one of its addresses, and what comes back.
 */
import { refused, type Failure } from "./failure.ts";
import {
  failureIn,
  isFields,
  isOutOfRequests,
  isSentToSignIn,
  NO_ANSWER
} from "./not-sent.ts";

/** How much of a save has been sent: `loaded` is null when the browser can't tell. */
export type Sent = (loaded: number | null, total: number) => void;

/** The browser's own, or a test's. `sent`: asked to be told of what goes as it goes. */
export type Send = (
  url: string,
  init: RequestInit,
  sent?: Sent
) => Promise<Response>;

/** What a page may ask to be told of while something is asked for. */
export interface Told {
  /**
   * Some of the reply came, as it comes. Asked for, the reply is given up on only once nothing has
   * come for `WAIT_MS`, however long all of it takes.
   */
  readonly onArrived?: () => void;
  readonly onSent?: Sent;
}

/**
 * Longer than any reply should take to something small; past it, whether it was done can't be known.
 * Something large is given the time to send it as well, as if it weren't packed (`waitFor`).
 */
export const WAIT_MS = 30_000;
/** What a slow line sends in a second: half a megabit. */
const SLOW_LINE_BYTES = 62_500;
/** The most one save may be (kept-camp.ts) is waited for under five minutes. */
const waitFor = (said: string): number =>
  WAIT_MS +
  Math.floor(new TextEncoder().encode(said).length / SLOW_LINE_BYTES) * 1000;

/** Less than this goes as it is: packing it saves nothing a person would notice. */
const WORTH_PACKING = 20_000;

/** What is sent, packed when that makes a slow line's wait shorter; only a camp's save is ever so large. */
async function packed(text: string): Promise<string | Uint8Array<ArrayBuffer>> {
  const bytes = new TextEncoder().encode(text);
  // An older browser that can't pack sends it as it is.
  if (bytes.length < WORTH_PACKING || !("CompressionStream" in globalThis)) {
    return text;
  }
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A reply of the camp's own: what it answered, not yet read, or why not. */
type Reply = { readonly answered: unknown } | { readonly failure: Failure };

/** Given up on when nothing has come for `ms`: `more` starts the wait again. */
function quietFor(ms: number) {
  const over = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const stop = (): void => {
    clearTimeout(timer);
  };
  const more = (): void => {
    stop();
    timer = setTimeout(() => {
      over.abort(new DOMException("nothing came", "TimeoutError"));
    }, ms);
  };
  more();
  return { signal: over.signal, more, stop };
}

/**
 * Gets a file, given up on only once nothing of it has come for `ms`, however long all of it takes on
 * a slow line.
 */
export async function fileAsItComes(
  url: string,
  init: RequestInit,
  ms: number
): Promise<{ readonly ok: boolean; readonly text: string }> {
  const quiet = quietFor(ms);
  try {
    const response = await fetch(url, { ...init, signal: quiet.signal });
    return { ok: response.ok, text: await asItComes(response, quiet.more) };
  } finally {
    quiet.stop();
  }
}

/** The reply's text, telling of each part of it as it comes. */
async function asItComes(
  response: Response,
  came: () => void
): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return response.text();
  }
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    came();
    text += decoder.decode(value, { stream: true });
  }
}

/** How long is given to tell a sign-in that ended from a line that dropped. */
const PROBE_MS = 10_000;

/**
 * Sends as `fetch` can't: telling how much has gone. It can't tell of a sign-in that ended, as `fetch`
 * can, since it follows the redirect and fails at the sign-in's own site: so when it fails, the camp is
 * asked who is signed in, and the answer to that says.
 */
function sendsTelling(
  url: string,
  init: RequestInit,
  sent: Sent
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const signal = init.signal ?? null;
    const stop = (): void => {
      request.abort();
    };
    const sentAway = { type: "opaqueredirect", status: 0 } as Response;
    const done = (): void => {
      signal?.removeEventListener("abort", stop);
    };
    request.open(init.method ?? "GET", url);
    for (const [name, value] of new Headers(init.headers)) {
      request.setRequestHeader(name, value);
    }
    request.upload.addEventListener("progress", (one) => {
      sent(one.lengthComputable ? one.loaded : null, one.total);
    });
    request.upload.addEventListener("load", (one) => {
      sent(one.total, one.total);
    });
    request.addEventListener("load", () => {
      done();
      resolve(
        request.responseURL === new URL(url, location.href).href
          ? new Response(request.responseText, { status: request.status })
          : sentAway
      );
    });
    request.addEventListener("abort", () => {
      done();
      reject(signal?.reason as DOMException);
    });
    request.addEventListener("error", () => {
      done();
      const lost = new TypeError("the camp wasn't reached");
      fetch(new URL("../me", new URL(url, location.href)), {
        redirect: "manual",
        signal: AbortSignal.timeout(PROBE_MS)
      }).then(
        (probe) => {
          if (isSentToSignIn(probe)) {
            resolve(sentAway);
          } else {
            reject(lost);
          }
        },
        () => {
          reject(lost);
        }
      );
    });
    signal?.addEventListener("abort", stop);
    request.send((init.body ?? null) as XMLHttpRequestBodyInit | null);
  });
}

const browserSends: Send = (url, init, sent) =>
  sent === undefined || !("XMLHttpRequest" in globalThis)
    ? fetch(url, init)
    : sendsTelling(url, init, sent);

/** Posts to one of the camp's addresses, under `base`. */
export function asking(base: string, send: Send = browserSends) {
  return async (
    address: string,
    body: object,
    { onArrived, onSent }: Told = {}
  ): Promise<Reply> => {
    let reply: unknown;
    let quiet: ReturnType<typeof quietFor> | undefined;
    try {
      const asText = JSON.stringify(body);
      const sent = await packed(asText);
      quiet = onArrived && quietFor(WAIT_MS);
      const response = await send(
        `${base}/${address}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: sent,
          redirect: "manual",
          signal: quiet?.signal ?? AbortSignal.timeout(waitFor(asText))
        },
        onSent
      );
      if (isSentToSignIn(response)) {
        return refused("signInNeeded");
      }
      const said =
        onArrived === undefined
          ? await response.text()
          : await asItComes(response, () => {
              quiet?.more();
              onArrived();
            });
      if (isOutOfRequests(said)) {
        return refused("dayLimit");
      }
      reply = JSON.parse(said);
    } catch {
      return NO_ANSWER;
    } finally {
      quiet?.stop();
    }
    if (!isFields(reply)) {
      return NO_ANSWER;
    }
    if ("answer" in reply) {
      return { answered: reply["answer"] };
    }
    const failure = failureIn(reply);
    return failure === null ? NO_ANSWER : { failure };
  };
}
