// Assign seats while the seat engine takes its time (place.js): what is pressed, opened or left
// meanwhile, an engine that fails, and the request the screen sends, whole. Names are made up.
import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import { buildTerms } from "c/terms";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import { flush } from "test-support/flush";
import { nsRecord } from "test-support/namespace";
import { placeSeats } from "../place";
import { planSeats } from "../seats";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/ElectiveSeatsController.seatsSetup", () => apex(), {
  virtual: true
});
jest.mock("@salesforce/apex/ElectiveSeatsController.openRun", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/ElectiveSeatsController.assignSeats",
  () => apex(),
  { virtual: true }
);
jest.mock("@salesforce/apex/ElectiveSeatsController.changeSeat", () => apex(), {
  virtual: true
});
jest.mock("../place", () => ({ placeSeats: jest.fn() }));

const engine = jest.requireActual("../place").placeSeats;
const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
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
    sets: [
      { Id: "e1", Name: "Chugim" },
      { Id: "e2", Name: "Swim" }
    ],
    offerings: [],
    linkedChoices: []
  },
  labels: []
};
const CAMP_WORDS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Seats", singular: "Spot", plural: "Spots", isCustom: true },
  { term: "TimeBlock", singular: "Perek", plural: "Perakim", isCustom: true }
];

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
function text(node) {
  return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
}
const primary = (element) => $(element, '[data-id="primary"]');
const said = (element) => text($(element, '[data-id="error"]'));

async function render({ view = runView(), words = [] } = {}) {
  seatsSetup.mockResolvedValue({ runs: [runView().run] });
  openRun.mockResolvedValue(view);
  const element = createElement("c-elective-seats", { is: ElectiveSeats });
  element.terms = buildTerms(words);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}

let answer;
let fail;
const sent = () => {
  expect(assignSeats).toHaveBeenCalledTimes(1);
  return JSON.parse(assignSeats.mock.calls[0][0].request);
};

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  placeSeats.mockImplementation(
    (input) =>
      new Promise((resolve, reject) => {
        answer = async () => {
          resolve(await engine(input));
          await flush();
          await flush();
        };
        fail = async (error) => {
          reject(error);
          await flush();
          await flush();
        };
      })
  );
  assignSeats.mockResolvedValue(assignedView());
  changeSeat.mockResolvedValue(assignedView());
});
afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("Assign seats, while the engine is waited for", () => {
  it("asks and saves once, however often it is pressed, and holds its button until the save ends", async () => {
    let saved;
    assignSeats.mockReturnValue(
      new Promise((resolve) => {
        saved = resolve;
      })
    );
    const element = await render();
    const held = () => primary(element).disabled;
    expect(held()).toBe(false);
    primary(element).click();
    primary(element).click();
    await flush();
    expect(held()).toBe(true);
    // As a press that got past the button would.
    primary(element).dispatchEvent(new CustomEvent("click"));
    await answer();
    expect(held()).toBe(true);
    primary(element).dispatchEvent(new CustomEvent("click"));
    expect(placeSeats).toHaveBeenCalledTimes(1);
    expect(sent().runId).toBe("r1");
    saved(assignedView());
    await flush();
    await flush();
    expect(held()).toBe(false);
    expect(text($(element, '[data-id="status"]'))).toBe("3 of 4 placed.");
  });

  it("holds a lock and a move by hand off until it is done", async () => {
    const element = await render({ view: assignedView() });
    $(element, "button[data-cell]").click();
    await flush();
    const byHand = () => [
      ...$(element, "c-elective-time").shadowRoot.querySelectorAll(
        '[data-id="lock"]'
      )
    ];
    expect(byHand().length).toBeGreaterThan(1);
    expect(byHand().some((one) => one.disabled)).toBe(false);
    $(element, '[data-id="assign-again"]').click();
    await flush();
    expect(byHand().every((one) => one.disabled)).toBe(true);
    byHand().forEach((one) => one.dispatchEvent(new CustomEvent("click")));
    await flush();
    expect(changeSeat).not.toHaveBeenCalled();
    await answer();
    expect(sent().revision).toBe(2);
    expect(byHand().some((one) => one.disabled)).toBe(false);
  });

  it.each([
    ["another week is opened", (element) => element.openWeek("w2", "e1")],
    ["another elective is opened", (element) => element.openWeek("w1", "e2")],
    ["the screen is left", (element) => element.remove()]
  ])("saves the run it was pressed on when %s", async (_when, go) => {
    const element = await render();
    primary(element).click();
    await flush();
    openRun.mockResolvedValue(runView({ revision: 9 }));
    go(element);
    await flush();
    await answer();
    const { runId, revision, seats } = sent();
    expect([runId, revision]).toEqual(["r1", 1]);
    expect(seats.length).toBeGreaterThan(0);
    // Its seats are never shown on what is open now.
    expect($(element, '[data-id="by-offering"] .filled')).toBeNull();
    expect($(element, '[data-id="assign-again"]')).toBeNull();
    expect($(element, '[data-id="not-placed"]')).toBeNull();
  });

  it("says they weren't assigned when the engine fails, and frees the button", async () => {
    const element = await render();
    primary(element).click();
    await flush();
    await fail(new Error("the engine broke"));
    expect(assignSeats).not.toHaveBeenCalled();
    expect(said(element)).toMatch(/^Seats weren't assigned\./);
    expect(said(element)).not.toMatch(/can't tell/);
    expect(primary(element).disabled).toBe(false);
    primary(element).click();
    await flush();
    await answer();
    expect(sent().runId).toBe("r1");
  });

  it("names the run whose engine failed once another week is open", async () => {
    const element = await render();
    primary(element).click();
    await flush();
    element.openWeek("w2", "e1");
    await flush();
    await fail(new Error("the engine broke"));
    expect(said(element)).toMatch(/^Chugim · Week 1: Seats weren't assigned\./);
  });
});

describe("what Assign seats sends", () => {
  /** Locks, a linked choice, days and periods as a sheet writes them, and one that can't run. */
  const everything = () => {
    const { campers } = runView();
    const [maya, ari, eli, bea] = campers;
    return runView({
      revision: 4,
      assigned: true,
      linkedChoices: [
        {
          id: "lc1",
          name: "Drama both days",
          offeringId: "o2",
          appliesTo: "All",
          divisionIds: [],
          periods: [
            { weekday: "Monday", blockId: "b1" },
            { weekday: "Tuesday", blockId: "b1" }
          ]
        }
      ],
      campers: [
        {
          ...maya,
          choices: JSON.stringify([
            { n: "Drama both days", a: "a2", l: "lc1", r: 1, k: "ranked" }
          ])
        },
        ari,
        {
          ...eli,
          choices: JSON.stringify([
            { n: "Archery", a: "a1", k: "cell", d: "Monday", p: "Period 1" },
            { n: "Pottery", a: "a3", k: "cell", d: "Friday", p: "Period 9" }
          ])
        },
        bea
      ],
      seats: [
        seat("x1", "c2", MONDAY, "o1", { locked: true, byHand: true }),
        seat("x2", "c4", TUESDAY, "o2", { locked: true }),
        seat("x3", "c1", MONDAY, "o3")
      ]
    });
  };

  it("is what the connector's would be, whole", async () => {
    const element = await render({ view: everything(), words: CAMP_WORDS });
    const again = $(element, '[data-id="assign-again"]') || primary(element);
    again.click();
    await flush();
    await answer();
    const request = sent();
    expect(request).toEqual(planSeats(everything(), buildTerms(CAMP_WORDS)));
    // And it has some of each, so that nothing left out goes unseen.
    const { runId, revision, seats, dropped } = request;
    expect([runId, revision]).toEqual(["r1", 4]);
    expect(seats.length).toBeGreaterThan(3);
    expect(
      seats.filter((one) => one.linkedChoiceId === "lc1").map((one) => one.day)
    ).toEqual([MONDAY, TUESDAY]);
    expect(dropped.length).toBeGreaterThan(0);
    // A locked seat stays as it is, so it is never sent.
    const sentAt = seats.map((one) => `${one.camperId} ${one.day}`);
    expect(sentAt).not.toContain(`c2 ${MONDAY}`);
    expect(sentAt).not.toContain(`c4 ${TUESDAY}`);
  });
});
