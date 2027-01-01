/**
 * One special day's or event's schedule filled from a file the screen has read (Apex
 * SpecialScheduleImport, SpecialImportCheck, SpecialImportShape, SpecialImportFrame). Only a schedule
 * nobody put anything in is filled. The file's time blocks (and an event's stations) replace what is
 * there; where a person had changed those, nothing is saved until they say yes.
 */
import type { Plan } from "../../../../screens/records/plan.ts";
import type { Item } from "../../../../screens/records/records.ts";
import { OPEN } from "../../../../screens/records/slots.ts";
import { rangeLabel } from "../../../../screens/setup/time-blocks.ts";
import {
  activityNamed,
  loose,
  NAME_LIMIT,
  tidy
} from "../week/added-activities.ts";
import type { Sent } from "../shared/calls.ts";
import {
  refusalFromServer,
  refuseTheRest,
  shownAfter
} from "../shared/errors.ts";
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import { rowsSent, type Here, type Row } from "../shared/here.ts";
import { changing, type Now } from "../shared/setup-edit.ts";
import { notThere } from "./special-placing.ts";
import {
  called,
  hasEntries,
  isSetTime,
  planOf,
  startsIn
} from "./special-plan.ts";
import {
  changedByOther,
  clockOf,
  keepPlan,
  ownerIn,
  planOrEmpty,
  reread,
  type Owner
} from "./special-schedule.ts";
import type { FullSetup } from "../shared/setup-rows.ts";
import { specialDayStart } from "./special-start.ts";
import { planNamedNow } from "../shared/week-specials.ts";

type Blocks = Plan["blocks"];
type Groups = Plan["groups"];
/** One column of the file: its heading, and a name, nothing or "^" (goes on) for each time block. */
interface Column {
  readonly name: string;
  readonly cells: readonly string[];
}

const MOST_BLOCKS = 40;
const MOST_COLUMNS = 150;

function fileName(name: string): string {
  if (name.length > NAME_LIMIT) {
    throw refusalFromServer(
      `"${name}" is too long: keep names to ${String(NAME_LIMIT)} characters or fewer.`
    );
  }
  return name;
}

/** The file's time blocks as the plan's own, and its columns; refused when they can't be a schedule. */
function readFile(imported: Row): { blocks: Blocks; columns: Column[] } {
  const [blocks, columns] = [
    rowsSent(imported["blocks"]),
    rowsSent(imported["columns"])
  ];
  if (blocks.length === 0 || columns.length === 0) {
    throw refusalFromServer("No schedule could be read out of that file.");
  }
  if (blocks.length > MOST_BLOCKS || columns.length > MOST_COLUMNS) {
    throw refusalFromServer(
      "That file is too big to be one schedule. Check it is the right file."
    );
  }
  const times = blocks.map((block) => {
    const [startTime, endTime] = [
      clockOf(block["startTime"]),
      clockOf(block["endTime"])
    ];
    if (startTime === null || endTime === null || endTime <= startTime) {
      throw refusalFromServer(
        "A time in that file could not be read. Check its times and try again."
      );
    }
    return { name: tidy(block["name"]), startTime, endTime };
  });
  const read = columns.map(({ name, cells }) => {
    if (!Array.isArray(cells) || cells.length !== blocks.length) {
      throw refusalFromServer("That file could not be read. Try again.");
    }
    return {
      name: tidy(name),
      cells: (cells as unknown[]).map((cell) => tidy(cell))
    };
  });
  return {
    blocks: times.map(({ name, startTime, endTime }, b) => ({
      id: `b${String(b + 1)}`,
      name: name === "" ? rangeLabel(startTime, endTime) : fileName(name),
      startTime,
      endTime
    })),
    columns: read
  };
}

interface Filling {
  readonly groups: Groups;
  /** The column that fills each. */
  readonly columns: readonly Column[];
  /** Columns that name no group of the camp, left out and said. */
  readonly notGroups: readonly string[];
}

const stationsOf = (columns: readonly Column[]): Filling => ({
  groups: columns.map(({ name }, c) => ({
    id: `s${String(c + 1)}`,
    name: name === "" ? `Station ${String(c + 1)}` : fileName(name)
  })),
  columns,
  notGroups: []
});

/** The special day's groups as they are, each filled from the first column that names it. */
function groupsFrom(groups: Groups, columns: readonly Column[]): Filling {
  const byGroup = new Map<string, Column>();
  const notGroups: string[] = [];
  for (const column of columns) {
    const group = groups.find(({ name }) => loose(name) === loose(column.name));
    if (group !== undefined && !byGroup.has(group.id)) {
      byGroup.set(group.id, column);
    } else if (column.name !== "") {
      notGroups.push(column.name);
    }
  }
  return {
    groups,
    columns: groups.map(
      ({ id, name }) => byGroup.get(id) ?? { name, cells: [] }
    ),
    notGroups
  };
}

const timesOf = ({ startTime, endTime }: Blocks[number]): string =>
  `${startTime}|${endTime}`;
const keyOf = (block: Blocks[number]): string =>
  `${block.name}|${timesOf(block)}`;
const notIn = (these: Groups, those: Groups): string[] => [
  ...new Set(
    these
      .map(({ name }) => name)
      .filter((name) => !those.some((one) => one.name === name))
  )
];

/** Every change the file makes to the time blocks, and to an event's stations. */
function frameChanges(
  { term }: Owner,
  before: Omit<Plan, "revision">,
  after: { readonly blocks: Blocks; readonly groups: Groups }
) {
  const free = new Set(after.blocks);
  const paired = new Map<Blocks[number], Blocks[number]>();
  // The same name and times: kept. Then the same times under another name: renamed.
  for (const said of [keyOf, timesOf]) {
    for (const was of before.blocks) {
      const now = [...free].find((one) => said(one) === said(was));
      if (!paired.has(was) && now !== undefined) {
        paired.set(was, now);
        free.delete(now);
      }
    }
  }
  const isEvent = term === "SpecialEvent";
  return {
    renamed: [...before.blocks].flatMap((was) => {
      const now = paired.get(was);
      return now === undefined || now.name === was.name
        ? []
        : [{ was: was.name, now: now.name }];
    }),
    removed: before.blocks
      .filter((was) => !paired.has(was))
      .map(({ name }) => name),
    added: [...free].map(({ name }) => name),
    stationsRemoved: isEvent ? notIn(before.groups, after.groups) : [],
    stationsAdded: isEvent ? notIn(after.groups, before.groups) : []
  };
}

/**
 * Whether it renames or removes part of what a person made: an event's time blocks and stations all are;
 * a special day's time blocks once they aren't the ones it starts with.
 */
async function asksFirst(
  here: Here,
  { now }: Now,
  { term, row }: Owner,
  frame: ReturnType<typeof frameChanges>
): Promise<boolean> {
  if (
    row.plan === null ||
    [frame.renamed, frame.removed, frame.stationsRemoved].every(
      ({ length }) => length === 0
    )
  ) {
    return false;
  }
  if (term === "SpecialEvent") {
    return true;
  }
  const { plan } = await specialDayStart(here.camp, now);
  return (
    row.plan.blocks.map(keyOf).join("\n") !==
    (plan?.blocks ?? []).map(keyOf).join("\n")
  );
}

/** Each name in a file by its loose name: the season's fixed or recurring activity (SPECIAL-2.2), or none. */
function setTimesIn({
  programs,
  fixedActivities,
  recurringActivities
}: FullSetup): Map<string, Item> {
  const nameOf = new Map(
    programs.map(({ id, name }) => [id, name.toLowerCase()])
  );
  const items = new Map<string, Item>();
  for (const [kind, rows] of [
    ["F", fixedActivities],
    ["R", recurringActivities]
  ] as const) {
    const inOrder = [...rows].sort((a, b) =>
      (nameOf.get(a.program) ?? "").localeCompare(nameOf.get(b.program) ?? "")
    );
    for (const { id, name } of inOrder) {
      if (!items.has(loose(name))) {
        items.set(loose(name), { kind, id, name });
      }
    }
  }
  return items;
}

/** Each name in the columns as an item, its activity made when the season has none of that name. */
function itemsFor(
  at: Now,
  setup: FullSetup,
  columns: readonly Column[]
): { readonly items: Map<string, Item>; readonly added: string[] } {
  const setTimes = setTimesIn(setup);
  const items = new Map<string, Item>();
  const added: string[] = [];
  for (const name of columns.flatMap(({ cells }) => cells)) {
    if (name === "" || name === "^" || items.has(loose(name))) {
      continue;
    }
    const setTime = setTimes.get(loose(name));
    if (setTime !== undefined) {
      items.set(loose(name), setTime);
      continue;
    }
    const { row, created } = activityNamed(at, fileName(name));
    items.set(loose(name), { kind: "A", id: row.id, name: row.name });
    if (created) {
      added.push(name);
    }
  }
  return { items, added };
}

/** What each cell of a column holds. "^" goes on from what is above it; from nothing, `planOf` leaves it Open. */
function slotsFrom(
  { cells }: Column,
  blocks: number,
  items: ReadonlyMap<string, Item>
): string[] {
  let above = OPEN;
  return Array.from({ length: blocks }, (_, b) => {
    const cell = cells[b] ?? "";
    if (cell === "^") {
      return `^${above}`;
    }
    const item = items.get(loose(cell));
    above = item === undefined ? OPEN : called(item);
    return above;
  });
}

const NOTHING = {
  plan: null,
  added: [],
  notGroups: [],
  replaced: [],
  placed: 0,
  asks: false,
  unreadable: null
};

export async function importPlan(
  here: Here,
  sent: Sent
): Promise<Row | DoneUnshown> {
  const { itemId, revision } = sent;
  const imported = (sent["imported"] ?? {}) as Row;
  refuseTheRest(imported, [
    "blocks",
    "columns",
    "replaceEdited",
    "unreadableSeen"
  ]);
  const file = readFile(imported);
  const about = { of: itemId, gone: notThere() };
  const { answer: outcome } = await changing(here.camp, about, async (at) => {
    const owner = ownerIn(at.now, itemId);
    const { plan, name } = owner.row;
    if ((plan?.revision ?? null) !== (revision ?? null)) {
      throw changedByOther(at, owner);
    }
    if (hasEntries(plan)) {
      throw refusalFromServer(
        `${name} already has entries. Clear it first if you want to replace it with an import, or add to it by hand.`
      );
    }
    const before = planOrEmpty(owner, at.now);
    // A file names the groups as setup has them now, and as the screen shows them (SPECIAL-1.8).
    const { groups, columns, notGroups } =
      owner.term === "SpecialEvent"
        ? stationsOf(file.columns)
        : groupsFrom(
            planNamedNow({ revision: 1, ...before }, at.now).groups,
            file.columns
          );
    const { blocks } = file;
    const frame = frameChanges(owner, before, { blocks, groups });
    if (
      imported["replaceEdited"] !== true &&
      (await asksFirst(here, at, owner, frame))
    ) {
      return { ...NOTHING, frame, asks: true };
    }
    const { items, added } = itemsFor(at, at.now, columns);
    const next = planOf({
      blocks: [...blocks],
      groups: [...groups],
      items: [...items.values()],
      slots: columns.map((column) => slotsFrom(column, blocks.length, items))
    });
    keepPlan(at, owner, next);
    return {
      ...NOTHING,
      frame,
      added,
      notGroups,
      replaced: [
        ...new Set(
          startsIn(before)
            .filter(isSetTime)
            .map((item) => item.name)
        )
      ],
      placed: startsIn(next).length
    };
  });
  if (outcome.asks) {
    return outcome;
  }
  const { placed, added, notGroups, replaced, frame } = outcome;
  return shownAfter(
    { placed, added, notGroups, replaced, frame },
    async () => ({ ...outcome, plan: await reread(here, itemId) })
  );
}
