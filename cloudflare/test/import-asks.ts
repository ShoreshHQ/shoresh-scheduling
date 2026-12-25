/** What an import's tests ask of the door as its screens do, and what they check of the answers. */
import assert from "node:assert/strict";
import { ask } from "./app-doors.ts";

export type Fields = Readonly<Record<string, unknown>>;
export interface Saved {
  readonly added: Readonly<Record<string, number>>;
  readonly changed: Readonly<Record<string, number>>;
  readonly removed: Readonly<Record<string, number>>;
  readonly importId: string;
  readonly weeksFollowed: string | null;
}
export interface Undone {
  readonly removed: number;
  readonly restored: number;
  readonly keptEdited: readonly string[];
  readonly keptInUse: readonly string[];
  readonly gone: readonly string[];
}
export interface Read {
  readonly seen: string;
  readonly lastImport: Fields | null;
}
export const undo = async (importId: string): Promise<Undone> =>
  (await ask("ImportController.undoImport", { importId })) as Undone;
export const says = (sentence: string | RegExp) => (error: unknown) => {
  const { body } = error as { body?: { message: string } };
  assert.ok(body, String(error));
  if (typeof sentence === "string") {
    assert.equal(body.message, sentence);
  } else {
    assert.match(body.message, sentence);
  }
  return true;
};
/** All setup as a screen reads it, without the last import. */
export const setup = async (): Promise<unknown> => {
  const all = (await ask("SeasonSetupController.getSeasonSetupInCamp", {
    seasonId: "season",
    campId: "camp"
  })) as Read;
  return { ...all, lastImport: null };
};
export const named = <T extends { readonly name: string }>(
  rows: readonly T[],
  name: string
): T => {
  const row = rows.find((one) => one.name === name);
  assert.ok(row, name);
  return row;
};
/** What a person does by hand on a setup screen, between an import and its Undo. */
export const byHand = async (
  object: string,
  id: string,
  was: Fields,
  now: Fields
): Promise<void> => {
  const { changed } = (await ask("SetupTablesController.saveRow", {
    record: { sobjectType: `${object}__c`, Id: id, ...now },
    seen: was
  })) as { changed: readonly string[] };
  assert.deepEqual(changed, []);
};
export const NONE: Undone = {
  removed: 0,
  restored: 0,
  keptEdited: [],
  keptInUse: [],
  gone: []
};
export const undid = (result: Undone, expected: Partial<Undone>): void => {
  const { removed, restored, keptEdited, keptInUse, gone } = result;
  assert.deepEqual(
    { removed, restored, keptEdited, keptInUse, gone },
    { ...NONE, ...expected }
  );
};
