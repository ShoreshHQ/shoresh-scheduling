// Undo and Redo on Elective Seats (ELECT-5.16): moves and locks made by hand here, taken back as
// they were, in one save. The server is a small one of our own that keeps the seats. Names are made up.
import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { MONDAY, TUESDAY, assignedView, seat } from "./data/run";
import { flush } from "test-support/flush";

const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [{ Id: "w1", Name: "Week 1" }],
  programs: [{ program: { Id: "p1", Name: "Main" }, divisions: [] }],
  schedules: [
    {
      Id: "s1",
      Program__c: "p1",
      Week__c: "w1",
      Status__c: "Draft",
      Origin__c: "Manual"
    }
  ],
  electives: {
    sets: [{ Id: "e1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  },
  labels: []
};
const CHANGED =
  "These seats have changed since you opened them. Reload the page to see them.";
const ARCHERY_MONDAY = "2027-07-05|b1|d1|o1";

let kept;
const view = () => assignedView(JSON.parse(JSON.stringify(kept)));
const at = (camperId, day = MONDAY) =>
  kept.seats.find((s) => s.camperId === camperId && s.day === day);
/** As the server does it (ElectiveSeatChange). */
function serve({ request }) {
  const { revision, camperId, day, offeringId, locked, putBack } =
    JSON.parse(request);
  if (revision !== kept.revision)
    return Promise.reject({ body: { message: CHANGED } });
  const others = kept.seats.filter((s) => s !== at(camperId, day));
  const now = at(camperId, day) || seat(`n${camperId}`, camperId, day, null);
  let next;
  if (putBack) {
    if (putBack.offeringId) next = { ...now, ...putBack };
  } else if (offeringId)
    next = {
      ...now,
      offeringId,
      locked: true,
      byHand: true,
      linkedChoiceId: null
    };
  else next = { ...now, locked, byHand: false };
  kept = {
    revision: revision + 1,
    seats: next ? [...others, next] : others
  };
  return Promise.resolve(view());
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const text = (node) => node?.textContent.replace(/\s+/g, " ").trim() ?? null;
const popOut = (element) => $(element, "c-elective-time");
const within = (element, selector) =>
  popOut(element).shadowRoot.querySelector(selector);
const status = (element) => text($(element, '[data-id="status"]'));
const lastSent = () => JSON.parse(changeSeat.mock.lastCall[0].request);
/** What Undo and Redo say they would do; "Undo" alone when there is nothing to. */
const offers = (element) =>
  ["undo", "redo"].map((id) => {
    const row = $(element, `[data-id="${id}"]`);
    return row.disabled ? null : row.getAttribute("aria-label");
  });

async function render(more = {}) {
  seatsSetup.mockResolvedValue({ runs: [view().run] });
  openRun.mockImplementation(() => Promise.resolve(view()));
  const element = createElement("c-elective-seats", { is: ElectiveSeats });
  element.terms = buildTerms([]);
  Object.assign(element, more);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}
async function press(element, id) {
  $(element, `[data-id="${id}"]`).click();
  await flush();
}
async function open(element) {
  $(element, `button[data-cell="${ARCHERY_MONDAY}"]`).click();
  await flush();
}
async function close(element) {
  within(element, '[data-id="close"]').click();
  await flush();
}
async function lock(element, camper) {
  within(element, `[data-id="lock"][data-camper="${camper}"]`).click();
  await flush();
}
async function move(element, camper, offering) {
  within(element, `[data-id="name"][data-camper="${camper}"]`).click();
  await flush();
  within(element, "c-asked-for").dispatchEvent(new CustomEvent("move"));
  await flush();
  within(element, `[data-id="tile"][data-to="${offering}"]`).click();
  await flush();
}
async function key(node, name, more = { metaKey: true }) {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...more
  });
  node.dispatchEvent(event);
  await flush();
  return event;
}

beforeEach(() => {
  const { revision, seats } = assignedView();
  kept = { revision, seats };
  changeSeat.mockImplementation(serve);
});
afterEach(() => {
  while (document.body.firstChild)
    document.body.removeChild(document.body.firstChild);
  jest.clearAllMocks();
});

it("a move taken back, in one save: the old seat, its lock as it was; and made again", async () => {
  kept.seats[0].linkedChoiceId = "l1";
  const element = await render();
  expect(offers(element)).toEqual([null, null]);
  await open(element);
  await move(element, "c1", "o2");
  expect(offers(element)).toEqual([
    "Undo: Moved Maya Fernwood to Drama · Mon 12:30",
    null
  ]);
  await close(element);
  await press(element, "undo");
  expect(lastSent()).toEqual({
    runId: "r1",
    revision: 3,
    camperId: "c1",
    day: MONDAY,
    blockId: "b1",
    putBack: {
      offeringId: "o1",
      locked: false,
      byHand: false,
      linkedChoiceId: "l1"
    }
  });
  expect(changeSeat).toHaveBeenCalledTimes(2);
  expect(at("c1")).toMatchObject({ offeringId: "o1", locked: false });
  expect(status(element)).toBe(
    "Undone: Moved Maya Fernwood to Drama · Mon 12:30"
  );
  expect(element.shadowRoot.activeElement?.dataset.id).toBe("edit-menu");
  expect(offers(element)).toEqual([
    null,
    "Redo: Moved Maya Fernwood to Drama · Mon 12:30"
  ]);
  await press(element, "redo");
  expect(at("c1")).toMatchObject({
    offeringId: "o2",
    locked: true,
    byHand: true,
    linkedChoiceId: null
  });
  expect(status(element)).toBe(
    "Redone: Moved Maya Fernwood to Drama · Mon 12:30"
  );
});

it("an unlock taken back is the padlock alone again, never a move by hand", async () => {
  Object.assign(kept.seats[0], { locked: true, byHand: false });
  const element = await render();
  await open(element);
  await lock(element, "c1");
  expect(at("c1").locked).toBe(false);
  await close(element);
  await press(element, "undo");
  expect(lastSent().putBack).toMatchObject({ locked: true, byHand: false });
  expect(at("c1")).toMatchObject({ locked: true, byHand: false });
});

it("a camper who had no seat has none again", async () => {
  kept.seats = kept.seats.filter((s) => s !== at("c1"));
  const element = await render();
  await open(element);
  await move(element, "c1", "o1");
  expect(at("c1").offeringId).toBe("o1");
  await press(element, "undo");
  expect(lastSent().putBack).toEqual({
    offeringId: null,
    locked: false,
    byHand: false,
    linkedChoiceId: null
  });
  expect(at("c1")).toBeUndefined();
  await press(element, "redo");
  expect(at("c1")).toMatchObject({ offeringId: "o1", locked: true });
});

it("locks too, one at a time, the last first; a new change leaves nothing to redo", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  await lock(element, "c2");
  expect(offers(element)[0]).toBe("Undo: Unlocked Ari Brookfield · Mon 12:30");
  await press(element, "undo");
  // By hand it was, and by hand it is again.
  expect(at("c2")).toMatchObject({ locked: true, byHand: true });
  await press(element, "undo");
  expect(at("c1").locked).toBe(false);
  expect(offers(element)[0]).toBeNull();
  await lock(element, "c1");
  expect(offers(element)[1]).toBeNull();
});

it("a lock that no longer applies, unlocked, is locked again", async () => {
  kept.seats = [
    ...kept.seats.filter((s) => s.day === MONDAY),
    seat("x9", "c3", TUESDAY, "o4", { locked: true })
  ];
  const element = await render();
  $(element, '[data-id="stray"] button').click();
  await flush();
  expect(offers(element)[0]).toBe("Undo: Unlocked Eli Marblecrest");
  await press(element, "undo");
  expect(at("c3", TUESDAY).locked).toBe(true);
});

it("someone else's change since: refused in words, nothing changed, and it stays to be tried", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  await close(element);
  kept.revision++;
  await press(element, "undo");
  expect(at("c1").locked).toBe(true);
  expect(text($(element, '[data-id="error"]'))).toBe(
    `That seat wasn't changed. ${CHANGED}`
  );
  expect(offers(element)[0]).toBe("Undo: Locked Maya Fernwood · Mon 12:30");
  await press(element, "undo");
  expect(changeSeat).toHaveBeenCalledTimes(3);
});

/** Archery is taken off Monday in setup, with nobody's seat changed: a seat there is refused. */
function archeryIsGoneOnMonday() {
  const { times } = view();
  times.find(({ day }) => day === MONDAY).offeringIds = ["o2", "o3"];
  openRun.mockImplementation(() => Promise.resolve({ ...view(), times }));
  changeSeat.mockImplementation((sent) => {
    const { day, putBack } = JSON.parse(sent.request);
    return day === MONDAY && putBack.offeringId === "o1"
      ? Promise.reject({
          body: { message: "A seat is in something not offered then." }
        })
      : serve(sent);
  });
}
const GONE = "That seat wasn't changed. Archery isn't offered then any more.";
const said = (element) => text($(element, '[data-id="error"]'));

it("back to an elective not offered then any more: said, and the next press reaches the one before", async () => {
  const element = await render();
  await open(element);
  const other = kept.seats.find(
    (s) => s.day === MONDAY && s.offeringId !== "o1"
  ).camperId;
  await close(element);
  $(element, 'button[data-cell="2027-07-05|b1|d1|o2"]').click();
  await flush();
  const first = at(other).locked;
  await lock(element, other);
  await close(element);
  await open(element);
  await move(element, "c1", "o3");
  await close(element);
  archeryIsGoneOnMonday();
  await press(element, "undo");
  expect(said(element)).toBe(GONE);
  expect(at("c1").offeringId).toBe("o3");
  await press(element, "undo");
  expect(said(element)).toBeNull();
  expect(at(other).locked).toBe(first);
  expect(offers(element)[0]).toBeNull();
});

it("back to an elective closed that week since (ELECT-4.13): said as not offered, though its time still lists it", async () => {
  const element = await render();
  await open(element);
  await move(element, "c1", "o3");
  await close(element);
  openRun.mockImplementation(() =>
    Promise.resolve({ ...view(), closedOfferingIds: ["o1"] })
  );
  changeSeat.mockRejectedValueOnce({
    body: { message: "A seat is in something closed." }
  });
  await press(element, "undo");
  expect(said(element)).toBe(GONE);
  expect(at("c1").offeringId).toBe("o3");
});

it("ELECT-5.12: refused once Week 2 is opened, it still says why, naming Week 1's seats", async () => {
  const element = await render();
  await open(element);
  await move(element, "c1", "o3");
  await close(element);
  element.setup = nsRecord({
    ...SETUP,
    weeks: [...SETUP.weeks, { Id: "w2", Name: "Week 2" }],
    schedules: [
      ...SETUP.schedules,
      { ...SETUP.schedules[0], Id: "s2", Week__c: "w2" }
    ]
  });
  const two = { ...view().run, id: "r2", weekId: "w2", scheduleId: "s2" };
  seatsSetup.mockResolvedValue({ runs: [view().run, two] });
  await flush();
  const readAfter = { ...view(), closedOfferingIds: ["o1"] };
  openRun.mockImplementation(({ runId }) => {
    const isWeekTwo = runId === "r2";
    return isWeekTwo ? new Promise(() => {}) : Promise.resolve(readAfter);
  });
  let refuse;
  changeSeat.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      refuse = reject;
    })
  );
  await press(element, "undo");
  element.openWeek("w2", "e1");
  await flush();
  refuse({ body: { message: "A seat is in something closed." } });
  await flush();
  expect(said(element)).toBe(`${view().run.name}: ${GONE}`);
});

it("an earlier change to the same seat is refused, and says why, every time", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  await lock(element, "c1");
  await move(element, "c1", "o3");
  await close(element);
  archeryIsGoneOnMonday();
  await press(element, "undo");
  expect(said(element)).toBe(GONE);
  const sent = changeSeat.mock.calls.length;
  const refusedAgain = async () => {
    await press(element, "undo");
    expect(said(element)).toBe(
      "That seat wasn't changed. It was changed again later, and that change can't be undone."
    );
    expect(offers(element)[0]).toBe("Undo: Unlocked Maya Fernwood · Mon 12:30");
  };
  await refusedAgain();
  await refusedAgain();
  expect(changeSeat).toHaveBeenCalledTimes(sent);
  expect(at("c1").offeringId).toBe("o3");
});

it("changed again later, said over an earlier refusal: its Assign Again goes with it", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  await move(element, "c1", "o3");
  await close(element);
  archeryIsGoneOnMonday();
  await press(element, "undo");
  finalizeRun.mockRejectedValueOnce({
    body: { message: "Schedule changed. Assign Again first." }
  });
  $(element, 'c-rail-pop[data-id="primary"]').dispatchEvent(
    new CustomEvent("select", { detail: { value: "finalize" } })
  );
  await flush();
  expect($(element, '[data-id="error-action"]')).not.toBeNull();
  await press(element, "undo");
  expect(said(element)).toMatch(/It was changed again later/);
  expect($(element, '[data-id="error-action"]')).toBeNull();
});

it("no answer, with the elective still offered: the change stays to be tried", async () => {
  const element = await render();
  await open(element);
  await move(element, "c3", "o3");
  await close(element);
  changeSeat.mockImplementationOnce(() =>
    Promise.reject({ body: { message: "No answer." } })
  );
  await press(element, "undo");
  expect(offers(element)[0]).toMatch(/^Undo: Moved Eli Marblecrest/);
  await press(element, "undo");
  expect(offers(element)[0]).toBeNull();
});

it("a lock taken back where its elective isn't offered then: no answer is not a reason to pass it over", async () => {
  kept.seats = [
    ...kept.seats.filter((s) => s.day === MONDAY),
    seat("x9", "c3", TUESDAY, "o4", { locked: true })
  ];
  const element = await render();
  $(element, '[data-id="stray"] button').click();
  await flush();
  changeSeat.mockRejectedValueOnce({ body: { message: "No answer." } });
  await press(element, "undo");
  expect(offers(element)[0]).toBe("Undo: Unlocked Eli Marblecrest");
});

it("back to a linked choice changed since in setup: said, and passed over", async () => {
  kept.seats[0].linkedChoiceId = "l1";
  const element = await render();
  await open(element);
  await move(element, "c1", "o2");
  await close(element);
  changeSeat.mockRejectedValue({ body: { message: "It doesn't match." } });
  const linked = (weekday) =>
    openRun.mockResolvedValue({
      ...view(),
      linkedChoices: [
        {
          id: "l1",
          name: "Archery Twice",
          offeringId: "o1",
          appliesTo: "All",
          divisionIds: [],
          periods: [{ weekday, blockId: "b1" }]
        }
      ]
    });
  linked("Monday");
  await press(element, "undo");
  expect(offers(element)[0]).toMatch(/^Undo: Moved Maya/);
  linked("Tuesday");
  await press(element, "undo");
  expect(said(element)).toBe(
    "That seat wasn't changed. Archery isn't linked the same way any more."
  );
  expect(offers(element)[0]).toBeNull();
});

it("someone else's change since comes first, whatever setup says now", async () => {
  const element = await render();
  await open(element);
  await move(element, "c1", "o3");
  await close(element);
  archeryIsGoneOnMonday();
  kept.revision++;
  changeSeat.mockImplementation(serve);
  await press(element, "undo");
  expect(said(element)).toBe(`That seat wasn't changed. ${CHANGED}`);
  expect(offers(element)[0]).toMatch(/^Undo: Moved Maya/);
});

it("a Redo refused stays to be tried too", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  await press(element, "undo");
  kept.revision++;
  await press(element, "redo");
  expect(offers(element)).toEqual([
    null,
    "Redo: Locked Maya Fernwood · Mon 12:30"
  ]);
});

it("seats read again as someone else left them: nothing to take back, then or later", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  kept.revision++;
  element.setup = nsRecord({ ...SETUP });
  await flush();
  expect(offers(element)).toEqual([null, null]);
  await open(element);
  await lock(element, "c3");
  await press(element, "undo");
  expect(offers(element)[0]).toBeNull();
});

it("read again as they were left, the last change can still be taken back", async () => {
  const element = await render();
  await open(element);
  await lock(element, "c1");
  element.setup = nsRecord({ ...SETUP });
  await flush();
  await press(element, "undo");
  expect(at("c1").locked).toBe(false);
});

it("final seats, or a season kept as it was, have no Edit", async () => {
  const element = await render();
  expect($(element, '[data-id="edit-menu"]').label).toBe("Edit");
  const old = await render({ readOnly: true });
  expect($(old, '[data-id="edit-menu"]')).toBeNull();
  const { run } = view();
  openRun.mockResolvedValue({ ...view(), run: { ...run, status: "Final" } });
  element.setup = nsRecord({ ...SETUP });
  await flush();
  expect($(element, '[data-id="edit-menu"]')).toBeNull();
});

describe("the keys", () => {
  const shown = (yes) =>
    jest
      .spyOn(Element.prototype, "getClientRects")
      .mockReturnValue(yes ? [{}] : []);
  afterEach(() => jest.restoreAllMocks());

  it("undo and redo from anywhere in the screen, the pop-out too", async () => {
    const element = await render();
    await open(element);
    await lock(element, "c1");
    const name = within(element, '[data-id="name"][data-camper="c1"]');
    const pressed = await key(name, "z");
    expect(pressed.defaultPrevented).toBe(true);
    expect(at("c1").locked).toBe(false);
    expect(element.shadowRoot.activeElement?.dataset.id).toBe("time");
    await key(name, "z", { metaKey: true, shiftKey: true });
    expect(at("c1").locked).toBe(true);
  });

  it("in the pop-out's search they are the search's own", async () => {
    const element = await render();
    await open(element);
    await lock(element, "c1");
    const pressed = await key(within(element, '[data-id="search"]'), "z");
    expect(pressed.defaultPrevented).toBe(false);
    expect(changeSeat).toHaveBeenCalledTimes(1);
  });

  it("with nothing focused, only while this screen is shown", async () => {
    const element = await render();
    await open(element);
    await lock(element, "c1");
    await close(element);
    shown(false);
    await key(document.body, "z");
    expect(at("c1").locked).toBe(true);
    shown(true);
    await key(document.body, "z");
    expect(at("c1").locked).toBe(false);
    document.body.removeChild(element);
    await key(document.body, "z", { metaKey: true, shiftKey: true });
    expect(changeSeat).toHaveBeenCalledTimes(2);
  });

  it("one press while a save is on its way is one Undo", async () => {
    const element = await render();
    await open(element);
    await lock(element, "c1");
    await lock(element, "c3");
    const cell = $(element, `button[data-cell="${ARCHERY_MONDAY}"]`);
    key(cell, "z");
    await key(cell, "z");
    expect(changeSeat).toHaveBeenCalledTimes(3);
    expect(at("c1").locked).toBe(true);
  });
});
