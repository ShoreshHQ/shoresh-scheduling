// The Rust core's camp-word terms (core/engine/src/camp_words.rs TERMS) are the camp-word
// picklist's values and labels, in its order: Apex reads them from the picklist, so a term added
// there must be added in the core too.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

it("the core's camp-word terms are the picklist's, in its order", () => {
  const picklist = [
    ...read(
      "force-app/main/default/objects/CampLabel__c/fields/ModelTerm__c.field-meta.xml"
    ).matchAll(
      /<value>\s*<fullName>([^<]*)<\/fullName>[\s\S]*?<label>([^<]*)<\/label>/g
    )
  ].map((m) => [m[1], m[2]]);
  const rust = read("core/engine/src/camp_words.rs");
  const block = rust.slice(
    rust.indexOf("pub const TERMS"),
    rust.indexOf("];", rust.indexOf("pub const TERMS"))
  );
  const terms = [...block.matchAll(/\("([^"]*)", "([^"]*)"\)/g)].map((m) => [
    m[1],
    m[2]
  ]);
  expect(picklist.length).toBeGreaterThan(0);
  expect(terms).toEqual(picklist);
});
