/**
 * A real browser for the page's tests, its measuring and its pictures: the Chrome already on this
 * computer or GitHub's runner, driven by Chrome's own DevTools protocol over Node's own WebSocket, so
 * nothing is installed for it. It starts with an empty profile of its own, which goes when it stops.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Width } from "../app/test/chrome.ts";
import { startProgram, temporaryFolder } from "./program.ts";

export const CHROMES = [
  process.env["CHROME_PATH"],
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
];

/**
 * Chrome won't start as root with its sandbox on, and the cloud machine runs as root (CI-15). On
 * the Mac and on GitHub's runners it keeps its sandbox. scripts/cloud-ready.js checks the same way.
 */
export const sandboxFlags = (): string[] =>
  process.platform === "linux" && process.getuid?.() === 0
    ? ["--no-sandbox"]
    : [];

type Fields = Record<string, unknown>;
interface Message {
  readonly id?: number;
  readonly sessionId?: string;
  readonly method?: string;
  readonly params?: Fields;
  readonly result?: Fields;
  readonly error?: { readonly message: string };
}

/** What a request meets on its way: nothing gets there, the reply is lost, it waits for ever, or 300 ms. */
export type Trouble =
  "never gets there" | "reply lost" | "waits for ever" | "comes late";

const KEYS: Readonly<Record<string, { code: string; windows: number }>> = {
  Tab: { code: "Tab", windows: 9 },
  Enter: { code: "Enter", windows: 13 },
  Escape: { code: "Escape", windows: 27 },
  ArrowRight: { code: "ArrowRight", windows: 39 }
};

export class Page {
  readonly #send: (method: string, params?: Fields) => Promise<Fields>;
  /** What the browser complained about: errors, and anything the page's policy stopped. */
  readonly complaints: string[] = [];
  /** Every address this page and what it started asked for, in order. */
  readonly requests: string[] = [];
  #troubles: { address: string; trouble: Trouble }[] = [];
  #late: { address: string; ms: number }[] = [];
  #redirected: string[] = [];

  /** The browser this page is in, whose storage its other tabs share. */
  readonly context: string;

  constructor(
    send: (method: string, params?: Fields) => Promise<Fields>,
    context = ""
  ) {
    this.#send = send;
    this.context = context;
  }

  /** What the browser tells about this page. */
  hear(method: string, params: Fields): void {
    if (method === "Log.entryAdded") {
      const { level, text } = params["entry"] as {
        level: string;
        text: string;
      };
      if (level === "error") {
        this.complaints.push(text);
      }
    } else if (method === "Runtime.exceptionThrown") {
      this.complaints.push(JSON.stringify(params["exceptionDetails"]));
    } else if (method === "Network.requestWillBeSent") {
      this.requests.push((params["request"] as { url: string }).url);
    } else if (method === "Fetch.requestPaused") {
      void this.#passOn(params);
    }
  }

  async #passOn(params: Fields): Promise<void> {
    const { url } = params["request"] as { url: string };
    const { requestId } = params;
    const late = this.#late.find(({ address }) => url.endsWith(address));
    if (late !== undefined && params["responseStatusCode"] === undefined) {
      await new Promise((resolve) => setTimeout(resolve, late.ms));
    }
    if (this.#redirected.some((address) => url.endsWith(address))) {
      // As a camp's sign-in sends a file elsewhere once it has ended.
      await this.#send("Fetch.fulfillRequest", {
        requestId,
        responseCode: 302,
        responseHeaders: [{ name: "Location", value: "/sign-in" }]
      }).catch(() => undefined);
      return;
    }
    const isReply = params["responseStatusCode"] !== undefined;
    const met = this.#troubles.find(({ address }) => url.endsWith(address));
    const stops =
      met !== undefined && (met.trouble !== "reply lost" || isReply);
    if (met !== undefined && stops) {
      this.#troubles = this.#troubles.filter((one) => one !== met);
      if (met.trouble === "waits for ever") {
        return;
      }
      if (met.trouble === "comes late") {
        await wait(300);
        await this.#send("Fetch.continueRequest", { requestId }).catch(
          () => undefined
        );
        return;
      }
    }
    await this.#send(stops ? "Fetch.failRequest" : "Fetch.continueRequest", {
      requestId,
      ...(stops && { errorReason: "ConnectionReset" })
    }).catch(() => undefined);
  }

  /** The next request to this address meets it. */
  async trouble(address: string, trouble: Trouble): Promise<void> {
    this.#troubles.push({ address, trouble });
    await this.#send("Fetch.enable", {
      patterns: ["Request", "Response"].map((requestStage) => ({
        urlPattern: `*${address}`,
        requestStage
      }))
    });
  }

  /** Every request to an address ending so is answered by sending it to a sign-in page. */
  async redirect(address: string): Promise<void> {
    this.#redirected.push(address);
    await this.#send("Fetch.enable", {
      patterns: [{ urlPattern: `*${address}`, requestStage: "Request" }]
    });
  }

  /** Every request to an address ending so is answered this many milliseconds late, from here on. */
  async late(address: string, ms: number): Promise<void> {
    this.#late.push({ address, ms });
    // Enabling again replaces the patterns, so every address held late is named each time.
    await this.#send("Fetch.enable", {
      patterns: this.#late.map(({ address: one }) => ({
        urlPattern: `*${one}`,
        requestStage: "Request"
      }))
    });
  }

  /** Sent with every request from here on: who is signed in, and which made-up camp. */
  async headers(headers: Readonly<Record<string, string>>): Promise<void> {
    await this.#send("Network.setExtraHTTPHeaders", { headers });
  }

  async size(width: Width, height: number): Promise<void> {
    await this.#send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false
    });
  }

  /** Runs in every page opened from here on, before anything of the page's own. */
  async first(script: string): Promise<void> {
    await this.#send("Page.addScriptToEvaluateOnNewDocument", {
      source: script
    });
  }

  /** What the person asked their computer for, such as `forced-colors: active`. */
  async prefers(name: string, value: string): Promise<void> {
    await this.#send("Emulation.setEmulatedMedia", {
      features: [{ name, value }]
    });
  }

  async goto(url: string): Promise<void> {
    // Another page than the one there now, even at the same address.
    await this.run("window.isBefore = true");
    await this.#send("Page.navigate", { url });
    await this.until(
      "!window.isBefore && document.readyState === 'complete' && location.href !== 'about:blank'"
    );
  }

  async reload(): Promise<void> {
    await this.run("window.isBefore = true");
    await this.#send("Page.reload");
    await this.until("!window.isBefore && document.readyState === 'complete'");
  }

  /** What an expression gives in the page; a promise is waited for. */
  async run(expression: string): Promise<unknown> {
    const { result, exceptionDetails } = await this.#send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (exceptionDetails !== undefined) {
      throw new Error(`in the page: ${JSON.stringify(exceptionDetails)}`);
    }
    return (result as Fields)["value"];
  }

  async until(expression: string, seconds = 30): Promise<void> {
    const end = Date.now() + seconds * 1000;
    for (;;) {
      // While a page is being replaced there is nothing to ask.
      if ((await this.run(expression).catch(() => false)) === true) {
        return;
      }
      if (Date.now() > end) {
        const text = await this.run("document.body.innerText");
        throw new Error(`never came: ${expression}\nthe page: ${String(text)}`);
      }
      await wait(10);
    }
  }

  async text(selector = "body"): Promise<string> {
    return String(
      await this.run(
        `document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`
      )
    );
  }

  /**
   * Clicks the middle of it with the mouse, as a person does, and fails if the press lands on
   * something else (it moved, or something covers it), gets no click at all, or loads another page
   * when it is not a link or a form (`loads`: a button that reloads the page says so).
   */
  async click(selector: string, loads = false): Promise<void> {
    const at = await this.point(selector);
    // The very element aimed at, not any that the selector would match.
    const mayLoad = (await this.run(`(() => {
      const aimed = document.querySelector(${JSON.stringify(selector)});
      window.pressed = null;
      addEventListener("click", ({ target }) => {
        window.pressed = target === aimed || aimed?.contains(target)
          ? "it" : target.outerHTML.slice(0, 200);
      }, { capture: true, once: true });
      return aimed?.closest("a[href], form, [data-action=reload]") !== null;
    })()`)) as boolean;
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.#send("Input.dispatchMouseEvent", {
        type,
        ...at,
        button: "left",
        clickCount: 1
      });
    }
    // Gone with the page, when the press loads another.
    const gone = Symbol("gone");
    const pressed = await this.run("window.pressed").catch(() => gone);
    // A new page has no record of the press.
    if (pressed === gone || pressed === undefined) {
      if (!mayLoad && !loads) {
        throw new Error(`the press on ${selector} loaded another page`);
      }
    } else if (pressed === null) {
      throw new Error(`the press on ${selector} got no click`);
    } else if (pressed !== "it") {
      throw new Error(
        `the press on ${selector} landed on ${JSON.stringify(pressed)}`
      );
    }
  }

  /**
   * A pointer that is not the mouse (a finger, a pen) moves over the page, as on a computer that
   * has a mouse and a touch screen. Sent from the page: switching Chrome to touch would make it
   * say it has no mouse at all, which is another case.
   */
  async otherPointerAcross(
    type: "touch" | "pen",
    from: [number, number],
    to: [number, number]
  ): Promise<void> {
    await this.run(`(() => {
      for (const [x, y] of [${JSON.stringify(from)}, ${JSON.stringify(to)}]) {
        dispatchEvent(new PointerEvent("pointermove", {
          pointerType: ${JSON.stringify(type)}, clientX: x, clientY: y, bubbles: true
        }));
      }
    })()`);
  }

  /** The mouse moves to a place on the page. */
  async mouseTo(x: number, y: number): Promise<void> {
    await this.#send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y
    });
  }

  async point(selector: string): Promise<{ x: number; y: number }> {
    const at = await this.#middleOf(selector);
    await this.#send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
    return at;
  }

  async #middleOf(selector: string): Promise<{ x: number; y: number }> {
    const at = (await this.run(`(() => {
      const one = document.querySelector(${JSON.stringify(selector)});
      if (one === null) return null;
      one.scrollIntoView({ block: "nearest", inline: "nearest" });
      const { x, y, width, height } = one.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`)) as { x: number; y: number } | null;
    if (at === null) {
      throw new Error(`the page has no ${selector}`);
    }
    return at;
  }

  async press(key: string, shift = false): Promise<void> {
    const known = KEYS[key];
    if (known === undefined) {
      throw new Error(`no such key here: ${key}`);
    }
    for (const type of ["keyDown", "keyUp"]) {
      await this.#send("Input.dispatchKeyEvent", {
        type,
        key,
        code: known.code,
        windowsVirtualKeyCode: known.windows,
        modifiers: shift ? 8 : 0,
        ...(key === "Enter" && type === "keyDown" && { text: "\r" })
      });
    }
  }

  async picture(): Promise<Uint8Array> {
    const { data } = await this.#send("Page.captureScreenshot", {
      format: "png"
    });
    return Buffer.from(String(data), "base64");
  }

  async close(): Promise<void> {
    await this.#send("Page.close");
  }

  async start(): Promise<void> {
    for (const domain of ["Page", "Runtime", "Log", "Network"]) {
      await this.#send(`${domain}.enable`);
    }
    await this.size(1280, 800);
  }
}

export interface Browser {
  /**
   * A new page, sharing nothing with the others, or, given one, another tab of that page's own
   * browser: the same storage and cookies, as a person's second tab has.
   */
  readonly page: (sameBrowserAs?: Page) => Promise<Page>;
  /** The processes running the pages and their workers. */
  readonly renderers: () => Promise<number[]>;
  readonly stop: () => Promise<void>;
}

/**
 * What the browser says its pointer is, whatever this computer has: a mouse (hover, fine), or a
 * touch screen (no hover, coarse). Headless Chrome on Linux has no mouse of its own to report.
 */
const POINTERS = {
  mouse:
    "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
  touch:
    "--blink-settings=primaryHoverType=1,availableHoverTypes=1,primaryPointerType=2,availablePointerTypes=2"
} as const;

export async function startBrowser(
  pointer: keyof typeof POINTERS = "mouse"
): Promise<Browser> {
  const chrome = CHROMES.find((one) => one !== undefined && existsSync(one));
  if (chrome === undefined) {
    throw new Error("Chrome isn't on this computer (CHROME_PATH says where)");
  }
  const profile = temporaryFolder("first-screen");
  const { child, stop } = startProgram(
    chrome,
    [
      "--headless=new",
      ...sandboxFlags(),
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      POINTERS[pointer],
      // It asks nobody anything but the Worker on this computer.
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "about:blank"
    ],
    { stdio: "ignore" },
    "SIGKILL",
    profile
  );
  let failed: Error | undefined;
  child.once("error", (error) => (failed = error));
  const said = path.join(profile, "DevToolsActivePort");
  const end = Date.now() + 30_000;
  while (!existsSync(said) || readFileSync(said, "utf8") === "") {
    if (failed !== undefined || Date.now() > end) {
      await stop();
      throw failed ?? new Error("Chrome did not start");
    }
    await wait(50);
  }
  const [port = "", address = ""] = readFileSync(said, "utf8").split("\n");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${address}`);
  const isOpen = await new Promise<boolean>((resolve) => {
    socket.onopen = () => {
      resolve(true);
    };
    socket.onerror = () => {
      resolve(false);
    };
  });
  if (!isOpen) {
    await stop();
    throw new Error("Chrome did not answer");
  }

  let count = 0;
  const waiting = new Map<number, (message: Message) => void>();
  const pages = new Map<string, Page>();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data)) as Message;
    if (message.id !== undefined) {
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    } else if (message.method !== undefined) {
      pages
        .get(message.sessionId ?? "")
        ?.hear(message.method, message.params ?? {});
    }
  };
  const send = (
    method: string,
    params: Fields = {},
    sessionId?: string
  ): Promise<Fields> =>
    new Promise((resolve, reject) => {
      const id = ++count;
      const late = setTimeout(() => {
        reject(new Error(`${method}: no answer from Chrome in 60 seconds`));
      }, 60_000);
      waiting.set(id, ({ result, error }) => {
        clearTimeout(late);
        if (result === undefined) {
          reject(new Error(`${method}: ${error?.message ?? "no result"}`));
        } else {
          resolve(result);
        }
      });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  return {
    page: async (sameBrowserAs) => {
      const browserContextId =
        sameBrowserAs?.context ??
        String((await send("Target.createBrowserContext"))["browserContextId"]);
      const { targetId } = await send("Target.createTarget", {
        url: "about:blank",
        browserContextId
      });
      const { sessionId } = await send("Target.attachToTarget", {
        targetId,
        flatten: true
      });
      const session = String(sessionId);
      const page = new Page(
        (method, params) => send(method, params, session),
        browserContextId
      );
      pages.set(session, page);
      await page.start();
      return page;
    },
    renderers: async () => {
      const { processInfo } = await send("SystemInfo.getProcessInfo");
      return (processInfo as { id: number; type: string }[])
        .filter(({ type }) => type === "renderer")
        .map(({ id }) => id);
    },
    stop: async () => {
      // Asked first, so its helpers end too: killed outright, they go on writing in the profile.
      await stop(() => send("Browser.close"));
      socket.close();
    }
  };
}
