/** Special Days, Special events and Trips. */
import type { Plan } from "../../../screens/records/plan.ts";
import type { Item } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { cellsOf } from "../../../screens/records/slots.ts";
import type { Family } from "./door.ts";
import { asRecord, type Row } from "./shared/fields.ts";
import type { Here } from "./shared/here.ts";
import { importPlan } from "./special/special-import.ts";
import { hasEntries } from "./special/special-plan.ts";
import {
  addToPlan,
  changeFrame,
  openPlan,
  saveCells
} from "./special/special-schedule.ts";
import {
  putOnDay,
  setUpItem,
  setUpNamed,
  takeOffDay
} from "./special/special-placing.ts";
import { replacedDays } from "./shared/special-views.ts";

/** What each time block of a row holds, starting there or carried on. */
function itemsIn(row: string, { blocks, items }: Plan): (Item | undefined)[] {
  let held: Item | undefined;
  return cellsOf(row, blocks.length).map((cell) => {
    held = cell === "^" ? held : items[Number(cell) - 1];
    return held;
  });
}

/** Its time blocks, and the names of what is in each, once (SpecialItems.fill). */
function periodsOf(plan: Plan): Row[] {
  const rows = plan.rows.map((row) => itemsIn(row, plan));
  return plan.blocks.map(({ name, startTime, endTime }, b) => ({
    name,
    startTime,
    endTime,
    items: [...new Set(rows.flatMap((row) => row[b]?.name ?? []))]
  }));
}

/** SpecialItems.forSeason: each with its schedule in brief and the days it is on. */
function specialRows(now: SeasonSetup): Row {
  return {
    specialDays: now.specialDays.map((one) => asRecord("SpecialDay", one)),
    specialEvents: now.specialEvents.map((one) =>
      asRecord("SpecialEvent", one)
    ),
    briefs: [...now.specialDays, ...now.specialEvents].map(({ id, plan }) => ({
      itemId: id,
      planned: plan !== null,
      planState:
        plan === null ? "none" : hasEntries(plan) ? "planned" : "empty",
      rows: plan?.groups.length ?? 0,
      periods: plan === null ? [] : periodsOf(plan),
      problem: null,
      days: now.specialDates
        .filter(
          ({ specialDay, specialEvent }) =>
            specialDay === id || specialEvent === id
        )
        .map(({ week, day }) => ({ weekId: week, day }))
    }))
  };
}

export const specialDays = (here: Here): Family => ({
  answers: {
    "SpecialPlacingController.putOnDay": (sent) => putOnDay(here, sent),
    "SpecialPlacingController.takeOffDay": (sent) => takeOffDay(here, sent),
    "SpecialPlacingController.setUpItem": (sent) => setUpItem(here, sent),
    "SpecialPlacingController.setUpNamed": (sent) => setUpNamed(here, sent),
    "SpecialScheduleController.openPlan": (sent) => openPlan(here, sent),
    "SpecialScheduleController.saveCells": (sent) => saveCells(here, sent),
    "SpecialScheduleController.changeFrame": (sent) => changeFrame(here, sent),
    "SpecialScheduleController.addActivity": (sent) => addToPlan(here, sent),
    "SpecialScheduleController.importPlan": (sent) => importPlan(here, sent)
  },
  parts: {
    seasonSetup: (now) => ({ special: specialRows(now) }),
    weekInputs: (week) => ({ specials: { days: replacedDays(week) } })
  }
});
