// The printout: a page per day, group or activity, a plain table each; and the page style that
// leaves only it on the paper. Made-up data.
import { createElement } from "lwc";
import SchedulePrint from "c/schedulePrint";
import { EVERY, pagesFor, scheduleSheets } from "c/scheduleExport";
import { buildTerms } from "c/terms";
import { withDivisionNames } from "c/scheduleViews";
import {
  LABELS,
  opened
} from "../../scheduleViews/__tests__/data/scheduleFixture";

const fs = require("fs");
const path = require("path");

const t = buildTerms(LABELS);
// The whole week (Daily View), every group or every activity, as the Print menu chooses them.
const byView = (view) => ({
  kind: view === "day" ? "week" : view,
  key: EVERY
});

function render(viewKey = "day", view = opened()) {
  const element = createElement("c-schedule-print", {
    is: SchedulePrint
  });
  element.pages = pagesFor(
    view,
    byView(viewKey),
    [{ Id: "a1", Name: "Swim" }],
    null,
    t
  );
  element.week = "Week 1";
  element.version = "Imported from sample-week.xlsx";
  element.corner = "Time block";
  document.body.appendChild(element);
  return element;
}

const qa = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];

describe("c-schedule-print", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("cuts no name on paper, where nothing can show the rest: a long one wraps in its cell", () => {
    const css = fs.readFileSync(
      path.join(__dirname, "../schedulePrint.css"),
      "utf8"
    );
    expect(css.match(/\.grid th,\s*\.grid td\s*{[^}]*}/)[0]).toMatch(
      /overflow-wrap: anywhere;/
    );
    expect(css).not.toMatch(/ellipsis|nowrap|overflow: hidden/);
  });

  it("prints a page per day, each titled, with the week and the version", async () => {
    const element = render("day");
    const pages = qa(element, "section.page");
    expect(pages.map((p) => p.querySelector(".title").textContent)).toEqual([
      "Monday, Jun 29",
      "Tuesday, Jun 30",
      "Wednesday, Jul 1"
    ]);
    expect(pages[0].querySelector(".sub").textContent).toBe(
      "Week 1 · Imported from sample-week.xlsx"
    );
    await expect(element).toBeAccessible();
  });

  it("is a real table: bunks across, time blocks down, a long activity spanning its rows", () => {
    const element = render("day");
    const monday = qa(element, "section.page")[0];
    const heads = [...monday.querySelectorAll("thead th")].map((th) =>
      th.textContent.trim()
    );
    expect(heads).toEqual(["Time block", "Bunk 1", "Bunk 2"]);
    const rows = [...monday.querySelectorAll("tbody tr")];
    expect(rows[0].querySelector("th").getAttribute("scope")).toBe("row");
    const swim = rows[0].querySelector("td");
    expect(swim.textContent.trim()).toBe("Swim");
    expect(swim.getAttribute("rowspan")).toBe("2");
    // Under Swim, only Bunk 2's cell.
    expect(rows[1].querySelectorAll("td")).toHaveLength(1);
  });

  it("DIV-1.4: after a rename makes two bunks' names the same, each is headed with its division", () => {
    const view = opened();
    const ids = view.days[0].groups.map((g) => g.id);
    // The second bunk renamed as the first: the week reads so every day (WEEK-6.21).
    view.days.forEach((day) => {
      day.groups = (day.groups || []).map((g) => ({ ...g, name: "Bunk 1" }));
    });
    const shown = withDivisionNames(view, {
      programs: [
        {
          divisions: [
            { division: { Name: "Juniors" }, groups: [{ Id: ids[0] }] },
            { division: { Name: "Seniors" }, groups: [{ Id: ids[1] }] }
          ]
        }
      ]
    });
    const heads = [
      ...qa(render("day", shown), "section.page")[0].querySelectorAll(
        "thead th"
      )
    ].map((th) => th.textContent.trim());
    expect(heads).toEqual([
      "Time block",
      "Bunk 1 (Juniors)",
      "Bunk 1 (Seniors)"
    ]);
    const bunks = scheduleSheets(shown, [{ Id: "a1", Name: "Swim" }], t).find(
      (sheet) => sheet.name === "All Bunks"
    );
    expect([...new Set(bunks.rows.slice(1).map((row) => row[0]))]).toEqual([
      "Bunk 1 (Juniors)",
      "Bunk 1 (Seniors)"
    ]);
  });

  it("says a day that can't be read can't be shown, in place of its table", () => {
    const element = render("day");
    const wednesday = qa(element, "section.page")[2];
    expect(wednesday.querySelector("table")).toBeNull();
    expect(wednesday.querySelector(".problem").textContent).toBe(
      "Can't be shown"
    );
  });

  it("prints a special day's notes under its schedule, and says when it has none yet (ADR 0014 slice 5)", async () => {
    const element = createElement("c-schedule-print", {
      is: SchedulePrint
    });
    element.pages = [
      {
        key: "day-0",
        title: "Tuesday, Jun 30 · Field Day",
        table: null,
        notes: "Wear blue",
        empty: "Field Day has no schedule yet."
      }
    ];
    element.week = "Week 1";
    element.version = "Published schedule";
    element.corner = "Time block";
    document.body.appendChild(element);
    const page = qa(element, "section.page")[0];
    expect(page.querySelector(".problem").textContent).toBe(
      "Field Day has no schedule yet."
    );
    expect(page.querySelector('[data-id="print-notes"]').textContent).toBe(
      "Wear blue"
    );
    await expect(element).toBeAccessible();
  });

  it("prints a page per bunk from Group View", () => {
    const element = render("group");
    expect(
      qa(element, "section.page").map(
        (p) => p.querySelector(".title").textContent
      )
    ).toEqual(["Bunk 1", "Bunk 2"]);
  });

  it("takes no room on screen and is black on white on paper, a page each", () => {
    const css = fs.readFileSync(
      path.join(__dirname, "../schedulePrint.css"),
      "utf8"
    );
    const [screen, paper] = css.split("@media print");
    expect(screen).toMatch(/\.herecomesthe-print\s*\{\s*display:\s*none;/);
    expect(paper).toMatch(/color:\s*#000/);
    expect(paper).toMatch(/background:\s*#fff/);
    expect(paper).toMatch(/break-after:\s*page/);
  });

  describe("the Print page style", () => {
    const css = fs
      .readFileSync(
        path.join(__dirname, "../../../staticresources/Print.css"),
        "utf8"
      )
      .replace(/\/\*[\s\S]*?\*\//g, "");

    it("changes nothing on screen: every rule is for paper, or the printout's own page size", () => {
      const outside = css
        .replace(/@media print\s*\{([\s\S]*?\}\s*)\}/, "")
        .replace(/@page herecomesthe-schedule\s*\{[^}]*\}/, "")
        .trim();
      expect(outside).toBe("");
    });

    it("reaches only a page with a printout on it, so other Salesforce pages print as before", () => {
      const inner = css.match(/@media print\s*\{([\s\S]*)\}\s*@page/)[1];
      const selectors = [...inner.matchAll(/([^{}]+)\{[^}]*\}/g)].flatMap((m) =>
        m[1].split(",").map((x) => x.trim())
      );
      expect(selectors.length).toBeGreaterThan(0);
      selectors.forEach((selector) =>
        expect(selector).toMatch(/^body:has\(\.herecomesthe-print\)/)
      );
    });
  });
});
