/**
 * The front of a camp's own site in a real Chrome, through the real Worker: the app is there, at the
 * site's root or under a path, and asks for nothing outside it; and the page holds its policy.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startBrowser, type Browser, type Page } from "../local/browser.ts";
import { OWNER } from "../local/server.ts";
import { startPlace, type Place } from "./place.ts";

let browser: Browser;
before(async () => {
  browser = await startBrowser();
});
after(() => browser.stop());

/** The app drawn over a camp not begun: its first question. */
const asksForTheName =
  'document.body.innerText.includes("Start by naming your camp.")';

for (const basePath of ["/", "/try"]) {
  describe(`the app at the front of a site living at ${basePath}`, () => {
    let place: Place;
    let front: string;
    before(async () => {
      place = await startPlace(basePath);
      front = `${place.server().url}${basePath === "/" ? "" : basePath}/`;
    });
    after(() => place.stop());

    /** The site's front, opened by the owner, with the app up. */
    const open = async (address = front): Promise<Page> => {
      const page = await browser.page();
      await page.headers({
        "x-local-camp": "front",
        "cf-access-jwt-assertion": place.server().access.signIn(OWNER)
      });
      await page.goto(address);
      await page.until(asksForTheName);
      return page;
    };

    it("opens there, and asks for nothing outside the site", async () => {
      // Opened without the last /, as a person types it.
      const page = await open(
        basePath === "/" ? front : front.replace(/\/$/, "")
      );
      assert.equal(await page.run("location.href"), front);
      assert.equal(await page.run("document.title"), "Your camp · Shoresh");
      // The engine starts coming as the page opens.
      await page.until(
        "performance.getEntriesByType('resource').some((one) => one.name.endsWith('/engine.wasm'))"
      );
      assert.ok(page.requests.includes(`${front}camp/read`));
      assert.deepEqual(
        page.requests.filter(
          (asked) => asked.startsWith("http") && !asked.startsWith(front)
        ),
        [front.replace(/\/$/, "")].filter(() => basePath !== "/")
      );
      assert.deepEqual(page.complaints, []);
    });

    it(
      "stops scripts and styles written into it, and asking anyone else",
      { skip: basePath !== "/" && "the same page and headers" },
      async () => {
        const page = await open();
        const tried = (await page.run(`(async () => {
          const stopped = [];
          document.addEventListener("securitypolicyviolation", (event) =>
            stopped.push(event.effectiveDirective));
          const script = document.createElement("script");
          script.textContent = "window.ran = true";
          document.head.append(script);
          const markup = document.createElement("div");
          markup.innerHTML = '<img src="x" onerror="window.ran = true"><b style="color:red">b</b>';
          document.head.append(markup);
          const link = document.createElement("a");
          link.href = "javascript:window.ran = true";
          document.body.append(link);
          link.click();
          const asked = await fetch("https://elsewhere.example/").then(() => "answered", () => "stopped");
          await new Promise((resolve) => setTimeout(resolve, 200));
          return { stopped: [...new Set(stopped)].sort(), ran: window.ran === true, asked };
        })()`)) as { stopped: string[]; ran: boolean; asked: string };
        assert.equal(tried.ran, false);
        assert.equal(tried.asked, "stopped");
        for (const directive of [
          "connect-src",
          "script-src-elem",
          "style-src-attr"
        ]) {
          assert.ok(tried.stopped.includes(directive), directive);
        }
      }
    );

    it(
      "a press that lands on something else is told, not lost (local/browser.ts)",
      { skip: basePath !== "/" && "the same page" },
      async () => {
        const page = await open();
        await page.run(`(() => {
          const cover = document.createElement("div");
          cover.id = "cover";
          document.body.append(cover);
          cover.style.position = "fixed";
          cover.style.inset = "0";
          cover.style.zIndex = "2147483647";
          const under = document.createElement("button");
          under.id = "under";
          document.body.prepend(under);
          under.textContent = "Under";
        })()`);
        await assert.rejects(page.click("#under"), /landed on .*id=.*cover/);
      }
    );

    it(
      "is read again when the browser brings back a page it kept whole",
      { skip: basePath !== "/" && "the same page" },
      async () => {
        const page = await open();
        await page.run(`(() => {
          window.isKept = true;
          dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
        })()`);
        await page.until("window.isKept === undefined", 10);
        await page.until(asksForTheName);
      }
    );
  });
}
