/** What the repo's JavaScript gives this folder, in as much as it is used here. */
declare module "c/app" {
  const App: unknown;
  export default App;
}
declare module "c/place" {
  /** Where the person is, for a reload of this tab; null forgets it. */
  export function rememberPlace(place: object | null): void;
}

declare module "c/importEngine" {
  /** A workbook's sheets, held to today's limits. `XLSX`: SheetJS. */
  export function workbookFile(
    XLSX: object,
    name: string,
    data: Uint8Array
  ): import("./page/file-messages.ts").FileRead;
  /** The import's own words, when it was one of them that refused a file. */
  export function refusedFile(error: unknown): string | null;
}
declare module "c/dayNames" {
  /** "Day 3" for a date in a season that numbers its days; null where days have names. */
  export function numberedDay(day: string): string | null;
}
declare module "c/standIns" {
  const StandIns: unknown;
  export default StandIns;
}
declare module "c/termsText" {
  export const SHORT_TERMS: string;
  export const TERMS_OF_USE: string;
  export const AI_POLICY: string;
}
declare module "lwc" {
  export function createElement(tag: string, what: { is: unknown }): Element;
}
declare module "c/schema" {
  type Names = Readonly<Record<string, string>>;
  /** An object's fields and child lists as the server names them; a name it lacks is undefined. */
  export const FIELD: Readonly<Record<string, Names>>;
  export const CHILDREN: Readonly<Record<string, Names>>;
  export const PARENT: Readonly<Record<string, Names>>;
  export const OBJECT: Names;
}
declare module "c/setupKinds" {
  /** What the screens may save of a kind of record, by its object; undefined for any other. */
  export function setupKind(termOrObject: unknown):
    | {
        readonly named: boolean;
        readonly parent: string | null;
        readonly order: string | null;
        readonly saves: readonly string[];
      }
    | undefined;
}
/** Today's own words, where words/ puts this page's in their place (build.ts). */
declare module "todays/aboutText" {
  export const LEGAL: Readonly<Record<string, unknown>>;
}
/** The seats screen's own reading of a run (lwc/electiveSeats/reading.js). */
declare module "todays/electiveSeats/reading" {
  /** A run as the server reads it, matched up; `view` is what it was read from. */
  export function readRun(view: object): { readonly view: object };
}
/** What the seats screen asks of its engine (lwc/electiveSeats/asking.js). */
declare module "todays/electiveSeats/asking" {
  /** What the engine is asked of its linked choices: assignSeats' own input. */
  export function linkedQuestion(run: { readonly view: object }): object;
}
declare module "todays/guideSteps" {
  export interface Step {
    readonly key: string;
    readonly title: string;
  }
  export function guideSteps(terms: unknown): Step[];
  export const SAMPLE_CAMP_FILE: string;
  export const SAMPLE_CHOICES_FILE: string;
  export const SAMPLE_ELECTIVES_FILE: string;
}
declare module "c/errors" {
  /** What the cursor is on, looking inside components. */
  export function focusedNow(): HTMLElement | null;
  export function nowhere(el: Element | null): boolean;
}
