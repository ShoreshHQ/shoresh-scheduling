/**
 * A choices sheet as its screen sends it (Apex ChoicesImport.Request): the campers and choices the person
 * confirmed. The file behind it came from anywhere, so one that isn't what the screen sends is refused whole.
 */
import {
  id,
  list,
  orNull,
  readAs,
  record,
  typed,
  whole,
  yes,
  type Of,
  type RecordShape,
  type Shape
} from "../../../../screens/records/shape.ts";
import { choice } from "../shared/elective-rows.ts";
import { refusalFromServer, type FromServer } from "../shared/errors.ts";

const MANY = 100_000;

type Shapes = Record<string, Shape<unknown>>;
/** A record whose fields may be left out: none said is null. */
const partly =
  <S extends Shapes>(shape: RecordShape<S>): Shape<Of<RecordShape<S>>> =>
  (value, at) =>
    shape(
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? {
            ...Object.fromEntries(shape.fields.map((field) => [field, null])),
            ...value
          }
        : value,
      at
    );

const sheetCamper = record({
  /** What the screen knows it by; nothing here. */
  key: orNull(typed),
  row: orNull(whole(0, 10_000_000)),
  name: orNull(typed),
  camperNumber: orNull(typed),
  comment: orNull(typed),
  groupId: orNull(id),
  /** The division the sheet names for the row; none given. */
  divisionId: orNull(id),
  choices: orNull(
    list(
      // A name or kind that can't be read is refused by its row, not as a sheet that never came.
      partly(record({ ...choice.shapes, n: orNull(typed), k: orNull(typed) })),
      MANY
    )
  ),
  /** Which camper the person said it is, or that it is a new one (ELECT-2.7). */
  camperId: orNull(id),
  newCamper: orNull(yes),
  /** One of the rows of one name that they said are different campers. */
  apart: orNull(yes)
});
const sheet = record({
  seasonId: orNull(id),
  electiveSetId: orNull(id),
  weekId: orNull(id),
  scheduleId: orNull(id),
  fileName: orNull(typed),
  fingerprint: orNull(typed),
  /** The run's revision when the screen checked; none when there was no run. */
  runRevision: orNull(whole(0, 1_000_000_000)),
  /** Names to add as activities, each offered in the set, still to be confirmed. */
  addActivities: orNull(list(orNull(typed), MANY)),
  /** Each question and its answer. */
  remember: (value, at) =>
    value === null
      ? []
      : list(record({ question: typed, answer: orNull(typed) }), MANY)(
          typeof value === "object"
            ? Object.entries(value).map(([question, answer]) => ({
                question,
                answer: answer as unknown
              }))
            : value,
          at
        ),
  campers: orNull(list(partly(sheetCamper), MANY))
});
export type Sheet = Of<typeof sheet>;
export type SheetCamper = NonNullable<Sheet["campers"]>[number];
export type SheetChoice = NonNullable<SheetCamper["choices"]>[number];

export function sheetIn(sent: unknown): Sheet {
  let read: unknown;
  try {
    read = JSON.parse(String(sent));
  } catch {
    // Said below, as anything else that isn't a sheet is.
  }
  const answer = readAs(partly(sheet), read);
  if ("failure" in answer) {
    throw refusalFromServer(
      "The sheet could not be sent. Choose the file again."
    );
  }
  return answer.answer;
}

/** "Row 7: " before a refusal, so none names a camper. */
export const rowWords = ({ row }: Pick<SheetCamper, "row">): string =>
  row === null ? "" : `Row ${String(row)}: `;
export const reload = (row: SheetCamper, problem: string): FromServer =>
  refusalFromServer(`${rowWords(row)}${problem} Reload the page.`);
/** Salesforce's own rule on a value longer than its field, as today's app says it. */
export const TOO_LONG =
  "Something typed is too long. Shorten it and save again.";
