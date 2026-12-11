/**
 * DIV-1.4: the published group and activity schedules' rows, as the AI reads them, name two groups
 * of one name with their divisions, as the screens head them (scheduleViewsNamed.js). Read from
 * the shared examples (staticresources/SameNameExamples.json), which Apex must also pass
 * (SameNameExamplesTest): Shoresh sends exactly those rows for that published week, and its week
 * view draws it so. So a change to the rows' shape on either side fails a test, never quietly
 * leaves twins unnamed. Camp Willow (synthetic).
 */
const { namesTwins, namedAsShown } = require("../scheduleViewsNamed");
const views = require("../../force-app/main/default/lwc/scheduleViews/scheduleViews.js");

const examples = JSON.parse(
  require("fs").readFileSync(
    require("path").join(
      __dirname,
      "../../force-app/main/default/staticresources/SameNameExamples.json"
    ),
    "utf8"
  )
);
const { published } = examples;

/** The week view (/v1/week_view) of the published day, as AgentWeekView draws it. */
const weekView = {
  week: published.week,
  programs: [
    {
      program: published.program,
      view: {
        days: [
          {
            dateValue: published.date,
            problem: null,
            blocks: published.blocks.map((b, i) => ({
              id: `b${i + 1}`,
              name: b.name,
              startTime: b.start,
              endTime: b.end,
              gone: false
            })),
            groups: published.groups.map((g, i) => ({
              id: `g${i + 1}`,
              name: g.name,
              gone: false
            })),
            items: published.items.map((it, i) => ({
              id: `i${i + 1}`,
              kind: it.kind,
              name: it.name,
              gone: false
            })),
            rows: published.groups.map((g) => g.row),
            locks: [],
            rain: []
          }
        ],
        specials: null
      }
    }
  ],
  groupDivisions: Object.fromEntries(
    published.groups.map((g, i) => [`g${i + 1}`, g.division])
  )
};

const loadViews = async () => views;

/** Rows as OutgoingRows.csvOf writes them (the examples' own CSV is checked against it). */
const csvOf = (fields, records) =>
  [
    fields.join(","),
    ...records.map((r) =>
      fields
        .map((f) => {
          const t = r[f] ?? "";
          return /[,"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
        })
        .join(",")
    )
  ].join("\n") + "\n";

describe.each([
  ["group_schedule", "group"],
  ["activity_schedule", "groups"]
])("the shared same-name examples: %s", (api, field) => {
  const example = examples[api];
  const { records } = example.json;
  const fields = example.csv.split("\n")[0].split(",");
  const named = records.map((r, i) => ({ ...r, [field]: example.shown[i] }));

  it("is one of the reads whose groups are named as the screens name them", () => {
    expect(namesTwins(api)).toBe(true);
    // The examples' CSV is the rows as Shoresh writes them, so the CSV below is read as sent.
    expect(csvOf(fields, records)).toBe(example.csv);
    // Two groups of one name are in it, so a row not renamed is a failure, never a pass.
    expect(example.shown).not.toEqual(records.map((r) => r[field]));
  });

  it("DIV-1.4: names each row's groups as the screens head them, every other field as sent", async () => {
    const text = await namedAsShown(
      api,
      JSON.stringify(example.json),
      weekView,
      {
        asCsv: false,
        loadViews
      }
    );
    expect(JSON.parse(text)).toEqual({ ...example.json, records: named });
  });

  it("DIV-1.4: the CSV form names them the same way, every other cell as sent", async () => {
    expect(
      await namedAsShown(api, example.csv, weekView, { asCsv: true, loadViews })
    ).toBe(csvOf(fields, named));
  });

  it("keeps the rows as they came without the week view, or when the screens' rule can't be loaded", async () => {
    const sent = JSON.stringify(example.json);
    expect(await namedAsShown(api, sent, null, { loadViews })).toBe(sent);
    expect(
      await namedAsShown(api, sent, weekView, {
        loadViews: async () => {
          throw new Error("not shipped");
        }
      })
    ).toBe(sent);
  });

  it("never throws on a week view it can't read: the rows as they came", async () => {
    const sent = JSON.stringify(example.json);
    const odd = { programs: [{ view: { days: [{ groups: 5 }] } }] };
    expect(await namedAsShown(api, sent, odd, { loadViews })).toBe(sent);
  });
});

it("any other read's answer is as it came", async () => {
  expect(namesTwins("read_camp_words")).toBe(false);
  expect(
    await namedAsShown("electives_offered", "a,b\n1,2\n", null, { loadViews })
  ).toBe("a,b\n1,2\n");
});
