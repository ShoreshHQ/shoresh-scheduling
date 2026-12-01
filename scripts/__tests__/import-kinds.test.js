/**
 * Copy season copies what it reads (SeasonCopier, SetupCopier, SetTimeCopier, ElectiveCopier):
 * every field those queries read, on every object, must be one ImportKind lists for that object,
 * or Undo of the copy can't read the copy's record back (INGEST-5.10; the FormerNames bug of the
 * 2026-11-30 architecture review). Read from the source, so a gap fails here without a camp whose
 * every field is filled. ImportListRows' fields are checked in Apex (ImportFieldsTest).
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const CLASSES = path.join(ROOT, "force-app/main/default/classes");
const OBJECTS = path.join(ROOT, "force-app/main/default/objects");
const COPIERS = [
  "SeasonCopier",
  "SetupCopier",
  "SetTimeCopier",
  "ElectiveCopier"
];

/** The Apex source with comments and strings blanked, so neither is read as a query. */
function codeOf(name) {
  return fs
    .readFileSync(path.join(CLASSES, `${name}.cls`), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

/** Object => fields ImportKind lists for it (local names), from each kind's field list. */
function describedFields() {
  const source = codeOf("ImportKind");
  const result = new Map();
  const kind =
    /\bf\(\s*''\s*,\s*(\w+)\.SObjectType\s*,\s*new List<Schema\.SObjectField>\{([^}]*)\}/g;
  for (const [, object, list] of source.matchAll(kind)) {
    const fields = new Set();
    for (const [, owner, field] of list.matchAll(/(\w+)\.(\w+)/g)) {
      expect(owner).toBe(object);
      fields.add(field);
    }
    result.set(object, fields);
  }
  return result;
}

/** A child relationship's name ("OffTimes") => the child object ("ActivityOffTime__c"). */
function relationships() {
  const result = new Map();
  for (const object of fs.readdirSync(OBJECTS)) {
    const dir = path.join(OBJECTS, object, "fields");
    if (!fs.existsSync(dir)) {
      continue;
    }
    for (const file of fs.readdirSync(dir)) {
      const xml = fs.readFileSync(path.join(dir, file), "utf8");
      const name = /<relationshipName>(\w+)<\/relationshipName>/.exec(xml);
      if (name) {
        result.set(`${name[1]}__r`, object);
      }
    }
  }
  return result;
}

/**
 * Every query in the source: [object or relationship, [fields]], subqueries as queries of their
 * own (their text taken out of the outer one's fields).
 */
function queriesIn(source) {
  const result = [];
  const select = /\bSELECT\b/gi;
  let match;
  while ((match = select.exec(source))) {
    let depth = 0;
    let i = match.index + match[0].length;
    let fields = "";
    for (; i < source.length; i++) {
      const c = source[i];
      if (c === "(") {
        depth++;
      } else if (c === ")") {
        depth--;
      } else if (depth === 0 && /^\sFROM\s/i.test(source.slice(i, i + 6))) {
        break;
      }
      if (depth === 0 && c !== ")") {
        fields += c;
      }
    }
    const from = /^\s*FROM\s+(\w+)/i.exec(source.slice(i))[1];
    result.push([
      from,
      fields
        .split(",")
        .map((f) => f.trim())
        .filter(Boolean)
    ]);
  }
  return result;
}

describe("Copy season writes only what Undo can read back (INGEST-5.10)", () => {
  // INGEST-5.10
  it("every field a copier reads is one ImportKind lists for its object", () => {
    const described = describedFields();
    const children = relationships();
    const missing = [];
    let read = 0;
    for (const copier of COPIERS) {
      for (const [from, fields] of queriesIn(codeOf(copier))) {
        const object = children.get(from) || from;
        for (const field of fields) {
          if (field === "Id" || field.includes(".")) {
            continue;
          }
          read++;
          if (!(described.get(object) || new Set()).has(field)) {
            missing.push(`${copier}: ${object}.${field}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
    // The copiers read dozens of fields: the reading itself is checked, not only its result.
    expect(read).toBeGreaterThan(60);
  });

  it("reads a query's own fields apart from its subqueries'", () => {
    expect(
      queriesIn(
        "[SELECT Id, Name, (SELECT Day__c FROM OffTimes__r WHERE X != NULL) FROM Activity__c]"
      )
    ).toEqual([
      ["Activity__c", ["Id", "Name"]],
      ["OffTimes__r", ["Day__c"]]
    ]);
  });
});
