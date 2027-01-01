/**
 * What the preview's first page, the choice of camp, is made of (build/trial.ts), and what may be in
 * its script and in a camp's own site's: the choice has no records behind a web address, and a camp's
 * site has nothing that keeps its records in a visitor's browser. Built and read here with nothing
 * started and nothing sent anywhere.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { pageScript } from "../build/page.ts";
import { CHOICE_ALLOWED, headersFor } from "../build/trial.ts";
import { HEADERS, POLICY } from "../src/page/policy.ts";

describe("the choice's own styles and headers", () => {
  it("style it with the app's own tokens, and no colour, size or shadow of its own", () => {
    const css = readFileSync(
      new URL("../trial/trial.css", import.meta.url),
      "utf8"
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    // Forced colours (the last block) must name the system's colours and widths itself.
    const own = css.split("@media (forced-colors")[0] ?? "";
    assert.doesNotMatch(own, /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i, "a colour");
    assert.doesNotMatch(own, /\d\.?\d*(?:px|rem|em)\b/, "a size");
    assert.match(css, /--scheduler-color-highlight/);
    assert.match(css, /--scheduler-card-lift/);
  });

  it("are given the real page's headers, and the strict policy", () => {
    const headers = headersFor("/try", ["one"]);
    const [every = ""] = headers.trimEnd().split("\n\n");
    const [first, ...rest] = every.split("\n");
    assert.equal(first, "/try/*");
    const given = new Map(
      rest.map((line) => {
        const [name, ...value] = line.trim().split(": ");
        return [name, value.join(": ")];
      })
    );
    assert.equal(given.get("content-security-policy"), POLICY);
    assert.equal(given.get("x-frame-options"), "DENY");
    for (const [name, value] of Object.entries(HEADERS)) {
      assert.equal(given.get(name), value, name);
    }
    assert.equal(given.get("x-content-type-options"), "nosniff");
    assert.match(given.get("referrer-policy") ?? "", /same-origin|no-referrer/);
    // Nothing the page may do widens past its own files.
    assert.match(POLICY, /default-src 'none'/);
    assert.match(POLICY, /connect-src 'self'/);
    assert.match(POLICY, /frame-ancestors 'none'/);
    assert.doesNotMatch(POLICY, /'unsafe-(?:inline|eval)'|https?:|\*/);
    assert.ok(headers.split("\n").every((line) => line.length < 2000));
  });
});

describe("the choice's script and a camp's own site's", () => {
  it("the choice's holds only what it may: no records over the web, no Worker code", async () => {
    await assert.rejects(
      pageScript('import "../../screens/records/web.ts";', CHOICE_ALLOWED),
      /Not for the page: .*records\/web\.ts/
    );
    await assert.rejects(
      pageScript('import "../src/requests/records-door.ts";', CHOICE_ALLOWED),
      /Not for the page: .*src\/requests\/records-door\.ts/
    );
  });

  it("a camp's own site holds nothing that keeps its records in the browser", async () => {
    await assert.rejects(
      pageScript('import "../../screens/records/in-browser.ts";'),
      /Not for the page: .*in-browser\.ts/
    );
    await assert.rejects(
      pageScript('import "../../screens/records/camp-in-browser.ts";'),
      /Not for the page: .*records\/in-browser\.ts/
    );
  });
});
