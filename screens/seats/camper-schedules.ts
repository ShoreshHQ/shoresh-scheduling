/**
 * Camper Schedules: each camper's week (desktop exportChildSchedule.js). Their bunk's schedule from the
 * version kept at Finalize, with their seat where the set sits; something that takes several time blocks
 * once; in bunk order, then by name. A camper with no bunk has only their electives. Columns: Camper, Bunk,
 * Day, Time block, Starts, Activity, the set (on elective rows), Blocks.
 */
import type { Cell, FilesRead, Sheet } from "./files.ts";
import { guarded } from "./files.ts";

const NO_SEAT = "Couldn't be placed";

export function camperScheduleRows(
  read: FilesRead
): readonly (readonly Cell[])[] {
  const { words, run, view, says, setName } = read;
  const seatAt = new Map(
    view.seats.map((seat) => [
      `${seat.camperId}|${seat.day}|${seat.blockId}`,
      seat
    ])
  );
  const weeks = (read.download.days ?? []).map((day) => ({
    day: day.day,
    blocks: new Map((day.blocks ?? []).map((block) => [block.id, block])),
    bunks: new Map(
      (day.bunks ?? []).map((bunk) => [bunk.groupId, bunk.cells ?? []])
    )
  }));
  const body = run.campers.toSorted(read.byBunkThenName).flatMap((camper) => {
    const bunk = read.bunkOf(
      camper,
      view.seats.find(({ camperId }) => camperId === camper.id)
    );
    const line = (
      day: string,
      block: string,
      startTime: string | null | undefined,
      activity: string,
      set: string,
      blocks: number
    ): Cell[] => [
      camper.name,
      bunk,
      says.day(day),
      block,
      startTime ? says.clock(startTime) : "",
      activity,
      set,
      blocks
    ];
    const placed = (day: string, blockId: string): string => {
      const seat = seatAt.get(`${camper.id}|${day}|${blockId}`);
      return seat ? read.offeringName(seat) : NO_SEAT;
    };
    const { groupId } = camper;
    if (!groupId) {
      return run.times
        .filter((time) => time === run.timeOf(camper, time.day, time.blockId))
        .map((time) =>
          line(
            time.day,
            time.blockName,
            time.startTime,
            placed(time.day, time.blockId),
            setName,
            1
          )
        );
    }
    return weeks.flatMap(({ day, blocks, bunks }) =>
      (bunks.get(groupId) ?? []).map((cell) => {
        const block = blocks.get(cell.blockId);
        return line(
          day,
          block?.name ?? "",
          block?.startTime,
          cell.thisSet ? placed(day, cell.blockId) : cell.name,
          cell.thisSet ? setName : "",
          cell.blocks
        );
      })
    );
  });
  return [
    [
      words.sFirst("Camper"),
      words.sFirst("Group"),
      "Day",
      words.sFirst("TimeBlock"),
      "Starts",
      words.sFirst("Activity"),
      words.sFirst("ElectiveSet"),
      words.sFirst("Length")
    ],
    ...body
  ];
}

export const camperScheduleSheets = (read: FilesRead): readonly Sheet[] => [
  {
    name: `${read.words.sFirst("Camper")} schedules`,
    rows: guarded(camperScheduleRows(read), read.says),
    widths: [24, 12, 12, 14, 8, 22, 14, 8]
  }
];
