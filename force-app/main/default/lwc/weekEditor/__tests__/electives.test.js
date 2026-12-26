// Elective sets on the week (repo ADR 0018 slice E5; decision 53.2; mock-up
// design-research/electives-r1 grid-a): the sets come first in the drawer, only when the camp has
// any; a set is put down, dragged or typed onto a cell or the cells chosen together, each time
// block on its own; bunks side by side holding it are one cell, "Chugim (3)"; it never swaps; it
// takes up its offerings' places and is not counted as placed; a cell a file noted offers Set it
// up. Synthetic data only.
import { createElement } from "lwc";
import WeekEditor from "c/weekEditor";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { draft } from "./data/draftFixture";
import { flush } from "test-support/flush";

const SET_ID = "a0X000000000001AAA";
const FLAGPOLE = { kind: "F", id: "f1", name: "Flagpole", gone: false };
const SWIM = { kind: "A", id: "a1", name: "Swim", gone: false };
const SOCCER = { kind: "A", id: "a3", name: "Soccer", gone: false };
const CHUGIM = { kind: "E", id: SET_ID, name: "Chugim", gone: false };

// The season setup carries its elective sets (SeasonSetupController: electives, ElectiveMenus):
// Chugim offers Swim (12 seats) and Soccer (no limit); Boating is only proposed; Gaga has 0 seats, which
// does not close it (Greg, 2026-10-26), so Chugim counts 3. Soccer is at the Field, which fits one bunk.
const ELECTIVES = {
  sets: [{ Id: SET_ID, Name: "Chugim" }],
  offerings: [
    {
      Id: "o1",
      ElectiveSet__c: SET_ID,
      Activity__c: "a1",
      Seats__c: 12,
      NoSeatLimit__c: false,
      Proposed__c: false
    },
    {
      Id: "o2",
      ElectiveSet__c: SET_ID,
      Activity__c: "a3",
      Seats__c: null,
      NoSeatLimit__c: true,
      Proposed__c: false
    },
    {
      Id: "o3",
      ElectiveSet__c: SET_ID,
      Activity__c: "a2",
      Seats__c: 10,
      NoSeatLimit__c: false,
      Proposed__c: true
    },
    {
      Id: "o4",
      ElectiveSet__c: SET_ID,
      Activity__c: "a4",
      Seats__c: 0,
      NoSeatLimit__c: false,
      Proposed__c: false
    }
  ],
  linkedChoices: []
};
const ACTIVITY_RECORDS = [
  { Id: "a1", Name: "Swim", Location__c: "pool", Length__c: 1 },
  { Id: "a3", Name: "Soccer", Location__c: "field", Length__c: 1 }
];
const LOCATIONS = [
  { Id: "pool", Name: "Pool", GroupsThatFit__c: 1 },
  { Id: "field", Name: "Field", GroupsThatFit__c: 1 }
];
const SETUP = {
  activities: ACTIVITY_RECORDS,
  locations: LOCATIONS,
  electives: ELECTIVES
};
const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
];

async function render(items, rows, options = {}) {
  const element = createElement("c-week-editor", {
    is: WeekEditor
  });
  element.terms = buildTerms(options.labels || LABELS);
  element.setup = nsRecord(options.setup || SETUP);
  element.weekName = "Week 1";
  element.programName = "Main";
  let shown = null;
  element.addEventListener("statechange", (e) => {
    shown = e.detail.draft;
  });
  const saveRuns = jest.fn(() =>
    Promise.resolve({
      status: "saved",
      conflicts: [],
      schedule: shown.schedule
    })
  );
  element.saveRuns = saveRuns;
  if (options.setUpWith) {
    element.setUpWith = options.setUpWith;
  }
  document.body.appendChild(element);
  const week = draft(items, rows);
  element.show(
    nsRecord({
      ...week,
      activityRecords: ACTIVITY_RECORDS,
      locationRecords: LOCATIONS,
      specials: options.specials || { days: [] },
      ...options.draft
    }),
    true
  );
  await flush();
  return { element, saveRuns };
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const grid = (element) => q(element, '[data-id="edit-grid"]');
const palette = (element) => q(element, "c-build-palette");
const drawn = (gridElement) =>
  [...gridElement.shadowRoot.querySelectorAll("[data-cell]")].map((c) => ({
    key: c.dataset.cell,
    text: (c.querySelector(".cell-name") || {}).textContent,
    colSpan: c.getAttribute("aria-colspan")
  }));
const sentRuns = (saveRuns, n) => saveRuns.mock.calls[n][0][0].runs;

async function fromGrid(element, name, detail) {
  grid(element).dispatchEvent(new CustomEvent(name, { detail }));
  await flush();
}

async function pickSet(element) {
  palette(element).dispatchEvent(
    new CustomEvent("pickelective", { detail: { id: SET_ID } })
  );
  await flush();
}

describe("c-week-editor: elective sets", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("offers the camp's elective sets in the drawer, with their open offerings", async () => {
    const { element } = await render();
    expect(palette(element).electives).toEqual([
      {
        id: SET_ID,
        name: "Chugim",
        words: "3 electives",
        said: "Chugim, Elective set, 3 electives"
      }
    ]);
    const tiles = [
      ...palette(element).shadowRoot.querySelectorAll(
        '[data-id="drawer-tiles"] button'
      )
    ];
    // First, before the activities, with the set's mark.
    expect(tiles[0].dataset.kind).toBe("elective");
    expect(tiles[0].querySelector(".flag")).not.toBeNull();
    expect(tiles[0].querySelector(".tile-name").textContent.trim()).toBe(
      "Chugim"
    );
    expect(tiles[0].querySelector(".tile-words").textContent).toBe(
      "3 electives"
    );
  });

  it("Filter's Short of Goal leaves only activities: no set, no special event", async () => {
    const { element } = await render(undefined, undefined, {
      setup: {
        ...SETUP,
        special: { specialEvents: [{ Id: "ev1", Name: "Color War" }] }
      },
      draft: {
        activityRecords: ACTIVITY_RECORDS.map((one) => ({
          ...one,
          TimesPerWeekMin__c: 3,
          TimesPerWeekMax__c: 5
        }))
      }
    });
    const shown = () => [
      palette(element).electives.length,
      palette(element).events.length
    ];
    const only = async (on) => {
      palette(element).dispatchEvent(
        new CustomEvent("shortonly", { detail: { on } })
      );
      await flush();
    };
    expect(shown()).toEqual([1, 1]);
    await only(true);
    expect(palette(element).shortOnly).toBe(true);
    expect(shown()).toEqual([0, 0]);
    await only(false);
    expect(shown()).toEqual([1, 1]);
  });

  it("CORE-6.13: a set with no open offerings shows no 0, on its tile or its cell", async () => {
    const { element } = await render(undefined, undefined, {
      setup: { ...SETUP, electives: { ...ELECTIVES, offerings: [] } }
    });
    expect(palette(element).electives).toEqual([
      {
        id: SET_ID,
        name: "Chugim",
        words: "",
        said: "Chugim, Elective set"
      }
    ]);
    await pickSet(element);
    await fromGrid(element, "cellclick", { key: "0-1" });
    const cell = grid(element).shadowRoot.querySelector('[data-cell="0-1"]');
    expect(cell.querySelector(".cell-name").textContent).toBe("Chugim");
  });

  it("has no elective tiles when the camp has no sets", async () => {
    const { element } = await render(undefined, undefined, {
      setup: { activities: [], locations: [] }
    });
    expect(palette(element).electives).toEqual([]);
  });

  it("puts a picked set on a cell, which reads as the set and its count", async () => {
    const { element, saveRuns } = await render();
    await pickSet(element);
    expect(palette(element).pickedElectiveId).toBe(SET_ID);
    await fromGrid(element, "cellclick", { key: "0-1" });
    expect(sentRuns(saveRuns, 0)).toEqual([
      expect.objectContaining({
        groupId: "g1",
        firstBlockId: "t2",
        before: [""],
        after: [`E:${SET_ID}`]
      })
    ]);
    const cell = grid(element).shadowRoot.querySelector('[data-cell="0-1"]');
    expect(cell.querySelector(".cell-name").textContent).toBe("Chugim (3)");
    expect(cell.querySelector(".flag")).not.toBeNull();
  });

  it("puts a set over the cells chosen together, each time block on its own, as one step", async () => {
    const { element, saveRuns } = await render();
    // Bunk 1 and Bunk 2, Period 2 and Lunch (Bunk 2 is home by Lunch: refused there), so
    // Period 2 alone for both bunks.
    await fromGrid(element, "cellfocus", { key: "0-1" });
    await fromGrid(element, "cellselect", { key: "1-1", extend: true });
    await pickSet(element);
    expect(saveRuns).toHaveBeenCalledTimes(1);
    expect(sentRuns(saveRuns, 0).map((r) => [r.groupId, r.after])).toEqual([
      ["g1", [`E:${SET_ID}`]],
      ["g2", [`E:${SET_ID}`]]
    ]);
    // Bunk 1 and Bunk 2 side by side: one cell (decision 53.2).
    const cells = drawn(grid(element)).filter((c) => c.text === "Chugim (3)");
    expect(cells).toEqual([expect.objectContaining({ colSpan: "2" })]);
  });

  it("holds each time block on its own when a set covers two of a bunk's blocks", async () => {
    const { element, saveRuns } = await render();
    await fromGrid(element, "cellfocus", { key: "0-1" });
    await fromGrid(element, "cellselect", { key: "0-2", extend: true });
    await pickSet(element);
    expect(sentRuns(saveRuns, 0)).toEqual([
      expect.objectContaining({
        groupId: "g1",
        after: [`E:${SET_ID}`, `E:${SET_ID}`]
      })
    ]);
  });

  it("lists the sets first when typing, and places the one picked", async () => {
    const { element, saveRuns } = await render();
    await fromGrid(element, "editcell", {
      key: "0-1",
      rect: { bottom: 0, left: 0 }
    });
    const input = q(element, '[data-id="slot-input"]');
    let options = [...q(element, '[role="listbox"]').querySelectorAll("li")];
    expect(options[0].textContent.trim()).toBe("Chugim (3)");
    input.value = "chugim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    options = [...q(element, '[role="listbox"]').querySelectorAll("li")];
    // The set only: no "Add" for a name the camp already has as a set.
    expect(options.map((o) => o.textContent.trim())).toEqual(["Chugim (3)"]);
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    await flush();
    expect(sentRuns(saveRuns, 0)[0].after).toEqual([`E:${SET_ID}`]);
  });

  it("never swaps an activity with a set, and says so", async () => {
    const { element, saveRuns } = await render(
      [FLAGPOLE, SWIM, CHUGIM],
      ["1,2,", "1,3,"]
    );
    // Bunk 1's Swim (Period 2) picked up, put down on Bunk 2's Chugim.
    await fromGrid(element, "cellspace", { key: "0-1" });
    await fromGrid(element, "cellspace", { key: "1-1" });
    expect(saveRuns).not.toHaveBeenCalled();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Can’t swap with an elective or an event. Move it to an empty cell instead."
    );
  });

  it("says the camp's own word for electives when it refuses a swap", async () => {
    const { element, saveRuns } = await render(
      [FLAGPOLE, SWIM, CHUGIM],
      ["1,2,", "1,3,"],
      {
        labels: [
          ...LABELS,
          {
            term: "Elective",
            singular: "Chug",
            plural: "Chugim",
            isCustom: true
          }
        ]
      }
    );
    await fromGrid(element, "cellspace", { key: "0-1" });
    await fromGrid(element, "cellspace", { key: "1-1" });
    expect(saveRuns).not.toHaveBeenCalled();
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      "Can’t swap with Chugim or events. Move it to an empty cell instead."
    );
  });

  it("clears a set drawn across bunks from all of them at once", async () => {
    const { element, saveRuns } = await render(
      [FLAGPOLE, CHUGIM],
      ["1,2,", "1,2,"]
    );
    const shown = drawn(grid(element)).find((c) => c.key === "0-1").text;
    expect(shown).toMatch(/^Chugim \(\d+\)$/);
    await fromGrid(element, "clearcell", { key: "0-1" });
    expect(
      sentRuns(saveRuns, 0).map((r) => [r.groupId, r.before, r.after])
    ).toEqual([
      ["g1", [`E:${SET_ID}`], [""]],
      ["g2", [`E:${SET_ID}`], [""]]
    ]);
    // Its Undo names it as its cell showed it, with its open offerings.
    expect(
      q(element, '[data-id="undo"]').title.startsWith(
        `Undo: Cleared ${shown} · Bunk 1 to Bunk 2 · `
      )
    ).toBe(true);
  });

  it("takes up its offerings' places, and isn't counted as placed", async () => {
    // Bunk 1 in Chugim (at the Pool and the Field), Bunk 2 at Soccer on the Field: one more bunk
    // than the Field fits. The dot goes on Soccer, never on the set.
    const { element } = await render(
      [FLAGPOLE, CHUGIM, SOCCER],
      ["1,2,", "1,3,"]
    );
    const checked = element.checked;
    expect(checked.flags.get("2026-06-29|g2|t2")).toBe(
      "More Bunks at Field than fit"
    );
    expect(checked.flags.has("2026-06-29|g1|t2")).toBe(false);
    // Soccer is placed; Chugim's cell is not one to fill.
    const without = await render([FLAGPOLE, SOCCER], ["1,,", "1,2,"]);
    expect(checked.cells.total).toBe(without.element.checked.cells.total - 1);
    expect(checked.cells.filled).toBe(without.element.checked.cells.filled);
  });

  // GEN-2.2, GEN-9.12
  it("counts a division's bunks taking it as one group at a place, and lists a place it overfills", async () => {
    // Both bunks in Chugim, which has Swim at the Pool and Soccer on the Field, each for one group.
    const held = (divisions) => ({
      setup: {
        ...SETUP,
        programs: [
          {
            divisions: divisions.map((groups, i) => ({
              division: { Id: `div${i}` },
              groups: groups.map((id) => ({ Id: id }))
            }))
          }
        ]
      }
    });
    const week = [
      [FLAGPOLE, CHUGIM],
      ["1,2,", "1,2,"]
    ];
    const together = await render(...week, held([["g1", "g2"]]));
    expect(together.element.measure.look).toEqual([]);
    const apart = await render(...week, held([["g1"], ["g2"]]));
    expect(apart.element.measure.look).toEqual([
      expect.objectContaining({
        kind: "overlapping",
        text: "Chugim · Monday · Period 2: More Bunks at Pool than fit · More Bunks at Field than fit",
        groupId: "g1",
        dateValue: "2026-06-29",
        blockId: "t2"
      })
    ]);
  });

  // GEN-9.12: what Finalize would refuse on a special day, and where its line goes.
  it("lists a place elective sets overfill on a special day, and goes to that day", async () => {
    const plan = {
      dateValue: "2026-06-30",
      problem: null,
      blocks: [
        { id: "s1", name: "Block 1", startTime: "09:00", endTime: "10:00" }
      ],
      groups: [{ id: "g1", name: "Bunk 1" }],
      items: [CHUGIM],
      rows: ["1"]
    };
    const maccabiah = {
      dateValue: "2026-06-30",
      day: "Tuesday",
      specialDayId: "sd1",
      name: "Maccabiah Day",
      plan,
      // Teen 1, of another program, takes Chugim then too.
      whole: {
        ...plan,
        groups: [...plan.groups, { id: "t1", name: "Teen 1" }],
        rows: ["1", "1"]
      }
    };
    const setup = {
      ...SETUP,
      programs: [["g1", "g2"], ["t1"]].map((groups, i) => ({
        divisions: [
          {
            division: { Id: `div${i}` },
            groups: groups.map((id) => ({ Id: id }))
          }
        ]
      }))
    };
    const { element } = await render([FLAGPOLE], ["1,,", "1,,"], {
      specials: { days: [maccabiah] },
      setup
    });
    const [line, ...more] = element.measure.look;
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      kind: "overlapping",
      text: "Chugim · Tuesday · Block 1: More Bunks at Pool than fit · More Bunks at Field than fit",
      dateValue: "2026-06-30"
    });
    // ELECT-5.13: with room for both, Teens' regular use of that Tuesday isn't counted as well.
    const roomForBoth = await render([FLAGPOLE], ["1,,", "1,,"], {
      specials: { days: [maccabiah] },
      setup,
      draft: {
        locationRecords: LOCATIONS.map((l) => ({ ...l, GroupsThatFit__c: 2 })),
        otherPrograms: [
          {
            dateValue: "2026-06-30",
            startTime: "09:00",
            endTime: "10:00",
            locationId: "pool",
            groups: 1,
            names: ["Teen swim"]
          }
        ]
      }
    });
    expect(roomForBoth.element.measure.look).toEqual([]);
    q(element, '[data-view="group"]').click();
    await flush();
    element.showLine(line);
    await flush();
    expect(q(element, '[data-view="day"]').getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(
      [...element.shadowRoot.querySelectorAll("[data-index]")]
        .filter((pill) => pill.getAttribute("aria-pressed") === "true")
        .map((pill) => pill.dataset.index)
    ).toEqual(["1"]);
    expect(element.shadowRoot.activeElement.dataset.index).toBe("1");
    // And again, already there.
    element.shadowRoot.activeElement.blur();
    element.showLine(line);
    await flush();
    expect(element.shadowRoot.activeElement.dataset.index).toBe("1");
  });

  it("offers Set it up on a cell a file noted as an elective", async () => {
    const setUpWith = jest
      .fn()
      .mockResolvedValue('"Chugim" is set up as an elective set.');
    const noted = { kind: "E", id: "", name: "Chugim", gone: false };
    const { element } = await render([FLAGPOLE, noted], ["1,2,", "1,,"], {
      setUpWith
    });
    await fromGrid(element, "cellfocus", { key: "0-1" });
    const offer = q(element, '[data-id="set-up-offer"]');
    expect(offer.textContent.replace(/\s+/g, " ").trim()).toMatch(
      /^Chugim isn't set up yet ·\s?Set it up$/
    );
    const button = q(element, '[data-id="set-up"]');
    expect(button.getAttribute("aria-label")).toBe(
      "Set up Chugim as an elective set"
    );
    button.click();
    await flush();
    expect(setUpWith).toHaveBeenCalledWith({ kind: "E", name: "Chugim" });
    expect(q(element, '[data-id="notice"]').textContent).toBe(
      '"Chugim" is set up as an elective set.'
    );
  });

  it("Set it up tried again takes away what stopped it last time", async () => {
    const setUpWith = jest
      .fn()
      .mockRejectedValue({ body: { message: "No access." } });
    const noted = { kind: "E", id: "", name: "Chugim", gone: false };
    const { element } = await render([FLAGPOLE, noted], ["1,2,", "1,,"], {
      setUpWith
    });
    const said = [];
    element.addEventListener("errorchange", (e) => said.push(e.detail));
    await fromGrid(element, "cellfocus", { key: "0-1" });
    q(element, '[data-id="set-up"]').click();
    await flush();
    expect(said).toEqual([
      { message: expect.stringMatching(/^Chugim wasn't set up\./) }
    ]);
    q(element, '[data-id="set-up"]').click();
    expect(said[1]).toEqual({ message: null, was: said[0].message });
  });

  it("is accessible with a set on the grid and in the drawer", async () => {
    const { element } = await render([FLAGPOLE, CHUGIM], ["1,2,", "1,2,"]);
    await expect(element).toBeAccessible();
  });
});
