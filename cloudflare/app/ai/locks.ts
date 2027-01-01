/**
 * lock_cells and unlock_cells (API-1.37; Apex AgentLock, AgentLockScope): one cell, a day, a group, or a
 * group's day, by its names, through the Lock menu's own save.
 */
import type { Day } from "../../../screens/records/records.ts";
import { sayDay, sayWeekday } from "../../../screens/setup/day-words.ts";
import { weekdayOf } from "../../../screens/setup/weekdays.ts";
import { namedApart } from "../../../screens/week/names.ts";
import { fold } from "../door/choices-merge.ts";
import type { Week } from "../door/here.ts";
import { asSeen } from "../door/restore.ts";
import type { Change } from "./answer.ts";
import { foundByName, namesSaid, oneNamed, sameNameSaid } from "./names.ts";
import { textIn, type Body, type Opened } from "./opened.ts";
import { changedSince, Refused, refusalIn } from "./refused.ts";
import { leftForUndo } from "./undo-held.ts";
import { ticketIn, WEEK_FIELDS, weekAsked, type WeekAsked } from "./week.ts";

type Action = "Lock" | "Unlock";

/** A group as it is called alone, and as the week shows it beside another of its name (DIV-1.4). */
interface Shown {
  readonly id: string;
  readonly name: string;
  readonly shown: string;
}

/** What is asked for, "" for every one: left out it is asked for, so nothing wider is done unsaid (API-1.107). */
function scoped(
  body: Body,
  field: "group" | "day",
  { words }: WeekAsked,
  action: Action
): string {
  const asked = textIn(body, field);
  if (asked === "") {
    const word = field === "group" ? words.sIn("Group") : field;
    throw new Refused(
      `Nothing was changed: say which ${word} (${field}) to ${action.toLowerCase()}, or "all" for every ${word}.`
    );
  }
  return asked.toLowerCase() === "all" ? "" : asked;
}

function dayIn(
  days: readonly Day[],
  { setup, week }: WeekAsked,
  asked: string
): Day {
  const found = days.find(
    ({ date }) =>
      date === asked ||
      fold(weekdayOf(date)) === fold(asked) ||
      fold(sayDay(setup, date)) === fold(asked)
  );
  if (found === undefined) {
    throw new Refused(
      `${week.name} has no day "${asked.slice(0, 40)}" in its schedule.`
    );
  }
  return found;
}

/** The group on the first of these days that has it, by its own name or the one shown. */
function groupIn(
  days: readonly (readonly Shown[])[],
  asked: string,
  { words: { sIn, pIn } }: WeekAsked
): Shown {
  for (const groups of days) {
    const called = groups.flatMap((group) => [
      { group, name: group.shown },
      { group, name: group.name }
    ]);
    const found = [
      ...new Set(
        foundByName(called, asked, ({ name }) => name).map(({ group }) => group)
      )
    ];
    const [one, ...more] = found;
    if (more.length > 0) {
      throw new Refused(
        sameNameSaid(
          found.map(({ shown }) => shown),
          pIn("Group")
        )
      );
    }
    if (one !== undefined) {
      return one;
    }
  }
  throw new Refused(
    `There is no ${sIn("Group")} called "${asked.slice(0, 80)}" in this schedule. ${namesSaid(pIn("Group"), [...new Set(days.flat().map(({ shown }) => shown))])}`
  );
}

/** A time block by its name ("Period 2"), or its start ("09:00"). */
function blockIn(
  { blocks }: Day,
  asked: string,
  { words: { sIn, pIn } }: WeekAsked
): Day["blocks"][number] {
  const things = pIn("TimeBlock");
  const startOf = ({ startTime }: Day["blocks"][number]): string =>
    startTime.slice(0, 5);
  const byName = foundByName(blocks, asked, ({ name }) => name).length > 0;
  return oneNamed(blocks, asked, {
    nameOf: byName ? ({ name }) => name : startOf,
    things,
    none: () =>
      `There is no ${sIn("TimeBlock")} called "${asked.slice(0, 80)}" on that day. ${namesSaid(
        things,
        blocks.map(({ name }) => name)
      )}`
  });
}

/** What the choice reaches, as the Lock menu sends it, and as it is said: "Bunk 1 · Monday · Period 2". */
function scopeOf(
  body: Body,
  asked: WeekAsked,
  opened: Week,
  action: Action
): {
  readonly change: Readonly<Record<string, string>>;
  readonly place: string;
} {
  const { words, setup } = asked;
  const groupAsked = scoped(body, "group", asked, action);
  const dayAsked = scoped(body, "day", asked, action);
  const time = textIn(body, "time");
  if (dayAsked === "" && groupAsked === "") {
    throw new Refused(
      `Nothing was changed: "all" days of "all" ${words.pIn("Group")} is the whole week, which the Lock menu has no shortcut for. Name a day, ${words.aIn("Group")}, or both.`
    );
  }
  if (time !== "" && (dayAsked === "" || groupAsked === "")) {
    throw new Refused(
      `One cell is a day, ${words.aIn("Group")} and ${words.aIn("TimeBlock")}: say all three (day, group, time).`
    );
  }
  const { days } = opened.schedule;
  const shown = new Map(
    namedApart(opened).schedule.days.map(({ date, groups }) => [
      date,
      new Map(groups.map(({ id, name }) => [id, name]))
    ])
  );
  const day = dayAsked === "" ? null : dayIn(days, asked, dayAsked);
  const group =
    groupAsked === ""
      ? null
      : groupIn(
          (day === null ? days : [day]).map(({ date, groups }) =>
            groups.map(({ id, name }) => ({
              id,
              name,
              shown: shown.get(date)?.get(id) ?? name
            }))
          ),
          groupAsked,
          asked
        );
  const block = day === null || time === "" ? null : blockIn(day, time, asked);
  return {
    change: {
      action,
      ...(day !== null && { dateValue: day.date }),
      ...(group !== null && { groupId: group.id }),
      ...(block !== null && { blockId: block.id })
    },
    place: [
      ...(group === null ? [] : [group.shown]),
      ...(day === null ? [] : [sayWeekday(setup, weekdayOf(day.date))]),
      ...(block === null ? [] : [block.name])
    ].join(" · ")
  };
}

/** The menu never offers a change that would do nothing; asked for, it is said. */
const nothingSaid = (action: Action, place: string): string =>
  action === "Lock"
    ? `Nothing in ${place} to lock: it is locked already, or holds only Open cells or fixed or recurring activities (lock an Open cell on its own).`
    : `Nothing in ${place} is locked.`;

async function locked(
  on: Opened,
  body: Body,
  action: Action
): ReturnType<Change["run"]> {
  const asked = await weekAsked(on, body);
  const { draft, isManual } = asked;
  if (isManual) {
    throw new Refused(
      "Manual Build has no locks: only Generated Schedule's cells are locked, to keep them when the week is built again."
    );
  }
  const seen = ticketIn(body, "seen");
  const { change, place } = scopeOf(
    body,
    asked,
    await on.here.ofSchedule(draft),
    action
  );
  const isLock = action === "Lock";
  const saved = await on
    .call("GeneratedScheduleController.setLocks", {
      scheduleId: draft,
      changes: [change],
      revision: seen
    })
    .catch((error: unknown) => {
      const why = refusalIn(error);
      throw why === null
        ? error
        : new Refused(
            `${place} wasn't ${isLock ? "locked" : "unlocked"}. ${why.message}`,
            why.status
          );
    });
  if (saved["conflict"] === true) {
    throw changedSince(String(saved["message"]));
  }
  const now = String(saved["revision"]);
  if (asSeen({ seen: now }, seen)) {
    return { message: nothingSaid(action, place) };
  }
  const label = `${isLock ? "Locked " : "Unlocked "}${place}`;
  return {
    message: `${label}.`,
    undo: leftForUndo("lock", { schedule: draft, label, seen: now }, change)
  };
}

const withLock = (action: Action): Change => ({
  fields: [...WEEK_FIELDS, "day", "group", "time", "seen"],
  run: (on, body) => locked(on, body, action)
});
export const [lockCells, unlockCells] = [withLock("Lock"), withLock("Unlock")];
