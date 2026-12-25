/**
 * Today's engine's input (c/generatedWeek buildInputOf), as the Rust core's `generate` request: the
 * same setup and days, each record in the camp's neutral words instead of Salesforce's field names.
 * It is the way back the rulebook's cases were made with (rulebook/js/adapter.js neutralCamp), so
 * test/app-core.test.ts asks every one of them through here.
 */

/** The input's lists that hold setup records; everything else in it is already neutral. */
const RECORD_LISTS = [
  "groups",
  "timeBlocks",
  "activities",
  "eligibilities",
  "locations",
  "fixedActivities",
  "recurringActivities",
  "weekExceptions",
  "electiveOfferings"
];

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const listOf = (value: unknown): Fields[] =>
  Array.isArray(value) ? value.filter(isFields) : [];
const lower = (text: string): string =>
  text.charAt(0).toLowerCase() + text.slice(1);

/** A record, or a list of them, in neutral words: `Division__c` is `division`. */
function neutral(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(neutral);
  }
  if (!isFields(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([raw, inner]) => {
      if (raw === "Id" || raw === "Name") {
        return [[raw.toLowerCase(), inner]];
      }
      // The package's prefix goes, then the kind: a field (c), or a parent or child list (r).
      const [, name, kind] =
        /^(?:[A-Za-z0-9]+__)??([A-Za-z0-9]+)__([cr])$/.exec(raw) ?? [];
      if (name === undefined) {
        throw new Error(`Not a field the core knows: ${raw}`);
      }
      // A lookup with its parent beside it is one field holding the parent.
      return kind === "c" && isFields(value[raw.replace(/__c$/, "__r")])
        ? []
        : [[lower(name), neutral(inner)]];
    })
  );
}

/** An elective set on the grid, not one noted by name only: the core is told which. */
const withPlaced = (days: unknown): Fields[] =>
  listOf(days).map((day) => ({
    ...day,
    items: listOf(day["items"]).map((item) =>
      item["kind"] === "E" && item["id"] ? { ...item, placed: true } : item
    )
  }));

/** The camp's words, as `c/terms` says them: one it left standard is said in lower case mid-sentence. */
export interface Terms {
  readonly s: (term: string) => string;
  readonly p: (term: string) => string;
  readonly sIn: (term: string) => string;
}
const campWords = (terms: Terms, all: readonly string[]): object[] =>
  all.map((term) => ({
    term,
    singular: terms.s(term),
    plural: terms.p(term),
    isCustom: terms.sIn(term) === terms.s(term)
  }));

export function generateRequest(
  { terms, ...input }: Fields,
  allTerms: readonly string[]
): string {
  const camp: Record<string, unknown> = { ...input };
  for (const list of RECORD_LISTS) {
    if (camp[list] !== undefined) {
      camp[list] = neutral(camp[list]);
    }
  }
  for (const days of ["days", "imported"]) {
    if (camp[days] !== undefined) {
      camp[days] = withPlaced(camp[days]);
    }
  }
  if (camp["programs"] !== undefined) {
    camp["programs"] = listOf(camp["programs"]).map((program) => ({
      ...program,
      divisions: listOf(program["divisions"]).map((one) => ({
        ...one,
        division: neutral(one["division"]),
        groups: neutral(one["groups"])
      }))
    }));
  }
  if (terms !== undefined) {
    camp["campWords"] = campWords(terms as Terms, allTerms);
  }
  return JSON.stringify({ call: "generate", camp });
}

/**
 * The core's reply as c/engine's generateWeek answers: without the mark it was given on each
 * elective set. Null when the core refused the request.
 */
export function weekIn(reply: string): unknown {
  const { answer } = JSON.parse(reply) as { readonly answer?: Fields };
  if (answer === undefined) {
    return null;
  }
  return {
    ...answer,
    ...(answer["days"] !== undefined && {
      days: listOf(answer["days"]).map((day) => ({
        ...day,
        items: listOf(day["items"]).map((item) =>
          Object.fromEntries(
            Object.entries(item).filter(([name]) => name !== "placed")
          )
        )
      }))
    })
  };
}
