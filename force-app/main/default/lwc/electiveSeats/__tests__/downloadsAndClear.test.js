// Elective seats, the downloads and end-of-season Clear on the screen (electives slice E10; repo
// ADR 0018 choices 51 to 58): Download only once final, and why before; each download made and
// said; the rosters printed; Clear taking over the screen, the whole season or one week, exactly
// what it drew, refused with the reason, and Cancel. With axe. Names are made up.
import { createElement } from "lwc";
import ElectiveSeats from "c/electiveSeats";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import runDownload from "@salesforce/apex/ElectiveSeatsController.runDownload";
import clearPicture from "@salesforce/apex/ElectiveSeatsController.clearPicture";
import clearElectives from "@salesforce/apex/ElectiveSeatsController.clearElectives";
import { downloadWorkbook } from "c/download";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { assignedView } from "./data/run";
import { finalDownload, finalView } from "./data/download";
import { PICTURE } from "./data/clear";
import { flush } from "test-support/flush";
import { chosenOf } from "../chosen";

jest.mock("../chosen", () => ({
  chosenOf: jest.fn(jest.requireActual("../chosen").chosenOf)
}));
jest.mock("c/download", () => ({
  ...jest.requireActual("c/download"),
  downloadWorkbook: jest.fn(() => Promise.resolve())
}));

const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "ca1" },
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" },
    { Id: "w3", Name: "Week 3" }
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
    sets: [{ Id: "e1", Name: "Chugim" }],
    offerings: [],
    linkedChoices: []
  },
  activities: [],
  labels: []
};

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
function text(node) {
  return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
}
const pop = (element, id) => $(element, `c-rail-pop[data-id="${id}"]`);
const choose = async (element, id, value) => {
  pop(element, id).dispatchEvent(
    new CustomEvent("select", { detail: { value } })
  );
  await flush();
};

async function render(view, situation = { runs: [view.run] }, props = {}) {
  seatsSetup.mockResolvedValue(situation);
  openRun.mockResolvedValue(view);
  const element = createElement("c-elective-seats", {
    is: ElectiveSeats
  });
  element.terms = buildTerms([
    { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
    { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false },
    {
      term: "ElectiveSet",
      singular: "Elective set",
      plural: "Elective sets",
      isCustom: false
    }
  ]);
  Object.assign(element, props);
  element.setup = nsRecord(SETUP);
  document.body.appendChild(element);
  await flush();
  return element;
}

/** Five reads in a row fail (FAILED_READS), three seconds apart. */
async function fiveFailedReads(left = 5) {
  if (!left) return;
  jest.advanceTimersByTime(3000);
  await flush();
  await fiveFailedReads(left - 1);
}

afterEach(() => {
  while (document.body.firstChild)
    document.body.removeChild(document.body.firstChild);
  jest.clearAllMocks();
});

describe("downloads come once seats are final", () => {
  // Word walk W4: no "Download after Finalize" row; Download shows once seats are Final.
  it("a draft run shows no Download, and offers Clear", async () => {
    const element = await render(assignedView());
    expect($(element, '[data-id="download"]')).toBeNull();
    const state = pop(element, "primary");
    // Nothing about Download in the row, said or read out (no "Download, after Finalize").
    const readOut = [...state.querySelectorAll("[aria-label]")].map((n) =>
      n.getAttribute("aria-label")
    );
    expect([state.textContent, ...readOut].join(" ")).not.toMatch(/download/i);
    expect(text($(element, '[data-id="clear-open"]'))).toBe("Clear…");
  });

  it("a final run's green button holds Print Rosters and every download", async () => {
    const element = await render(finalView());
    const menu = pop(element, "primary");
    expect(menu.primary).toBe(true);
    expect(
      [...menu.querySelectorAll('[role="menuitem"]')].map(
        (r) => r.getAttribute("aria-label") || text(r)
      )
    ).toEqual([
      "Change Seats",
      "Print Rosters",
      "Rosters",
      "Camper Schedules",
      "Full Report",
      "Campers, to edit and import again"
    ]);
    await expect(element).toBeAccessible();
  });

  it.each([
    ["rosters", "Chugim Week 1 rosters.xlsx", ["Archery", "Drama", "Pottery"]],
    ["schedules", "Chugim Week 1 camper schedules.xlsx", ["Camper schedules"]],
    [
      "report",
      "Chugim Week 1 full report.xlsx",
      ["Camper schedules", "Rosters", "Problems", "Summary"]
    ],
    ["campers", "Chugim Week 1 campers.xlsx", ["Campers"]]
  ])(
    "%s: made from the final run, saved, and said",
    async (kind, file, names) => {
      const element = await render(finalView());
      runDownload.mockResolvedValue(finalDownload());
      await choose(element, "primary", kind);
      expect(runDownload).toHaveBeenCalledWith({ runId: "r1" });
      const [, sheets, fileName] = downloadWorkbook.mock.calls[0];
      expect(fileName).toBe(file);
      expect(sheets.map((s) => s.name)).toEqual(names);
      expect(text($(element, '[data-id="status"]'))).toBe(
        `Downloaded ${file}.`
      );
      expect(element.shadowRoot.activeElement === pop(element, "primary")).toBe(
        true
      );
    }
  );

  it("reads the run once for several downloads", async () => {
    const element = await render(finalView());
    runDownload.mockResolvedValue(finalDownload());
    await choose(element, "primary", "rosters");
    await choose(element, "primary", "report");
    expect(runDownload).toHaveBeenCalledTimes(1);
    expect(downloadWorkbook).toHaveBeenCalledTimes(2);
  });

  it("CORE-6.1: the campers' file is never made without their choices, and is asked for again", async () => {
    runDownload.mockResolvedValue(finalDownload());
    const element = await render(finalView());
    chosenOf.mockImplementation((run) => ({
      ...jest.requireActual("../chosen").chosenOf(run),
      known: false
    }));
    await choose(element, "primary", "campers");
    expect(downloadWorkbook).not.toHaveBeenCalled();
    expect(text($(element, '[data-id="error"]'))).toBe(
      "Nothing was downloaded. Choices couldn't be read."
    );
    chosenOf.mockImplementation(jest.requireActual("../chosen").chosenOf);
    await choose(element, "primary", "campers");
    expect(runDownload).toHaveBeenCalledTimes(2);
    expect(downloadWorkbook).toHaveBeenCalledTimes(1);
  });

  it("a refused download says why", async () => {
    const element = await render(finalView());
    runDownload.mockRejectedValue({
      body: { message: "Downloads come once seats are final. Finalize first." }
    });
    await choose(element, "primary", "rosters");
    expect(text($(element, '[data-id="error"]'))).toBe(
      "Nothing was downloaded. Downloads come once seats are final. Finalize first."
    );
    expect(downloadWorkbook).not.toHaveBeenCalled();
  });

  it("prints the rosters, one page per offering, and takes them off after", async () => {
    const element = await render(finalView());
    runDownload.mockResolvedValue(finalDownload());
    window.print = jest.fn();
    await choose(element, "primary", "print");
    expect(window.print).toHaveBeenCalled();
    const printout = $(element, "c-roster-print");
    expect(printout.pages.map((p) => p.title)).toEqual([
      "Archery",
      "Drama",
      "Pottery"
    ]);
    expect(printout.header).toBe("Chugim · Week 1 · Final Oct 14");
    expect(printout.file).toBe("Chugim Week 1 rosters");
    window.dispatchEvent(new CustomEvent("afterprint"));
    await flush();
    expect($(element, "c-roster-print")).toBeNull();
  });
});

/** The season with a Clear's progress on one week (ELECT-5.17), as the server draws it. */
function pictureWith(save, weekId = "w1", base = PICTURE) {
  const weeks = base.weeks.map((week) => {
    return week.weekId === weekId ? { ...week, save } : week;
  });
  return { ...base, weeks, save: weeks.find((week) => week.save).save };
}

describe("end-of-season Clear", () => {
  async function openClear(view = finalView()) {
    const element = await render(view);
    clearPicture.mockResolvedValue(PICTURE);
    await choose(element, "build-menu", "clear");
    return element;
  }
  // Week 1, whose seats are all final: Clear can go there (API-1.181).
  async function finalWeekOnly(element) {
    $(element, 'button[data-scope="w1"]').click();
    await flush();
  }
  const going = (element, row) =>
    $$(element, `[data-row="${row}"] [role="cell"]`).map((cell) => {
      return text(cell) ? cell.dataset.going : "";
    });
  /** A row as it is seen: its label, then what each cell says. */
  const seen = (element, row) =>
    [...$(element, row).children].map((one) =>
      [...one.children]
        .filter((part) => part.className !== "slds-assistive-text")
        .map(text)
        .join(", ")
    );

  it("takes over the screen with the summer drawn, the whole season going", async () => {
    const element = await openClear();
    expect(clearPicture).toHaveBeenCalledWith({ seasonId: "se1" });
    expect(text($(element, '[data-id="clear-heading"]'))).toBe(
      "Clear Summer 2027"
    );
    expect(
      element.shadowRoot.activeElement ===
        $(element, '[data-id="clear-heading"]')
    ).toBe(true);
    // The board is gone while Clear is open.
    expect($(element, '[data-id="by-offering"]')).toBeNull();
    expect(
      $$(element, "button[data-scope]").map((b) => [
        text(b),
        b.getAttribute("aria-pressed")
      ])
    ).toEqual([
      // Every camper that goes, once: two weeks' share some, and some are in neither.
      ["Whole Season · 3 weeks · 52 campers", "true"],
      ["Week 1 · 4 campers", "false"]
    ]);
    expect(text($(element, '[data-id="no-undo"]'))).toBe("Can't be undone");
    expect(going(element, "campers")).toEqual(["true", "true", ""]);
    // Each count once: in its week, not beside the label too.
    expect(
      ["campers", "choices", "seats", "runs"].map((row) =>
        seen(element, `[data-row="${row}"]`)
      )
    ).toEqual([
      ["Campers", "44", "46", ""],
      ["Choices", "132", "138", ""],
      ["Seats", "312", "322", ""],
      ["Draft / Final", "Final · Oct 14", "Draft", ""]
    ]);
    expect(seen(element, '[data-stay="offerings"]')).toEqual([
      "Electives",
      "5"
    ]);
    // The season's, not a week's: one cell across them all, under a line.
    const across = $$(element, '[data-stay] [role="cell"]');
    expect(across.map((cell) => cell.getAttribute("aria-colspan"))).toEqual([
      "3",
      "3",
      "3"
    ]);
    const table = $(element, '[data-id="clear-table"]');
    expect(
      [...table.children].map(
        ({ dataset, className }) =>
          dataset.row || dataset.stay || className.split(" ").pop()
      )
    ).toEqual([
      "clear-row",
      "campers",
      "choices",
      "seats",
      "runs",
      "clear-line",
      "sets",
      "offerings",
      "linked"
    ]);
    expect($$(element, "[data-stay]").map((s) => s.dataset.stay)).toEqual([
      "sets",
      "offerings",
      "linked"
    ]);
    await expect(element).toBeAccessible();
  });

  it("ELECT-5.17: thousands of campers are counted on the bar as the messages count them", async () => {
    const element = await render(finalView());
    clearPicture.mockResolvedValue({ ...PICTURE, campers: 6000 });
    await choose(element, "build-menu", "clear");
    expect(text($(element, '[data-id="clear-what"]'))).toBe(
      "3 weeks · 6,000 campers"
    );
  });

  it("on a narrow bar, what to clear is picked from a menu", async () => {
    const element = await openClear();
    const picker = $(element, '[data-id="clear-scope"]');
    expect(picker.value).toBe("season");
    expect(picker.options).toEqual([
      { value: "season", label: "Whole Season" },
      { value: "w1", label: "Week 1" }
    ]);
    const pick = async (value) => {
      picker.dispatchEvent(new CustomEvent("change", { detail: { value } }));
      await flush();
    };
    const what = () => text($(element, '[data-id="clear-what"]'));
    expect(what()).toBe("3 weeks · 52 campers");
    await pick("w1");
    expect(picker.value).toBe("w1");
    expect(what()).toBe("4 campers");
    expect(going(element, "seats")).toEqual(["true", "false", ""]);
    await pick("season");
    expect(going(element, "seats")).toEqual(["true", "true", ""]);
  });

  it("one week dashes only that week; Clear sends exactly that, with the picture's stamp", async () => {
    const element = await openClear();
    $(element, 'button[data-scope="w1"]').click();
    await flush();
    expect(going(element, "seats")).toEqual(["true", "false", ""]);
    expect(seen(element, '[data-row="campers"]')).toEqual([
      "Campers",
      "4, 40 stay",
      "46",
      ""
    ]);
    // Word walk W4: Clear can't be undone, so it is the one red, never the main green.
    expect($(element, '[data-id="clear-go"]').className).toBe(
      "scheduler-item scheduler-item_danger"
    );
    clearElectives.mockResolvedValue({ runs: 2, campers: 4, picture: PICTURE });
    seatsSetup.mockResolvedValue({ runs: [] });
    $(element, '[data-id="clear-go"]').click();
    await flush();
    expect(JSON.parse(clearElectives.mock.calls[0][0].request)).toEqual({
      seasonId: "se1",
      weekId: "w1",
      stamp: "abc"
    });
    expect(text($(element, '[data-id="status"]'))).toBe(
      "Cleared these seats and 4 campers."
    );
    // Back on the seats screen, read again: this week has nothing now.
    expect($(element, '[data-id="clear-heading"]')).toBeNull();
    expect(seatsSetup).toHaveBeenCalledTimes(2);
    expect($(element, '[data-id="no-run"]')).not.toBeNull();
    // Word walk W4 review: the line was about that visit; leaving the screen empties it.
    element.leave();
    await flush();
    expect(text($(element, '[data-id="status"]'))).toBe("");
  });

  it("a large season clears in the background: the Clear button counts up, then it says what went (ADR 0018 choice 63)", async () => {
    const element = await openClear();
    await finalWeekOnly(element);
    jest.useFakeTimers();
    try {
      clearElectives.mockResolvedValue({
        runs: 0,
        campers: 0,
        picture: pictureWith({ done: 0, total: 91200 })
      });
      clearPicture
        .mockResolvedValueOnce(pictureWith({ done: 45000, total: 91200 }))
        .mockResolvedValueOnce({ ...PICTURE, weeks: [] });
      seatsSetup.mockResolvedValue({ runs: [] });
      const go = () => $(element, '[data-id="clear-go"]');
      go().click();
      await flush();
      expect(text(go())).toBe("Clearing 0 of 91,200");
      expect(go().disabled).toBe(true);
      jest.advanceTimersByTime(3000);
      await flush();
      expect(text(go())).toBe("Clearing 45,000 of 91,200");
      jest.advanceTimersByTime(3000);
      await flush();
      expect($(element, '[data-id="clear-heading"]')).toBeNull();
      expect(text($(element, '[data-id="status"]'))).toBe(
        "Cleared these seats."
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("a large Clear that stopped says how far it got and why, on the Clear screen", async () => {
    const element = await openClear();
    await finalWeekOnly(element);
    jest.useFakeTimers();
    try {
      clearElectives.mockResolvedValue({
        runs: 0,
        campers: 0,
        picture: pictureWith({ done: 0, total: 91200 })
      });
      clearPicture.mockResolvedValueOnce(
        pictureWith({
          done: 4500,
          total: 91200,
          problem:
            "Another save in this season is still going. Try again in a moment."
        })
      );
      $(element, '[data-id="clear-go"]').click();
      await flush();
      jest.advanceTimersByTime(3000);
      await flush();
      expect($(element, '[data-id="clear-heading"]')).not.toBeNull();
      expect(text($(element, '[data-id="clear-error"]'))).toBe(
        "Clearing stopped after 4,500 of 91,200. Another save in this season is still going. Try again in a moment."
      );
      expect(text($(element, '[data-id="clear-go"]'))).toBe("Clear");
    } finally {
      jest.useRealTimers();
    }
  });

  // ELECT-5.17: a Clear left stopped in one week is that week's, never another's. Week 1 is on
  // screen; Week 2's Clear was left stopped.
  describe("a Clear left stopped in Week 2", () => {
    const STOPPED = {
      done: 4500,
      total: 9000,
      problem: "A part of it couldn't be saved, so the rest wasn't."
    };
    // Both weeks final, so Clear can go in either.
    const BOTH_FINAL = {
      ...PICTURE,
      weeks: PICTURE.weeks.map((week) => {
        return week.weekId === "w2"
          ? { ...week, working: [], finals: 1 }
          : week;
      })
    };
    const left2 = () => pictureWith(STOPPED, "w2", BOTH_FINAL);
    const go = (element) => $(element, '[data-id="clear-go"]');
    const error = (element) => text($(element, '[data-id="clear-error"]'));
    async function open() {
      const element = await render(finalView());
      clearPicture.mockResolvedValue(left2());
      await choose(element, "build-menu", "clear");
      return element;
    }
    /** Week 1's own progress, over what Week 2 holds. */
    const withWeekOne = (save, base = left2()) => ({
      ...base,
      weeks: base.weeks.map((week) => {
        return week.weekId === "w1" ? { ...week, save } : week;
      })
    });

    const left = (element) => $(element, '[data-id="clear-left"]');

    it("ELECT-5.17: the whole season says it by the week's name, and Week 1 says nothing", async () => {
      const element = await open();
      expect(text(left(element))).toBe(
        "Week 2: Clearing stopped after 4,500 of 9,000. A part of it couldn't be saved, so the rest wasn't."
      );
      expect($(element, '[data-id="clear-error"]')).toBeNull();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      expect(left(element)).toBeNull();
      $(element, 'button[data-scope="season"]').click();
      await flush();
      expect(text(left(element))).toMatch(/^Week 2: Clearing stopped after/);
    });

    it("ELECT-5.17: a whole season's Clear, stopped on every week, names no week", async () => {
      const element = await render(finalView());
      const job = { ...STOPPED, total: 91200, job: "j1" };
      clearPicture.mockResolvedValue({
        ...BOTH_FINAL,
        weeks: BOTH_FINAL.weeks.map((week) => {
          return week.finals ? { ...week, save: job } : week;
        })
      });
      await choose(element, "build-menu", "clear");
      expect(text(left(element))).toBe(
        "Clearing stopped after 4,500 of 91,200. A part of it couldn't be saved, so the rest wasn't."
      );
    });

    it("API-1.181, ELECT-5.17: a Clear left stopped is said beside why the whole season can't be cleared, not instead", async () => {
      const element = await render(finalView());
      clearPicture.mockResolvedValue({
        ...left2(),
        weeks: left2().weeks.map((week) => {
          return week.weekId === "w1"
            ? { ...week, working: ["Chugim · Week 1"], finals: 0 }
            : week;
        })
      });
      await choose(element, "build-menu", "clear");
      expect(text($(element, '[data-id="clear-why"]'))).toMatch(
        /still being worked on/
      );
      expect(text(left(element))).toMatch(/^Week 2: Clearing stopped after/);
      expect(go(element).disabled).toBe(true);
    });

    it("ELECT-5.17: a stopped Clear never covers what a newer answer says", async () => {
      const element = await open();
      clearElectives.mockRejectedValue({
        body: { message: "Something changed since this was drawn." }
      });
      go(element).click();
      await flush();
      expect(error(element)).toBe(
        "Nothing was cleared. Something changed since this was drawn."
      );
      expect(text(left(element))).toMatch(/^Week 2: Clearing stopped after/);
    });

    it("ELECT-5.17: the screen gone before the answer, the page says how many campers went, not that all did", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      let answer;
      clearElectives.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      // What the page is told of the save, to say it when the screen has gone (CORE-6.39).
      const told = [];
      element.addEventListener("saving", (e) => told.push(e.detail));
      go(element).click();
      await flush();
      document.body.removeChild(element);
      const part = { runs: 0, campers: 3000, campersLeft: 1500 };
      answer(part);
      await flush();
      expect(told[0].done(part)).toBe(
        "Cleared 3,000 of 4,500 campers. Press Clear again for the rest."
      );
      expect(told[0].done({ runs: 2, campers: 4, campersLeft: 0 })).toBe(
        "Cleared these seats."
      );
    });

    const PARTLY =
      "Cleared 3,000 of 4,500 campers. Press Clear again for the rest.";
    /** A Clear of too many campers answered, its second look held back for the test. */
    const clearedInPart = async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      clearElectives.mockResolvedValue({
        runs: 0,
        campers: 3000,
        campersLeft: 1500
      });
      const look = {};
      clearPicture.mockReturnValue(
        new Promise((resolve, reject) => {
          Object.assign(look, { resolve, reject });
        })
      );
      go(element).click();
      await flush();
      return { element, look };
    };
    const cancel = (element) => $(element, '[data-id="clear-cancel"]');
    const pop2 = (element) => text($(element, '[data-id="error"]'));
    const scopes = (element) => $(element, '[data-scope="season"]').textContent;

    it("ELECT-5.17: while the season is looked at again, what went is said once, and nothing old is drawn", async () => {
      const { element, look } = await clearedInPart();
      expect(error(element)).toBe(PARTLY);
      expect(pop2(element)).toBeNull();
      expect(go(element).disabled).toBe(true);
      expect(scopes(element)).not.toMatch(/week/i);
      look.resolve({ ...PICTURE, stamp: "next" });
      await flush();
      expect(error(element)).toBe(PARTLY);
      expect(pop2(element)).toBeNull();
      expect(go(element).disabled).toBe(false);
      expect(scopes(element)).toMatch(/week/i);
    });

    it("ELECT-5.17: the second look failed: what went still shows, and Clear looks again before it clears anything", async () => {
      const { element, look } = await clearedInPart();
      look.reject(new Error("offline"));
      await flush();
      await flush();
      expect(error(element)).toBe(PARTLY);
      expect(pop2(element)).toBeNull();
      expect(scopes(element)).not.toMatch(/week/i);
      expect(go(element).disabled).toBe(false);
      // Pressed: looked at again, and nothing sent without a picture. The cursor doesn't stay on
      // Clear, held meanwhile. It can fail again, and then says so after what went, once however
      // often it is pressed; each time what is said changes, so a screen reader hears it.
      const stillUndrawn = `${PARTLY} Couldn't draw the season. Offline.`;
      const offline = { body: { message: "Offline." } };
      const failAgain = async () => {
        let fail;
        clearPicture.mockReturnValueOnce(
          new Promise((resolve, reject) => {
            fail = reject;
          })
        );
        go(element).focus();
        go(element).click();
        await flush();
        expect(error(element)).toBe(PARTLY);
        expect(element.shadowRoot.activeElement).toBe(cancel(element));
        fail(offline);
        await flush();
        await flush();
        expect(error(element)).toBe(stillUndrawn);
        expect(pop2(element)).toBeNull();
        expect(element.shadowRoot.activeElement).toBe(cancel(element));
        expect(go(element).disabled).toBe(false);
      };
      await failAgain();
      await failAgain();
      clearPicture.mockResolvedValue({ ...PICTURE, stamp: "next" });
      go(element).focus();
      go(element).click();
      await flush();
      await flush();
      expect(error(element)).toBe(PARTLY);
      expect(element.shadowRoot.activeElement).toBe(cancel(element));
      expect(clearElectives).toHaveBeenCalledTimes(1);
      expect(scopes(element)).toMatch(/week/i);
      // Drawn again: the next press clears what it shows.
      go(element).click();
      await flush();
      expect(clearElectives).toHaveBeenCalledTimes(2);
      expect(JSON.parse(clearElectives.mock.calls[1][0].request).stamp).toBe(
        "next"
      );
    });

    it("ELECT-5.17: the second look back, the cursor stays on Cancel, and no later redraw moves it to Clear", async () => {
      const { element, look } = await clearedInPart();
      expect(element.shadowRoot.activeElement).toBe(cancel(element));
      // Nothing being worked on: Clear can be pressed for the season too.
      look.resolve({
        ...PICTURE,
        weeks: PICTURE.weeks.map((week) => ({ ...week, working: [] }))
      });
      await flush();
      await flush();
      expect(element.shadowRoot.activeElement).toBe(cancel(element));
      $(element, 'button[data-scope="season"]').click();
      await flush();
      expect(go(element).disabled).toBe(false);
      expect(element.shadowRoot.activeElement).not.toBe(go(element));
    });

    it.each([
      ["answers", (look) => look.resolve({ ...PICTURE, campers: 999 })],
      ["fails", (look) => look.reject(new Error("offline"))]
    ])(
      "ELECT-5.17: a second look overtaken, that %s late, changes nothing of the newer one",
      async (_, late) => {
        const { element, look } = await clearedInPart();
        cancel(element).click();
        await flush();
        clearPicture.mockResolvedValueOnce(PICTURE);
        $(element, '[data-id="clear-open"]').click();
        await flush();
        $(element, 'button[data-scope="w1"]').click();
        await flush();
        // A second Clear in part, whose own look fails: Clear is left to look again.
        clearPicture.mockRejectedValueOnce(new Error("offline"));
        go(element).click();
        await flush();
        await flush();
        expect(go(element).disabled).toBe(false);
        late(look);
        await flush();
        await flush();
        // The old picture is never drawn.
        expect(scopes(element)).not.toMatch(/999/);
        expect(go(element).disabled).toBe(false);
        expect(error(element)).toBe(PARTLY);
      }
    );

    it("ELECT-5.17: cancelled during a slow second look, what went is said at once and the screen isn't held", async () => {
      const { element, look } = await clearedInPart();
      $(element, '[data-id="clear-cancel"]').click();
      await flush();
      expect(pop2(element)).toBe(PARTLY);
      expect($(element, '[data-id="clear-open"]').disabled).toBe(false);
      look.resolve(PICTURE);
      await flush();
      expect(pop2(element)).toBe(PARTLY);
    });

    it("ELECT-5.17: cancelled after the second look, what went isn't said again", async () => {
      const { element, look } = await clearedInPart();
      look.resolve(PICTURE);
      await flush();
      $(element, '[data-id="clear-cancel"]').click();
      await flush();
      expect(pop2(element)).toBeNull();
    });

    const pickScope = async (element, key) => {
      $(element, `button[data-scope="${key}"]`).click();
      await flush();
    };
    const reopen = async (element) => {
      cancel(element).click();
      await flush();
      clearPicture.mockResolvedValueOnce(PICTURE);
      $(element, '[data-id="clear-open"]').click();
      await flush();
    };
    /** Week 1 cleared in part, its second look failed. */
    const lookFailed = async () => {
      const made = await clearedInPart();
      made.look.reject(new Error("offline"));
      await flush();
      await flush();
      return made;
    };

    it("ELECT-5.17: another scope picked after a failed look: what went for Week 1 is never said of it", async () => {
      const { element } = await lookFailed();
      await pickScope(element, "season");
      expect(error(element)).toBeNull();
      clearPicture.mockResolvedValueOnce(PICTURE);
      go(element).click();
      await flush();
      await flush();
      expect(scopes(element)).toMatch(/week/i);
      expect(error(element)).toBeNull();
      expect(clearElectives).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["answers", (retry) => retry.resolve(PICTURE), null],
      [
        "fails",
        (retry) => retry.reject({ body: { message: "Offline." } }),
        "Couldn't draw the season. Offline."
      ]
    ])(
      "ELECT-5.17: another scope picked while a retry is loading, which then %s: what went isn't said of it",
      async (_, end, said) => {
        const { element } = await lookFailed();
        const retry = {};
        clearPicture.mockReturnValueOnce(
          new Promise((resolve, reject) => {
            Object.assign(retry, { resolve, reject });
          })
        );
        go(element).click();
        await flush();
        await pickScope(element, "season");
        end(retry);
        await flush();
        await flush();
        expect(error(element)).toBe(said);
      }
    );

    it("ELECT-5.17: another scope picked after the second look: what went neither stays nor returns", async () => {
      const { element, look } = await clearedInPart();
      look.resolve(PICTURE);
      await flush();
      expect(error(element)).toBe(PARTLY);
      await pickScope(element, "season");
      expect(error(element)).toBeNull();
      await pickScope(element, "w1");
      expect(error(element)).toBeNull();
    });

    it("ELECT-5.17: a retry overtaken by Cancel and reopening, that then fails, says nothing", async () => {
      const { element } = await lookFailed();
      let fail;
      clearPicture.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          fail = reject;
        })
      );
      go(element).click();
      await flush();
      await reopen(element);
      fail(new Error("offline"));
      await flush();
      await flush();
      expect(error(element)).toBeNull();
      expect(scopes(element)).toMatch(/week/i);
    });

    it("ELECT-5.17: reopened after a failed look, the first Clear clears", async () => {
      const { element } = await lookFailed();
      await reopen(element);
      await pickScope(element, "w1");
      go(element).click();
      await flush();
      expect(clearElectives).toHaveBeenCalledTimes(2);
    });

    it("ELECT-5.17: a background Clear's end that overtakes a second look, and can't draw the season, leaves Clear to look again", async () => {
      jest.useFakeTimers();
      try {
        const element = await open();
        await pickScope(element, "w1");
        clearElectives.mockResolvedValueOnce({
          runs: 0,
          campers: 0,
          picture: withWeekOne({ done: 0, total: 9000 })
        });
        clearPicture.mockResolvedValue(withWeekOne({ done: 0, total: 9000 }));
        go(element).click();
        await flush();
        await reopen(element);
        await pickScope(element, "w1");
        clearElectives.mockResolvedValueOnce({
          runs: 0,
          campers: 3000,
          campersLeft: 1500
        });
        // The second look never comes back; the background Clear ends, and its own look fails.
        clearPicture
          .mockReset()
          .mockReturnValueOnce(new Promise(() => {}))
          .mockResolvedValueOnce({ ...PICTURE, weeks: [] })
          .mockRejectedValue(new Error("offline"));
        go(element).click();
        await flush();
        jest.advanceTimersByTime(3000);
        await flush();
        await flush();
        await flush();
        await flush();
        await flush();
        await flush();
        expect(go(element).disabled).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    /** A large Clear of Week 1 left going in the background, and the panel opened again. */
    const leftGoing = async () => {
      const element = await open();
      await pickScope(element, "w1");
      clearElectives.mockResolvedValueOnce({
        runs: 0,
        campers: 0,
        picture: withWeekOne({ done: 0, total: 9000 })
      });
      clearPicture.mockResolvedValue(withWeekOne({ done: 0, total: 9000 }));
      go(element).click();
      await flush();
      await reopen(element);
      await pickScope(element, "w1");
      return element;
    };

    it("ELECT-5.17: what a part Clear said is gone from a Clear opened later, even when its season can't be drawn", async () => {
      jest.useFakeTimers();
      try {
        const element = await leftGoing();
        clearElectives.mockResolvedValueOnce({
          runs: 0,
          campers: 3000,
          campersLeft: 1500
        });
        clearPicture.mockReset().mockResolvedValueOnce(PICTURE);
        go(element).click();
        await flush();
        await flush();
        expect(error(element)).toBe(PARTLY);
        cancel(element).click();
        await flush();
        // Opened again, its picture held back; the background Clear ends, and its look fails.
        clearPicture
          .mockReset()
          .mockReturnValueOnce(new Promise(() => {}))
          .mockResolvedValueOnce({ ...PICTURE, weeks: [] })
          .mockRejectedValue(new Error("offline"));
        $(element, '[data-id="clear-open"]').click();
        await flush();
        jest.advanceTimersByTime(3000);
        await flush();
        await flush();
        await flush();
        await flush();
        await flush();
        await flush();
        expect(go(element).disabled).toBe(false);
        go(element).click();
        await flush();
        await flush();
        expect(error(element) ?? "").not.toMatch(/Press Clear again/);
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      [2000, "Cleared these seats and 4,000 campers."],
      [0, "Cleared these seats and 6,000 campers."],
      [6000, "Cleared these seats."],
      [6100, "Cleared these seats."]
    ])(
      "ELECT-5.17: a background Clear of 6,000 campers that ends with %s left says only those that went",
      async (stayed, said) => {
        jest.useFakeTimers();
        try {
          const element = await open();
          clearElectives.mockResolvedValueOnce({
            runs: 0,
            campers: 0,
            picture: {
              ...withWeekOne({ done: 0, total: 9000 }),
              campers: 6000
            }
          });
          clearPicture.mockResolvedValue({
            ...PICTURE,
            campers: stayed,
            weeks: []
          });
          seatsSetup.mockResolvedValue({ runs: [] });
          await pickScope(element, "w1");
          go(element).click();
          await flush();
          jest.advanceTimersByTime(3000);
          await flush();
          await flush();
          await flush();
          expect(text($(element, '[data-id="status"]'))).toBe(said);
        } finally {
          jest.useRealTimers();
        }
      }
    );

    it("ELECT-5.17: too many campers for one go: those cleared are said, and Clear is pressed again for the rest, the last press saying it is done", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      clearElectives.mockResolvedValueOnce({
        runs: 0,
        campers: 3000,
        campersLeft: 1500
      });
      // Looked at again in a request of its own: the next Clear sends what that look shows.
      clearPicture.mockResolvedValue({
        ...PICTURE,
        campers: 1500,
        stamp: "next"
      });
      go(element).click();
      await flush();
      expect(error(element)).toBe(
        "Cleared 3,000 of 4,500 campers. Press Clear again for the rest."
      );
      expect($(element, '[data-id="clear-heading"]')).not.toBeNull();
      expect(go(element).disabled).toBe(false);
      clearElectives.mockResolvedValueOnce({
        runs: 0,
        campers: 1500,
        campersLeft: 0,
        picture: { ...PICTURE, campers: 0, weeks: [] }
      });
      seatsSetup.mockResolvedValue({ runs: [] });
      go(element).click();
      await flush();
      expect(JSON.parse(clearElectives.mock.calls[1][0].request).stamp).toBe(
        "next"
      );
      expect(text($(element, '[data-id="status"]'))).toBe(
        "Cleared these seats and 1,500 campers."
      );
    });

    it("ELECT-5.17: Cancel while a Clear of too many campers is out still says how many went, and Clear stays offered", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      let answer;
      clearElectives.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      go(element).click();
      await flush();
      $(element, '[data-id="clear-cancel"]').click();
      await flush();
      seatsSetup.mockResolvedValue({ runs: [], hasCampers: true });
      answer({
        runs: 0,
        campers: 3000,
        campersLeft: 1500,
        picture: { ...PICTURE, campers: 1500, weeks: [] }
      });
      await flush();
      await flush();
      // Seen, not only heard: the visible message says it.
      expect(text($(element, '[data-id="error"]'))).toBe(
        "Cleared 3,000 of 4,500 campers. Press Clear again for the rest."
      );
      // No run is open, and campers are left: Clear is still offered.
      expect($(element, '[data-id="no-run"]')).not.toBeNull();
      expect($(element, '[data-id="clear-open"]')).not.toBeNull();
    });

    it("ELECT-5.17: a Clear that ends while campers remain and no run is open still offers Clear", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      clearElectives.mockResolvedValue({
        runs: 2,
        campers: 4,
        picture: PICTURE
      });
      seatsSetup.mockResolvedValue({ runs: [], hasCampers: true });
      go(element).click();
      await flush();
      await flush();
      expect($(element, '[data-id="no-run"]')).not.toBeNull();
      expect($(element, '[data-id="clear-open"]')).not.toBeNull();
    });

    it("ELECT-5.17: an archived season with campers and no runs is never offered Clear", async () => {
      const element = await render(
        finalView(),
        { runs: [], hasCampers: true },
        { readOnly: true }
      );
      expect($(element, '[data-id="no-run"]')).not.toBeNull();
      expect($(element, '[data-id="clear-open"]')).toBeNull();
    });

    it("ELECT-5.17: opened again with campers and no runs, Clear is still offered", async () => {
      const element = await render(finalView(), {
        runs: [],
        hasCampers: true
      });
      expect($(element, '[data-id="no-run"]')).not.toBeNull();
      expect($(element, '[data-id="clear-open"]')).not.toBeNull();
      // A season with no campers and no runs offers none.
      const empty = await render(finalView(), { runs: [], hasCampers: false });
      expect($(empty, '[data-id="clear-open"]')).toBeNull();
    });

    it("ELECT-5.17: a Clear that stopped says so once, however the screen is looked at again", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      jest.useFakeTimers();
      try {
        clearElectives.mockResolvedValue({
          runs: 0,
          campers: 0,
          picture: withWeekOne({ done: 0, total: 9000 })
        });
        clearPicture.mockResolvedValue(
          withWeekOne({ ...STOPPED, total: 9000 })
        );
        go(element).click();
        await flush();
        jest.advanceTimersByTime(3000);
        await flush();
        const lines = () =>
          $$(element, ".message")
            .map(text)
            .filter((said) => said.includes("Clearing stopped after"));
        expect(lines()).toHaveLength(1);
        $(element, 'button[data-scope="season"]').click();
        await flush();
        $(element, 'button[data-scope="w1"]').click();
        await flush();
        expect(lines()).toHaveLength(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it("ELECT-5.17: a small Clear of Week 1 that finished says so, not Week 2's message", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      clearElectives.mockResolvedValue({
        runs: 1,
        campers: 6,
        picture: left2()
      });
      seatsSetup.mockResolvedValue({ runs: [] });
      go(element).click();
      await flush();
      expect(text($(element, '[data-id="status"]'))).toBe(
        "Cleared these seats and 6 campers."
      );
      expect($(element, '[data-id="clear-error"]')).toBeNull();
    });

    it("ELECT-5.17: a big Clear of Week 1 counts its own, then says it went, however Week 2 stands", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      jest.useFakeTimers();
      try {
        clearElectives.mockResolvedValue({
          runs: 0,
          campers: 0,
          picture: withWeekOne({ done: 0, total: 280 })
        });
        clearPicture
          .mockResolvedValueOnce(withWeekOne({ done: 140, total: 280 }))
          .mockResolvedValueOnce(withWeekOne(undefined));
        seatsSetup.mockResolvedValue({ runs: [] });
        go(element).click();
        await flush();
        expect(text(go(element))).toBe("Clearing 0 of 280");
        jest.advanceTimersByTime(3000);
        await flush();
        expect(text(go(element))).toBe("Clearing 140 of 280");
        jest.advanceTimersByTime(3000);
        await flush();
        expect($(element, '[data-id="clear-heading"]')).toBeNull();
        expect(text($(element, '[data-id="status"]'))).toBe(
          "Cleared these seats."
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it("ELECT-5.17: Week 1's Clear that ends as Week 2's starts is not shown Week 2's count", async () => {
      const element = await open();
      $(element, 'button[data-scope="w1"]').click();
      await flush();
      jest.useFakeTimers();
      try {
        // Week 1 is gone within the three seconds; Week 2's Clear has begun.
        const week2Going = pictureWith({ done: 10, total: 280 }, "w2", {
          ...BOTH_FINAL,
          weeks: BOTH_FINAL.weeks.filter((week) => week.weekId !== "w1")
        });
        clearElectives.mockResolvedValue({
          runs: 0,
          campers: 0,
          picture: withWeekOne({ done: 0, total: 9000 })
        });
        clearPicture.mockResolvedValueOnce(week2Going);
        seatsSetup.mockResolvedValue({ runs: [] });
        go(element).click();
        await flush();
        expect(text(go(element))).toBe("Clearing 0 of 9,000");
        jest.advanceTimersByTime(3000);
        await flush();
        expect($(element, '[data-id="clear-heading"]')).toBeNull();
        expect(text($(element, '[data-id="status"]'))).toBe(
          "Cleared these seats."
        );
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it("refused, it says why and draws the season again as it now is", async () => {
    const element = await openClear();
    await finalWeekOnly(element);
    clearElectives.mockRejectedValue({
      body: {
        message:
          '"Chugim · Week 2" is still being worked on. Finalize first, then clear.'
      }
    });
    $(element, '[data-id="clear-go"]').click();
    await flush();
    expect(text($(element, '[data-id="clear-error"]'))).toBe(
      'Nothing was cleared. "Chugim · Week 2" is still being worked on. Finalize first, then clear.'
    );
    expect(clearPicture).toHaveBeenCalledTimes(2);
    expect(
      element.shadowRoot.activeElement === $(element, '[data-id="clear-go"]')
    ).toBe(true);
  });

  // Architecture review 2026-11-30 (#3): about 15 seconds of bad network while a big Clear went
  // on in the background ended in "Nothing was cleared." as the clear went on.
  it("CORE-6.25: a large Clear the screen loses track of says it can't tell whether it was done, never that nothing was cleared", async () => {
    const element = await openClear();
    await finalWeekOnly(element);
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      clearElectives.mockResolvedValue({
        runs: 0,
        campers: 0,
        picture: pictureWith({ done: 0, total: 91200 })
      });
      clearPicture.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      $(element, '[data-id="clear-go"]').click();
      await flush();
      await fiveFailedReads();
      const said = text($(element, '[data-id="clear-error"]'));
      expect(said).toMatch(
        /^Shoresh can't tell whether these seats were cleared\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect(said).not.toMatch(/Nothing was cleared|Couldn't draw/);
    } finally {
      console.error.mockRestore();
      jest.useRealTimers();
    }
  });

  it("CORE-6.25: a Clear sent with no answer says it can't tell whether it was done", async () => {
    const element = await openClear();
    await finalWeekOnly(element);
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      clearElectives.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      clearPicture.mockRejectedValue({
        body: { message: "Disconnected or Canceled" }
      });
      $(element, '[data-id="clear-go"]').click();
      await flush();
      expect(text($(element, '[data-id="clear-error"]'))).toMatch(
        /^Shoresh can't tell whether these seats were cleared\./
      );
    } finally {
      console.error.mockRestore();
    }
  });

  // API-1.181: Clear would be refused while seats it would take are still being worked on, so
  // the panel says so in Clear's own words before it is pressed, and Clear can't be pressed; on a
  // week whose seats are all final it can.
  it("API-1.181: seats still being worked on are said before Clear is pressed, and Clear stays off", async () => {
    const element = await openClear();
    const why = $(element, '[data-id="clear-why"]');
    expect(text(why)).toBe(
      '"Chugim · Week 2" is still being worked on. Finalize first, then clear.'
    );
    const go = $(element, '[data-id="clear-go"]');
    expect(go.disabled).toBe(true);
    // Said beside the Clear it is about, not as an alert.
    expect(go.getAttribute("aria-describedby")).toBe(why.id);
    expect(why.getAttribute("role")).toBeNull();
    await finalWeekOnly(element);
    expect($(element, '[data-id="clear-why"]')).toBeNull();
    expect($(element, '[data-id="clear-go"]').disabled).toBe(false);
    await expect(element).toBeAccessible();
  });

  it("a week with nothing can't be cleared", async () => {
    const view = finalView();
    const element = await render(view);
    clearPicture.mockResolvedValue({
      ...PICTURE,
      campers: 0,
      weeks: PICTURE.weeks.map((w) => ({
        ...w,
        campers: 0,
        campersOnlyHere: 0,
        choices: 0,
        seats: 0,
        runs: 0,
        working: []
      }))
    });
    await choose(element, "build-menu", "clear");
    expect($(element, '[data-id="clear-go"]').disabled).toBe(true);
  });

  it("Cancel, or Escape, goes back with nothing cleared, the cursor on the menu it came from", async () => {
    const element = await openClear();
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    expect($(element, '[data-id="clear-heading"]')).toBeNull();
    expect(
      element.shadowRoot.activeElement === pop(element, "build-menu")
    ).toBe(true);
    clearPicture.mockResolvedValue(PICTURE);
    await choose(element, "build-menu", "clear");
    $(element, '[data-id="clear-body"], [data-id="clear"]').dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    await flush();
    expect($(element, '[data-id="clear-heading"]')).toBeNull();
    expect(clearElectives).not.toHaveBeenCalled();
  });

  it("opens from a committed run's menu too", async () => {
    const element = await render(assignedView());
    clearPicture.mockResolvedValue(PICTURE);
    await choose(element, "build-menu", "clear");
    expect(text($(element, '[data-id="clear-heading"]'))).toBe(
      "Clear Summer 2027"
    );
    $(element, '[data-id="clear-cancel"]').click();
    await flush();
    expect(
      element.shadowRoot.activeElement === pop(element, "build-menu")
    ).toBe(true);
  });
});
