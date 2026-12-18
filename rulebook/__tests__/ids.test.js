/**
 * Every id reaches the engine as text (rulebook/README.md, "Ids and ties"): the Rust door refuses
 * a camp whose id is anything else (core/engine/src/door.rs ID_FIELDS, ids_as_text), so every
 * case must send text, or null where there is no id, as Salesforce does. The fields are the
 * door's: a record's own id, the ids a request names, and a link to another record (which may
 * hold the record itself, whose own id is checked in turn).
 */
const fs = require("fs");
const path = require("path");

const ID_FIELDS = new Set([
  "id",
  "programId",
  "weekId",
  "groupId",
  "blockId",
  "locationId",
  "activityId",
  "activity",
  "division",
  "group",
  "location",
  "electiveSet",
  "timeBlock",
  "week",
  "rainPlan"
]);

/** Every id field under value that isn't text or null, as "path: value". */
function notText(value, at, out) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => notText(v, `${at}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const linked = !(k === "id" || k.endsWith("Id"));
      if (
        !ID_FIELDS.has(k) ||
        (linked && v && typeof v === "object" && !Array.isArray(v))
      ) {
        notText(v, `${at}.${k}`, out);
      } else if (v !== null && typeof v !== "string") {
        out.push(`${at}.${k}: ${JSON.stringify(v)}`);
      }
    }
  }
  return out;
}

const WEEK = path.join(__dirname, "..", "cases", "week");

// GEN-1.13: every id a week case's camp sends is text, so both engines meet only text ids.
it("every id the week cases send is text, as the door requires", () => {
  const found = [];
  for (const file of fs.readdirSync(WEEK).filter((f) => f.endsWith(".json"))) {
    const { cases } = JSON.parse(
      fs.readFileSync(path.join(WEEK, file), "utf8")
    );
    for (const c of cases) {
      notText(c.camp, `${file} ${c.id}`, found);
    }
  }
  expect(found).toEqual([]);
  // The check finds what it looks for.
  expect(
    notText(
      {
        groups: [{ id: 1 }],
        activities: [{ leaders: [{ staffMember: { id: 2 } }] }]
      },
      "camp",
      []
    )
  ).toEqual([
    "camp.groups[0].id: 1",
    "camp.activities[0].leaders[0].staffMember.id: 2"
  ]);
});
