// Roots where its elective seats come after its table (seats.js), as on a page that counts them itself.
// Names are made up.
import { createElement } from "lwc";
import Roots from "c/roots";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import getTable from "@salesforce/apex/RootsController.getTable";
import { flush } from "test-support/flush";
import { showWithSeats } from "../seats";

jest.mock(
  "@salesforce/apex/RootsController.getTable",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock("../seats", () => ({ showWithSeats: jest.fn() }));

const setupOf = (Id) => ({
  season: { Id, Name: "Summer 2026" },
  labels: [],
  weeks: [{ Id: "w1", Name: "Week 1" }],
  programs: [],
  locations: [],
  activities: []
});
const TABLE = {
  shownWeekId: "w1",
  builtWeekIds: ["w1"],
  latestVersion: { name: "Friday swap", weekId: "w1", savedAt: "2026-07-09" }
};
const SEATS = { seats: [{ name: "Archery", seats: 12, taken: 9 }] };

let element;
beforeEach(async () => {
  showWithSeats.mockReset();
  getTable.mockResolvedValue(TABLE);
  element = createElement("c-roots", { is: Roots });
  element.setup = nsRecord(setupOf("s1"));
  element.terms = buildTerms([]);
  element.problems = [];
  element.active = true;
  document.body.appendChild(element);
  await flush();
});
afterEach(() => {
  document.body.removeChild(element);
});
const wordsOn = (key) =>
  [
    ...element.shadowRoot
      .querySelector(`[data-card="${key}"] c-roots-glimpse`)
      .shadowRoot.querySelectorAll("text")
  ].map((one) => one.textContent.trim());

it("draws the schedules at once, then the seats, or says on their card that they couldn't be read", async () => {
  const [[season, table, show]] = showWithSeats.mock.calls;
  expect([season, table]).toEqual(["s1", TABLE]);
  show(table);
  await flush();
  expect(wordsOn("schedules").join()).toContain("Friday swap");
  expect(wordsOn("electiveSeats")).toEqual([]);
  show({ ...table, ...SEATS });
  await flush();
  expect(wordsOn("electiveSeats")).toContain("Archery");
  show({ ...table, seatsUnread: true });
  await flush();
  expect(wordsOn("electiveSeats")).toEqual(["Couldn't be read"]);
  expect(wordsOn("schedules").join()).toContain("Friday swap");
});

it("never shows seats that come once another season is open", async () => {
  const [[, table, show]] = showWithSeats.mock.calls;
  show(table);
  element.setup = nsRecord(setupOf("s2"));
  await flush();
  expect(showWithSeats).toHaveBeenCalledTimes(2);
  show({ ...table, ...SEATS });
  await flush();
  expect(wordsOn("electiveSeats")).toEqual([]);
});

it("in Salesforce, shows the table once, with the seats in it", () => {
  const own = jest.requireActual("../seats");
  const show = jest.fn();
  own.showWithSeats("s1", { ...TABLE, ...SEATS }, show);
  expect(show.mock.calls).toEqual([[{ ...TABLE, ...SEATS }]]);
});
