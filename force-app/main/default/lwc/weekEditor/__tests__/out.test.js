// Excel and Print on Manual Build and Generated Schedule (PUB-6.6): the same menus as the
// Schedules page, for the week on screen, a special day printed as its own schedule. Synthetic
// data only.
import { createElement } from "lwc";
import WeekEditor from "c/weekEditor";
import { buildTerms } from "c/terms";
import { downloadWorkbook } from "c/download";
import { nsRecord } from "test-support/namespace";
import { GROUPS, draft } from "./data/draftFixture";
import { flush } from "test-support/flush";

jest.mock("c/download", () => ({
  downloadWorkbook: jest.fn(() => Promise.resolve()),
  fileNameOf: (title) => `${title}.xlsx`
}));

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];
const SETUP = { activities: [], locations: [] };
const VISITING_DAY = {
  dateValue: "2026-06-30",
  specialDayId: "sd1",
  name: "Visiting Day",
  notes: "Families 10:30 to 3:00",
  plan: {
    dateValue: "2026-06-30",
    problem: null,
    blocks: [
      { id: "b1", name: "Morning", startTime: "09:00", endTime: "10:20" }
    ],
    groups: GROUPS,
    items: [{ kind: "A", id: "a9", name: "Bunk clean-up", gone: false }],
    rows: ["1", "1"]
  }
};

const props = (more = {}) => ({
  terms: buildTerms(LABELS),
  setup: nsRecord(SETUP),
  weekName: "Week 1",
  programName: "Main",
  saveRuns: jest.fn(),
  printName: "Manual Build",
  ...more
});

function render(more) {
  const element = createElement("c-week-editor", {
    is: WeekEditor
  });
  Object.assign(element, props(more));
  document.body.appendChild(element);
  element.show({ ...draft(), specials: { days: [VISITING_DAY] } }, true);
  return flush().then(() => element);
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const out = (element) => q(element, '[data-id="out"]');
// Print and Excel are rows of the host's Publish menu, which hands the choice back.
const choose = (element, way, detail) => element.takeOut({ way, ...detail });

describe("c-week-editor: Excel and Print", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    delete window.print;
  });

  it("tells the host what Print and Excel offer, and shows no menu of its own", async () => {
    const element = createElement("c-week-editor", { is: WeekEditor });
    const told = jest.fn();
    element.addEventListener("outchange", (event) => told(event.detail));
    Object.assign(element, props());
    document.body.appendChild(element);
    element.show({ ...draft(), specials: { days: [VISITING_DAY] } }, true);
    await flush();
    const { choices, disabled } = told.mock.calls.at(-1)[0];
    expect(choices.map((c) => c.kind)).toEqual(["week", "day", "group"]);
    expect(disabled).toBe(false);
    expect(out(element).shadowRoot.querySelector("c-print-menu")).toBeNull();
  });

  it("a season only read has no Publish: Excel and Print are on the bar", async () => {
    const element = await render({ readOnly: true });
    expect(
      [...out(element).shadowRoot.querySelectorAll("c-print-menu")].map(
        (menu) => menu.label
      )
    ).toEqual(["Excel", "Print"]);
  });

  it("prints the week on screen, a special day as its own schedule, named for the screen", async () => {
    const element = await render();
    let printed;
    window.print = jest.fn(() => {
      printed = out(element).shadowRoot.querySelector("c-schedule-print");
    });
    choose(element, "print", { kind: "week" });
    await flush();
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(printed.pages.map((p) => p.title)).toEqual([
      "Monday, Jun 29",
      "Tuesday, Jun 30 · Visiting Day"
    ]);
    expect(printed.pages[1].notes).toBe("Families 10:30 to 3:00");
    expect(printed.week).toBe("Week 1");
    expect(printed.version).toBe("Manual Build");
  });

  it("downloads one bunk's week, its file named for the week, screen and bunk", async () => {
    const element = await render();
    choose(element, "excel", { kind: "group", key: "g2" });
    await flush();
    const [, sheets, fileName] = downloadWorkbook.mock.calls[0];
    expect(sheets.map((s) => s.name)).toEqual(["Bunk 2"]);
    expect(fileName).toBe("Week 1 - Manual Build - Bunk 2.xlsx");
  });

  it("says a download that failed on the screen's own error line", async () => {
    downloadWorkbook.mockRejectedValueOnce(new Error("XLSX is not defined"));
    const element = await render();
    const said = jest.fn();
    element.addEventListener("errorchange", (e) => said(e.detail.message));
    choose(element, "excel", { kind: "week" });
    await flush();
    expect(said).toHaveBeenCalledWith(
      expect.stringMatching(
        /^The schedule wasn't downloaded\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      )
    );
  });

  it("tried again, what stopped the last download goes, and only that", async () => {
    downloadWorkbook.mockRejectedValueOnce(new Error("XLSX is not defined"));
    const element = await render();
    const said = [];
    element.addEventListener("errorchange", (e) => said.push(e.detail));
    choose(element, "excel", { kind: "week" });
    await flush();
    choose(element, "excel", { kind: "week" });
    await flush();
    choose(element, "excel", { kind: "week" });
    await flush();
    expect(said).toEqual([
      { message: expect.stringContaining("wasn't downloaded.") },
      { message: null, was: said[0].message }
    ]);
  });

  it("is not on a special day's own schedule, nor on a screen that doesn't name itself", async () => {
    expect(out(await render({ planName: "Visiting Day" }))).toBeNull();
    document.body.removeChild(document.body.firstChild);
    expect(out(await render({ printName: undefined }))).toBeNull();
  });
});
