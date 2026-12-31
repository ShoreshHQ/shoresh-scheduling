/**
 * A special day put on a day of a week and taken off it (SpecialDayPlacing), and "Set it up" for what
 * an import named and nobody has set up (SpecialSetUp, SpecialNamed, NotedItems).
 */
import type { Day, Item } from "../../../../screens/records/records.ts";
import type { Weekday } from "../../../../screens/setup/weekdays.ts";
import { weekdayOf } from "../../../../screens/setup/weekdays.ts";
import { sayWeekday } from "../../../../screens/setup/day-words.ts";
import type { Sent } from "../shared/calls.ts";
import { draftToEdit, keptSchedules } from "../shared/drafts.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { textOr, type Here, type Row } from "../shared/here.ts";
import { andList } from "../shared/words.ts";
import {
  blankRow,
  changing,
  newId,
  type Now,
  type Whole
} from "../shared/setup-edit.ts";
import { specialDayStart } from "./special-start.ts";
import { scheduleRowOf } from "../shared/version-rows.ts";

export const notThere = () =>
  refusalFromServer(
    "That was not found, or you don't have access to it. Reload the page."
  );
/** Where a special day is asked to go, or refused. */
function askedIn({ now }: Now, request: Sent, cannot: string) {
  const { specialDayId, weekId, day } = request;
  if (
    typeof specialDayId !== "string" ||
    now.specialEvents.some(({ id }) => id === specialDayId)
  ) {
    throw refusalFromServer(cannot);
  }
  const week = now.weeks.find(({ id }) => id === weekId);
  const specialDay = now.specialDays.find(({ id }) => id === specialDayId);
  if (week === undefined || specialDay === undefined) {
    throw notThere();
  }
  const weekday = day as Weekday;
  return {
    week: week.id,
    specialDay,
    weekday,
    on: `${week.name} · ${sayWeekday(now, weekday)}`,
    there: now.specialDates.find(
      (one) =>
        one.week === week.id && one.day === weekday && one.specialDay !== null
    )
  };
}

/** Puts it there: `edit` is told, and the store refuses a day the week doesn't have. */
const place = (
  { edit }: Now,
  week: string,
  day: Weekday,
  specialDay: string
): void => {
  edit.rows.push({
    do: "add",
    kind: "specialDates",
    row: { id: newId(), week, day, specialDay, specialEvent: null }
  });
};

/** A question to answer first, the name it would replace, or what was done. */
const answer = (said: {
  readonly asks?: string;
  readonly replaces?: string;
  readonly said?: string;
}): Row => ({ asks: null, replaces: null, said: null, ...said });

const requestOf = ({ request }: Sent): Sent => (request ?? {}) as Sent;
const about = ({ weekId }: Sent) => ({ of: weekId, gone: notThere() });

export async function putOnDay({ camp }: Here, sent: Sent): Promise<Row> {
  const request = requestOf(sent);
  const { answer: done } = await changing(camp, about(request), (at) => {
    const { week, specialDay, weekday, on, there } = askedIn(
      at,
      request,
      "That can't be put on a day."
    );
    if (there?.specialDay === specialDay.id) {
      return answer({ said: `"${specialDay.name}" is already on ${on}.` });
    }
    if (there !== undefined) {
      const other =
        at.now.specialDays.find(({ id }) => id === there.specialDay)?.name ??
        "";
      if (request["answer"] !== "replace") {
        return answer({
          replaces: other,
          asks: `${on} already has the ${at.words.sIn("SpecialDay")} "${other}". Use this one instead? "${other}" stays saved.`
        });
      }
      at.edit.rows.push({ do: "delete", kind: "specialDates", id: there.id });
    }
    place(at, week, weekday, specialDay.id);
    return answer({ said: `"${specialDay.name}" is on ${on}.` });
  });
  return done;
}

export async function takeOffDay({ camp }: Here, sent: Sent): Promise<Row> {
  const request = requestOf(sent);
  const { answer: done } = await changing(camp, about(request), (at) => {
    const { specialDay, on, there } = askedIn(
      at,
      request,
      "That can't be taken off a day."
    );
    if (there?.specialDay !== specialDay.id) {
      return answer({ said: `"${specialDay.name}" is not on ${on}.` });
    }
    at.edit.rows.push({ do: "delete", kind: "specialDates", id: there.id });
    return answer({
      said: `${on} has its regular schedule again. "${specialDay.name}" stays saved.`
    });
  });
  return done;
}

/** A name as camps type it (FoundByName.fold): capitals, spaces and punctuation aside. */
const fold = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[&+]/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** The one of that name: spelled so, else one that reads the same; two are asked about. */
function calledSo<T extends { readonly name: string }>(
  rows: readonly T[],
  name: string,
  things: string
): T | undefined {
  const spelled = rows.filter((one) => one.name === name);
  const found =
    spelled.length > 0
      ? spelled
      : rows.filter(
          (one) => fold(one.name) === fold(name) && fold(name) !== ""
        );
  if (found.length > 1) {
    const names = found.map((one) => `"${one.name}"`);
    const who =
      new Set(names).size === 1
        ? `There are ${String(names.length)} ${things} called ${names[0] ?? ""}`
        : `${andList(names)} are ${names.length === 2 ? "both" : "all"} ${things} with that name`;
    throw refusalFromServer(
      `${who}, so Shoresh can't tell which you mean. Nothing was changed.`
    );
  }
  return found[0];
}

/** What a kind of noted item is set up as. A trip is a special day (SPECIAL-1.5). */
const SET_UP_AS = {
  S: "SpecialEvent",
  D: "SpecialDay",
  T: "SpecialDay",
  E: "ElectiveSet"
} as const;
type Noted = keyof typeof SET_UP_AS;

const CANT = "That can't be set up here.";
function noted({ kind, name }: Sent, kinds: string): [Noted, string] {
  const trimmed = textOr(name, "").trim();
  if (trimmed === "" || !kinds.split("").includes(textOr(kind, ""))) {
    throw refusalFromServer(CANT);
  }
  return [kind as Noted, trimmed];
}

/** The season's one of that name, or a new one (SpecialNamed). */
async function oneNamed(
  { camp }: Here,
  at: Now,
  term: (typeof SET_UP_AS)[Noted],
  name: string
): Promise<Pick<Whole, "id"> & { readonly name: string }> {
  const { now, words, edit } = at;
  const rows = {
    SpecialEvent: now.specialEvents,
    SpecialDay: now.specialDays,
    ElectiveSet: now.electiveSets
  }[term];
  const found = calledSo<{ readonly id: string; readonly name: string }>(
    rows,
    name,
    words.pIn(term)
  );
  if (found !== undefined) {
    return found;
  }
  const row = { ...blankRow(term), name };
  edit.put("add", term, {
    ...row,
    ...(term === "SpecialDay" && {
      plan: (await specialDayStart(camp, now)).plan
    })
  });
  return row;
}

/** Roots' "Set it up": made by name, on no day yet. */
export async function setUpNamed(here: Here, sent: Sent): Promise<Row> {
  const [kind, name] = noted(sent, "SDT");
  const { answer: made } = await changing(
    here.camp,
    { of: sent["seasonId"], named: name },
    (at) => oneNamed(here, at, SET_UP_AS[kind], name)
  );
  return {
    itemId: made.id,
    said: `"${made.name}" is set up. Put it on a day here.`
  };
}

/** Spaces and capitals aside (NotedItems.loose). */
export const loose = (text: string): string =>
  text.replace(/\s/g, "").toLowerCase();
const isNoted =
  (kind: Noted, name: string) =>
  (item: Item): boolean =>
    item.kind === kind && item.id === null && loose(item.name) === loose(name);

/** Those cells now hold what was set up; what is the same is one item, and one no cell uses goes. */
function pointed(
  day: Day,
  isOne: (item: Item) => boolean,
  to: { readonly id: string; readonly name: string }
): Day {
  if (!day.items.some(isOne)) {
    return day;
  }
  const items: Item[] = [];
  const rows = day.rows.map((row) =>
    row
      .split(",")
      .map((cell) => {
        const was = day.items[Number(cell) - 1];
        if (was === undefined) {
          return cell;
        }
        const item = isOne(was) ? { ...was, ...to } : was;
        const same = (one: Item): boolean =>
          one.kind === item.kind &&
          one.id === item.id &&
          (item.id !== null || one.name === item.name);
        if (!items.some(same)) {
          items.push(item);
        }
        return String(items.findIndex(same) + 1);
      })
      .join(",")
  );
  return { ...day, items, rows };
}

// Nothing here puts such a cell in the built week yet; the camp's store has no save that points it at something.
const IN_BUILT =
  "This copy can't set that up in Generated Schedule yet. Nothing was changed.";

/** "Set it up" on a cell of a week's draft (SpecialSetUp). */
export async function setUpItem(here: Here, sent: Sent): Promise<Row> {
  const [kind, name] = noted(sent, "SDTE");
  const term = SET_UP_AS[kind];
  const isOne = isNoted(kind, name);
  const found = (await here.schedules()).find(
    ({ id }) => id === sent["scheduleId"]
  );
  const draft = await draftToEdit(
    here,
    sent["scheduleId"],
    found?.origin === "Generated" ? "Generated" : "Manual"
  );
  const weekId = draft.week.week.id;
  const { answer: said } = await changing(
    here.camp,
    { of: weekId, named: name },
    async (at) => {
      const { now, words, edit } = at;
      const made = await oneNamed(here, at, term, name);
      const { id } = made;
      const done = `"${made.name}" is set up as ${words.aIn(term)}`;
      // As they are now, with the names they were saved with.
      const kept = keptSchedules(here).find((one) => one.id === draft.id);
      const days = kept?.days ?? draft.days;
      if (term !== "SpecialDay") {
        const next = days.map((day) =>
          pointed(day, isOne, { id, name: made.name })
        );
        if (next.some((day, d) => day !== days[d])) {
          if (kept === undefined) {
            throw refusalFromServer(IN_BUILT);
          }
          edit.beside.push(
            scheduleRowOf({ ...kept, days: next, revision: kept.revision + 1 })
          );
        }
        return `${done}.`;
      }
      const weekdays = [
        ...new Set(
          days
            .filter(({ items }) => items.some(isOne))
            .map(({ date }) => weekdayOf(date))
        )
      ];
      const put: string[] = [];
      const taken: string[] = [];
      for (const day of weekdays) {
        const there = now.specialDates.find(
          (one) =>
            one.week === weekId && one.day === day && one.specialDay !== null
        )?.specialDay;
        if (there === undefined) {
          place(at, weekId, day, id);
        }
        if (there === undefined || there === id) {
          put.push(sayWeekday(now, day));
        } else {
          const other = now.specialDays.find((one) => one.id === there);
          taken.push(
            `${sayWeekday(now, day)} already has "${other?.name ?? ""}"`
          );
        }
      }
      return `${done}${put.length === 0 ? "" : `, on ${andList(put)}`}.${
        taken.length === 0
          ? ""
          : ` ${andList(taken)}, so it isn't on ${taken.length === 1 ? "that day" : "those days"}.`
      }`;
    }
  );
  return { said };
}
