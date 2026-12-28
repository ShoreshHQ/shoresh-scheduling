/** An open week changed by hand, on the made-up camp and stand-in records of by-hand.ts. */
import assert from "node:assert/strict";
import type { CellAt } from "../../screens/records/edited.ts";
import type { CampWeek } from "../../screens/records/records.ts";
import {
  openWeek,
  type HandAction,
  type OpenedState,
  type OpenWeek
} from "../../screens/week/open-week.ts";
import { HandRecords, handCamp, rowsOf } from "./by-hand.ts";
import { replyTo } from "./engine.ts";
import { weekOf } from "./place.ts";

/** An open week, as someone at its screen has it. */
export class Screen {
  readonly records: HandRecords;
  readonly #week: OpenWeek;

  constructor(records: HandRecords) {
    this.records = records;
    this.#week = openWeek(
      records,
      {
        ask: (request) => Promise.resolve(replyTo(request)),
        stop: () => undefined
      },
      weekOf(records.week)
    );
  }

  get isOpen(): boolean {
    return this.#week.state.is !== "opening";
  }

  get now(): OpenedState {
    const { state } = this.#week;
    assert.ok(state.is === "open", JSON.stringify(state).slice(0, 300));
    return state;
  }

  get said(): string | null {
    return this.now.said?.words ?? null;
  }

  /** How many cells the checks count as placed. */
  get placed(): number {
    return this.now.checks?.filled?.placed ?? Number.NaN;
  }

  do(action: HandAction): Promise<void> {
    return this.#week.changeByHand(action);
  }

  get can(): OpenedState["can"] {
    return this.#week.state.can;
  }

  reload(): Promise<void> {
    return this.#week.do("reload");
  }

  generate(): Promise<void> {
    return this.#week.do("generate");
  }

  saveAgain(): Promise<void> {
    return this.#week.do("saveAgain");
  }

  offers(at: CellAt, typed?: string): ReturnType<OpenWeek["offers"]> {
    return this.#week.offers(at, typed);
  }

  lock(at: CellAt, label: string): Promise<void> {
    const locks = this.offers(at)?.locks ?? [];
    const choice = locks.find((one) => one.label === label);
    assert.ok(
      choice,
      `${label} is offered: ${locks.map((one) => one.label).join("; ")}`
    );
    return this.do({ do: "lock", choice });
  }

  /** A bunk's day as the screen draws it: "Swim*, , Lunch, Hike, ^", a `*` where it is locked. */
  shows(g: number, d = 0): string {
    const day = this.now.days[d];
    assert.ok(day);
    const cells = day.rows.map(() => "?");
    for (const one of day.cells) {
      if (one.column <= g && g < one.column + one.columns) {
        const text = ["open", "lockedEmpty"].includes(one.kind) ? "" : one.text;
        for (let i = 0; i < one.rows; i += 1) {
          cells[one.row + i] =
            `${i === 0 ? text : "^"}${one.locked ? "*" : ""}`;
        }
      }
    }
    return cells.join(", ");
  }

  /**
   * Once all is saved: the bunk's day is this, on the screen and in the records alike, but that a cell
   * changed by hand (`+`) shows nothing of it (LOCK-1.1).
   */
  is(g: number, expected: string, d = 0): void {
    assert.equal(
      this.shows(g, d),
      expected.replaceAll("+", ""),
      "on the screen"
    );
    const kept = rowsOf(this.records.week.schedule.days[d])[g];
    assert.equal(kept?.replaceAll("Chugim", "Chugim (2)"), expected, "saved");
    assert.equal(this.now.byHand?.unsaved, 0);
  }
}

export async function until(isSo: () => boolean): Promise<void> {
  for (let i = 0; i < 2000 && !isSo(); i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(isSo(), "it never came");
}

/** These records' week, opened by one more person. */
export async function openedOn(records: HandRecords): Promise<Screen> {
  const screen = new Screen(records);
  await until(() => screen.isOpen);
  return screen;
}

/** The made-up camp's week as nobody has built it yet. */
export function unbuilt(): Promise<Screen> {
  const camp = handCamp(Array<string>(4).fill(", , , , "));
  const { schedule } = camp;
  return openedOn(
    new HandRecords({
      ...camp,
      schedule: { ...schedule, option: null, notes: null }
    })
  );
}

/** The made-up camp's week, its Monday and its setup changed as given. */
export function opened(
  monday?: readonly string[],
  setup: Partial<CampWeek> = {}
): Promise<Screen> {
  return openedOn(new HandRecords({ ...handCamp(monday), ...setup }));
}
