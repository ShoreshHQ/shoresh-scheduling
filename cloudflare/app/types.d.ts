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
  export class LightningElement {
    /** What it draws: its own html. */
    render(): unknown;
  }
  export function createElement<Made extends Element = Element>(
    tag: string,
    what: { is: new () => Made }
  ): Made;
  export function createElement(tag: string, what: { is: unknown }): Element;
}
declare module "c/railPicker" {
  interface Row {
    readonly label: string;
    readonly value: string;
  }
  /** A choice on a screen's bar (lwc/railPicker): what it is given, and "change" when another is chosen. */
  export default class RailPicker extends HTMLElement {
    label: string;
    value: string | null;
    options: readonly Row[];
    steady: boolean;
    disabled: boolean;
    /** The choice in full, on hover: the bar may cut it. */
    hoverText: string | null;
    addEventListener(
      type: "change",
      listener: (event: CustomEvent<{ readonly value: string }>) => void
    ): void;
    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject
    ): void;
  }
}
declare module "c/railPop" {
  /** A menu on a screen's bar (lwc/railPop); its rows are the page's own, put inside it. Fires "select" { value }. */
  export default class RailPop extends HTMLElement {
    label: string;
    mark: boolean;
    alternativeText: string;
    menu: boolean;
    align: string;
    disabled: boolean;
    primary: boolean;
  }
}
declare module "c/railSub" {
  /** A row of such a menu that opens more rows beside it (lwc/railSub). */
  export default class RailSub extends HTMLElement {
    label: string;
    mark: boolean;
  }
}
declare module "c/askedFor" {
  /** What a camper asked for, in a panel over their name (lwc/askedFor): fires "close" with { back }. */
  const AskedFor: new () => HTMLElement;
  export default AskedFor;
}
declare module "c/emptyState" {
  const EmptyState: new () => HTMLElement;
  export default EmptyState;
}
declare module "c/lock" {
  const Lock: new () => HTMLElement;
  export default Lock;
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
/** The seats screen's sentences about choices and linked choices (lwc/electiveSeats/chosenWords.js). */
declare module "todays/electiveSeats/chosenWords" {
  type Run = import("../../screens/seats/reading.ts").Run;
  type Chosen = import("./core/chosen.ts").Chosen;
  type LinkedProblem = import("../../screens/seats/board.ts").LinkedProblem;
  export const UNREAD: string;
  export function awayWords(
    choice: ReturnType<Chosen["of"]>["choices"][number],
    t: import("c/terms").Terms
  ): string;
  export function gapProblems(
    run: Run,
    chosen: Pick<Chosen, "linked" | "gaps">
  ): readonly LinkedProblem[];
  export function namedGiven(
    run: Run,
    linked: Chosen["linked"],
    given: import("./core/given.ts").LinkedGiven | null
  ): {
    readonly problems: readonly LinkedProblem[];
    readonly split: readonly import("../../screens/seats/board.ts").Split[];
    readonly unchecked: boolean;
  };
}
declare module "c/terms" {
  /** The camp's words, as every screen has them (buildTerms). */
  export interface Terms {
    /** Any term of the camp's: the page's words know every one, not only the seats screens'. */
    readonly s: (term: string) => string;
    readonly p: (term: string) => string;
    readonly sIn: (term: string) => string;
    readonly pIn: (term: string) => string;
    readonly sFirst: (term: string) => string;
    readonly pFirst: (term: string) => string;
  }
  /** A day, or a moment as the day it was here: "Jul 2". */
  export function shortDate(value: string): string;
  /** "a time block", "an Edah" */
  export function article(word: string): string;
}
declare module "c/scheduleViews" {
  /** "Tuesday" and "Tue", or "Day 2" where the season numbers its days. */
  export function dayLabel(date: string): {
    readonly label: string;
    readonly short: string;
  };
  /** How wide a schedule grid must be for that many columns, as CSS says it. */
  export function gridMinWidth(columns: number): string;
  /** "09:00" as "9:00". */
  export function shortClock(hhmm: string): string;
}
declare module "c/lists" {
  /** A text cell made safe to open in a spreadsheet program. */
  export function sanitizeCell<Cell extends string | number>(value: Cell): Cell;
  /** A sheet name as Excel takes it. */
  export function sheetName(name: string): string;
}
declare module "c/choicesReader" {
  /** How Bring in choices uses a column heading, or null when it doesn't. */
  export function headingMeaning(
    heading: string
  ): { readonly use: string } | null;
}
declare module "c/download" {
  /** A file name from a title: no characters a computer's file names refuse. */
  export function fileNameOf(title: string): string;
  export function downloadWorkbook(
    component: object,
    sheets: readonly import("../../screens/seats/files.ts").Sheet[],
    fileName: string
  ): Promise<void>;
}
declare module "lightning/platformResourceLoader" {
  export function loadStyle(component: object, address: string): Promise<void>;
}
declare module "@salesforce/resourceUrl/Print" {
  const address: string;
  export default address;
}
declare module "@salesforce/apex/ElectiveSeatsController.runDownload" {
  export default function runDownload(sent: {
    readonly runId: string;
  }): Promise<
    import("../../screens/seats/files.ts").Download<
      import("./core/chosen.ts").AnsweredView &
        import("../../screens/seats/files.ts").FilesView
    >
  >;
}
/** The seats screen's reads and saves, as the door here answers them (door/electives.ts). */
declare module "@salesforce/apex/ElectiveSeatsController.seatsSetup" {
  export default function seatsSetup(sent: {
    readonly seasonId: string;
  }): Promise<{
    readonly runs: readonly (import("../../screens/seats/start-at.ts").RunInfo & {
      readonly createdAt: string;
      readonly finalizedAt: string | null;
      readonly finalizedBy: string | null;
    })[];
    /** The season still has campers (ELECT-5.17). */
    readonly hasCampers: boolean;
  }>;
}
declare module "@salesforce/apex/ElectiveSeatsController.openRun" {
  export default function openRun(sent: {
    readonly runId: string;
  }): Promise<import("./seats/which-run.ts").OpenedView>;
}
declare module "@salesforce/apex/ElectiveSeatsController.assignSeats" {
  /** `request`: `AssignRequest`, as JSON. */
  export default function assignSeats(sent: {
    readonly request: string;
  }): Promise<import("./seats/which-run.ts").OpenedView>;
}
declare module "@salesforce/apex/ElectiveSeatsController.clearPicture" {
  export default function clearPicture(sent: {
    readonly seasonId: string;
  }): Promise<import("../../screens/seats/clear.ts").SeasonPicture>;
}
declare module "@salesforce/apex/ElectiveSeatsController.clearElectives" {
  /** `request`: which season, which week (null: all of it), and the picture's stamp, as JSON. */
  export default function clearElectives(sent: {
    readonly request: string;
  }): Promise<{ readonly campers: number }>;
}
declare module "@salesforce/apex/ElectiveSeatsController.changeSeat" {
  /** `request`: `ChangeRequest`, as JSON. */
  export default function changeSeat(sent: {
    readonly request: string;
  }): Promise<import("./seats/which-run.ts").OpenedView>;
}
declare module "@salesforce/apex/ElectiveSeatsController.finalizeRun" {
  export default function finalizeRun(sent: {
    readonly runId: string;
    readonly revision: number;
  }): Promise<import("./seats/which-run.ts").OpenedView>;
}
declare module "@salesforce/apex/ElectiveSeatsController.startNewVersion" {
  export default function startNewVersion(sent: {
    readonly runId: string;
  }): Promise<import("./seats/which-run.ts").OpenedView>;
}
declare module "c/savingNow" {
  /** Tells the page of a save under way; never settles once `host` has gone (CORE-6.39). */
  export function savingNow<Result>(
    host: object,
    save: Promise<Result>,
    told: {
      readonly work: string;
      readonly done: (result: Result) => string;
      readonly failed: (error: unknown) => string;
    }
  ): Promise<Result>;
}
declare module "c/electiveEngine" {
  /** A week's working schedules, named so a person can tell them apart. */
  export function scheduleOptions(
    setup: object,
    weekId: string
  ): readonly { readonly label: string; readonly value: string }[];
}
/** What a camper asked for, with a tick on what they got (lwc/electiveSeats/asked.js). */
declare module "todays/electiveSeats/asked" {
  type View = import("./core/chosen.ts").AnsweredView;
  export function askedFor(
    run: import("../../screens/seats/reading.ts").Run<View>,
    seatAt: import("../../screens/seats/board.ts").Board["seatAt"],
    camperId: string,
    t: import("c/terms").Terms
  ): object;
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
  /** What didn't happen, and why. */
  export function failed(what: string, error: unknown): string;
  /** An error that is shown in the words it was made with. */
  export function refusal(message: string): Error;
  /** Why it failed, in Shoresh's words: "Try again." */
  export function reasonOf(error: unknown): string;
  /** What wasn't done and why, or that it can't be told (CORE-6.25). */
  export function saveFailed(
    notDone: string,
    error: unknown,
    of: { readonly sent: boolean; readonly whether: string }
  ): string;
  /** That it was done, and the screen couldn't show it. */
  export function doneButUnshown(error: unknown): string;
  /** Whether what failed is known not to have been done. */
  export function outcomeKnown(error: unknown): boolean;
}
