import { createElement } from "lwc";
import About, { readAbout, acceptedLine } from "c/about";
import termsState from "@salesforce/apex/TermsGate.state";
import { PUBLISHER, SHORT_TERMS } from "c/termsText";
import { ABOUT, LEGAL } from "../aboutText";
import { flush } from "test-support/flush";

jest.mock("@salesforce/apex/TermsGate.state", () => ({ default: jest.fn() }), {
  virtual: true
});

// Node's own file reading, required as the repo's other tests do (an import would read as an
// Aura library to the code analyzer).
const { readFileSync } = require("fs");
const { join } = require("path");

const ROOT = join(__dirname, "../../../../../..");

function mount() {
  const element = createElement("c-about", { is: About });
  document.body.appendChild(element);
  return element;
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
const text = (node) => node.textContent.replace(/\s+/g, " ").trim();

const ACCEPTED = {
  version: "2026-12-13-fcdf3f9f",
  accepted: true,
  acceptedVersion: "2026-12-13-fcdf3f9f",
  acceptedBy: "Dana Admin",
  acceptedOn: "December 13, 2026"
};

beforeEach(() => {
  termsState.mockResolvedValue(ACCEPTED);
});

afterEach(() => {
  while (document.body.firstChild) document.body.firstChild.remove();
  jest.clearAllMocks();
});

describe("readAbout", () => {
  const about = readAbout(ABOUT);

  // Greg's About, as he wrote it 2026-12-13, footnote 2 added at his request (the wiki's
  // manifesto page).
  it("reads the title, the four headings and the two notes", () => {
    expect(about.title).toBe("About Shoresh");
    expect(about.blocks.filter((b) => b.heading).map((b) => b.text)).toEqual([
      "A piece of software about camp",
      "Where it lives",
      "A word about artificial intelligence",
      "Why it exists"
    ]);
    expect(about.notes.map((n) => n.note)).toEqual([1, 2]);
    expect(about.notes[1].text).toBe(
      "Written with help from Claude and ChatGPT."
    );
  });

  it("puts root and Maintaining a Tetherball Court in italics, inside their paragraphs", () => {
    const italic = about.blocks
      .flatMap((b) => b.runs || [])
      .filter((r) => r.italic)
      .map((r) => r.text);
    expect(italic).toEqual(["root", "Maintaining a Tetherball Court"]);
  });

  it("turns each superscript number into a link to its note, in order", () => {
    const refs = about.blocks
      .flatMap((b) => b.runs || [])
      .filter((r) => r.note)
      .map((r) => r.note);
    expect(refs).toEqual([1, 2]);
  });

  it("puts the subtitle in italics as a whole paragraph, and no other", () => {
    const italic = about.blocks.filter((b) => b.className === "lede");
    expect(italic).toHaveLength(1);
    expect(italic[0].runs[0].text).toMatch(
      /^There is a reasonably good argument that the existence of an About page/
    );
    expect(about.credit).toHaveLength(0);
  });

  it("keeps every word: the page's text is the draft's, less its markup", () => {
    const shown = [
      about.title,
      ...about.blocks.map((b) => {
        if (b.heading) return b.text;
        return b.runs.map((r) => r.text ?? "").join("");
      }),
      ...about.notes.map((n) => n.text),
      ...about.credit.map((b) => b.runs.map((r) => r.text).join(""))
    ].join("");
    const plain = ABOUT.replace(/[#*⁰¹²³⁴⁵⁶⁷⁸⁹]|---|\s/g, "");
    expect(shown.replace(/\s/g, "")).toBe(plain);
  });
});

describe("c-about", () => {
  it("shows About as prose: its title, headings and paragraphs", async () => {
    const element = mount();
    await Promise.resolve();
    expect(text($(element, '[data-id="about"] h3'))).toBe("About Shoresh");
    expect($$(element, '[data-id="about"] h4')).toHaveLength(4);
    expect(text($(element, ".lede"))).toMatch(
      /particularly interested in disputing that argument\.$/
    );
    expect(
      $$(element, '[data-id="about"] .para em').map((em) => em.textContent)
    ).toEqual(["root", "Maintaining a Tetherball Court"]);
    expect(element.shadowRoot.textContent).not.toMatch(/\*/);
    await expect(element).toBeAccessible();
  });

  it("links each footnote number to its note, and each note back", async () => {
    const element = mount();
    await Promise.resolve();
    const refs = $$(element, "a.ref");
    expect(refs.map((a) => a.getAttribute("aria-label"))).toEqual([
      "Note 1",
      "Note 2"
    ]);
    expect(refs.every((a) => a.parentElement.tagName === "SUP")).toBe(true);

    refs[0].click();
    const note = $(element, 'li[data-note="1"]');
    expect(element.shadowRoot.activeElement).toBe(note);
    expect(text(note)).toMatch(/^1 ?A camp director standing in a field/);

    note.querySelector("a.back").click();
    expect(element.shadowRoot.activeElement).toBe(refs[0]);
    // Note 2 is the last paragraph's, Greg's credit line.
    expect(text($(element, 'li[data-note="2"]'))).toMatch(
      /^2 ?Written with help from Claude and ChatGPT\./
    );
  });

  it("shows Legal: copyright, the licence and its full text, the code, the parts", async () => {
    const element = mount();
    await Promise.resolve();
    expect(text($(element, '[data-id="legal"] h3'))).toBe("Legal");
    expect(text($(element, '[data-id="copyright"]'))).toBe(
      "Copyright 2026 Gregory Feitel, doing business as Shoresh"
    );
    expect(LEGAL.copyright).toBe(`Copyright 2026 ${PUBLISHER}`);
    const licence = $(element, 'a[data-id="licence-text"]');
    expect(licence.getAttribute("href")).toMatch(/License/);
    expect(licence.getAttribute("target")).toBe("_blank");
    // One spelling beside "Apache License 2.0" (word walk 2026-11-12).
    expect(licence.textContent.trim()).toBe("Full license text");
    expect($(element, 'a[data-id="code"]').getAttribute("href")).toBe(
      "https://github.com/ShoreshHQ/shoresh-scheduling"
    );
    expect($$(element, '[data-id="parts"] li').map(text)).toEqual(LEGAL.parts);
    await expect(element).toBeAccessible();
  });
});

// CORE-6.38
describe("Legal's terms", () => {
  it("shows the short terms, pointing to the full texts below rather than a website", async () => {
    const element = mount();
    await flush();
    expect(text($(element, '[data-id="short-title"]'))).toBe(
      "The short version"
    );
    const short = $(element, '[data-id="short-terms"]');
    expect(short.text).toBe(SHORT_TERMS);
    expect(SHORT_TERMS).toContain(
      "What applies is the Shoresh Terms of Use and the AI Use Policy, below,"
    );
    expect(SHORT_TERMS).not.toMatch(/\/terms\b|\/ai-policy\b/);
  });

  it("opens the Terms of Use and the AI Use Policy in place, each a closed row", async () => {
    const element = mount();
    await flush();
    const rows = $$(element, '[data-id="document-toggle"]');
    expect(rows.map(text)).toEqual([
      "Shoresh Terms of Use",
      "Shoresh AI Use Policy"
    ]);
    expect(rows.map((r) => r.getAttribute("aria-expanded"))).toEqual([
      "false",
      "false"
    ]);
    expect($(element, '[data-id="terms-of-use"]')).toBeNull();
    rows[0].click();
    await flush();
    expect(rows[0].getAttribute("aria-expanded")).toBe("true");
    const terms = $(element, '[data-id="terms-of-use"]');
    expect(
      text(terms.shadowRoot.querySelector('[data-id="terms-page"]'))
    ).toMatch(/^Effective .*1\. Who this agreement is between/);
    rows[1].click();
    await flush();
    expect($(element, '[data-id="ai-policy"]')).not.toBeNull();
    await expect(element).toBeAccessible();
  });

  it("says which version the camp accepted, who accepted and when", async () => {
    const element = mount();
    await flush();
    expect(termsState).toHaveBeenCalledTimes(1);
    expect(text($(element, '[data-id="accepted"]'))).toBe(
      "Terms version 2026-12-13. Accepted by Dana Admin on December 13, 2026."
    );
    expect(acceptedLine({ ...ACCEPTED, acceptedBy: null })).toBe(
      "Terms version 2026-12-13. Accepted on December 13, 2026."
    );
    expect(acceptedLine({ accepted: false })).toBe("");
  });

  it("says why the acceptance can't be read as a refusal, announced", async () => {
    termsState.mockRejectedValue({
      body: { message: "Salesforce didn't answer." }
    });
    const element = mount();
    await flush();
    const problem = $(element, '[data-id="accepted-problem"]');
    expect(problem.getAttribute("role")).toBe("alert");
    expect(problem.classList.contains("scheduler-refusal")).toBe(true);
    expect(text(problem)).toMatch(/Salesforce didn't answer\./);
    expect($(element, '[data-id="accepted"]')).toBeNull();
  });
});

describe("what Legal says matches the repo", () => {
  it("the full licence text shown is the repo's LICENSE", () => {
    const shipped = readFileSync(
      join(ROOT, "force-app/main/default/staticresources/License.txt"),
      "utf8"
    );
    expect(shipped).toBe(readFileSync(join(ROOT, "LICENSE"), "utf8"));
  });

  it("the copyright line and every listed part are in NOTICE", () => {
    const notice = readFileSync(join(ROOT, "NOTICE"), "utf8");
    expect(notice).toContain(LEGAL.copyright);
    for (const name of [
      "Shoresh desktop",
      "SheetJS Community Edition 0.20.3",
      "Lightning Web Components 9.7.0",
      "tslib",
      "PDF.js 4.10.38",
      "Inter",
      "JetBrains Mono",
      "SIL Open Font"
    ]) {
      expect(notice).toContain(name);
    }
  });
});
