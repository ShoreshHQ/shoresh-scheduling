/**
 * The camp's words an import changed, put back (Apex ImportUndoWords): one the camp has chosen again
 * since stays, and is named.
 */
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { wordRows, type Word } from "../shared/camp-words.ts";
import type { Changed } from "./import-log.ts";
import type { Edit } from "../shared/setup-edit.ts";
import type { Undone } from "./import-undo.ts";

export function putBackWords(
  edit: Edit,
  now: SeasonSetup["campWords"],
  changes: readonly Changed<"word">[],
  undone: Undone
): void {
  const saves = {
    added: [] as Word[],
    changed: [] as Word[],
    removed: [] as Word[]
  };
  for (const { word, before, after } of changes) {
    const its = now.find(({ term }) => term === word);
    const isAsLeft =
      its?.singular === after?.singular && its?.plural === after?.plural;
    if (its === undefined && after !== null) {
      // Shoresh's own again already. Only a word there was before is missed.
      if (before !== null) {
        undone.gone.push(before.singular);
      }
    } else if (!isAsLeft) {
      undone.keptEdited.push(its?.singular ?? "");
    } else if (before === null) {
      saves.removed.push({ term: word, singular: "", plural: "" });
      undone.removed += 1;
    } else {
      saves[its === undefined ? "added" : "changed"].push({
        term: word,
        ...before
      });
      undone.restored += 1;
    }
  }
  edit.rows.push(...wordRows(saves));
}
