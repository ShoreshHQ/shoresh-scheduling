/**
 * The questions an import's person left for later, and the files as they were read, to answer them then
 * (Apex ImportLog, INGEST-5.5). The files are kept only while their questions are open, and only for the
 * last import.
 */
import { id, record, typed } from "../../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { importOf, importsOf, type Imported } from "./import-log.ts";

const FILES = "importFiles";
/** The files one import read, by its id, as its screen sent them. */
export const importFiles = record({ id, text: typed });

/** The most Salesforce keeps of the open questions (Import__c.Open__c). */
const MOST_OPEN = 131_072;
type Open = Imported["open"];

export const openText = (open: Open): string => JSON.stringify(open);

/** As many as fit, first ones first; the rest wait for the next import of the same files. */
export function openThatFit(asked: Readonly<Open>): Open {
  let length = openText([]).length;
  const fits = asked.findIndex((one, i) => {
    length += JSON.stringify(one).length + (i === 0 ? 0 : 1);
    return length > MOST_OPEN;
  });
  return asked.slice(0, fits === -1 ? asked.length : fits);
}

/** The season's earlier files go with any import or Undo; this one's are kept while it has questions. */
export function filesKept(
  camp: CampInTab,
  season: string,
  now?: { readonly done: Imported; readonly text: string | null }
): KeptRow[] {
  const gone = camp
    .kept(FILES)
    .filter((one) => importOf(camp, one.id)?.season === season)
    .map((one): KeptRow => ({ kind: FILES, id: one.id, row: null }));
  return now === undefined || now.text === null || now.done.open.length === 0
    ? gone
    : [
        ...gone,
        {
          kind: FILES,
          id: now.done.id,
          row: { id: now.done.id, text: now.text.toWellFormed() }
        }
      ];
}

/** ImportLog.openFiles: the last import's files, while it stands and has questions open. */
export function openFiles(camp: CampInTab, importId: unknown): string {
  const last = importOf(camp, importId);
  if (
    last === undefined ||
    importsOf(camp, last.season)[0]?.id !== importId ||
    last.undoneAt !== null ||
    last.open.length === 0
  ) {
    throw refusalFromServer(
      "Those questions were answered or undone since. Open Import Last Year again from Roots."
    );
  }
  const files = camp.kept(FILES).find((one) => one.id === last.id);
  if (files === undefined) {
    throw refusalFromServer(
      "The files of that import can't be read. Import them again from Roots."
    );
  }
  return files.text;
}
