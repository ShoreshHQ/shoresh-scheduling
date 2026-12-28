// A download or Print Rosters asked of Week 1 and answered once Roots has opened Week 2 (ELECT-5.12):
// the file is still the one that was asked for, but what is said of it is said naming its own seats, over
// nothing that is said already, and the cursor stays where it is on the week on screen.
import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import runDownload from "@salesforce/apex/ElectiveSeatsController.runDownload";
import { downloadWorkbook } from "c/download";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { assignedView } from "./data/run";
import { finalDownload, finalView } from "./data/download";

jest.mock("c/download", () => ({
  ...jest.requireActual("c/download"),
  downloadWorkbook: jest.fn(() => Promise.resolve())
}));

const schedule = (Id, Week__c) => ({
  Id,
  Week__c,
  Program__c: "p1",
  Status__c: "Published",
  Origin__c: "Manual"
});
const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" }
  ],
  programs: [{ program: { Id: "p1", Name: "Main" }, divisions: [] }],
  schedules: [schedule("s1", "w1"), schedule("s2", "w2")],
  electives: {
    sets: [{ Id: "e1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  },
  activities: [],
  labels: []
};
const ONE = finalView().run;
const TWO = {
  ...ONE,
  id: "r2",
  name: "Chugim · Week 2",
  weekId: "w2",
  scheduleId: "s2",
  status: "Committed"
};
const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const held = (mock) => {
  const answer = {};
  mock.mockReturnValueOnce(
    new Promise((resolve, reject) => Object.assign(answer, { resolve, reject }))
  );
  return answer;
};
const choose = async (element, value) => {
  $(element, 'c-rail-pop[data-id="primary"]').dispatchEvent(
    new CustomEvent("select", { detail: { value } })
  );
  await flush();
};

/** Week 1 final and on screen, a download of it asked and not answered, then Roots opens Week 2. */
async function askedThenWeekTwo(value) {
  seatsSetup.mockResolvedValue({ runs: [ONE, TWO] });
  openRun.mockResolvedValue(finalView());
  const element = createElement("c-elective-seats", { is: ElectiveSeats });
  element.terms = buildTerms([]);
  element.opening = { weekId: "w1", setId: "e1" };
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  const answer = held(runDownload);
  await choose(element, value);
  openRun.mockResolvedValue(assignedView({ run: TWO }));
  element.openWeek("w2", "e1");
  await flush();
  const cell = $(element, "button[data-cell]");
  cell.focus();
  return { element, answer, cell };
}

/** Week 1 final and on screen, a file or the rosters asked of it and not answered yet. */
async function askedOnly(value) {
  seatsSetup.mockResolvedValue({ runs: [ONE, TWO] });
  openRun.mockResolvedValue(finalView());
  const element = createElement("c-elective-seats", { is: ElectiveSeats });
  element.terms = buildTerms([]);
  element.opening = { weekId: "w1", setId: "e1" };
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  const answer = held(runDownload);
  await choose(element, value);
  return { element, answer };
}

afterEach(() => {
  while (document.body.firstChild)
    document.body.removeChild(document.body.firstChild);
  jest.resetAllMocks();
});

describe("a file asked of a week that has gone from the screen", () => {
  it("ELECT-5.12: is made, and said naming Week 1, with the cursor where it was on Week 2", async () => {
    const { element, answer, cell } = await askedThenWeekTwo("rosters");
    answer.resolve(finalDownload());
    await flush();
    await flush();
    expect(downloadWorkbook).toHaveBeenCalledTimes(1);
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Chugim · Week 1: Downloaded Chugim Week 1 rosters.xlsx."
    );
    expect(element.shadowRoot.activeElement === cell).toBe(true);
  });

  it("ELECT-5.12: that fails is said naming Week 1, and never over what Week 2 says already", async () => {
    const { element, answer, cell } = await askedThenWeekTwo("rosters");
    answer.reject({ body: { message: "Try later." } });
    await flush();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Chugim · Week 1: Nothing was downloaded. Try later."
    );
    expect(element.shadowRoot.activeElement === cell).toBe(true);
  });

  it("ELECT-5.12: on paper moves no cursor on Week 2 either", async () => {
    window.print = jest.fn();
    const { element, answer, cell } = await askedThenWeekTwo("print");
    answer.resolve(finalDownload());
    await flush();
    await flush();
    expect(window.print).toHaveBeenCalled();
    expect(element.shadowRoot.activeElement === cell).toBe(true);
  });
});

describe("a file being made is said, for a screen reader", () => {
  it("says it is being made until it is done, then that it was", async () => {
    const { element, answer } = await askedOnly("rosters");
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Making the file…"
    );
    answer.resolve(finalDownload());
    await flush();
    await flush();
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Downloaded Chugim Week 1 rosters.xlsx."
    );
  });

  it("takes it back when nothing was made", async () => {
    const { element, answer } = await askedOnly("rosters");
    answer.reject({ body: { message: "Try later." } });
    await flush();
    await flush();
    expect($(element, '[data-id="status"]').textContent).toBe("");
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Nothing was downloaded. Try later."
    );
  });

  it("says the rosters are being got ready, and takes that back once they are on the page", async () => {
    window.print = jest.fn();
    const { element, answer } = await askedOnly("print");
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Preparing the rosters…"
    );
    answer.resolve(finalDownload());
    await flush();
    await flush();
    expect($(element, '[data-id="status"]').textContent).toBe("");
  });
});

describe("the campers' file leaves out whose choices can't be read, and says so", () => {
  it("names the Full Report as where they are", async () => {
    const view = finalView();
    view.campers = view.campers.map((c) => {
      return c.id === "c2" ? { ...c, choices: "{not a list" } : c;
    });
    seatsSetup.mockResolvedValue({ runs: [ONE, TWO] });
    openRun.mockResolvedValue(view);
    runDownload.mockResolvedValue(finalDownload({ view }));
    const element = createElement("c-elective-seats", { is: ElectiveSeats });
    element.terms = buildTerms([]);
    element.opening = { weekId: "w1", setId: "e1" };
    element.setup = nsRecord(SETUP);
    document.body.appendChild(element);
    await flush();
    await choose(element, "campers");
    await flush();
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Downloaded Chugim Week 1 campers.xlsx. Choices couldn't be read for 1 camper; the Full Report names them."
    );
    await choose(element, "rosters");
    await flush();
    expect($(element, '[data-id="status"]').textContent).toBe(
      "Downloaded Chugim Week 1 rosters.xlsx."
    );
  });
});
