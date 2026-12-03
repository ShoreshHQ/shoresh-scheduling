/**
 * One answer to "was this renamed?" (INGEST-2.22, API-4.9): the import screens find a name a
 * person renamed as Apex's FormerNames.renamedFrom does, by the same fold. Both pass
 * ShoreshRuleExamples.json's renamedFrom (Apex: RuleExamplesTest
 * aRenameIsFoundAsTheImportScreensFindIt).
 */
import { FIELD } from "c/shoreshSchema";
import { formerNamesOf, similarPairs } from "../names";

const { renamedFrom } = JSON.parse(
  require("fs").readFileSync(
    require("path").join(
      __dirname,
      "../../../staticresources/ShoreshRuleExamples.json"
    ),
    "utf8"
  )
);

describe("a renamed name, as Apex finds it", () => {
  // INGEST-2.22, API-4.9
  it.each(renamedFrom.map((e) => [e.about, e]))(
    "aRenameIsFoundAsApexFindsIt: %s",
    (about, e) => {
      const records = e.records.map((r) => ({
        Name: r.name,
        [FIELD.Activity.FormerNames]: r.formerNames.join("\n")
      }));
      const pairs = similarPairs(
        "activity",
        [{ name: e.asked, count: 1 }],
        records.map((r) => r.Name),
        formerNamesOf("activity", records)
      ).filter((p) => p.reason === "renamed");
      // The screens ask about every record that had the name (alsoHadIt too); Apex names the one
      // that had it most recently (renamedTo).
      const expected = e.renamedTo === null ? [] : [e.renamedTo];
      expect(pairs.map((p) => p.b).sort()).toEqual(
        [...expected, ...(e.alsoHadIt || [])].sort()
      );
    }
  );
});
