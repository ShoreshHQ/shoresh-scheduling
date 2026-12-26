import setUpItem from "@salesforce/apex/SpecialPlacingController.setUpItem";
import takeOffDay from "@salesforce/apex/SpecialPlacingController.takeOffDay";
import { BuildScreen } from "c/buildScreen";
import { buildTerms } from "c/terms";

// The week on a build screen, through c/buildScreen's interface with a fake screen: choosing a
// program and week, what the week can start from, the counter's lines, Set it up, Take off and a
// rainy day's version, coming back to the window, the same on Generated Schedule and Manual
// Build. Each screen's own suites show the same through its page.

const apex = () => ({ default: jest.fn() });
jest.mock("@salesforce/apex/SpecialPlacingController.setUpItem", () => apex(), {
  virtual: true
});
jest.mock(
  "@salesforce/apex/SpecialPlacingController.takeOffDay",
  () => apex(),
  {
    virtual: true
  }
);

const SEASON = {
  programs: [
    { program: { Id: "p1", Name: "Juniors" } },
    { program: { Id: "p2", Name: "Seniors" } }
  ],
  weeks: [
    { Id: "w1", Name: "Week 1" },
    { Id: "w2", Name: "Week 2" },
    { Id: "w3", Name: "Week 3" }
  ],
  season: {}
};

/** A deferred answer: resolve or reject it later, as the server answers. */
function later() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** A screen as c/buildScreen sees it: what each build screen supplies, all fake. */
class FakeScreen {
  constructor() {
    this.events = [];
    this.editor = {
      showLine: jest.fn(),
      showActivity: jest.fn(),
      say: jest.fn(),
      announce: jest.fn(),
      focusCell: jest.fn()
    };
    this.template = {
      querySelector: (selector) => {
        return selector === '[data-id="week-editor"]' ? this.editor : null;
      }
    };
  }
  dispatchEvent(event) {
    this.events.push(event);
    return true;
  }
}

class Screen extends BuildScreen(FakeScreen) {
  constructor() {
    super();
    this.terms = buildTerms([]);
    this.weekPickerHeld = false;
    this.weekSources = [];
    this.weekSourcesError = null;
    this._offScreen = false;
    this.focusMissed = false;
    this.readAfterRun = false;
    this.load = jest.fn();
    this.refresh = jest.fn(() => true);
    this.buildWeek = {
      loadSetupChanges: jest.fn(),
      loadVersions: jest.fn()
    };
    this.scheduleIdNow = "s1";
    this.adapter = {
      scheduleId: () => this.scheduleIdNow,
      weekSources: jest.fn(),
      keepBeforeRain: jest.fn(() => Promise.resolve("v1"))
    };
    this.takeSetup(SEASON);
  }
}

const eventNames = (screen) => screen.events.map((e) => e.type);

afterEach(() => {
  jest.clearAllMocks();
});

describe("choosing a program and week", () => {
  it("starts on the season's first program and week, and keeps them while the season has them", () => {
    const screen = new Screen();
    expect([screen.programId, screen.weekId]).toEqual(["p1", "w1"]);
    screen.programId = "p2";
    screen.weekId = "w3";
    screen.takeSetup(SEASON);
    expect([screen.programId, screen.weekId]).toEqual(["p2", "w3"]);
    // Week 3 deleted, Seniors renamed only: the program stays, the week is the first.
    screen.takeSetup({
      ...SEASON,
      weeks: SEASON.weeks.slice(0, 2),
      programs: [SEASON.programs[1]]
    });
    expect([screen.programId, screen.weekId]).toEqual(["p2", "w1"]);
    expect(screen.weekKey).toBe("p2|w1");
  });

  it("opens a week of the season, not one it doesn't have, and not while the picker waits", () => {
    const screen = new Screen();
    expect(screen.chooseWeek("w9")).toBe(false);
    expect(screen.chooseWeek("w1")).toBe(true);
    expect(screen.load).not.toHaveBeenCalled();
    screen.weekPickerHeld = true;
    expect(screen.chooseWeek("w2")).toBe(false);
    expect(screen.weekId).toBe("w1");
    screen.weekPickerHeld = false;
    expect(screen.chooseWeek("w2")).toBe(true);
    expect(screen.weekId).toBe("w2");
    expect(screen.load).toHaveBeenCalledTimes(1);
  });

  it("goes back to a program and week after a reload, reading the week once", () => {
    const screen = new Screen();
    expect(screen.choosePlace({ programId: "p2", weekId: "w3" })).toBe(true);
    expect([screen.programId, screen.weekId]).toEqual(["p2", "w3"]);
    expect(screen.load).toHaveBeenCalledTimes(1);
    // The same week, another program: still read once.
    screen.load.mockClear();
    expect(screen.choosePlace({ programId: "p1", weekId: "w3" })).toBe(true);
    expect(screen.load).toHaveBeenCalledTimes(1);
    // A week no longer there: the program, on the week shown.
    screen.load.mockClear();
    expect(screen.choosePlace({ programId: "p2", weekId: "w9" })).toBe(true);
    expect([screen.programId, screen.weekId]).toEqual(["p2", "w3"]);
    expect(screen.load).toHaveBeenCalledTimes(1);
  });

  it("keeps the program shown when the place's program is gone, and nothing moves while the picker waits", () => {
    const screen = new Screen();
    expect(screen.choosePlace({ programId: "gone", weekId: "w2" })).toBe(true);
    expect([screen.programId, screen.weekId]).toEqual(["p1", "w2"]);
    screen.weekPickerHeld = true;
    screen.load.mockClear();
    expect(screen.choosePlace({ programId: "p2", weekId: "w3" })).toBe(false);
    expect(screen.choosePlace({ programId: "p1", weekId: "w3" })).toBe(false);
    expect([screen.programId, screen.weekId]).toEqual(["p1", "w2"]);
    expect(screen.load).not.toHaveBeenCalled();
  });
});

describe("what the week can start from", () => {
  it("lists them for the week shown", async () => {
    const screen = new Screen();
    screen.adapter.weekSources.mockResolvedValue([{ id: "x" }]);
    await expect(screen.loadWeekSources()).resolves.toBe(true);
    expect(screen.adapter.weekSources).toHaveBeenCalledWith({
      programId: "p1",
      weekId: "w1"
    });
    expect(screen.weekSources).toEqual([{ id: "x" }]);
    expect(screen.hasWeekSources).toBe(true);
    expect(screen.startFromLabel).toBe("Start from another week");
  });

  it("drops an answer for a week no longer shown, listed or failed", async () => {
    const screen = new Screen();
    const listed = later();
    screen.adapter.weekSources.mockReturnValueOnce(listed.promise);
    const asked = screen.loadWeekSources();
    screen.weekId = "w2";
    listed.resolve([{ id: "old" }]);
    await expect(asked).resolves.toBe(false);
    expect(screen.weekSources).toEqual([]);

    const failing = later();
    screen.adapter.weekSources.mockReturnValueOnce(failing.promise);
    const failed = screen.loadWeekSources();
    screen.weekId = "w3";
    failing.reject(new Error("no"));
    await expect(failed).resolves.toBe(false);
    expect(screen.weekSourcesError).toBeNull();
  });

  it("says why when they can't be listed, and offers none", async () => {
    const screen = new Screen();
    screen.weekSources = [{ id: "x" }];
    screen.adapter.weekSources.mockRejectedValue({
      body: { message: "Server down." }
    });
    await expect(screen.loadWeekSources()).resolves.toBe(false);
    expect(screen.weekSources).toEqual([]);
    expect(screen.weekSourcesError).toMatch(
      /^Other weeks couldn't be listed\./
    );
  });
});

describe("what the screen says", () => {
  it("says and reads out through the editor, and stays quiet before it is drawn", () => {
    const screen = new Screen();
    screen.say("Week 1 matches setup.");
    screen.announce("Started Week 1.");
    expect(screen.editor.say).toHaveBeenCalledWith("Week 1 matches setup.");
    expect(screen.editor.announce).toHaveBeenCalledWith("Started Week 1.");
    screen.announceText("Version saved.");
    expect(screen.editor.announce).toHaveBeenCalledWith("Version saved.");
    screen.editor = null;
    expect(() => screen.say("x")).not.toThrow();
    expect(() => screen.announce("x")).not.toThrow();
  });
});

// Through what the week editor is given (setUpWith, takeOffWith, rainyWith), as both screens give it.
describe("Set it up, Take off and a rainy day's version", () => {
  it("sets up a noted cell's item on the week's schedule, then reads the week and the season", async () => {
    const screen = new Screen();
    setUpItem.mockResolvedValue({ said: "Set up Carnival." });
    await expect(
      screen.setUpWith({ kind: "event", name: "Carnival" })
    ).resolves.toBe("Set up Carnival.");
    expect(setUpItem).toHaveBeenCalledWith({
      scheduleId: "s1",
      kind: "event",
      name: "Carnival"
    });
    expect(eventNames(screen)).toEqual(["seasonchanged"]);
    expect(screen.load).toHaveBeenCalledWith(true);
  });

  it("sets up nothing on a week with no schedule yet", async () => {
    const screen = new Screen();
    screen.scheduleIdNow = null;
    await expect(
      screen.setUpWith({ kind: "event", name: "Carnival" })
    ).resolves.toBeNull();
    expect(setUpItem).not.toHaveBeenCalled();
    expect(screen.events).toEqual([]);
  });

  it("takes a special day off a day of the week shown, then reads the week and the season", async () => {
    const screen = new Screen();
    screen.weekId = "w2";
    takeOffDay.mockResolvedValue({ said: "Took Field Day off Monday." });
    await expect(
      screen.takeOffWith({ specialDayId: "sd1", day: "2026-07-06" })
    ).resolves.toBe("Took Field Day off Monday.");
    expect(takeOffDay).toHaveBeenCalledWith({
      request: {
        specialDayId: "sd1",
        weekId: "w2",
        day: "2026-07-06",
        answer: null
      }
    });
    expect(eventNames(screen)).toEqual(["seasonchanged"]);
    expect(screen.load).toHaveBeenCalledWith(true);
  });

  it("keeps the week as a version before a rainy day, then lists it and tells the other screens", async () => {
    const screen = new Screen();
    await screen.rainyWith("Before rainy Monday");
    expect(screen.adapter.keepBeforeRain).toHaveBeenCalledWith({
      scheduleId: "s1",
      name: "Before rainy Monday"
    });
    expect(screen.buildWeek.loadVersions).toHaveBeenCalled();
    expect(screen.events.map((e) => [e.type, e.detail])).toEqual([
      ["scheduleschanged", { weekId: "w1", programId: "p1", season: false }]
    ]);
  });
});

describe("coming back to the window", () => {
  let screen;
  beforeEach(() => {
    screen = new Screen();
    screen.connectedCallback();
  });
  afterEach(() => {
    screen.disconnectedCallback();
  });

  it("reads the week again when the screen is shown", () => {
    window.dispatchEvent(new CustomEvent("focus"));
    expect(screen.refresh).toHaveBeenCalledTimes(1);
    expect(screen.buildWeek.loadSetupChanges).not.toHaveBeenCalled();
  });

  it("off screen, reads only what setup changed, and the week once shown again", () => {
    screen.putOffScreen(true);
    window.dispatchEvent(new CustomEvent("focus"));
    expect(screen.refresh).not.toHaveBeenCalled();
    expect(screen.buildWeek.loadSetupChanges).toHaveBeenCalledTimes(1);
    expect(screen.focusMissed).toBe(true);
    screen.putOffScreen(false);
    expect(screen.refresh).toHaveBeenCalledTimes(1);
  });

  it("off screen with no schedule yet, reads nothing; a week that can't be read now is read once work is done", () => {
    screen.scheduleIdNow = null;
    screen.putOffScreen(true);
    window.dispatchEvent(new CustomEvent("focus"));
    expect(screen.buildWeek.loadSetupChanges).not.toHaveBeenCalled();
    screen.refresh.mockReturnValue(false);
    screen.putOffScreen(false);
    expect(screen.readAfterRun).toBe(true);
  });

  it("shown again with no focus missed, reads nothing", () => {
    screen.putOffScreen(true);
    screen.putOffScreen(false);
    expect(screen.refresh).not.toHaveBeenCalled();
  });

  it("stops listening once the screen is gone", () => {
    screen.disconnectedCallback();
    window.dispatchEvent(new CustomEvent("focus"));
    expect(screen.refresh).not.toHaveBeenCalled();
  });
});

describe("focus back after Publish: not out of the menu the director opened again", () => {
  // A read that began when focus was on the green button (focusOn waits) ends after the director
  // opened the menu again (the check's second Publish, 2026-12-26): focus is in its rows, so it
  // stays there; with the menu shut it is the button's, and goes back to it.
  const screenWith = (active) => {
    const screen = new Screen();
    const publish = { focus: jest.fn() };
    screen.template = {
      activeElement: active,
      querySelector: (selector) => {
        if (selector === '[data-id="publish-menu"]') return publish;
        return null;
      }
    };
    screen.focusOn = "publish";
    return { screen, publish };
  };

  it("leaves focus in the open menu", () => {
    const { screen, publish } = screenWith({
      dataset: { id: "publish-menu" },
      opened: true
    });
    expect(screen.focusIsLost()).toBe(false);
    screen.focusBack();
    expect(publish.focus).not.toHaveBeenCalled();
    expect(screen.focusOn).toBeNull();
  });

  it("still brings focus back to the green button when its menu is shut", () => {
    const { screen, publish } = screenWith({
      dataset: { id: "publish-menu" },
      opened: false
    });
    expect(screen.focusIsLost()).toBe(true);
    screen.focusBack();
    expect(publish.focus).toHaveBeenCalledTimes(1);
  });
});

describe("focus back after Publish", () => {
  it("goes to the green Publish menu, else to the grid's cell", () => {
    const screen = new Screen();
    const publish = { focus: jest.fn() };
    let publishShown = true;
    screen.template = {
      activeElement: null,
      querySelector: (selector) => {
        if (selector === '[data-id="week-editor"]') return screen.editor;
        if (selector === '[data-id="publish-menu"]' && publishShown)
          return publish;
        return null;
      }
    };
    screen.focusOn = "publish";
    screen.focusBack();
    expect(publish.focus).toHaveBeenCalledTimes(1);
    expect(screen.focusOn).toBeNull();
    publishShown = false;
    screen.focusedCellKey = "k3";
    screen.focusOn = "publish";
    screen.focusBack();
    expect(screen.editor.focusCell).toHaveBeenCalledWith("k3");
  });
});
