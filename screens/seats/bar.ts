/**
 * What stands on the bar of Elective Seats, after where it is (`heading.ts`): how to look at the run, Build with
 * who is and isn't placed and why, Edit, and the one main button with the run's state and versions. In words
 * and in what may be pressed now, ready to be drawn; nothing here draws or presses.
 */
import type { Moved } from "./asking.ts";
import type { Board } from "./board.ts";
import { toldApart, type Run } from "./reading.ts";
import type { SeatTerm } from "./words.ts";

/** The camp's words as the bar uses them. */
export interface BarWords {
  readonly s: (term: SeatTerm) => string;
  readonly p: (term: SeatTerm) => string;
  readonly pIn: (term: SeatTerm) => string;
  readonly sIn: (term: SeatTerm) => string;
}
/** A run as the bar reads it. */
export interface RunOn {
  readonly status: string;
  readonly name: string;
  readonly finalizedAt: string | null;
  readonly finalizedBy: string | null;
  /** Seats have been assigned. */
  readonly isAssigned: boolean;
  /** The schedule changed since. */
  readonly isChanged: boolean;
  /** How many elective times it has, and how many seats. */
  readonly times: number;
  readonly seats: number;
}
/** One of the set's runs, to choose from. */
export interface Version {
  readonly id: string;
  readonly status: string;
  readonly createdAt: string;
  readonly finalizedAt: string | null;
  readonly finalizedBy: string | null;
}
/** What a person has to say about Undo and Redo, which the saves know. */
export interface TakeBack {
  readonly cannot: boolean;
  readonly title: string;
  readonly keys: { readonly shortcuts: string; readonly hint: string };
}
/** A file to download, as the files give it. */
export interface DownloadRow {
  readonly value: string;
  readonly label: string;
  readonly aside: string;
  readonly dataId: string;
  readonly name: string;
}
export type By = "offering" | "camper";

export interface BarFacts {
  readonly words: BarWords;
  /** A date as a camp reads it: "Oct 14"; "" if it isn't one. */
  readonly dateWords: (date: string) => string;
  readonly isReadOnly: boolean;
  /** Work is under way: the bar waits for it. */
  readonly isBusy: boolean;
  /** A save in the background has got this far. */
  readonly saving: { readonly done: number; readonly total: number } | null;
  readonly by: By;
  /** The run on screen and its board; null while neither is. */
  readonly run: RunOn | null;
  readonly board: Pick<
    Board,
    | "counter"
    | "needsLook"
    | "sections"
    | "problems"
    | "offeringRows"
    | "seatAt"
  > | null;
  /** The people and groups of the run, for who needs telling apart. */
  readonly of: Pick<Run, "groups" | "campers"> | null;
  /** Where an elective is among a camper's choices then; one not chosen comes last. */
  readonly rankAt: (
    camperId: string,
    timeKey: string,
    activityId: string
  ) => { readonly rank?: number | null } | null;
  /** By run, whom its last Assign moved out of something closed (ELECT-4.13): only the run on screen's is said. */
  readonly moved: Readonly<Record<string, readonly Moved[]>>;
  /** The week, set and schedule can be chosen: the season has an elective set. */
  readonly asksWhere: boolean;
  readonly versions: readonly Version[];
  readonly versionId: string | null;
  readonly undo: TakeBack;
  readonly redo: TakeBack;
  readonly downloads: readonly DownloadRow[];
}

/** Someone in a list, opening the elective time they are in or asked for first. */
export interface PlacedRow {
  readonly camperId: string;
  /** The board's cell it opens. */
  readonly opens: string | null;
  readonly name: string;
  readonly apart: string | undefined;
}
export interface PlacedList {
  readonly key: "not-placed" | "moved";
  readonly head: string;
  readonly rows: readonly PlacedRow[];
}
export interface WhyRow {
  readonly key: string;
  readonly text: string;
  readonly aside: string;
}
export interface WhySection {
  readonly key: string;
  readonly head: string;
  readonly rows: readonly WhyRow[];
}
export interface BuildMenu {
  readonly label: string;
  readonly name: string;
  /** Something in it needs a look. */
  readonly needsLook: boolean;
  readonly isHeld: boolean;
  /** "212 of 214 placed", opening to who isn't; or, with nobody to list, only the words. */
  readonly placed: {
    readonly words: string | null;
    readonly lists: readonly PlacedList[];
    readonly hasNotPlaced: boolean;
  } | null;
  readonly why: readonly WhySection[];
  readonly bringIn: string | null;
  readonly hasAssignAgain: boolean;
  readonly hasClear: boolean;
}
export interface Press {
  readonly isDisabled: boolean;
  readonly title: string;
  readonly keys: TakeBack["keys"];
}
export interface MainMenu {
  readonly label: string;
  readonly name: string;
  readonly mark: boolean;
  readonly isHeld: boolean;
  /** Why the state needs a look, at the top. */
  readonly note: string | null;
  readonly finalize: string | null;
  readonly newVersion: string | null;
  /** A final run: print it, or download its files. */
  readonly downloads: readonly DownloadRow[] | null;
  readonly versions: readonly {
    readonly key: string;
    readonly isChosen: boolean;
    readonly label: string;
    readonly aside: string;
  }[];
}
export interface MainButton {
  /** Every word the green button may show, so that it keeps room for the widest. */
  readonly room: readonly { readonly word: string; readonly more?: string }[];
  readonly does:
    | {
        readonly is: "assign";
        readonly isHeld: boolean;
        /** "Assign" and, smaller, " Seats": null while saving, which says its count. */
        readonly more: string | null;
        readonly label: string;
      }
    | ({ readonly is: "menu" } & MainMenu)
    | null;
}
export interface Bar {
  readonly views: {
    readonly keys: readonly { key: By; label: string; isOn: boolean }[];
    readonly chosen: By;
  } | null;
  readonly build: BuildMenu | null;
  readonly edit: { readonly undo: Press; readonly redo: Press } | null;
  readonly main: MainButton;
}

const COMMITTED = "Committed";
const FINAL = "Final";
const DRAFT = "Draft";
const CHANGED = "Changed since";
const FINALIZE = "Finalize";
const BUILD = "Build";
const IMPORT_CHOICES = "Import Choices";
const count = (n: number): string => n.toLocaleString("en-US");
const firstName = (name: string | null): string =>
  (name ?? "").split(" ")[0] ?? "";
/** When it was finalized, and by whom. */
const finishedBy = (
  { finalizedAt, finalizedBy }: Pick<Version, "finalizedAt" | "finalizedBy">,
  dateWords: BarFacts["dateWords"]
): string =>
  `${finalizedAt ? dateWords(finalizedAt) : ""}${finalizedBy ? ` · ${firstName(finalizedBy)}` : ""}`;

/** Everyone with no seat at a time that is theirs, and whom Assign moved when their elective closed. */
function placedLists(facts: BarFacts): readonly PlacedList[] {
  const { board, of, run, words } = facts;
  if (board === null || of === null || !run?.isAssigned) {
    return [];
  }
  const apart = toldApart(of, words);
  const named = (
    opensAt: ReadonlyMap<string, [string, string | null]>
  ): PlacedRow[] =>
    [...opensAt]
      .map(([camperId, [name, opens]]) => ({
        camperId,
        opens,
        name,
        apart: apart.get(camperId)
      }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "en"));

  // One row for a camper; it opens at the first time they have no seat, on what they asked for first.
  const firstTime = new Map<string, { name: string; time: string }>();
  for (const { camper, column } of board.problems.unplaced) {
    if (!firstTime.has(camper.id)) {
      firstTime.set(camper.id, { name: camper.name, time: column.key });
    }
  }
  const cells = board.offeringRows.flatMap((row) => row.cells);
  const notPlaced = new Map<string, [string, string | null]>();
  for (const [camperId, { name, time }] of firstTime) {
    const rank = (activityId: string): number => {
      const ranked = facts.rankAt(camperId, time, activityId);
      return ranked ? Math.max(ranked.rank ?? 0, 1) : Infinity;
    };
    const first = cells
      .filter((one) => one.offered && one.column.key === time)
      .sort(
        (a, b) => rank(a.offering.activityId) - rank(b.offering.activityId)
      )[0];
    notPlaced.set(camperId, [name, first?.key ?? null]);
  }

  const movedTo = new Map<string, [string, string | null]>();
  for (const { camperId, timeKey, to } of facts.moved[facts.versionId ?? ""] ??
    []) {
    const now = board.seatAt.get(`${camperId}|${String(timeKey)}`);
    if (to !== null && now && !movedTo.has(now.camper.id)) {
      movedTo.set(now.camper.id, [
        now.camper.name,
        `${String(timeKey)}|${now.seat.offeringId}`
      ]);
    }
  }
  return (
    [
      { key: "not-placed", head: "Not Placed", rows: named(notPlaced) },
      { key: "moved", head: "Moved", rows: named(movedTo) }
    ] as const
  ).filter(({ rows }) => rows.length > 0);
}

export function barOf(facts: BarFacts): Bar {
  const { words, run, board, isReadOnly, isBusy, saving, versions } = facts;
  const isFinal = run?.status === FINAL;
  const isCommitted = run?.status === COMMITTED;
  const isEditable = !isReadOnly;
  const isChangeable = isCommitted && isEditable;
  const isAssigned = run?.isAssigned === true;
  const hasNoTimes =
    run !== null && !isFinal && run.times === 0 && run.seats === 0;
  const seats = words.p("Seats");

  const needsLook =
    !hasNoTimes && (isAssigned || isFinal) && board?.needsLook === true;
  const lists = placedLists(facts);
  const placedWords =
    board !== null && isAssigned && !hasNoTimes && board.counter.total > 0
      ? `${String(board.counter.placed)} of ${String(board.counter.total)} placed`
      : null;
  const why =
    board === null
      ? []
      : board.sections
          .filter(({ key }) => key !== "unplaced")
          .map(({ key, head, rows }) => ({
            key,
            head,
            rows: rows.map(({ key: row, text, aside }) => ({
              key: row,
              text,
              aside
            }))
          }));
  const bringIn = facts.asksWhere && isEditable && !isFinal;
  const hasAssignAgain = isChangeable && isAssigned && !hasNoTimes;
  const hasClear = isEditable && run !== null;
  const hasBuild =
    bringIn ||
    hasAssignAgain ||
    hasClear ||
    placedWords !== null ||
    why.length > 0;

  const note =
    run?.isChanged !== true
      ? null
      : isFinal
        ? "Schedule changed since it was finalized"
        : `Schedule changed since ${words.pIn("Seats")} were assigned`;
  const stateLabel =
    run === null
      ? ""
      : isFinal
        ? run.isChanged
          ? CHANGED
          : `Final · ${finishedBy(run, facts.dateWords)}`
        : run.isChanged
          ? `${DRAFT} · ${CHANGED}`
          : DRAFT;
  const stateName = `${run?.name ? `${run.name}: ` : ""}${stateLabel}${note === null ? "" : `, ${note}`}`;
  const label =
    saving !== null
      ? `Saving ${count(saving.done)} of ${count(saving.total)}`
      : isFinal
        ? FINAL
        : run === null || hasNoTimes
          ? "Versions"
          : isAssigned
            ? FINALIZE
            : `Assign ${seats}`;
  const name =
    stateName === ""
      ? label
      : stateName.includes(label)
        ? stateName
        : `${label}, ${stateName}`;

  const asksAssign = run !== null && isChangeable && !hasNoTimes && !isAssigned;
  const hasMenu = (run !== null && !hasNoTimes) || versions.length > 1;
  const menu: MainMenu = {
    label,
    name,
    mark: run?.isChanged === true,
    isHeld: isBusy,
    note,
    finalize: isChangeable && isAssigned && !hasNoTimes ? FINALIZE : null,
    newVersion:
      isEditable && isFinal && !versions.some((one) => one.status === COMMITTED)
        ? `Change ${seats}`
        : null,
    downloads: isFinal ? facts.downloads : null,
    versions: versions.map((one) => ({
      key: one.id,
      isChosen: one.id === facts.versionId,
      label: one.status === FINAL ? FINAL : DRAFT,
      aside:
        one.status === FINAL
          ? finishedBy(one, facts.dateWords)
          : facts.dateWords(one.createdAt)
    }))
  };

  const press = (one: TakeBack): Press => ({
    isDisabled: one.cannot,
    title: one.title,
    keys: one.keys
  });
  return {
    views:
      run === null
        ? null
        : {
            keys: (
              [
                ["offering", `By ${words.s("Activity")}`],
                ["camper", `By ${words.s("Camper")}`]
              ] as const
            ).map(([key, text]) => ({
              key,
              label: text,
              isOn: key === facts.by
            })),
            chosen: facts.by
          },
    build: hasBuild
      ? {
          label: BUILD,
          name: needsLook ? `${BUILD}, needs a look` : BUILD,
          needsLook,
          isHeld: isBusy,
          placed:
            placedWords === null && lists.length === 0
              ? null
              : {
                  words: placedWords,
                  lists,
                  hasNotPlaced: lists.some(({ key }) => key === "not-placed")
                },
          why,
          bringIn: bringIn ? IMPORT_CHOICES : null,
          hasAssignAgain,
          hasClear
        }
      : null,
    edit: isChangeable
      ? { undo: press(facts.undo), redo: press(facts.redo) }
      : null,
    main: {
      room: [
        { word: "Assign", more: ` ${seats}` },
        { word: FINALIZE },
        { word: FINAL }
      ],
      does: asksAssign
        ? {
            is: "assign",
            isHeld: isBusy,
            more: saving === null ? ` ${seats}` : null,
            label
          }
        : hasMenu
          ? { is: "menu", ...menu }
          : null
    }
  };
}
