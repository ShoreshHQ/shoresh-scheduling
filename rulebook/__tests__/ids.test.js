/**
 * Every id reaches the engine as text (rulebook/README.md, "Ids and ties"): the Rust door refuses
 * a camp whose id is anything else (core/engine/src/door.rs ID_FIELDS, ids_as_text), so every
 * case must send text, or null where there is no id, as Salesforce does. The fields are the
 * door's: a record's own id, the ids a request names, and a link to another record (which may
 * hold the record itself, whose own id is checked in turn).
 */
import { builtRunCases, runCases } from "../js/runs";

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

/** Every week case, with its file. */
function weekCases() {
  const files = fs.readdirSync(WEEK).filter((f) => f.endsWith(".json"));
  return files.flatMap((file) =>
    JSON.parse(fs.readFileSync(path.join(WEEK, file), "utf8")).cases.map(
      (c) => ({ ...c, id: `${file} ${c.id}` })
    )
  );
}

const RECORDS = [
  "groups",
  "timeBlocks",
  "activities",
  "locations",
  "fixedActivities",
  "recurringActivities"
];

/** Why a camp's records or cells can't be told apart, each as "says field" (GEN-1.14). */
function notApart(camp) {
  const out = [];
  const own = (list, field, key = "id", says = "id") => {
    const ids = (list || []).map((one) => one[key]).filter(Boolean);
    if (says === "id" && ids.length < (list || []).length) {
      out.push(`idMissing ${field}`);
    }
    if (new Set(ids).size < ids.length) {
      out.push(`${says}Twice ${field}`);
    }
  };
  RECORDS.forEach((field) => own(camp[field], field));
  ["days", "imported"].forEach((field) => {
    own(camp[field], field, "dateValue", "date");
    (camp[field] || []).forEach((day) => {
      own(day.blocks, "blocks");
      own(day.groups, "groups");
    });
  });
  JSON.stringify(camp, (key, value) => {
    if (ID_FIELDS.has(key) && typeof value === "string" && /\|/.test(value)) {
      out.push(`idHoldsBar ${key}`);
    }
    return value;
  });
  return out;
}

// GEN-1.14: the camps a week is built for tell every record and cell apart; the refused ones don't,
// for the reason their case gives.
it("every camp the cases build has ids that tell its records and cells apart, and only those", () => {
  const built = [...weekCases(), ...builtRunCases()];
  expect(built.length).toBeGreaterThan(300);
  const mixed = built.flatMap(({ id, camp }) =>
    notApart(camp).map((why) => `${id}: ${why}`)
  );
  expect(mixed).toEqual([]);
  const refused = runCases().filter((c) => c.refused);
  expect(refused.length).toBeGreaterThan(0);
  refused.forEach(({ id, camp, refused: { says, field } }) => {
    expect([id, notApart(camp)]).toEqual([
      id,
      expect.arrayContaining([`${says} ${field}`])
    ]);
  });
});

// GEN-1.13: every id a week case's camp sends is text, so both engines meet only text ids.
it("every id the week cases send is text, as the door requires", () => {
  const found = [];
  for (const { id, camp } of weekCases()) {
    notText(camp, id, found);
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
