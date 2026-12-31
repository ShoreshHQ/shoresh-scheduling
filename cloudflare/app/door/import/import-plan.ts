/**
 * What an import's screen sends to be saved (Apex ImportPlan), read from its text. The files behind it
 * came from anywhere, so nothing here is trusted: anything that isn't what a screen sends is refused
 * whole, before a row is looked at.
 */
import { FIELD } from "c/schema";
import { WEEKDAYS, type Weekday } from "../../../../screens/setup/weekdays.ts";
import { refusalFromServer, type FromServer } from "../shared/errors.ts";
import { named, type Row } from "../shared/fields.ts";
import { TERMS } from "../shared/words.ts";

export const unreadable = (): FromServer =>
  refusalFromServer("The import could not be read. Start it again.");

/** One record to add (no id) or change (its id). */
export interface Entry {
  readonly kind: string;
  /** What the rest of the plan calls a new one. */
  readonly key: string | null;
  readonly id: string | null;
  /** Values by Salesforce's names, and links by key or id. */
  readonly fields: Row;
  readonly refs: Row;
  /** Who it is for, by key or id; null when the file doesn't change that. */
  readonly who: readonly string[] | null;
  /** The same values and links as the review showed them. */
  readonly seen: Row;
  readonly isRemoved: boolean;
}

/** An answer to remember. */
export interface Answered {
  readonly question: string;
  readonly answer: string;
  readonly shape: string | null;
  readonly wasSuggested: boolean;
}

/** A week to fill in from the season's dates, as the review showed it. */
export interface WeekToFill {
  readonly start: string;
  readonly name: string;
  /** The days a week runs; none for the programs' own. */
  readonly days: readonly Weekday[];
}

/** A word of the camp's, and what the review showed in its place. */
export interface WordSent {
  readonly term: string;
  readonly singular: string;
  readonly plural: string;
  readonly seen: string | null;
}

export interface ImportPlan {
  readonly seasonId: string;
  /** The stamp of the setup its review read. */
  readonly seen: string | null;
  readonly files: string | null;
  readonly records: readonly Entry[];
  readonly remember: readonly Answered[];
  readonly forget: readonly string[];
  readonly fillWeeks: readonly WeekToFill[];
  readonly campWords: readonly WordSent[];
  readonly autoApplied: readonly Pick<Answered, "question" | "answer">[];
}

export const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const rowIn = (value: unknown): Row => {
  if (value === undefined || value === null) {
    return {};
  }
  if (!isRow(value)) {
    throw unreadable();
  }
  return value;
};
export const rowsIn = (value: unknown): Row[] =>
  (Array.isArray(value) ? (value as unknown[]) : []).map(rowIn);

/** A plain value as text; null for none. */
export function textIn(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  throw unreadable();
}
export const textsIn = (value: unknown): string[] =>
  (Array.isArray(value) ? (value as unknown[]) : []).map(
    (one) => textIn(one) ?? ""
  );

function entryIn(sent: Row): Entry {
  const seen = rowIn(sent["seen"]);
  return {
    kind: textIn(sent["kind"]) ?? "",
    key: textIn(sent["key"]),
    id: textIn(sent["id"]),
    fields: rowIn(sent["fields"]),
    refs: rowIn(sent["refs"]),
    who: (sent["who"] ?? null) === null ? null : textsIn(sent["who"]),
    seen: { ...rowIn(seen["fields"]), ...rowIn(seen["refs"]) },
    isRemoved: textIn(sent["remove"]) === "true"
  };
}

function answeredIn(sent: Row): Answered {
  const question = textIn(sent["key"]) ?? "";
  const answer = textIn(sent["answer"]);
  if (question.trim() === "" || answer === null) {
    throw unreadable();
  }
  return {
    question,
    answer,
    shape: textIn(sent["shape"]),
    wasSuggested: textIn(sent["suggested"]) === "true"
  };
}

/** A name as typed, or `unreadable`: a screen sends none that is blank or longer than it may be. */
export function wordIn(value: unknown): string {
  const word = (textIn(value) ?? "").trim();
  if (word === "" || word.length > 80) {
    throw unreadable();
  }
  return word;
}

function weekToFillIn(sent: Row): WeekToFill {
  const days = (textIn(sent["days"]) ?? "")
    .split("+")
    .filter((day) => day.trim() !== "");
  const known = WEEKDAYS.filter((day) => days.includes(day));
  if (known.length !== new Set(days).size) {
    throw unreadable();
  }
  return {
    start: textIn(sent["start"]) ?? "",
    name: wordIn(sent["name"]),
    days: known
  };
}

function wordsIn(sent: readonly Row[]): WordSent[] {
  const field = (name: string): string => named(FIELD, "CampLabel", name);
  const words = sent.map((one) => {
    const fields = rowIn(one["fields"]);
    if (Object.keys(fields).length !== 2) {
      throw unreadable();
    }
    return {
      term: textIn(one["term"]) ?? "",
      singular: wordIn(fields[field("Singular")]),
      plural: wordIn(fields[field("Plural")]),
      seen: textIn(one["seen"])
    };
  });
  const terms = new Set(words.map(({ term }) => term));
  if (
    terms.size !== words.length ||
    ![...terms].every((term) => TERMS.some(([one]) => one === term))
  ) {
    throw unreadable();
  }
  return words;
}

export function parsed(text: unknown): Row {
  try {
    const read: unknown = JSON.parse(typeof text === "string" ? text : "");
    if (isRow(read)) {
      return read;
    }
  } catch {
    // Said below, as anything else that is no plan.
  }
  throw unreadable();
}

/** What every import's plan has, whichever screen sent it. */
export function planOf(sent: Row): ImportPlan {
  return {
    seasonId: textIn(sent["seasonId"]) ?? "",
    seen: textIn(sent["seen"]),
    files: textIn(sent["files"]),
    records: rowsIn(sent["records"]).map(entryIn),
    remember: rowsIn(sent["remember"]).map(answeredIn),
    forget: textsIn(sent["forget"]),
    fillWeeks: rowsIn(sent["fillWeeks"]).map(weekToFillIn),
    campWords: wordsIn(rowsIn(sent["campWords"])),
    autoApplied: rowsIn(sent["autoApplied"]).flatMap((one) => {
      const question = textIn(one["key"]) ?? "";
      const answer = textIn(one["answer"]);
      return question.trim() === "" || answer === null
        ? []
        : [{ question, answer }];
    })
  };
}

export const planIn = (text: unknown): ImportPlan => planOf(parsed(text));
