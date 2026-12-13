/*
 * Shoresh's legal words (c/termsText): the short terms, the Terms of Use and the AI Use Policy, as
 * approved by Greg 2026-12-13 with his changes (the wiki's listing drafts page).
 */
import {
  ACCEPT_STATEMENT,
  AI_POLICY,
  EFFECTIVE_DATE,
  GOVERNING_LAW,
  PUBLISHER,
  SECURITY_CONTACT,
  SHORT_TERMS,
  TERMS_OF_USE,
  TERMS_VERSION,
  WEBSITE,
  readTerms,
  shownVersion
} from "c/termsText";

const { readFileSync } = require("fs");
const { join } = require("path");
const { createHash } = require("crypto");

const ROOT = join(__dirname, "../../../../../..");

// The words of the terms, the statement an admin accepts them with included, as one fingerprint.
const fingerprint = () =>
  createHash("sha256")
    .update(
      [SHORT_TERMS, TERMS_OF_USE, AI_POLICY, ACCEPT_STATEMENT("{camp}")].join(
        "\n"
      )
    )
    .digest("hex");

// CORE-6.37
describe("a change to the terms' words is a new version", () => {
  // The version is its date and the start of the words' fingerprint, so changed words can't keep
  // an old version: this fails until TERMS_VERSION (and TermsGate.VERSION) is the new one.
  it("the version is the words' own: their date, then their fingerprint", () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/);
    expect(TERMS_VERSION.slice(11)).toBe(fingerprint().slice(0, 8));
  });

  it("Legal shows a version as its date", () => {
    expect(shownVersion(TERMS_VERSION)).toBe(TERMS_VERSION.slice(0, 10));
  });

  it("the screens and the server ask for the same version", () => {
    const apex = readFileSync(
      join(ROOT, "force-app/main/default/classes/TermsGate.cls"),
      "utf8"
    );
    const [, version] = /String VERSION = '([^']+)';/.exec(apex);
    expect(version).toBe(TERMS_VERSION);
  });
});

describe("the texts as approved, with Greg's changes of 2026-12-13", () => {
  const terms = readTerms(TERMS_OF_USE);
  const policy = readTerms(AI_POLICY);
  const headings = (doc) =>
    doc.blocks.filter((b) => b.heading).map((b) => b.text);

  it("reads each text's title and its numbered sections", () => {
    expect(terms.title).toBe("Shoresh Terms of Use");
    expect(headings(terms)).toHaveLength(19);
    expect(headings(terms)[11]).toBe("12. No liability");
    expect(policy.title).toBe("Shoresh AI Use Policy");
    expect(headings(policy)).toHaveLength(7);
    const short = readTerms(SHORT_TERMS);
    expect(short.title).toBe("The short version");
    expect(short.blocks[0].items.map((i) => i.lead)).toEqual([
      "Free, as it is.",
      "Your camp's data is yours.",
      "We don't receive it.",
      "If you connect an AI, it's your AI.",
      "Use it fairly.",
      "The full terms govern."
    ]);
  });

  it("an admin accepts once for the camp, at 18 or older, in Shoresh the first time it opens", () => {
    expect(TERMS_OF_USE).toContain(
      "An administrator accepts them once for your whole organization: when installing Shoresh, and in Shoresh itself the first time it is opened."
    );
    expect(TERMS_OF_USE).toContain(
      "The person who accepts must be at least 18"
    );
  });

  it("owes nothing: at your own risk, no liability as far as the law allows, no cap", () => {
    expect(TERMS_OF_USE).toContain(
      "You install and use Shoresh at your own risk."
    );
    expect(TERMS_OF_USE).toContain(
      "To the maximum extent the law allows, we are not liable"
    );
    expect(TERMS_OF_USE).not.toMatch(/\$\s?100|US \$/);
    expect(TERMS_OF_USE).toContain("## 13. Indemnity");
    expect(TERMS_OF_USE).toContain('provided "as is"');
    expect(SHORT_TERMS).toContain("you install and use it at your own risk");
  });

  it("a new version is accepted again before Shoresh is used", () => {
    expect(TERMS_OF_USE).toContain(
      "A new version applies to your organization only once someone with authority accepts it, in Shoresh"
    );
  });

  it("says no note meant for Greg or the lawyer", () => {
    for (const text of [SHORT_TERMS, TERMS_OF_USE, AI_POLICY]) {
      expect(text).not.toMatch(/For Greg|lawyer|not legal advice/i);
    }
  });

  it("each value that waits on the LLC is written once, in termsText.js, and used from there", () => {
    const source = readFileSync(
      join(ROOT, "force-app/main/default/lwc/termsText/termsText.js"),
      "utf8"
    );
    for (const value of [
      PUBLISHER,
      WEBSITE,
      EFFECTIVE_DATE,
      GOVERNING_LAW,
      SECURITY_CONTACT
    ]) {
      expect(source.split(JSON.stringify(value))).toHaveLength(2);
    }
    expect(TERMS_OF_USE).toContain(
      `an agreement between ${PUBLISHER} ("we", "us")`
    );
    expect(TERMS_OF_USE).toContain(`the laws of ${GOVERNING_LAW}`);
    expect(AI_POLICY).toContain(`Effective ${EFFECTIVE_DATE}.`);
    expect(TERMS_OF_USE).not.toContain("`");
  });
});
