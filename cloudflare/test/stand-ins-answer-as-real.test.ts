/**
 * Every stand-in for camp records in these tests gets its answers to a save from the real records
 * code (screens/records/in-browser.ts, `weekRecords`, through saved-as-real.ts), so none can answer
 * one differently: a stand-in that said "written" where the real code said nothing was written once
 * hid a Redo bug (a2646be5).
 *
 * A stand-in here is a class, in this folder or one below it, that `implements CampRecords` or
 * `RecordsKeptHere`, or extends such a class and has its own `save`. Not found: a stand-in made as an
 * object literal, or an answer made in a helper file a stand-in calls.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const here = new URL(".", import.meta.url);

/** What only the real records code may make: a save's answer, or why it was refused. */
const HAND_MADE = [
  /\bnothingWritten\b/u,
  /\bmarksFound\b/u,
  /\bchangedSince\(/u,
  /\blockedAt\(/u,
  /\bsavedByHand\(/u,
  /\bstaysIn\(/u,
  /\bbuiltRows\(/u,
  /\brefused\(/u,
  /\bkind:\s*["'](?:changedSince|refused)["']/u,
  /\.\.\.\s*[\w.]*\breply\.answer\b/u
];

const CLASS =
  /\bclass\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([\w\s,]+?))?\s*\{/gu;

interface StandIn {
  readonly name: string;
  readonly body: string;
  readonly start: number;
}

/** Where the body that opens at `open` (a `{`) closes, counting braces. */
function closeOf(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    depth += text[at] === "{" ? 1 : text[at] === "}" ? -1 : 0;
    if (depth === 0) {
      return at + 1;
    }
  }
  return text.length;
}

/** Each stand-in class in a file's text, with its body. */
function standInClasses(text: string): StandIn[] {
  const classes = [...text.matchAll(CLASS)].map((found) => ({
    name: found[1] ?? "",
    extends: found[2] ?? null,
    implements: found[3] ?? "",
    start: found.index,
    body: text.slice(
      found.index,
      closeOf(text, found.index + found[0].length - 1)
    )
  }));
  const standIns = new Set(
    classes
      .filter((one) =>
        /\b(?:CampRecords|RecordsKeptHere)\b/u.test(one.implements)
      )
      .map(({ name }) => name)
  );
  return classes
    .filter(
      (one) =>
        standIns.has(one.name) ||
        (one.extends !== null && /\bsave\s*\(/u.test(one.body))
    )
    .map(({ name, body, start }) => ({ name, body, start }));
}

/** What a file's stand-ins do that only the real records code may, by line; empty: nothing. */
function slipsIn(file: string, text: string): string[] {
  const lineOf = (at: number): number => text.slice(0, at).split("\n").length;
  return standInClasses(text).flatMap(({ name, body, start }) => {
    const made = body
      .split("\n")
      .map((line, at) => ({ line, at }))
      .filter(({ line }) => HAND_MADE.some((rule) => rule.test(line)))
      .map(
        ({ line, at }) =>
          `${file}:${String(lineOf(start) + at)}: ${name} makes a save's answer by hand: get it from weekRecords (screens/records/in-browser.ts), through savedAsReal (saved-as-real.ts), instead: ${line.trim()}`
      );
    const through = /\bsavedAsReal\(|\bsuper\.save\(/u.test(body)
      ? []
      : [
          `${file}:${String(lineOf(start))}: ${name} must save through savedAsReal (saved-as-real.ts), which asks weekRecords`
        ];
    return [...made, ...through];
  });
}

function filesIn(dir: URL, under = ""): { name: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = `${under}${entry.name}`;
    if (entry.isDirectory()) {
      return entry.name === "node_modules"
        ? []
        : filesIn(new URL(`${entry.name}/`, dir), `${name}/`);
    }
    return entry.name.endsWith(".ts")
      ? [{ name, text: readFileSync(new URL(entry.name, dir), "utf8") }]
      : [];
  });
}

/** This file's own examples are not stand-ins. */
const standIns = filesIn(here).filter(
  ({ name, text }) =>
    name !== "stand-ins-answer-as-real.test.ts" &&
    standInClasses(text).length > 0
);

describe("stand-ins for camp records answer a save as the real code does", () => {
  it("finds the stand-ins", () => {
    assert.deepEqual(standIns.map(({ name }) => name).sort(), [
      "by-hand.ts",
      "open-week.test.ts"
    ]);
  });

  for (const { name, text } of standIns) {
    it(`${name} makes no answer of its own`, () => {
      assert.deepEqual(slipsIn(name, text), []);
    });
  }
});

describe("what the check refuses", () => {
  const real =
    "  save(change) { return this.#saved(change); }\n  #saved = savedAsReal(kept);\n";
  const refusedIn = (text: string): string[] => slipsIn("x.ts", text);

  it("a stand-in that keeps records where the screen runs", () => {
    assert.equal(
      refusedIn(
        `class A implements RecordsKeptHere {\n${real}  b() { return { answer: { nothingWritten: true } }; }\n}`
      ).length,
      1
    );
  });

  it("a subclass of a stand-in with its own save", () => {
    assert.match(
      refusedIn(
        `class A implements CampRecords {\n${real}}\nclass B extends A {\n  save() { return { answer: { marksFound: [] } }; }\n}`
      ).join("\n"),
      /B makes a save's answer by hand[\s\S]*B must save through savedAsReal/u
    );
  });

  it("a refusal made by hand, in any of its forms", () => {
    for (const line of [
      'return { failure: { kind: "changedSince" } };',
      "return { failure: { kind: 'refused' } };",
      'return refused("notAllowed");',
      "return { answer: { ...reply.answer, seen: 'x' } };"
    ]) {
      assert.equal(
        refusedIn(
          `class A implements CampRecords {\n${real}  b() { ${line} }\n}`
        ).length,
        1,
        line
      );
    }
  });

  it("every stand-in class in a file, not one per file", () => {
    assert.match(
      refusedIn(
        `class A implements CampRecords {\n${real}}\nclass B implements CampRecords {\n  save() { return this.week; }\n}`
      ).join("\n"),
      /x\.ts:5: B must save through savedAsReal/u
    );
  });

  it("a stand-in in a folder below", () => {
    assert.ok(
      filesIn(new URL("../", here)).some(({ name }) =>
        name.startsWith("test/")
      ),
      "the folder walk goes below the folder it starts in"
    );
  });

  it("passes a stand-in that saves through the real code", () => {
    assert.deepEqual(
      refusedIn(`class A implements CampRecords {\n${real}}`),
      []
    );
  });
});
