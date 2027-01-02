/**
 * Elective Seats as today's own files open its runs and draw it, and as the online page does: the same steps on the whole screen, and
 * after each, at once and when its answers are heard, the same requests in the same order, everything
 * drawn, every sentence and everything told to the page. Chosen steps first, then made-up ones: `SEAT_OPENS`
 * visits of 40 steps (default 300; more on GitHub, skills/engine-proof), from `SEAT_OPENS_FROM`.
 */
import assert from "node:assert/strict";
import { before, it } from "node:test";
import {
  firstDifference,
  heard,
  IN_HEADING,
  MAY_FAIL,
  opensAsItDid,
  opensNow,
  pageOf,
  type HeadingDrawn,
  type Opener,
  type Press,
  type PickerId,
  type Screen,
  type Visit
} from "./seats-open-run.ts";
import type { Drawn } from "./todays-html.ts";
import type { SeatsState } from "../../screens/seats/open-run.ts";
import { screenWithoutComing, type Coming } from "./seats-coming-drawn.ts";

const VISITS = Number(process.env["SEAT_OPENS"] ?? 300);
const FROM = Number(process.env["SEAT_OPENS_FROM"] ?? 1);

let openers: readonly [Opener, Opener];
before(async () => {
  // Where the cursor is, which the floating refusal asks.
  Object.assign(globalThis, { document: pageOf() });
  openers = await Promise.all([opensAsItDid(), opensNow()]);
});

interface Run {
  readonly id: string;
  readonly setId: string;
  readonly weekId: string;
  readonly scheduleId: string;
  readonly status: string;
  readonly createdAt: string;
  readonly finalizedAt: string | null;
  readonly finalizedBy: null;
  readonly name: string;
  readonly revision: number;
}
/** What the camp has saved, which another tab may change. */
interface Camp {
  readonly sets: readonly string[];
  readonly weeks: readonly string[];
  readonly schedules: readonly (readonly [id: string, week: string])[];
  readonly runs: readonly Run[];
  /** Campers no longer in any run (API-4.3). */
  readonly withdrawn?: readonly string[];
  /** Whether the season has campers: by default it has them when it has runs, but campers may have none (ELECT-5.17). */
  readonly campers?: boolean;
  /** The electives closed since, and those setup no longer offers. */
  readonly closed?: readonly string[];
  readonly gone?: readonly string[];
  /** Those setup has only one seat in since. */
  readonly full?: readonly string[];
  /** The runs whose seats were never assigned, those whose schedule changed since, and with no time to seat at. */
  readonly unassigned?: readonly string[];
  readonly changed?: readonly string[];
  readonly timeless?: readonly string[];
}
interface Seat {
  readonly id: string;
  readonly camperId: string;
  readonly day: string;
  readonly blockId: string;
  readonly offeringId: string | null;
  readonly locked: boolean;
  readonly byHand: boolean;
  readonly linkedChoiceId: string | null;
}
/** A seat changed by hand, as it is sent. */
interface Change extends Partial<Omit<Seat, "id">> {
  readonly putBack?: Omit<Seat, "id" | "camperId" | "day" | "blockId">;
}
/** As the door makes it (app/door/seat-change.ts); null: it is refused. */
function changed(
  seats: readonly Seat[],
  {
    camperId = "",
    day = "",
    blockId = "",
    offeringId,
    locked,
    putBack
  }: Change,
  camp: Camp
): readonly Seat[] | null {
  const isIt = (seat: Seat): boolean =>
    seat.camperId === camperId && seat.day === day && seat.blockId === blockId;
  const now = seats.find(isIt);
  const others = seats.filter((seat) => !isIt(seat));
  const seat = now ?? {
    id: `n${camperId}${day}${blockId}`,
    camperId,
    day,
    blockId
  };
  const to = putBack ? putBack.offeringId : offeringId;
  if (
    camp.withdrawn?.includes(camperId) === true ||
    (typeof to === "string" &&
      to !== now?.offeringId &&
      [...(camp.closed ?? []), ...(camp.gone ?? [])].includes(to))
  ) {
    return null;
  }
  if (putBack) {
    return to === null ? others : [...others, { ...seat, ...putBack }];
  }
  if (typeof to === "string") {
    const moved = { offeringId: to, locked: true, byHand: true };
    return now?.locked === true
      ? null
      : [...others, { ...seat, ...moved, linkedChoiceId: null }];
  }
  return now && locked !== undefined
    ? [...others, { ...now, locked, byHand: now.byHand && locked }]
    : null;
}
const run = (
  id: string,
  setId: string,
  scheduleId: string,
  status = "Committed"
): Run => ({
  id,
  setId,
  scheduleId,
  weekId: `w${scheduleId.slice(1, 2)}`,
  status,
  createdAt: "2027-07-01T12:00:00.000Z",
  finalizedAt: status === "Final" ? "2027-07-02T12:00:00.000Z" : null,
  finalizedBy: null,
  name: `${setId} ${id}`,
  revision: 1
});
const CAMP: Camp = {
  sets: ["e1", "e2"],
  weeks: ["w1", "w2", "w3"],
  schedules: [
    ["s1a", "w1"],
    ["s1b", "w1"],
    ["s2a", "w2"]
  ],
  runs: [
    run("r1", "e1", "s1a", "Final"),
    run("r2", "e1", "s1a"),
    run("r3", "e1", "s2a"),
    run("r4", "e2", "s1b", "Final")
  ]
};
const setupOf = ({ sets, weeks, schedules }: Camp): object => ({
  season: { Id: "se1", Name: "Summer 2027" },
  weeks: weeks.map((id) => ({ Id: id, Name: `Week ${id.slice(1)}` })),
  programs: [{ program: { Id: "p1", Name: "Main" }, divisions: [] }],
  schedules: schedules.map(([id, week]) => ({
    Id: id,
    Week__c: week,
    Program__c: "p1",
    Status__c: id.endsWith("a") ? "Published" : "Draft",
    Origin__c: id.endsWith("a") ? "Generated" : "Manual"
  })),
  electives: {
    sets: sets.map((id) => ({ Id: id, Name: `Set ${id.slice(1)}` }))
  }
});
/** The camp says no. */
class Refused {
  readonly why: string;
  constructor(why: string) {
    this.why = why;
  }
}
const hasCampers = ({ campers, runs }: Camp): boolean =>
  campers ?? runs.length > 0;
/** The season as Clear draws it (app/door/elective-clear.ts); Week 3 has campers and no seats, unless it has nothing. */
const pictureOf = (camp: Camp) => {
  const { weeks, runs, sets } = camp;
  return {
    stamp: runs
      .map(({ id, revision, status }) => [id, revision, status].join(":"))
      .join(),
    campers: hasCampers(camp) ? 1200 * Math.max(1, runs.length) : 0,
    weeks: weeks.map((weekId, i) => {
      const its = runs.filter((one) => one.weekId === weekId);
      const working = its.filter(({ status }) => status !== "Final");
      return {
        ...{ weekId, name: `Week ${weekId.slice(1)}`, runs: its.length },
        ...{ campers: 1100 * its.length, campersOnlyHere: 7 * its.length * i },
        ...{ choices: its.length * 3, seats: its.length * 2 },
        finals: its.length - working.length,
        lastFinalized:
          its.find(({ finalizedAt }) => finalizedAt)?.finalizedAt ?? null,
        working: working
          .filter(({ setId }) => setId === "e1")
          .map(({ name }) => name),
        workingEarlier: working
          .filter(({ setId }) => setId !== "e1")
          .map(({ name }) => name),
        workingEarlierWhy: working
          .filter(({ setId }) => setId !== "e1")
          .map(({ name }) => `"${name}" is on an earlier schedule.`)
      };
    }),
    sets,
    offerings: sets.length === 2 ? ["Archery", "Drama"] : [],
    linked: sets.length === 1 ? ["Pottery double"] : [],
    save: null
  };
};
const TOO_MANY =
  '"Archery" has more campers than seats on Tuesday, Period 1. Assign Again.';
const OVER =
  "Archery is over its seats on Tue Period 1: 2 of 1. Move a camper, then finalize.";
/** Whether an elective has more in it, at one time, than it has seats since (ELECT-4.1). */
const isOver = (
  seats: readonly Pick<Seat, "day" | "blockId" | "offeringId">[],
  { full = [] }: Camp
): boolean => {
  const taken = seats
    .filter(({ offeringId }) => full.includes(offeringId ?? ""))
    .map(({ day, blockId, offeringId }) =>
      [day, blockId, offeringId].join(" ")
    );
  return new Set(taken).size < taken.length;
};
const NO = { body: { message: "That isn't there any more." } };
const LOST = { message: "the network went" };
const AGAIN = { body: { message: "Schedule changed. Assign Again first." } };

/** One screen before, one now, and the camp they both read. */
class Both {
  camp: Camp;
  readonly #openers = openers;
  readonly #words: readonly object[];
  visits: readonly [Visit, Visit];
  /** What is in the camp when each request is sent: what its answer says. */
  #asked: Camp[] = [];
  /** The requests not answered yet, by number. */
  readonly waiting = new Set<number>();
  readonly met = new Set<string>();
  readonly #did: string[] = [];
  /** What was drawn when the two were last compared. */
  #last: Readonly<Record<string, unknown>> = {};
  /** The season, for Clear, is answered and the answer not yet heard. */
  #isHearing = false;
  /** The last answer about the season, for Clear, was a failure. */
  #clearFailed = false;
  /** By run, its seats as its last save left them. */
  readonly #seated = new Map<string, readonly Seat[]>();

  constructor(camp = CAMP, words: readonly object[] = []) {
    this.camp = camp;
    this.#words = words;
    this.visits = this.#fresh();
  }
  #fresh(): readonly [Visit, Visit] {
    return [
      this.#openers[0].visit(this.#words),
      this.#openers[1].visit(this.#words)
    ];
  }
  /** Both do this, and are the same at once and once it is heard. */
  async does(what: string, act: (screen: Screen) => unknown): Promise<this> {
    this.#did.push(what);
    for (const { screen } of this.visits) {
      void Promise.resolve(act(screen)).catch((error: unknown) => {
        throw error;
      });
    }
    this.#same();
    await heard();
    this.#isHearing = false;
    this.#same();
    return this;
  }
  #same(): void {
    const [was, is] = this.visits;
    const steps = this.#did.join(", ");
    const sent = ({ requests }: Visit): unknown =>
      requests.map((one) => [one.name, one.sent]);
    assert.deepEqual(sent(is), sent(was), `asked: ${steps}`);
    for (let n = this.#asked.length; n < was.requests.length; n += 1) {
      this.#asked.push(this.camp);
      this.waiting.add(n);
    }
    assert.deepEqual(is.events, was.events, `told: ${steps}`);
    const [before, now] = [was.drawn(), is.drawn()];
    assert.equal(
      firstDifference(
        seen(before),
        screenWithoutComing(seen(now), {
          board: this.#boardComing(),
          clear: this.#clearComing()
        }),
        "drawn"
      ),
      null,
      steps
    );
    // CORE-6.14: no dot but the main button's, on either screen, whatever is the matter.
    for (const drawn of [before, now]) {
      const text = JSON.stringify({ ...drawn, main: null });
      assert.equal(/look-mark|"mark":true/.test(text), false, steps);
    }
    this.#note(before);
    this.#last = now;
  }
  #boardComing(): Coming {
    const { state } = this.visits[1].screen["open"] as {
      readonly state: SeatsState<unknown, unknown>;
    };
    const is = state.is === "open" ? state.run.is : state.is;
    return { isReading: is === "reading", isLost: is === "notRead" };
  }
  /** By what Clear asked the camp, and what came of it. */
  #clearComing(): Coming {
    const { requests } = this.visits[1];
    return {
      isReading:
        this.#isHearing ||
        [...this.waiting].some((n) => requests[n]?.name === "clearPicture"),
      isLost: this.#clearFailed
    };
  }
  #note(drawn: Readonly<Record<string, unknown>>): void {
    const { error, status } = drawn;
    const pickers = pickersOf(drawn);
    const lists = (drawn["placedLists"] ?? []) as readonly { key: string }[];
    [
      typeof status === "string" &&
        /^(Assigning|Finalized|A new draft)|placed\.$/.exec(status)?.[0],
      typeof status === "string" &&
        /^(Moved|Locked|Unlocked|Undone|Redone)/.exec(status)?.[0],
      typeof error === "string" &&
        /isn't offered then any more|can't be (undone|made again)/.exec(
          error
        )?.[0],
      drawn["errorAction"] === "assign" && "Assign Again offered",
      typeof error === "string" &&
        /^e\d \w+: /.test(error) &&
        "said by its seats' name",
      lists.some(({ key }) => key === "moved") && "campers moved",
      lists.some(({ key }) => key === "not-placed") && "campers not placed",
      drawn["hasProblems"] === true && "why rows",
      drawn["showsAssign"] === true && "Assign on the bar",
      drawn["showsMenu"] === true &&
        drawn["showsAssign"] !== true &&
        "the state menu on the bar",
      typeof drawn["stateNote"] === "string" && "a state note",
      drawn["hasNoTimes"] === true && "no time to seat at",
      drawn["changeable"] === true && "Edit on the bar",
      drawn["readOnly"] === true && "read only",
      drawn["offersNewVersion"] === true && "Change seats offered",
      drawn["showsAssignAgain"] === true && "Assign Again on the bar",
      String(drawn["buildName"]).endsWith(", needs a look") &&
        "Build needs a look",
      insteadOfBoard(drawn)?.why.replaceAll("-", " "),
      pickers.length > 0 && !pickers.includes("set") && "one set",
      drawn["showsPickers"] === true && drawn["weekId"] === null && "no week",
      pickers.includes("schedule") && "two schedules",
      drawn["runId"] !== null && drawn["view"] === null && "a run not shown",
      drawn["isFinal"] === true && "final seats",
      drawn["clearing"] === true && "Clear open",
      drawn["openCell"] !== null && "a time open",
      typeof drawn["status"] === "string" &&
        drawn["status"].startsWith("Cleared") &&
        "cleared",
      typeof error === "string" && error.replace(/ (That|Try).*/, ""),
      ...(drawn["clearing"] === true
        ? [
            "Nothing was cleared.",
            "Couldn't draw the season.",
            "Something changed since",
            "still being worked on",
            "can't tell"
          ].filter((said) =>
            JSON.stringify(drawn["clear"] ?? "").includes(said)
          )
        : [])
    ].forEach((found) => {
      if (typeof found === "string") {
        this.met.add(found);
      }
    });
  }
  /** What the camp answers to a request, as it was when asked. */
  #answer(n: number): unknown {
    const request = this.visits[0].requests[n];
    const camp = this.#asked[n] ?? this.camp;
    const sent = request?.sent ?? {};
    const change = JSON.parse(
      typeof sent["request"] === "string" ? sent["request"] : "{}"
    ) as Change & {
      readonly runId?: string;
      readonly revision?: number;
      readonly seats?: readonly Seat[];
    };
    const id = change.runId ?? sent["runId"];
    const its = camp.runs.find((one) => one.id === id);
    switch (request?.name ?? "") {
      case "seatsSetup":
        return {
          runs: camp.runs,
          hasCampers: camp.runs.length > 0 || hasCampers(camp)
        };
      case "clearPicture":
        return pictureOf(camp);
      case "clearElectives": {
        const { weekId, stamp } = change as {
          readonly weekId?: string | null;
          readonly stamp?: string;
        };
        const now = pictureOf(this.camp);
        const isGoing = (one: { readonly weekId: string }): boolean =>
          weekId === null || one.weekId === weekId;
        const going = now.weeks.filter(isGoing);
        if (stamp !== now.stamp) {
          return new Refused(
            "Something changed since this was drawn. Look again, then clear."
          );
        }
        if (going.some(({ working }) => working.length > 0)) {
          return new Refused("Still being worked on.");
        }
        this.camp = {
          ...this.camp,
          runs: this.camp.runs.filter((one) => !isGoing(one))
        };
        return {
          campers:
            weekId === null
              ? now.campers
              : going.reduce((sum, one) => sum + one.campersOnlyHere, 0),
          picture: pictureOf(this.camp)
        };
      }
      case "openRun":
        return its && this.#view(its);
      case "placeSeats":
        return this.#openers[0].placed(sent["input"] as object);
      case "startNewVersion": {
        const draft = {
          ...run(`d${String(n)}`, "e1", "s1a"),
          ...(its && {
            setId: its.setId,
            weekId: its.weekId,
            scheduleId: its.scheduleId
          })
        };
        this.camp = { ...this.camp, runs: [...this.camp.runs, draft] };
        return this.#view(draft);
      }
      default: {
        if (its === undefined) {
          return undefined;
        }
        if (request?.name === "assignSeats") {
          const { seats, closedOfferingIds } = this.#view(its);
          this.camp = {
            ...this.camp,
            unassigned: (this.camp.unassigned ?? []).filter(
              (id) => id !== its.id
            )
          };
          if (isOver(change.seats ?? [], camp)) {
            return new Refused(TOO_MANY);
          }
          this.#seated.set(its.id, [
            ...seats.filter(
              ({ locked, offeringId }) =>
                locked && !closedOfferingIds.includes(offeringId ?? "")
            ),
            ...(change.seats ?? []).map((seat, i) => ({
              ...seat,
              id: `a${String(i)}`,
              locked: false,
              byHand: false
            }))
          ]);
        }
        if (request?.name === "changeSeat") {
          const seats =
            change.revision === its.revision
              ? changed(this.#view(its).seats, change, camp)
              : null;
          if (seats === null) {
            return undefined;
          }
          this.#seated.set(its.id, seats);
        }
        if (
          request?.name === "finalizeRun" &&
          isOver(this.#view(its).seats, camp)
        ) {
          return new Refused(OVER);
        }
        const saved: Run = {
          ...its,
          revision: its.revision + 1,
          ...(request?.name === "finalizeRun" && {
            status: "Final",
            finalizedAt: "2027-07-03T12:00:00.000Z"
          })
        };
        this.camp = {
          ...this.camp,
          runs: this.camp.runs.map((one) => (one.id === id ? saved : one))
        };
        return this.#view(saved);
      }
    }
  }
  #view(its: Run) {
    const seed = Array.from(its.id).reduce(
      (sum, c) => sum + c.charCodeAt(0),
      0
    );
    const { view } = this.#openers[0].runViewOfSeed(seed);
    const { closed = [], gone = [], full = [], withdrawn = [] } = this.camp;
    const { unassigned = [], changed = [], timeless = [] } = this.camp;
    const isTimeless = timeless.includes(its.id);
    const isFresh = isTimeless || unassigned.includes(its.id);
    return {
      ...view,
      campers: view.campers.filter(({ id }) => !withdrawn.includes(id)),
      seats: isFresh
        ? []
        : (this.#seated.get(its.id) ?? (view.seats as readonly Seat[])),
      closedOfferingIds: [...view.closedOfferingIds, ...closed],
      times: isTimeless
        ? []
        : view.times.map((time) => ({
            ...time,
            offeringIds: time.offeringIds.filter((id) => !gone.includes(id))
          })),
      offerings: view.offerings.map((one) =>
        full.includes(one.id)
          ? { ...one, noLimit: false, seats: 1, limit: 1 }
          : { ...one, limit: one.noLimit || one.seats === 0 ? null : one.seats }
      ),
      run: its,
      revision: its.revision,
      assigned: !isFresh,
      scheduleChanged: changed.includes(its.id),
      linkedGiven: null,
      save: null
    };
  }
  /** `isDone`: the camp did it all the same, and only its answer is lost. */
  answers(n: number, error?: object, isDone = false): Promise<this> {
    this.waiting.delete(n);
    const answer = error && !isDone ? undefined : this.#answer(n);
    const name = this.visits[0].requests[n]?.name ?? "";
    this.#did.push(`${name} ${String(n)} ${error ? "fails" : "answers"}`);
    if (name === "clearPicture") {
      this.#isHearing = true;
      this.#clearFailed = error !== undefined || answer === undefined;
    }
    for (const { requests } of this.visits) {
      if (error !== undefined || answer === undefined) {
        requests[n]?.reject(error ?? NO);
      } else if (answer instanceof Refused) {
        requests[n]?.reject({ body: { message: answer.why } });
      } else {
        requests[n]?.resolve(answer);
      }
    }
    return this.does("", () => undefined);
  }
  /** Every request answered, the oldest first, those the answers bring too. */
  async settles(): Promise<this> {
    for (const n of this.waiting) {
      await this.answers(n);
    }
    return this;
  }
  /** The screen drawn anew, as each time it is opened; what the old one asked is no longer compared. */
  async opens(opening: object | null = null): Promise<this> {
    this.waiting.clear();
    this.#asked = [];
    this.#clearFailed = false;
    this.visits = this.#fresh();
    return this.does("opens", (screen) => {
      // The page gives the setup first (campSetup.html).
      screen.setup = setupOf(this.camp);
      screen.opening = opening;
    });
  }
  setupChanges(): Promise<this> {
    const setup = setupOf(this.camp);
    return this.does("setup", (screen) => {
      screen.setup = setup;
    });
  }
  picks(kind: PickerId, value: string): Promise<this> {
    return this.does(`picks ${value}`, (screen) => {
      this.visits.find((one) => one.screen === screen)?.picks(kind, value);
    });
  }
  /** The pickers there are to choose in. */
  pickers(): readonly PickerId[] {
    return pickersOf(this.visits[1].drawn());
  }
  chooses(value: string): Promise<this> {
    return this.does(`version ${value}`, (screen) =>
      screen.handleRunMenu({ detail: { value } })
    );
  }
  /** What there is to press on the board, of each kind. */
  pressable(
    of: "cell" | "camper" | "seat" | "scope" | "id"
  ): readonly string[] {
    const ids = (held: Drawn): readonly string[] => {
      if (typeof held === "string") {
        return [];
      }
      const { [`data-${of}`]: id, disabled } = held.attributes;
      const isIt =
        held.tag === "button" && id !== undefined && disabled === undefined;
      return [...(isIt ? [id] : []), ...held.holds.flatMap(ids)];
    };
    return ["board", "clear-rail"].flatMap((panel) =>
      ((this.#last[panel] ?? []) as readonly Drawn[]).flatMap(ids)
    );
  }
  /** What is drawn on the bar, as one tree. */
  #bar(): readonly Drawn[] {
    return ["bar", "main"].flatMap(
      (panel) => (this.#last[panel] ?? []) as readonly Drawn[]
    );
  }
  /** What there is to press on the bar, by its `data-` name. */
  barPressable(name: string): readonly string[] {
    const ids = (held: Drawn): readonly string[] => {
      if (typeof held === "string") {
        return [];
      }
      const { [`data-${name}`]: id, disabled } = held.attributes;
      const isIt =
        held.tag === "button" && id !== undefined && disabled === undefined;
      return [...(isIt ? [id] : []), ...held.holds.flatMap(ids)];
    };
    return this.#bar().flatMap(ids);
  }
  /** What a menu of the bar has to choose, by the `data-value` of its rows. */
  menuRows(menu: string): readonly string[] {
    const rows = (held: Drawn): readonly string[] =>
      typeof held === "string"
        ? []
        : [
            ...(held.tag === "button" &&
            held.attributes["data-value"] !== undefined &&
            held.attributes["disabled"] === undefined
              ? [held.attributes["data-value"]]
              : []),
            ...held.holds.flatMap(rows)
          ];
    const find = (held: Drawn): readonly string[] =>
      typeof held === "string"
        ? []
        : held.attributes["data-id"] === menu
          ? rows(held)
          : held.holds.flatMap(find);
    return this.#bar().flatMap(find);
  }
  instead(): ReturnType<typeof insteadOfBoard> {
    return insteadOfBoard(this.visits[1].drawn());
  }
  /** Whether its place is said to be busy. */
  busyWork(): string | undefined {
    const [work] = this.shows("board") as readonly Drawn[];
    return typeof work === "object" ? work.attributes["aria-busy"] : undefined;
  }
  presses(press: Press): Promise<this> {
    return this.does(`presses ${press.join(" ")}`, (screen) => {
      this.visits.find((one) => one.screen === screen)?.presses(press);
    });
  }
  shows(name: string): unknown {
    return this.visits[1].drawn()[name];
  }
  /** The elective open over the board. */
  opened() {
    return this.#last["opened"] as {
      readonly offeringId: string;
      readonly people: readonly {
        readonly camperId: string;
        readonly locked: boolean;
      }[];
      readonly own: { readonly over: boolean; readonly overWords: string };
      readonly tiles: readonly {
        readonly id: string;
        readonly over: boolean;
        readonly overWords: string;
      }[];
    } | null;
  }
}
/** Those that say what they hold: the only set there is is just named. */
function pickersOf(
  drawn: Readonly<Record<string, unknown>>
): readonly PickerId[] {
  const heading = drawn["heading"] as HeadingDrawn | null;
  return (heading?.parts ?? []).flatMap(([, shown]) =>
    typeof shown === "string" ? [] : [shown.id]
  );
}
/** What the board's place says when there is no board. */
function insteadOfBoard(
  drawn: Readonly<Record<string, unknown>>
): { readonly why: string; readonly words: unknown } | null {
  const [work] = (drawn["board"] ?? []) as readonly Drawn[];
  const [first] = typeof work === "object" ? work.holds : [];
  return typeof first === "object" && first.tag === "c-empty-state"
    ? { why: first.attributes["data-id"] ?? "", words: first.has["title"] }
    : null;
}
/** What a person can see of it: the template draws these only under what is asked here. */
function seen(
  all: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> {
  const hasPickers =
    all["showsPickers"] === true || insteadOfBoard(all)?.why === "no-sets";
  return Object.fromEntries(
    Object.entries(all)
      .filter(([name]) => hasPickers || !IN_PICKERS.has(name))
      .map(([name, value]) => [
        name,
        // Today's keeps the lock itself on a counter's row, which nothing draws or reads.
        name === "problemList"
          ? (value as { rows: object[] }[]).map((section) => ({
              ...section,
              rows: section.rows.map((row) => ({ ...row, stray: null }))
            }))
          : value
      ])
  );
}
/** What only the pickers draw, or what is under them. */
const IN_PICKERS = new Set(["scheduleId", "setId", "weekId"]);

const opened = async (camp?: Camp, opening?: object): Promise<Both> =>
  (await new Both(camp).opens(opening)).settles();

it("compares all that today's html took for the name and the pickers", () => {
  assert.deepEqual(IN_HEADING, [
    ...["asksSchedule", "asksSet", "busy"],
    ...["handleSchedule", "handleSet", "handleWeek"],
    ...["scheduleId", "scheduleName", "scheduleOptions", "screenTitle"],
    ...["setId", "setName", "setOptions", "setWord"],
    ...["weekId", "weekOptions", "weekWord"]
  ]);
});

it("opens on the latest run's week and set, and on the run it was sent to", async () => {
  const first = await opened();
  assert.deepEqual(
    [first.shows("setId"), first.shows("weekId"), first.shows("runId")],
    ["e2", "w1", "r4"]
  );
  const sent = await opened(CAMP, {
    weekId: "w1",
    setId: "e1",
    scheduleId: "s1a",
    runId: "r1"
  });
  assert.equal(sent.shows("runId"), "r1");
  const gone = await opened(CAMP, { weekId: "w2", setId: "e1", runId: "r9" });
  assert.equal(gone.shows("runId"), "r3");
});

it("a set, week and schedule picked fast, answered in every order", async () => {
  for (const order of [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0]
  ]) {
    const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
    await both.picks("week", "w2");
    await both.picks("week", "w1");
    await both.picks("schedule", "s1b");
    assert.equal(both.instead()?.why, "no-run");
    await both.picks("set", "e2");
    const waiting = [...both.waiting];
    assert.equal(waiting.length, 3);
    for (const [step, at] of order.entries()) {
      const n = waiting[at];
      assert.ok(n !== undefined);
      await both.answers(n, step === 1 ? NO : undefined);
    }
    assert.equal(both.shows("runId"), "r4");
  }
});

it("ELECT-5.12: the work area is busy while another week is read, and not once it can't be", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  await both.picks("week", "w2");
  assert.equal(both.busyWork(), "true");
  await both.answers([...both.waiting][0] ?? -1, NO);
  assert.equal(both.busyWork(), "false");
});

it("a save in the background says how far it has got on the main button, as the seats' state is", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  for (const saveProgress of [{ done: 1200, total: 5000 }, null]) {
    await both.does("saving", (screen) => {
      screen["saveProgress"] = saveProgress;
    });
    assert.equal(
      both.shows("primaryLabel"),
      saveProgress === null ? "Finalize" : "Saving 1,200 of 5,000"
    );
  }
});

interface Offered {
  readonly build: readonly string[];
  readonly main: readonly string[];
  readonly edit: readonly string[];
  readonly assign: readonly string[];
  readonly views: readonly string[];
}
/** The words of what the bar and its menus offer, by the `data-id` of each. */
function offered(both: Both): Offered {
  return {
    build: both.menuRows("build-menu"),
    main: both.menuRows("primary"),
    edit: both.barPressable("id").filter((id) => /^(un|re)do$/.test(id)),
    assign: both.barPressable("id").filter((id) => id === "primary"),
    views: both.barPressable("view")
  };
}
const DRAFT_AT = { weekId: "w1", setId: "e1", scheduleId: "s1a", runId: "r2" };

it("CORE-6.14: no dot but Finalize's, with seats over, campers not placed and the schedule changed", async () => {
  const both = await opened({ ...CAMP, changed: ["r2"] }, DRAFT_AT);
  assert.equal(both.shows("stateNote") !== null, true);
  await both.presses(["bar", "view", "camper"]);
  await both.presses(["bar", "view", "offering"]);
  // The one dot there is, is the main button's, and it says it in its name too.
  const [main] = both.shows("main") as readonly Drawn[];
  assert.match(JSON.stringify(main), /"mark":true/);
});

it("CORE-6.14: the pop-out says a tile over its seats in words, on either screen, with nothing drawn for it", async () => {
  const both = await opened(
    {
      ...CAMP,
      runs: [run("a", "e1", "s1a")],
      full: ["o1", "o2", "o3", "o4"]
    },
    { weekId: "w1", setId: "e1" }
  );
  const said: string[] = [];
  for (const cell of both.pressable("cell")) {
    await both.presses(["cell", cell]);
    const at = both.opened();
    for (const one of [at?.own, ...(at?.tiles ?? [])]) {
      if (one === undefined) continue;
      assert.equal(one.overWords === "", !one.over);
      if (one.over) said.push(one.overWords);
    }
  }
  assert.ok(said.length > 0, "something is over its seats");
  assert.ok(said.every((words) => /^over its \S+/.test(words)));
});

it("measures the bar again when a part of it comes or goes", async () => {
  const both = await opened(CAMP, DRAFT_AT);
  const [, now] = both.visits;
  const draft = now.screen.whereShown();
  assert.equal(now.screen.whereShown(), draft);
  // Final seats have no Edit.
  await both.chooses("r1");
  await both.settles();
  assert.notEqual(now.screen.whereShown(), draft);
});

it("draws the bar in other places at once, with everything on it", async () => {
  const both = await opened(CAMP, DRAFT_AT);
  const before = both.shows("bar");
  both.visits[1].another();
  assert.deepEqual(both.shows("bar"), before);
  await both.presses(["bar", "view", "camper"]);
});

it("ELECT-4.9, 5.16: what the bar offers a draft, by what has been done to it", async () => {
  const fresh = await opened({ ...CAMP, unassigned: ["r2"] }, DRAFT_AT);
  assert.deepEqual(offered(fresh), {
    build: ["bring-in", "clear"],
    main: [],
    edit: [],
    assign: ["primary"],
    views: ["offering", "camper"]
  });
  await fresh.does("assigns", (screen) => screen.assign());
  await fresh.settles();
  assert.deepEqual(offered(fresh).assign, []);
  assert.ok(offered(fresh).main.includes("finalize"));
  assert.ok(offered(fresh).build.includes("assign-again"));
  const timeless = await opened({ ...CAMP, timeless: ["r2"] }, DRAFT_AT);
  assert.deepEqual(offered(timeless), {
    build: ["bring-in", "clear"],
    main: ["r2", "r1"],
    edit: [],
    assign: [],
    views: ["offering", "camper"]
  });
  assert.equal(timeless.shows("primaryLabel"), "Versions");
  const changed = await opened({ ...CAMP, changed: ["r2"] }, DRAFT_AT);
  assert.equal(
    changed.shows("stateNote"),
    "Schedule changed since seats were assigned"
  );
});

it("ELECT-5.2: final seats offer a new version once no draft is being worked on, and nothing to change by hand; an archived season, nothing", async () => {
  const files = ["print", "rosters", "schedules", "report", "campers"];
  const final = await opened(CAMP, { ...DRAFT_AT, runId: "r1" });
  assert.deepEqual(offered(final), {
    build: ["clear"],
    main: [...files, "r2", "r1"],
    edit: [],
    assign: [],
    views: ["offering", "camper"]
  });
  const alone = await opened(
    { ...CAMP, runs: CAMP.runs.filter(({ id }) => id !== "r2") },
    { ...DRAFT_AT, runId: "r1" }
  );
  assert.deepEqual(offered(alone).main, ["new", ...files, "r1"]);
  await alone.does("is archived", (screen) => {
    screen["readOnly"] = true;
  });
  assert.deepEqual(offered(alone), {
    build: [],
    main: [...files, "r1"],
    edit: [],
    assign: [],
    views: ["offering", "camper"]
  });
});

it("the camp changes its words while the screen is open", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  const said = (term: string, one: string): object => ({
    term,
    singular: one,
    plural: `${one}s`,
    isCustom: true
  });
  await both.does("words", (screen) => {
    screen.terms = openers[0].termsOf([
      said("Week", "Session"),
      said("ElectiveSet", "Chug Set"),
      said("Elective", "Chug")
    ]);
  });
  const { title } = both.shows("heading") as HeadingDrawn;
  assert.equal(title, "Chug Seats");
});

it("keeps each picker the same element, so the cursor stays on it", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  const [, now] = both.visits;
  const pickers = () =>
    (["week", "set", "schedule"] as const).map((of) => now.picker(of));
  const [week, set, schedule] = pickers();
  assert.ok(week && set && schedule);
  await both.picks("schedule", "s1b");
  assert.deepEqual(pickers(), [week, set, schedule]);
  assert.ok(pickers().every((one, i) => one === [week, set, schedule][i]));
  await both.picks("week", "w2");
  await both.settles();
  assert.ok(now.picker("week") === week && now.picker("set") === set);
  await both.picks("week", "w1");
  await both.settles();
  assert.ok(now.picker("schedule") === schedule);
});

it("draws the pickers in another place at once, and they still choose", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  const before = both.shows("heading");
  both.visits[1].another();
  assert.deepEqual(both.shows("heading"), before);
  await both.picks("week", "w2");
});

it("shows a name or a word with marks in it as it was typed", async () => {
  const typed = "<b>x</b> & <i>y</i>";
  const visit = openers[1].visit([
    { term: "Elective", singular: typed, plural: typed, isCustom: true }
  ]);
  const { screen } = visit;
  const setup = setupOf({ ...CAMP, sets: ["e1"] });
  const named = JSON.parse(
    JSON.stringify(setup).replaceAll('"Set 1"', JSON.stringify(typed))
  ) as object;
  screen.setup = named;
  screen.opening = { weekId: "w1", setId: "e1" };
  visit.requests[0]?.resolve({
    runs: CAMP.runs.filter(({ setId }) => setId === "e1")
  });
  await heard();
  const { title, parts } = visit.drawn()["heading"] as HeadingDrawn;
  assert.equal(title, `${typed} Seats`);
  assert.equal(parts?.[1]?.[1], typed);
});

it("measures the bar again for what its pickers now say, and once they say it", async () => {
  const visit = openers[1].visit();
  const { screen } = visit;
  let fits = 0;
  Object.assign(screen, { barFit: { fit: () => (fits += 1) } });
  screen.setup = setupOf(CAMP);
  screen.opening = { weekId: "w1", setId: "e1" };
  visit.requests[0]?.resolve({ runs: CAMP.runs });
  await heard();
  visit.drawn();
  await heard();
  const before = [screen.whereShown(), fits];
  visit.drawn();
  await heard();
  assert.deepEqual([screen.whereShown(), fits], before);
  visit.picks("week", "w2");
  await heard();
  visit.drawn();
  const [where, already] = before;
  assert.notEqual(screen.whereShown(), where);
  assert.equal(fits, already);
  await heard();
  // One for what its pickers say, and one for the bar drawn anew beside them (the bar's own parts have their
  // looks a moment after they are drawn).
  assert.equal(fits, Number(already) + 2);
});

it("ELECT-5.17: a slow answer about the season just left never says the new one has campers", async () => {
  const visit = openers[1].visit();
  const { screen } = visit;
  const setupOne = setupOf(CAMP);
  const setupTwo = { ...setupOne, season: { Id: "se2", Name: "Summer 2028" } };
  screen.setup = setupOne;
  screen.opening = { weekId: "w1", setId: "e1" };
  screen.setup = setupTwo;
  await heard();
  assert.equal(visit.requests.length, 2);
  visit.requests[1]?.resolve({ runs: [], hasCampers: false });
  await heard();
  // The first season's, answered late, with campers.
  visit.requests[0]?.resolve({ runs: [], hasCampers: true });
  await heard();
  screen.openWeek("w2", "e1");
  await heard();
  assert.notEqual(visit.drawn()["showsClear"], true);
});

it("a season with no sets, one set, no weeks, and a week with no run", async () => {
  const none = await opened({ ...CAMP, sets: [], runs: [] });
  assert.equal(none.instead()?.why, "no-sets");
  const one = await opened({
    ...CAMP,
    sets: ["e1"],
    runs: CAMP.runs.filter(({ setId }) => setId === "e1")
  });
  assert.deepEqual(one.pickers(), ["week"]);
  await one.picks("week", "w3");
  assert.equal(
    one.instead()?.words,
    "No choices imported for Set 1 in Week 3 yet."
  );
  const noWeeks = await opened({ ...CAMP, weeks: [], schedules: [], runs: [] });
  assert.equal(noWeeks.shows("weekId"), null);
});

it("a read refused, and one not answered, and the version tried again", async () => {
  const both = await new Both().opens();
  await both.answers(0, LOST);
  await both.setupChanges();
  await both.settles();
  await both.picks("set", "e1");
  const [n = -1] = both.waiting;
  await both.answers(n, LOST);
  assert.equal(both.shows("view"), null);
  await both.chooses("r2");
  await both.settles();
  assert.notEqual(both.shows("view"), null);
  await both.chooses("r1");
  await both.settles();
  assert.equal(both.shows("isFinal"), true);
});

it("a message that goes with the cursor on its Close: back to where it was, or to the heading when that went too", async () => {
  const part = (id: string) => ({
    dataset: { id },
    isConnected: true,
    focus() {
      Object.assign(document, { activeElement: this });
    }
  });
  for (const isDeleted of [false, true]) {
    const both = await opened(CAMP, { weekId: "w2", setId: "e1" });
    const cell = part("cell");
    const close = part("error-close");
    const heading = part("heading");
    cell.focus();
    await both.setupChanges();
    await both.answers([...both.waiting][0] ?? -1);
    await both.answers([...both.waiting][0] ?? -1, LOST);
    assert.match(String(both.shows("error")), /^Couldn't open these/);
    for (const { screen } of both.visits) {
      const rooms = screen["template"] as ParentNode;
      screen["template"] = {
        activeElement: close,
        querySelector: (of: string) =>
          of === "[data-heading]" ? heading : rooms.querySelector(of)
      };
    }
    if (isDeleted) {
      both.camp = {
        ...CAMP,
        weeks: ["w1"],
        runs: CAMP.runs.filter(({ weekId }) => weekId === "w1")
      };
    }
    await both.setupChanges();
    await both.settles();
    assert.equal(both.shows("error"), null);
    // Drawn: the old seats' cell is off the page, when they are.
    cell.isConnected = !isDeleted;
    for (const { screen } of both.visits) {
      close.focus();
      screen.renderedCallback();
      assert.equal(document.activeElement, isDeleted ? heading : cell);
    }
  }
  Object.assign(document, { activeElement: null });
});

it("a new version, seats made final and changed by hand while the season is read again", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  await both.does("finalize", (screen) => screen.finalize());
  await both.setupChanges();
  await both.settles();
  assert.equal(both.shows("isFinal"), true);
  await both.setupChanges();
  await both.chooses("new");
  await both.settles();
  assert.equal(both.shows("isFinal"), false);
});

it("Assign Again beside a Finalize refused: seated, and the cursor back on the main button", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  await both.does("finalize", (screen) => screen.finalize());
  await both.answers([...both.waiting][0] ?? -1, AGAIN);
  await both.does("Assign Again", (screen) => screen.handleErrorAction());
  assert.deepEqual(
    [both.shows("status"), both.shows("error"), both.shows("busy")],
    ["Assigning seats…", null, true]
  );
  await both.settles();
  assert.match(String(both.shows("status")), /^\d+ of \d+ placed\.$/);
  assert.equal(both.shows("focusAfter"), '[data-id="primary"]');
});

it("ELECT-4.13: the campers Assign moved out of something closed, that run's alone", async () => {
  // Its board has seats in something closed, and somewhere to move them to.
  const both = await opened(
    { ...CAMP, runs: [...CAMP.runs, run("e", "e1", "s1b")] },
    { weekId: "w1", setId: "e1", scheduleId: "s1b" }
  );
  await both.does("assigns", (screen) => screen.assign());
  await both.settles();
  assert.ok(both.met.has("campers moved"));
  const listsMoved = (): boolean =>
    (both.shows("placedLists") as readonly { key: string }[]).some(
      ({ key }) => key === "moved"
    );
  await both.picks("week", "w2");
  await both.settles();
  assert.equal(listsMoved(), false);
  // Another run assigned meanwhile takes nothing from it.
  await both.does("assigns", (screen) => screen.assign());
  await both.settles();
  await both.picks("week", "w1");
  await both.picks("schedule", "s1b");
  await both.settles();
  assert.equal(listsMoved(), true);
});

it("ELECT-5.16: a seat an Undo passed over changed later is refused each time; undone where setup allows it", async () => {
  const both = await opened(CAMP, { weekId: "w2", setId: "e1" });
  const [cell = ""] = both.pressable("cell");
  await both.presses(["cell", cell]);
  const { offeringId = "", people = [], tiles = [] } = both.opened() ?? {};
  const camperId = people.find(({ locked }) => !locked)?.camperId ?? "";
  const [to] = tiles;
  assert.ok(camperId !== "" && to);
  const hand = async (what: string, detail: object): Promise<void> => {
    await both.does(what, (screen) =>
      what === "moves"
        ? screen.handleMove({ detail })
        : screen.handleLock({ detail })
    );
    await both.settles();
  };
  const undo = async (): Promise<unknown> => {
    await both.does("undo", (screen) => {
      screen.handleUndo();
    });
    await both.settles();
    return both.shows("error");
  };
  // To where it can go back from; then two locks and a move, the last back to what is gone.
  await hand("moves", { camperId, offeringId });
  await hand("unlocks", { camperId, locked: false });
  await hand("moves", { camperId, offeringId: to.id });
  both.camp = { ...both.camp, gone: [offeringId] };
  assert.match(String(await undo()), /isn't offered then any more\.$/);
  assert.match(String(await undo()), /that change can't be undone\.$/);
  assert.match(String(await undo()), /that change can't be undone\.$/);
});

it("Clear, beside a refusal that offers Assign Again", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  await both.does("finalize", (screen) => screen.finalize());
  const [n = -1] = both.waiting;
  await both.answers(n, {
    body: { message: "Schedule changed. Assign Again first." }
  });
  assert.equal(both.shows("errorAction"), "assign");
  // Another tab finalized them all since: a draft can't be cleared.
  both.camp = FINALS;
  await both.does("Clear", (screen) => screen.openClear(""));
  await both.settles();
  await goes(both);
  await both.settles();
  assert.ok(both.visits[0].requests.some((r) => r.name === "clearElectives"));
  assert.equal(both.shows("clearing"), false);
  assert.deepEqual(runsIn(both), []);
});

/** A run whose draft (`#view`) has fewer campers: c3's panel is open when that draft is started. */
async function losesCamper(): Promise<Both> {
  const both = await opened(CAMP, {
    weekId: "w1",
    setId: "e1",
    scheduleId: "s1a",
    runId: "r1"
  });
  // Two more requests, so that the draft is one with fewer campers.
  await (await both.setupChanges()).settles();
  await both.does("by camper", (screen) => {
    screen.showView("camper");
  });
  await both.presses(["camper", "c3"]);
  assert.equal(both.shows("openAsked"), "c3");
  await both.chooses("new");
  return both.settles();
}

it("a camper whose panel is open, gone from the run a save gives back: their panel goes, the board stays", async () => {
  const both = await losesCamper();
  assert.equal(both.shows("isFinal"), false);
  const left = both.pressable("camper");
  assert.ok(left.length > 0 && !left.includes("c3"));
});

it("each value that may fail still does, on both screens, over each thing it is listed for", async () => {
  const both = await opened();
  const listed = Object.entries(MAY_FAIL).flatMap(([name, { over }]) =>
    over.map((what) => `${name} over ${what}`)
  );
  for (const { failed } of both.visits) {
    assert.deepEqual([...failed].sort(), listed.sort());
  }
});

it("a camper withdrawn with their panel open: the panel goes, the elective stays, and they come back with it closed", async () => {
  const both = await opened(CAMP, { weekId: "w2", setId: "e1" });
  let ids: readonly string[] = [];
  for (const cell of both.pressable("cell")) {
    if (ids.length < 2) {
      await both.presses(["cell", cell]);
      const { people } = both.shows("opened") as {
        readonly people: readonly { readonly camperId: string }[];
      };
      ids = people.map(({ camperId }) => camperId);
    }
  }
  const [gone, stays] = ids;
  assert.ok(gone !== undefined && stays !== undefined);
  // Asked for while a save goes on: any other press closes it first.
  const asksWhileSaving = async (locked: boolean): Promise<void> => {
    await both.does("locks", (screen) =>
      screen.handleLock({ detail: { camperId: stays, locked } })
    );
    await both.does("asks", (screen) => {
      screen.handleAsk({ detail: { camperId: gone } });
    });
    assert.notEqual(both.shows("askedHere"), null);
  };
  await asksWhileSaving(true);
  await both.settles();
  // Still in the run: still open.
  assert.equal(both.shows("openAsked"), gone);
  await asksWhileSaving(false);
  both.camp = { ...both.camp, withdrawn: [gone] };
  await both.settles();
  assert.deepEqual(
    [both.shows("openAsked"), both.shows("askedHere")],
    [null, null]
  );
  assert.notEqual(both.shows("opened"), null);
  both.camp = { ...both.camp, withdrawn: [] };
  await both.does("locks again", (screen) =>
    screen.handleLock({ detail: { camperId: stays, locked: true } })
  );
  await both.settles();
  assert.equal(both.shows("openAsked"), null);
});

it("ELECT-4.1: an elective full since it was read: Assign is refused, and Finalize while it is over", async () => {
  // Its board has electives with more than one camper in them.
  const both = await opened(
    { ...CAMP, runs: [run("a", "e1", "s1a")] },
    { weekId: "w1", setId: "e1" }
  );
  const full = ["o1", "o2", "o3", "o4"];
  both.camp = { ...both.camp, full };
  for (const [what, act, said] of [
    [
      "assigns",
      (screen: Screen) => screen.assign(),
      `Seats weren't assigned. ${TOO_MANY}`
    ],
    [
      "finalize",
      (screen: Screen) => screen.finalize(),
      `Not finalized. ${OVER}`
    ]
  ] as const) {
    await both.does(what, act);
    await both.settles();
    assert.equal(both.shows("error"), said);
    assert.equal(both.shows("isFinal"), false);
  }
});

it("ELECT-5.12: Week 1's save, failed on Week 2, leaves what is said there of a read", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  await both.does("finalize", (screen) => screen.finalize());
  const [finalize = -1] = both.waiting;
  await both.does("Roots", (screen) => screen.openWeek("w2", "e1"));
  await both.answers([...both.waiting].at(-1) ?? -1, LOST);
  const said = both.shows("error");
  assert.match(String(said), /^Couldn't open these/);
  await both.answers(finalize, NO);
  assert.equal(both.shows("error"), said);
});

it("Assign Again from the Build menu gives the cursor back to it", async () => {
  const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
  await both.does("Assign Again", (screen) => screen.handleAssignAgain());
  await both.settles();
  assert.deepEqual(both.shows("focusAfter"), [
    '[data-id="build-menu"]',
    '[data-id="primary"]'
  ]);
});

it("ELECT-5.12: seats deleted in another tab take Assign Again with them, and the cursor there goes to Close", async () => {
  const both = await opened(CAMP, { weekId: "w2", setId: "e1" });
  await both.does("finalize", (screen) => screen.finalize());
  await both.answers([...both.waiting][0] ?? -1, {
    body: { message: "Schedule changed. Assign Again first." }
  });
  assert.equal(both.shows("errorAction"), "assign");
  for (const { screen } of both.visits) {
    screen["focusAfter"] = null;
    const rooms = screen["template"] as ParentNode;
    screen["template"] = {
      activeElement: { dataset: { id: "error-action" } },
      querySelector: (of: string) => rooms.querySelector(of)
    };
  }
  both.camp = {
    ...CAMP,
    weeks: ["w1"],
    runs: CAMP.runs.filter(({ weekId }) => weekId === "w1")
  };
  await both.setupChanges();
  await both.settles();
  assert.equal(both.shows("errorAction"), null);
  assert.equal(both.shows("focusAfter"), '[data-id="error-close"]');
});

/** A camp whose seats are all final, as Clear needs them. */
const FINALS: Camp = {
  ...CAMP,
  runs: [
    run("r1", "e1", "s1a", "Final"),
    run("r3", "e1", "s2a", "Final"),
    run("r4", "e2", "s1b", "Final")
  ]
};
const runsIn = ({ camp }: Both): readonly string[] =>
  camp.runs.map(({ id }) => id);
/** Clear open on Week 1, drawn, its own week picked. */
async function clearsWeekOne(camp = FINALS): Promise<Both> {
  const both = await opened(camp, { weekId: "w1", setId: "e1" });
  await both.does("opens Clear", (screen) => screen.openClear(""));
  await both.settles();
  return both.presses(["scope", "w1"]);
}
const goes = (both: Both): Promise<Both> => both.presses(["id", "clear-go"]);
const lastAsked = ({ waiting }: Both): number => [...waiting].at(-1) ?? -1;

it("Clear takes one week's seats, and leaves the other's", async () => {
  const both = await clearsWeekOne();
  await goes(both);
  await both.settles();
  assert.deepEqual(runsIn(both), ["r3"]);
  assert.match(String(both.shows("status")), /^Cleared these seats/);
});

it("Clear pressed twice asks once", async () => {
  const both = await clearsWeekOne();
  // The second before the button is drawn as held, and a third after.
  await both.does("presses twice", (screen) => {
    const visit = both.visits.find((one) => one.screen === screen);
    visit?.presses(["id", "clear-go"]);
    visit?.presses(["id", "clear-go"]);
  });
  await goes(both);
  const asked = both.visits[1].requests.filter(
    ({ name }) => name === "clearElectives"
  );
  assert.equal(asked.length, 1);
});

it("Clear of a season changed since it was drawn: nothing goes, and it is drawn again to look at", async () => {
  const both = await clearsWeekOne();
  both.camp = {
    ...both.camp,
    runs: [...both.camp.runs, run("r9", "e2", "s1a", "Final")]
  };
  await goes(both);
  await both.settles();
  assert.equal(runsIn(both).length, 4);
  assert.match(
    JSON.stringify(both.shows("clear")),
    /Nothing was cleared\. Something changed/
  );
  await goes(both);
  await both.settles();
  assert.deepEqual(runsIn(both), ["r3"]);
});

it("Clear refused, and by then a draft is in the way: what is said is why it was refused", async () => {
  const both = await clearsWeekOne();
  both.camp = CAMP;
  await goes(both);
  await both.settles();
  const said = JSON.stringify(both.shows("clear"));
  assert.match(said, /Nothing was cleared\. Something changed/);
  assert.ok(!said.includes("still being worked on"));
  await both.presses(["scope", "w1"]);
  assert.match(
    JSON.stringify(both.shows("clear")),
    /still being worked on\. Finalize first, then clear\./
  );
});

it("CORE-6.25: cleared, and its answer lost: it says it can't tell, and shows the season as it now is", async () => {
  const both = await clearsWeekOne();
  await goes(both);
  await both.answers(lastAsked(both), LOST, true);
  await both.settles();
  assert.deepEqual(runsIn(both), ["r3"]);
  assert.match(
    JSON.stringify(both.shows("clear")),
    /can't tell whether these seats were cleared/
  );
  // Nothing left there: it can't be pressed.
  assert.ok(!both.pressable("id").includes("clear-go"));
});

for (const how of ["Cancel", "Escape", "another week"] as const) {
  for (const error of [undefined, NO, LOST]) {
    it(`Clear left by ${how} while it is sent, then ${error === undefined ? "done" : error === NO ? "refused" : "never answered"}: said on the seats screen`, async () => {
      const both = await clearsWeekOne();
      await goes(both);
      const sent = lastAsked(both);
      await (how === "Cancel"
        ? both.presses(["id", "clear-cancel"])
        : both.does(how, (screen) => {
            if (how === "Escape") {
              screen.handleClearKey({
                key: "Escape",
                preventDefault: () => undefined
              });
            } else {
              screen.openWeek("w2", "e1");
            }
          }));
      assert.equal(both.shows("clearing"), false);
      await both.answers(sent, error);
      await both.settles();
      const name = how === "another week" ? "Week 1: " : "";
      if (error === undefined) {
        assert.ok(
          String(both.shows("status")).startsWith(`${name}Cleared these`)
        );
        assert.deepEqual(runsIn(both), ["r3"]);
      } else {
        const said =
          error === NO ? "Nothing was cleared." : "Shoresh can't tell";
        assert.ok(String(both.shows("error")).startsWith(`${name}${said}`));
      }
      assert.equal(both.shows("busy"), false);
      if (how === "another week") {
        assert.equal(both.shows("runId"), "r3");
        assert.notEqual(both.shows("view"), null);
      }
    });
  }
}

for (const [what, isLost] of [
  ["went with the seats: it goes to the screen's name", true],
  ["is still there: it stays", false]
] as const) {
  it(`the cursor, once a Clear that was left is done, ${what}`, async () => {
    const both = await clearsWeekOne();
    await goes(both);
    const sent = lastAsked(both);
    await both.presses(["id", "clear-cancel"]);
    const cursor = (on: object | null) =>
      both.does("cursor", (screen) => {
        Object.assign(screen["template"] as object, { activeElement: on });
        screen["focusAfter"] = null;
      });
    await cursor({ dataset: { id: "time" } });
    await both.answers(sent);
    if (isLost) {
      await cursor(null);
    }
    await both.settles();
    assert.equal(both.shows("focusAfter"), isLost ? "[data-heading]" : null);
  });
}

it("ELECT-5.12: Week 1's Clear, failed on Week 2, is said after what is said there of a read, and stays once that goes", async () => {
  const both = await clearsWeekOne();
  await goes(both);
  const sent = lastAsked(both);
  await both.does("Roots", (screen) => screen.openWeek("w2", "e1"));
  await both.answers(lastAsked(both), LOST);
  const said = both.shows("error");
  assert.match(String(said), /^Couldn't open these/);
  await both.answers(sent, NO);
  const also = "Week 1: Nothing was cleared.";
  assert.ok(String(both.shows("error")).startsWith(`${String(said)} ${also}`));
  await both.does("read again", (screen) => {
    screen.setup = Object.assign({}, screen.setup);
  });
  await both.settles();
  assert.ok(String(both.shows("error")).startsWith(also));
});

it("while Clear is open, nothing on the board is there to press", async () => {
  const both = await opened();
  await both.does("by camper", (screen) => {
    screen.showView("camper");
  });
  const [camper = ""] = both.pressable("camper");
  await both.presses(["camper", camper]);
  assert.equal(both.shows("openAsked"), camper);
  await both.does("opens Clear", (screen) => screen.openClear(""));
  await both.settles();
  assert.deepEqual(
    both.visits.map((one) => one.presses(["close", camper, false])),
    [false, false]
  );
});

it("left while a run is read, and opened again", async () => {
  const both = await opened();
  await both.picks("week", "w2");
  await both.does("leaves", (screen) => {
    screen["connected"] = false;
    screen.leave();
  });
  await both.settles();
  await both.opens({ weekId: "w2", setId: "e1" });
  await both.settles();
  assert.equal(both.shows("runId"), "r3");
});

/** Numbers that are the same for the same seed. */
function draws(seed: number): (below: number) => number {
  let at = seed * 2654435761;
  return (below) => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}
/** A camp that calls a set and an elective the same. */
const ONE_WORD = ["Elective", "ElectiveSet"].map((term) => ({
  ...{ term, singular: "Chug", plural: "Chugim", isCustom: true }
}));
const WORDS = [
  { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true },
  { term: "Seats", singular: "Makom", plural: "Mekomot", isCustom: true }
];

/** A visit that is mostly Clear: what goes, what is refused, and leaving it while it is sent. */
async function clears(seed: number, met: Map<string, number>): Promise<void> {
  const below = draws(seed);
  const pick = <T>(rows: readonly T[]): T | undefined =>
    rows[below(rows.length)];
  // One draft and the whole season can't be cleared.
  const statuses = below(3) === 0 ? ["Final", "Committed"] : ["Final"];
  const both = new Both(
    {
      ...CAMP,
      sets: pick([CAMP.sets, ["e1"], ["e2"]]) ?? [],
      runs: CAMP.runs
        .filter(() => below(4) > 0)
        .map(({ id, setId, scheduleId }) =>
          run(id, setId, scheduleId, pick(statuses))
        )
    },
    pick([[], WORDS, ONE_WORD])
  );
  await both.opens({ weekId: pick(["w1", "w2"]), setId: "e1" });
  for (let step = 0; step < 30; step += 1) {
    const [oldest] = both.waiting;
    // Mostly left while it is being sent.
    const isSent = both.shows("clearing") === true && both.shows("busy");
    const what = isSent === true && below(3) === 0 ? 13 + below(2) : below(20);
    if (what < 7) {
      const n = below(3) === 0 ? lastAsked(both) : oldest;
      if (n !== undefined && both.waiting.has(n)) {
        const isClear = both.visits[0].requests[n]?.name === "clearElectives";
        const error = pick(
          isClear
            ? [undefined, NO, LOST, LOST]
            : [undefined, undefined, undefined, undefined, NO, LOST]
        );
        await both.answers(n, error, below(2) === 0);
      }
    } else if (what < 13) {
      if (both.shows("clearing") !== true) {
        if (both.shows("showsClear") === true) {
          await both.does("opens Clear", (screen) => screen.openClear("from"));
        }
      } else if (what < 10) {
        const { isSent, runs } = {
          isSent: both.pressable("id").includes("clear-go"),
          runs: runsIn(both).length
        };
        await goes(both);
        if (isSent && below(3) > 0) {
          await both.settles();
          if (runsIn(both).length < runs) {
            both.met.add("seats gone");
          }
          if (runsIn(both).length > 0) {
            both.met.add("some left");
          }
        }
      } else {
        const scope = pick(both.pressable("scope"));
        if (scope !== undefined) {
          await both.presses(["scope", scope]);
        }
      }
    } else if (what === 13) {
      if (both.shows("clearing") === true) {
        if (both.shows("busy") === true) {
          both.met.add("left while it is sent");
        }
        await both.presses(["id", "clear-cancel"]);
      }
    } else if (what === 14) {
      const week = pick(["w1", "w2"]);
      await both.does(`Roots ${String(week)}`, (screen) =>
        screen.openWeek(week, "e1")
      );
    } else if (what === 15) {
      // Another tab: seats changed, made or gone.
      const { camp } = both;
      both.camp =
        pick<Camp>([
          { ...camp, runs: camp.runs.slice(1) },
          {
            ...camp,
            runs: [
              ...camp.runs,
              run(`n${String(step)}`, "e1", "s2a", pick(statuses))
            ]
          },
          {
            ...camp,
            runs: camp.runs.map((one) => ({
              ...one,
              revision: one.revision + 1
            }))
          },
          { ...camp, weeks: pick([["w2"], ["w1"], CAMP.weeks]) ?? [] }
        ]) ?? camp;
    } else if (what === 16) {
      await both.setupChanges();
    } else {
      await both.settles();
    }
  }
  await both.settles();
  both.met.forEach((what) => met.set(what, (met.get(what) ?? 0) + 1));
}

/** One visit each to what the made-up ones meet by luck: too few of them to count on (`REACHED`). */
const ON_PURPOSE: Readonly<Record<string, () => Promise<Both>>> = {
  async "no week"() {
    return opened({ ...CAMP, weeks: [], schedules: [], runs: [] });
  },
  async "Assign Again offered"() {
    const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
    await both.does("finalize", (screen) => screen.finalize());
    await both.answers([...both.waiting][0] ?? -1, AGAIN);
    await both.does("Assign Again", (screen) => screen.handleErrorAction());
    return both.settles();
  },
  async "said by its seats' name"() {
    const both = await opened(CAMP, { weekId: "w1", setId: "e1" });
    await both.does("finalize", (screen) => screen.finalize());
    const [finalize = -1] = both.waiting;
    await both.does("Roots", (screen) => screen.openWeek("w2", "e1"));
    await both.answers(finalize, NO);
    return both.settles();
  },
  async "A new draft"() {
    const both = await opened(CAMP, {
      ...{ weekId: "w1", setId: "e1", scheduleId: "s1a", runId: "r1" }
    });
    await both.chooses("new");
    return both.settles();
  },
  async cleared() {
    return (await goes(await clearsWeekOne())).settles();
  }
};
/** And for those that clear. */
const CLEAR_ON_PURPOSE: typeof ON_PURPOSE = {
  async "can't tell"() {
    const both = await goes(await clearsWeekOne());
    await both.answers(lastAsked(both), LOST, true);
    return both.settles();
  },
  async "Something changed since"() {
    const both = await clearsWeekOne();
    both.camp = { ...both.camp, runs: both.camp.runs.slice(1) };
    return (await goes(both)).settles();
  }
};
/** The same for those that work by hand. */
const BY_HAND_ON_PURPOSE: typeof ON_PURPOSE = {
  async Redone() {
    const both = await opened(CAMP, { weekId: "w2", setId: "e1" });
    await both.presses(["cell", both.pressable("cell")[0] ?? ""]);
    const [person] = both.opened()?.people ?? [];
    assert.ok(person);
    const { camperId, locked } = person;
    await both.does("locks", (screen) =>
      screen.handleLock({ detail: { camperId, locked: !locked } })
    );
    await both.settles();
    await both.does("undo", (screen) => {
      screen.handleUndo();
    });
    await both.settles();
    await both.does("redo", (screen) => {
      screen.handleRedo();
    });
    return both.settles();
  }
};

/** What enough made-up visits must have met. */
const REACHED = [
  "no sets",
  "one set",
  "no week",
  "no run",
  "two schedules",
  "a run not shown",
  "final seats",
  "Clear open",
  "cleared",
  "a time open",
  "Couldn't open Elective Seats.",
  "Couldn't open these elective seats.",
  "Couldn't open these Chug Mekomot.",
  ...["Assigning", "placed.", "Assign Again offered"],
  ...["Finalized", "A new draft", "said by its seats' name"],
  ...["campers not placed", "why rows", "Assign on the bar", "a state note"],
  ...["the state menu on the bar", "Edit on the bar"],
  ...["read only", "Change seats offered", "Assign Again on the bar"],
  "Build needs a look"
];

/** One thing done by hand, taken back or made again; or setup changed under it. */
async function worksByHand(
  both: Both,
  below: (n: number) => number
): Promise<void> {
  const pick = <T>(rows: readonly T[]): T | undefined =>
    rows[below(rows.length)];
  const what = below(11);
  if (what < 5) {
    // The pop-out, in the order its people and electives are drawn.
    const cell = pick(both.pressable("cell"));
    if (cell !== undefined && (both.opened() === null || below(3) === 0)) {
      await both.presses(["cell", cell]);
    }
    const { people = [], tiles = [] } = both.opened() ?? {};
    const person = pick(people);
    if (person !== undefined) {
      const { camperId, locked } = person;
      const to = below(2) === 0 ? pick(tiles)?.id : undefined;
      await both.does(
        to === undefined ? "locks" : `moves to ${to}`,
        (screen) =>
          to === undefined
            ? screen.handleLock({ detail: { camperId, locked: !locked } })
            : screen.handleMove({ detail: { camperId, offeringId: to } })
      );
    }
  } else if (what < 7) {
    await both.does("undo", (screen) => {
      screen.handleUndo();
    });
  } else if (what === 7) {
    await both.does("redo", (screen) => {
      screen.handleRedo();
    });
  } else if (what === 8) {
    const shiftKey = below(3) === 0;
    await both.does(shiftKey ? "redo key" : "undo key", (screen) => {
      screen.handleUndoKey({
        ...{ key: "z", metaKey: true, ctrlKey: false, altKey: false },
        shiftKey,
        composedPath: () => [],
        preventDefault: () => undefined
      });
    });
  } else {
    const { people = [] } = both.opened() ?? {};
    if (below(4) === 0) {
      const camperId = pick(people)?.camperId;
      both.camp = {
        ...both.camp,
        withdrawn: camperId === undefined ? [] : [camperId]
      };
      return;
    }
    // Setup only: no seat of a run is another for it. Often of what is open, where a move began.
    const elective =
      (below(3) > 0 ? both.opened()?.offeringId : undefined) ??
      pick(["o1", "o2", "o3", "o4"]) ??
      "";
    both.camp = {
      ...both.camp,
      [["closed", "gone", "full"][below(3)] ?? ""]:
        below(4) === 0 ? [] : [elective]
    };
  }
}
/** A visit to one week's draft, mostly to work on it by hand. */
async function byHand(seed: number, met: Map<string, number>): Promise<void> {
  const below = draws(seed);
  const both = new Both(CAMP, below(3) === 0 ? WORDS : []);
  // Of those there are, the drafts.
  await both.opens({
    weekId: below(2) === 0 ? "w1" : "w2",
    setId: "e1",
    scheduleId: null,
    runId: null
  });
  await both.settles();
  for (let step = 0; step < 25; step += 1) {
    const what = below(24);
    const [oldest] = both.waiting;
    if (what < 14) {
      await worksByHand(both, below);
      if (below(6) > 0) {
        await both.settles();
      }
    } else if (what < 19) {
      if (oldest !== undefined) {
        const error = [undefined, undefined, NO, LOST][below(4)];
        await both.answers(oldest, error);
      }
    } else if (what === 19) {
      await both.does("assigns", (screen) => screen.assign());
    } else if (what === 20) {
      await both.does("finalize", (screen) => screen.finalize());
      await both.answers([...both.waiting].at(-1) ?? 0, AGAIN);
    } else if (what === 21) {
      // Someone else's change, seen here only once the seats are read again.
      both.camp = {
        ...both.camp,
        runs: both.camp.runs.map((one) => ({
          ...one,
          revision: one.revision + 1
        }))
      };
    } else if (what === 22) {
      await both.setupChanges();
    } else {
      const week = below(2) === 0 ? "w1" : "w2";
      await both.does(`Roots ${week}`, (screen) => screen.openWeek(week, "e1"));
    }
  }
  await both.settles();
  both.met.forEach((what) => met.set(what, (met.get(what) ?? 0) + 1));
}

async function madeUp(seed: number, met: Map<string, number>): Promise<void> {
  const below = draws(seed);
  const pick = <T>(rows: readonly T[]): T => {
    const row = rows[below(rows.length)];
    assert.ok(row !== undefined);
    return row;
  };
  const sets = ["e1", "e2"];
  const weeks = ["w1", "w2", "w3"];
  const schedules = CAMP.schedules.map(([id]) => id);
  const both = new Both(
    {
      ...CAMP,
      ...(below(20) === 0 && { weeks: [], schedules: [] }),
      runs: CAMP.runs.filter(() => below(3) > 0),
      // Often with campers though no run is left.
      campers: below(4) > 0,
      ...(below(3) === 0 && {
        [pick(["unassigned", "changed", "timeless"])]: [
          "r2",
          "r3",
          "r4"
        ].filter(() => below(2) === 0)
      })
    },
    below(3) === 0 ? WORDS : []
  );
  const sentTo = (): object | null =>
    pick([
      null,
      { weekId: pick(weeks), setId: pick(sets) },
      // A card may be older than the camp: its run on another schedule since.
      ...both.camp.runs.map((one) => ({
        ...one,
        scheduleId: below(4) === 0 ? pick(schedules) : one.scheduleId,
        runId: one.id
      }))
    ]);
  /** Another tab, or another screen, saves. */
  const elsewhere = (): void => {
    const { camp } = both;
    both.camp = pick<Camp>([
      { ...camp, runs: camp.runs.slice(1) },
      { ...camp, campers: !hasCampers(camp) },
      {
        ...camp,
        runs: [
          ...camp.runs,
          run(
            `n${String(below(1000))}`,
            pick(sets),
            pick(schedules),
            pick(["Committed", "Final"])
          )
        ]
      },
      {
        ...camp,
        runs: camp.runs.map((one) => ({ ...one, revision: one.revision + 1 }))
      },
      { ...camp, sets: pick([[], ["e1"], ["e2"], sets]) },
      { ...camp, weeks: pick([[], ["w2"], weeks, weeks]) },
      { ...camp, schedules: CAMP.schedules.filter(() => below(3) > 0) },
      {
        ...camp,
        [pick(["unassigned", "changed", "timeless"])]: [
          "r1",
          "r2",
          "r3",
          "r4"
        ].filter(() => below(2) === 0)
      }
    ]);
  };
  const save = (does: (screen: Screen) => Promise<void>) => (screen: Screen) =>
    does(screen);
  if (both.camp.weeks.length === 0) {
    both.camp = { ...both.camp, runs: [] };
  }
  await both.opens(sentTo());
  for (let step = 0; step < 40; step += 1) {
    const waiting = [...both.waiting];
    const can = both.shows("busy") !== true;
    const runs = [...both.camp.runs.map(({ id }) => id), "new"];
    switch (below(32)) {
      case 0:
      case 1:
      case 2:
      case 3:
      case 4:
      case 5:
        if (waiting.length > 0) {
          const n = pick(waiting);
          const isFinalize = both.visits[0].requests[n]?.name === "finalizeRun";
          await both.answers(
            n,
            pick(
              isFinalize
                ? [null, NO, LOST, AGAIN, AGAIN]
                : [null, null, null, null, NO, LOST, AGAIN]
            ) ?? undefined
          );
        }
        break;
      case 6:
        if (can && both.pickers().includes("week")) {
          await both.picks("week", pick(both.camp.weeks.concat("w1")));
        }
        break;
      case 7:
        if (can && both.pickers().includes("set")) {
          await both.picks("set", pick(sets));
        }
        break;
      case 8:
        if (can && both.pickers().includes("schedule")) {
          await both.picks("schedule", pick(schedules));
        }
        break;
      case 9:
        if (can && both.shows("showsMenu") === true) {
          await both.chooses(pick(runs));
        }
        break;
      case 10:
        elsewhere();
        if (below(3) > 0) {
          await both.setupChanges();
        }
        break;
      case 11: {
        const to = pick(both.camp.runs.concat(run("gone", "e1", "s1a")));
        const schedule = below(4) === 0 ? pick(schedules) : to.scheduleId;
        await both.does(`Roots ${to.id}`, (screen) =>
          screen.openWeek(to.weekId, to.setId, schedule, to.id)
        );
        break;
      }
      case 23:
      case 24: {
        const offers = both.shows("errorAction") === "assign";
        await both.does(
          offers ? "Assign Again beside what is said" : "assigns",
          save((screen) =>
            offers ? screen.handleErrorAction() : screen.assign()
          )
        );
        break;
      }
      case 12:
        await both.does(
          "finalize",
          save((screen) => screen.finalize())
        );
        break;
      case 13:
      case 25:
      case 26:
        await worksByHand(both, below);
        break;
      case 14: {
        if (both.shows("clearing") !== true) {
          if (both.shows("showsClear") !== true) {
            break;
          }
          await both.does("opens Clear", (screen) => screen.openClear(""));
          if (below(2) === 0) {
            await both.settles();
          }
        }
        if (below(2) === 0) {
          await goes(both);
        } else {
          await both.presses(["id", "clear-cancel"]);
        }
        break;
      }
      case 15:
      case 16: {
        const [cell] = both.pressable("cell");
        if (cell !== undefined) {
          await both.presses(["cell", cell]);
          // Only whom the pop-out shows can be pressed.
          const { people = [] } = both.opened() ?? {};
          if (people.length > 0) {
            const { camperId } = pick(people);
            await both.does("asks", (screen) => {
              screen.handleAsk({ detail: { camperId } });
            });
          }
        }
        break;
      }
      case 17:
      case 18: {
        const view = pick(["offering", "camper"]);
        await both.does(`by ${view}`, (screen) => {
          screen.showView(view);
        });
        break;
      }
      case 19:
      case 20: {
        const names = both.pressable("camper");
        const open = both.shows("openAsked");
        if (typeof open === "string" && below(2) === 0) {
          await both.presses(["close", open, below(2) === 0]);
        } else if (names.length > 0) {
          await both.presses(["camper", pick(names)]);
        }
        break;
      }
      case 21: {
        const locks = both.pressable("seat");
        if (locks.length > 0) {
          await both.presses(["seat", pick(locks)]);
        }
        break;
      }
      case 27: {
        const keys = both.barPressable("view");
        if (keys.length > 0) {
          await both.presses(["bar", "view", pick(keys)]);
        }
        break;
      }
      case 28: {
        const menu = pick(["build-menu", "primary"]);
        // Files and printing are slice 12's.
        const rows = both
          .menuRows(menu)
          .filter(
            (one) => !/^(print|rosters|schedules|report|campers)$/.test(one)
          );
        if (rows.length > 0) {
          await both.presses(["bar", "id", menu, pick(rows)]);
        }
        break;
      }
      case 29: {
        const presses = [
          ...both
            .barPressable("id")
            .filter((one) => one === "primary" || /^(un|re)do$/.test(one)),
          ...both.barPressable("key").map((one) => `key:${one}`),
          ...both.barPressable("opens").map((one) => `opens:${one}`)
        ];
        const one = pick(presses.length > 0 ? presses : [""]);
        const [kind = "id", ...rest] = one.split(":");
        if (one !== "") {
          const id = rest.join(":");
          await both.presses(
            kind === "key" || kind === "opens"
              ? ["bar", kind, id]
              : ["bar", "id", kind]
          );
        }
        break;
      }
      case 30: {
        const isReadOnly = below(5) === 0;
        await both.does("is read only", (screen) => {
          screen["readOnly"] = isReadOnly;
        });
        break;
      }
      default:
        await (below(4) === 0
          ? both.opens(sentTo())
          : both.does("closes what is said", (screen) => {
              screen.leave();
            }));
    }
  }
  await both.settles();
  both.met.forEach((what) => met.set(what, (met.get(what) ?? 0) + 1));
}

const MADE_UP = [
  {
    kind: "made-up visits",
    visit: madeUp,
    visits: VISITS,
    reached: REACHED,
    onPurpose: ON_PURPOSE
  },
  {
    kind: "made-up visits to work by hand",
    // Each draws the elective open over a whole board, many times over.
    visits: Math.ceil(VISITS / 6),
    visit: byHand,
    // The rest by the chosen steps above.
    reached: ["Moved", "Locked", "Unlocked", "Undone", "Redone", "placed."],
    onPurpose: BY_HAND_ON_PURPOSE
  },
  {
    kind: "made-up visits to Clear",
    visit: clears,
    visits: Math.ceil(VISITS / 2),
    reached: [
      ...[
        "Clear open",
        "cleared",
        "seats gone",
        "some left",
        "left while it is sent"
      ],
      ...["Nothing was cleared.", "Couldn't draw the season."],
      ...["Something changed since", "still being worked on", "can't tell"]
    ],
    onPurpose: CLEAR_ON_PURPOSE
  }
];
for (const { kind, visit, visits, reached, onPurpose = {} } of MADE_UP) {
  it(`the same in ${String(visits)} ${kind}, from ${String(FROM)}`, async (t) => {
    t.mock.method(console, "error", () => undefined);
    t.mock.method(console, "warn", () => undefined);
    const met = new Map<string, number>();
    for (const [what, visitIt] of Object.entries(onPurpose)) {
      const both = await visitIt();
      assert.ok(both.met.has(what), `the visit on purpose had no: ${what}`);
      met.set(what, 1);
    }
    for (let seed = FROM; seed < FROM + visits; seed += 1) {
      try {
        await visit(seed, met);
      } catch (error) {
        throw new Error(`visit ${String(seed)}`, { cause: error });
      }
    }
    t.diagnostic(
      [...met].map(([what, n]) => `${what}: ${String(n)}`).join(", ")
    );
    if (VISITS >= 300) {
      reached.forEach((what) => {
        assert.ok(met.has(what), `no visit had: ${what}`);
      });
    }
  });
}
