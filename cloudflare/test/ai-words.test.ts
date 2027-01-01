/**
 * What the AI is told online is what Salesforce tells it: every sentence written in app/ai is the Apex's own,
 * read from its classes here, and names are found by the examples both pass (RuleExamples.json).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import "./app-doors.ts";

const { foundByName, sameNameSaid } = await import("../app/ai/names.ts");

const AI = path.resolve(import.meta.dirname, "../app/ai");
const FORCE = path.resolve(import.meta.dirname, "../../force-app/main/default");
const OWNERS =
  /^(Agent\w+|OutgoingRows|SeasonsNamed|SeasonToOpen|FoundByName|ManualDrafts|GeneratedDrafts)\.cls$/;

/** The Apex's own text, with a sentence written over several lines as one. */
const apex = readdirSync(path.join(FORCE, "classes"))
  .filter((name) => OWNERS.test(name) && !name.endsWith("Test.cls"))
  .map((name) => readFileSync(path.join(FORCE, "classes", name), "utf8"))
  .join("\n")
  .replaceAll("ManualDrafts.NAME", "'Manual Build'")
  .replaceAll("GeneratedDrafts.NAME", "'Generated Schedule'")
  .replace(/(OutgoingRows\.)?whoSees\(\)/g, "'you'")
  .replace(/(?<!\\)'\s*\+\s*'/g, "")
  .replaceAll("\\'", "'");

/** In the Apex as it is, or in two where the Apex chooses how the sentence goes on. */
const isApexs = (text: string): boolean =>
  apex.includes(text) ||
  [...text.matchAll(/[:.] /g)].some(
    ({ index }) =>
      apex.includes(`'${text.slice(index + 2)}`) &&
      apex.includes(`${text.slice(0, index + 2)}'`)
  );

/** Every piece of text in a file that is words: what stands between two names is a piece of its own. */
function wordsIn(file: string): string[] {
  const words: string[] = [];
  const look = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      words.push(...node.text.split("\n"));
    }
    ts.forEachChild(node, look);
  };
  look(
    ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest
    )
  );
  // Two words or more: the rest are the names of things, and an address is no sentence.
  return words.filter(
    (text) =>
      /[A-Za-z',.]+ [A-Za-z']+/.test(text) && !/^(GET|POST) \w+$/.test(text)
  );
}

describe("an AI's words online", () => {
  it("everySentenceIsTheApexs", () => {
    const all = readdirSync(AI).flatMap((name) =>
      wordsIn(path.join(AI, name)).map((text) => ({ name, text }))
    );
    assert.ok(all.length > 40, "the sentences were found");
    // A mistake of ours, never said to anyone.
    const ours = ["The door has no "];
    assert.deepEqual(
      all.filter(({ text }) => !ours.includes(text) && !isApexs(text)),
      []
    );
  });

  it("aNameFindsWhatItFindsOnSalesforce", () => {
    const examples = JSON.parse(
      readFileSync(
        path.join(FORCE, "staticresources/RuleExamples.json"),
        "utf8"
      )
    ) as {
      foundByName: { names: string[]; asked: string; found: number[] }[];
      sameNameSaid: { names: string[]; things: string; said: string }[];
    };
    assert.ok(examples.foundByName.length > 0);
    for (const { names, asked, found } of examples.foundByName) {
      const rows = names.map((name, at) => ({ name, at }));
      assert.deepEqual(
        foundByName(rows, asked, ({ name }) => name).map(({ at }) => at),
        found,
        asked
      );
    }
    for (const { names, things, said } of examples.sameNameSaid) {
      assert.equal(sameNameSaid(names, things), said);
    }
  });
});
