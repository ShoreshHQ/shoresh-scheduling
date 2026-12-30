import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";
import { flush } from "test-support/flush";

// Greg, 2026-12-28: "Yes, remove them". Elective Seats draws no dot but the green button's "changed
// since it was final"; a problem is still shown (CORE-6.1), in the Build menu's lists and in the
// spoken names. Synthetic data only.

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
const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const all = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
async function render(view) {
  seatsSetup.mockResolvedValue({ runs: [runView().run] });
  openRun.mockResolvedValue(view);
  const element = createElement("c-elective-seats", { is: ElectiveSeats });
  element.terms = buildTerms([
    { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
  ]);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}
/** Every dot drawn: a mark in a cell, a heading or a notice, and a menu's own (but the green button's). */
const dots = (element) => [
  ...all(element, ".scheduler-look-mark"),
  ...all(element, "c-rail-pop, c-rail-sub").filter(
    (one) => one.mark && one.dataset.id !== "primary"
  )
];

// A seat on Monday for Archery beyond its two, so it is over; Ceramics is not confirmed, so a lock there
// no longer applies; Pottery's minimum is not met; a camper has no bunk, another has no seat on Tuesday.
function troubled() {
  const view = assignedView();
  const extra = seat("x1", "c3", MONDAY, "o1");
  const lock = seat("x9", "c4", TUESDAY, "o4", { locked: true });
  return { ...view, seats: [...view.seats, extra, lock] };
}

describe("CORE-6.14: no dot but Finalize's", () => {
  it("By offering, with a cell over its seats, below its minimum and dropped, draws no dot", async () => {
    const view = troubled();
    view.dropped = JSON.stringify([
      { t: `${MONDAY}|b1|d1`, a: "a3", h: 2, m: 3 }
    ]);
    const element = await render(view);
    expect($(element, "button[data-cell]")).not.toBeNull();
    expect(all(element, '[data-id="stray"]').length).toBeGreaterThan(0);
    expect(dots(element)).toEqual([]);
    // Said in words, to a reader, and in the Build menu's Why.
    const names = all(element, "button[data-cell]").map((one) =>
      one.getAttribute("aria-label")
    );
    expect(names.some((name) => /over its/i.test(name))).toBe(true);
    const heads = all(
      element,
      'c-rail-sub[data-id="why"] .scheduler-pop-head'
    ).map((one) => one.textContent.trim());
    expect(heads.some((head) => /over/.test(head))).toBe(true);
    expect(heads.some((head) => /below minimum/.test(head))).toBe(true);
    expect($(element, 'c-rail-pop[data-id="build-menu"]').alternativeText).toBe(
      "Build, needs a look"
    );
  });

  it("By camper, with a camper in no bunk and one with no seat, draws no dot", async () => {
    const element = await render(troubled());
    $(element, 'button[data-view="camper"]').click();
    await flush();
    expect($(element, '[data-id="no-bunk"]')).not.toBeNull();
    expect(all(element, ".empty-slot").length).toBeGreaterThan(0);
    expect(dots(element)).toEqual([]);
  });

  it("the pop-out draws no dot on an elective over its seats, nor on one that is not", async () => {
    const element = await render(troubled());
    $(element, "button[data-cell]:not([disabled])").click();
    await flush();
    const popOut = $(element, "c-elective-time");
    expect(popOut).not.toBeNull();
    expect(
      popOut.shadowRoot.querySelectorAll(".scheduler-look-mark")
    ).toHaveLength(0);
  });

  it("the green button keeps its dot when the schedule changed since the seats were assigned", async () => {
    const element = await render(assignedView({ scheduleChanged: true }));
    expect($(element, 'c-rail-pop[data-id="primary"]').mark).toBe(true);
    expect(dots(element)).toEqual([]);
  });
});
