/** What the page and the worker that reads its files say to each other. */

/** A file as c/importEngine reads it. */
export interface FileRead {
  readonly name: string;
  readonly sheets: readonly {
    readonly name: string;
    readonly rows: readonly (readonly string[])[];
    readonly merges: readonly object[];
  }[];
}

export type FromFileWorker =
  /** It has all it needs, and can be given the file. */
  | { readonly ready: true }
  | { readonly read: FileRead }
  /** Refused in the import's own words, or (null) not a file it could read, and why. */
  | { readonly refused: string | null; readonly why: string };
