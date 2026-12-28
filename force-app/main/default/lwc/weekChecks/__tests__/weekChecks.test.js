import { createElement } from "lwc";
import WeekChecks from "c/weekChecks";
import { nameHoldsWhatIsSeen } from "test-support/label-in-name";
import { counterWords } from "../lines";
import { measureWeek } from "c/engine";
import readAccepted from "@salesforce/apex/WeekAccepts.accepted";
import keepAccepted from "@salesforce/apex/WeekAccepts.accept";
import { savesTold } from "test-support/saves-told";
import { flush } from "test-support/flush";

// The Why list, the Build menu's first row (c/weekEditor), on its own, given a week's measure (c/engine measureWeek of a checked
// week made by hand). The screens' own tests cover it with the real engine.

const DAYS = [{ groups: [{ id: "g1" }, { id: "g2" }] }];
const ACTIVITIES = [
  { id: "a1", name: "Swim", minPerWeek: 2, maxPerWeek: null, notFor: [] },
  { id: "a2", name: "Soccer", minPerWeek: 0, maxPerWeek: 1, notFor: [] }
];
const CHECKED = {
  cells: { filled: 4, total: 10 },
  placements: [
    { kind: "A", groupId: "g1", id: "a1" },
    { kind: "A", groupId: "g1", id: "a2" },
    { kind: "A", groupId: "g1", id: "a2" },
    { kind: "A", groupId: "g2", id: "a2" }
  ],
  overlapping: [
    {
      dateValue: "2026-06-29",
      groupId: "g1",
      blockId: "t2",
      rules: ["groupsAtOnce"],
      text: "Bunk 1 · Monday · Period 2: Over its limit of 1 Bunk at once"
    }
  ],
  spread: [],
  spreadBy: [],
  hasSpreadTargets: false
};
const MEASURE = measureWeek(CHECKED, ACTIVITIES, DAYS);

function render(props = {}) {
  const element = createElement("c-week-checks", {
    is: WeekChecks
  });
  const { onsaid, ...rest } = props;
  if (onsaid) {
    element.addEventListener("said", onsaid);
  }
  Object.assign(element, { measure: MEASURE, resetKey: 1, ...rest });
  // Its rows are a menu's: the Build menu's pop-over (c/railSub) in the app.
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Build");
  menu.appendChild(element);
  document.body.appendChild(menu);
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const qa = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
/** What the menu's row, and Build's mark, say there is to look at; null for nothing. */
const rowSays = (element) =>
  q(element, '[data-id="counter-list"]')?.getAttribute("aria-label") ?? null;
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

describe("c-week-checks: the counter", () => {
  beforeEach(() => {
    // Nothing kept with the week unless a test says so.
    readAccepted.mockReset();
    readAccepted.mockResolvedValue("[]");
    keepAccepted.mockReset();
    keepAccepted.mockResolvedValue("[]");
  });
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  // axe aria-required-children, in the org 2026-12-26: Why's pop-over is a menu, and a menu may hold
  // only its rows, so the counter draws no live region (said through the editor) and no alert of
  // its own. The check runs on the menu around it: on the counter alone, axe never looks at it.
  it("holds nothing in its menu but rows: no live region, and no alert, inside it", async () => {
    keepAccepted.mockRejectedValue(new Error("timed out"));
    const element = render({ scheduleId: "s1" });
    await flush();
    q(element, ".accept").click();
    await flush();
    expect(q(element, '[data-id="accept-problem"]')).not.toBeNull();
    expect(q(element, "[aria-live], [role=alert], [role=status]")).toBeNull();
    await expect(element.parentElement).toBeAccessible();
  });

  // WCAG 2.5.3, axe label-content-name-mismatch in the org (2026-12-26): "Art" beside "6 short ·
  // 6 groups" was read "Art6 short · 6 groups", which the row's name "Art: 6 short · 6 groups"
  // does not hold.
  it("every activity row's spoken name holds what is seen on it, its name and its numbers apart by a space", async () => {
    const element = render();
    await flush();
    const rows = qa(element, "button[data-activity]");
    expect(rows.length).toBeGreaterThan(1);
    // Both kinds of row are here: a short one and an over one.
    const under = (id) =>
      qa(element, `ul[aria-labelledby^="${id}"] button[data-activity]`);
    expect(under("under").length).toBeGreaterThan(0);
    expect(under("over").length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(nameHoldsWhatIsSeen(row)).toBe(true);
    }
  });

  // CORE-6.5
  it("says how much there is to look at, for its row and Build's mark, each time it changes", async () => {
    const element = createElement("c-week-checks", { is: WeekChecks });
    const told = [];
    element.addEventListener("lookchange", (e) => told.push(e.detail));
    Object.assign(element, { measure: MEASURE, resetKey: 1 });
    document.body.appendChild(element);
    await flush();
    expect(text(q(element, '[data-id="placed"]'))).toBe("4of 10 placed");
    const first = {
      words: "6 Open · 3 short · 1 over · 1 to look at",
      marked: true
    };
    expect(told).toEqual([first]);
    element.measure = measureWeek(
      { cells: { filled: 2, total: 2 }, placements: [] },
      [],
      DAYS
    );
    await flush();
    expect(told).toEqual([first, { words: "", marked: false }]);
  });

  // Greg 2026-12-25: a problem must never be only somewhere nobody would look. Each kind of line,
  // alone, brings Build's mark. By hand, Open and short are only the week not done yet: counted in
  // the menu, not marked.
  const ALONE = { open: [], under: [], over: [], look: [], notes: [] };
  const ONE = { key: "k", text: "Bunk 1 · Monday · Period 2: Something" };
  const COUNT = (count, rows) => ({ ...MEASURE.under, count, rows });
  it.each([
    ["Open", { open: [ONE] }, false],
    ["short", { under: MEASURE.under }, false],
    ["over", { over: MEASURE.over }, true],
    ["to look at", { look: [ONE] }, true],
    ["a note", { notes: [ONE] }, true]
  ])("%s alone brings the mark", async (_, some, byHandToo) => {
    const measure = {
      ...MEASURE,
      ...ALONE,
      under: COUNT(0, []),
      over: COUNT(0, []),
      ...some
    };
    const toldOf = async (byHand) => {
      const element = createElement("c-week-checks", { is: WeekChecks });
      const told = [];
      element.addEventListener("lookchange", (e) => told.push(e.detail));
      Object.assign(element, { measure, resetKey: 1, byHand });
      document.body.appendChild(element);
      await flush();
      return told;
    };
    const words = expect.stringMatching(/./);
    expect(await toldOf(false)).toEqual([{ words, marked: true }]);
    expect(await toldOf(true)).toEqual([{ words, marked: byHandToo }]);
  });

  // A problem must never be only somewhere nobody would look (Greg 2026-12-25).
  const NOTHING = {
    ...measureWeek(
      { cells: { filled: 2, total: 2 }, placements: [] },
      [],
      DAYS
    ),
    open: [],
    notes: []
  };
  const LINE = { key: "k", text: "Bunk 1 · Monday · Period 2: Why" };
  it.each([
    ["an Open cell", { total: 3, open: [{ ...LINE, kind: "open" }] }, "1 Open"],
    [
      "a cell cleared by hand",
      { open: [{ ...LINE, kind: "open", kept: true }] },
      "1 cleared by hand"
    ],
    ["cells not filled yet", { placed: 1, total: 3 }, "2 Open"],
    ["an activity short", { under: MEASURE.under }, "3 short"],
    ["an activity over", { over: MEASURE.over }, "1 over"],
    ["a line to look at", { look: MEASURE.look }, "1 to look at"],
    ["a note", { notes: [{ ...LINE, kind: "note" }] }, "Notes"]
  ])("%s alone is said", async (_, some, words) => {
    const element = render({ measure: { ...NOTHING, ...some } });
    await flush();
    expect(rowSays(element)).toBe(words);
  });

  // Listed or not, every cell not filled is Open; one cleared by hand is never one of them.
  it("counts the cells with no reason beside those listed, and an Accept takes off its own alone", async () => {
    const line = (n, more) => ({
      key: `k${n}`,
      kind: "open",
      text: `Bunk 1 · Monday · Period ${n}: Why`,
      ...more
    });
    const saysThenAccepted = async (open) => {
      const element = render({
        measure: { ...NOTHING, placed: 0, total: 34, open }
      });
      await flush();
      return open.reduce(
        async (before) => {
          const said = await before;
          q(element, ".accept").click();
          await flush();
          return [...said, rowSays(element)];
        },
        [rowSays(element)]
      );
    };
    expect(await saysThenAccepted([line(1)])).toEqual(["34 Open", "33 Open"]);
    expect(await saysThenAccepted([line(1, { kept: true })])).toEqual([
      "34 Open · 1 cleared by hand",
      "34 Open"
    ]);
    expect(await saysThenAccepted([line(1, { kept: true }), line(2)])).toEqual([
      "34 Open · 1 cleared by hand",
      "34 Open",
      "33 Open"
    ]);
  });

  // API-1.30: the AI's needs_a_look is the screen's own mark, whatever is or isn't listed.
  const REASON = { ...LINE, kind: "open" };
  it.each([
    ["nothing", {}, [], false, false],
    ["Open cells with no reason listed", { placed: 1 }, [], true, false],
    ["an Open cell listed", { placed: 1, open: [REASON] }, [], true, false],
    [
      "the only Open cell accepted",
      { placed: 1, open: [REASON] },
      [REASON],
      false,
      false
    ],
    [
      "one of two Open cells accepted",
      { placed: 0, open: [REASON] },
      [REASON],
      true,
      false
    ],
    [
      "a cell cleared by hand",
      { open: [{ ...REASON, kept: true }] },
      [],
      false,
      false
    ],
    ["an activity short", { under: MEASURE.under }, [], true, false],
    ["an activity over", { over: MEASURE.over }, [], true, true],
    ["a line to look at", { look: MEASURE.look }, [], true, true],
    ["a note", { notes: [{ ...LINE, kind: "note" }] }, [], true, true],
    ["setup changed", { setupChanged: true }, [], true, true]
  ])(
    "%s: the screen's mark and the AI's needs_a_look agree, on a generated week and one built by hand",
    async (
      _,
      { setupChanged = false, ...some },
      accepted,
      generated,
      manual
    ) => {
      const measure = { ...NOTHING, ...some };
      readAccepted.mockResolvedValue(
        JSON.stringify(
          accepted.map((line) => ({ k: line.key, s: null, n: null }))
        )
      );
      const both = async (byHand) => {
        const element = createElement("c-week-checks", { is: WeekChecks });
        const told = [];
        element.addEventListener("lookchange", (e) => told.push(e.detail));
        Object.assign(element, {
          measure,
          resetKey: 1,
          scheduleId: "s1",
          byHand,
          setupChanged
        });
        document.body.appendChild(element);
        await flush();
        const words = counterWords(
          measure,
          accepted,
          undefined,
          undefined,
          setupChanged,
          byHand
        );
        return [told.at(-1).marked, words.needs_a_look];
      };
      expect(await both(false)).toEqual([generated, generated]);
      expect(await both(true)).toEqual([manual, manual]);
    }
  );

  it("only cells cleared by hand: listed to be explained, with no needs-a-look mark", async () => {
    const element = createElement("c-week-checks", { is: WeekChecks });
    const told = [];
    element.addEventListener("lookchange", (e) => told.push(e.detail));
    const open = [{ ...LINE, kind: "open", kept: true }];
    Object.assign(element, { measure: { ...NOTHING, open }, resetKey: 1 });
    document.body.appendChild(element);
    await flush();
    expect(told).toEqual([{ words: "1 cleared by hand", marked: false }]);
    // An AI is told which they are, so it never lists them as something to look at.
    const both = [...open, { ...LINE, key: "k2", kind: "open" }];
    expect(counterWords({ ...NOTHING, open: both }, []).open).toEqual([
      { line: LINE.text, can_accept: true, cleared_by_hand: true },
      { line: LINE.text, can_accept: true }
    ]);
  });

  it("every cell filled and nothing to look at: no list at all", async () => {
    const element = render({ measure: NOTHING });
    await flush();
    expect(rowSays(element)).toBeNull();
  });

  // CORE-6.5
  it("opens: the bar, still needed, under, over, and what else needs a look", async () => {
    const element = render();
    await flush();
    expect(q(element, ".bar-fill").getAttribute("style")).toBe("width: 40%;");
    expect(text(q(element, '[data-id="still-needed"]'))).toBe("6still needed");
    // Swim: two a week for two bunks; Bunk 1 has one, Bunk 2 none: 1 of 4, 3 under.
    expect(text(q(element, '[data-id="under"]'))).toBe("3short");
    const under = qa(element, 'ul[aria-labelledby] button[data-activity="a1"]');
    expect(under.map(text)).toEqual(["Swim 3 short · 2 groups"]);
    expect(under[0].getAttribute("aria-label")).toBe(
      "Swim: 3 short · 2 groups"
    );
    // Soccer: one a week at most, Bunk 1 has two: 2 of 1, 1 over, said in words, no dot.
    expect(text(q(element, '[data-id="over"]'))).toBe("1over");
    const over = q(element, 'button[data-activity="a2"]');
    expect(text(over)).toBe("Soccer 1 over · 1 group");
    expect(over.querySelector(".scheduler-look-mark")).toBeNull();
    expect(over.getAttribute("aria-label")).toBe("Soccer: 1 over · 1 group");
    expect(text(q(element, '[data-id="look"]'))).toBe("1to look at");
    expect(qa(element, ".look-row").map(text)).toEqual([
      "Bunk 1 · Monday · Period 2: Over its limit of 1 Bunk at once"
    ]);
    await expect(element).toBeAccessible();
  });

  it("CORE-6.13: with goals and limits met, no 0 short or 0 over; nothing to look at shows nothing", async () => {
    const element = render({
      measure: measureWeek(
        {
          cells: { filled: 2, total: 2 },
          placements: [
            { kind: "A", groupId: "g1", id: "a1" },
            { kind: "A", groupId: "g1", id: "a1" },
            { kind: "A", groupId: "g2", id: "a1" },
            { kind: "A", groupId: "g2", id: "a1" }
          ]
        },
        ACTIVITIES,
        DAYS
      )
    });
    await flush();
    // CORE-6.13: no "0 short" or "0 over" (word walk W3: the desktop's grey 0 is gone).
    expect(q(element, '[data-id="under"]')).toBeNull();
    expect(q(element, '[data-id="over"]')).toBeNull();
    expect(q(element, '[data-id="look"]')).toBeNull();
    // Every cell filled: no "0 still needed" line (UX pass 2026-11-10; design guide, a zero that
    // asks for attention is left out).
    expect(q(element, '[data-id="still-needed"]')).toBeNull();
  });

  it("without goals or limits there is no under or over", async () => {
    const element = render({
      measure: measureWeek(
        { cells: { filled: 1, total: 2 }, placements: [] },
        [],
        DAYS
      )
    });
    await flush();
    expect(q(element, '[data-id="under"]')).toBeNull();
    expect(q(element, '[data-id="over"]')).toBeNull();
  });

  it("an under or over row shows that activity, for the page", async () => {
    const element = render();
    const shown = [];
    element.addEventListener("showactivity", (e) => shown.push(e.detail));
    await flush();
    q(element, 'button[data-activity="a2"]').click();
    await flush();
    expect(shown).toEqual([{ activityId: "a2" }]);
  });

  it("a line to look at takes the director there", async () => {
    const element = render();
    const located = [];
    element.addEventListener("locate", (e) => located.push(e.detail));
    await flush();
    q(element, ".look-row").click();
    expect(located).toEqual([
      expect.objectContaining({
        kind: "overlapping",
        groupId: "g1",
        dateValue: "2026-06-29",
        blockId: "t2"
      })
    ]);
  });

  it("a changed setup is the list's first line to look at, in the foot's words, and opens Update to match setup (Greg, 2026-12-26)", async () => {
    const element = render({ setupChanged: true });
    const matched = [];
    const located = [];
    element.addEventListener("matchsetup", () => matched.push(true));
    element.addEventListener("locate", (e) => located.push(e.detail));
    await flush();
    const rows = qa(element, ".look-row");
    expect(rows.map(text)).toEqual([
      "Changed since: setup",
      expect.stringContaining("")
    ]);
    expect(text(q(element, '[data-id="look"]'))).toBe("2to look at");
    // A line of words: no dot, no mark of its own, nothing to Accept.
    expect(rows[0].querySelector(".scheduler-look-mark, c-dot")).toBeNull();
    expect(rows[0].parentElement.querySelector(".accept")).toBeNull();
    rows[0].click();
    expect(matched).toHaveLength(1);
    expect(located).toEqual([]);
  });

  it("with the setup unchanged the list has no such line", async () => {
    const element = render();
    await flush();
    expect(qa(element, ".look-row").map(text)).not.toContain(
      "Changed since: setup"
    );
  });

  it("before a week is measured there is nothing to look at", async () => {
    const element = render({ measure: null });
    await flush();
    expect(rowSays(element)).toBeNull();
  });

  describe("Accept (decisions 16 and 43)", () => {
    // Swim under, Soccer over, one overlap and one spread line to look at.
    const SPREAD = {
      ...CHECKED,
      hasSpreadTargets: true,
      spread: ["Swim · Bunk 2: 1 more needed by Wednesday"],
      spreadBy: [
        { groupId: "g2", activityId: "a1", missing: 1, byDay: "Wednesday" }
      ]
    };
    const open = async (props) => {
      const element = render(props);
      await flush();
      return element;
    };
    const accepts = (element) =>
      qa(element, ".accept").map((b) => b.getAttribute("aria-label"));
    const keyOn = (target, key) =>
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
      );

    it("an under, over or spread line has Accept; a clash between cells has none, as on the desktop", async () => {
      const element = await open({
        measure: measureWeek(SPREAD, ACTIVITIES, DAYS)
      });
      expect(accepts(element)).toEqual([
        "Accept: Swim, 3 short · 2 groups",
        "Accept: Soccer, 1 over · 1 group",
        "Accept: Swim · Bunk 2: 1 more needed by Wednesday"
      ]);
      await expect(element).toBeAccessible();
    });

    it("Accept tucks the line away, says so, and focus moves to the next line", async () => {
      const element = await open();
      const accepted = jest.fn();
      element.addEventListener("accept", accepted);
      const said = jest.fn();
      element.addEventListener("said", said);
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(q(element, 'button[data-activity="a1"]')).toBeNull();
      expect(accepted.mock.calls[0][0].detail).toMatchObject({
        id: "a1",
        placed: 1,
        goal: 4
      });
      // Said through the editor's one live region, never one of its own inside the menu.
      expect(said.mock.calls.map((c) => c[0].detail.text)).toEqual([
        "Accepted: Swim, 3 short · 2 groups."
      ]);
      expect(q(element, "[aria-live]")).toBeNull();
      expect(element.shadowRoot.activeElement).toBe(
        q(element, 'button[data-activity="a2"]')
      );
      // The numbers stay the week's: the drawer shows the same ones.
      expect(text(q(element, '[data-id="under"]'))).toBe("3short");
    });

    it("the keyboard reaches Accept: Down from a line, Enter accepts it", async () => {
      const element = await open();
      const row = q(element, 'button[data-activity="a2"]');
      row.focus();
      keyOn(row, "ArrowDown");
      await flush();
      const accept = q(element, '.accept[data-key^="over|a2|"]');
      expect(element.shadowRoot.activeElement).toBe(accept);
      accept.click();
      await flush();
      expect(q(element, 'button[data-activity="a2"]')).toBeNull();
      // The next line: the one to look at.
      expect(element.shadowRoot.activeElement).toBe(q(element, ".look-row"));
    });

    // CORE-6.21: "Looks right" kept for a day's changes of area, from when they were lines here.
    it("a line accepted when movement was one of these reads cleanly and hides nothing", async () => {
      const DAY = "walks|2026-06-29|g1";
      readAccepted.mockResolvedValue(
        JSON.stringify([{ k: `${DAY}|3`, s: DAY, n: 3 }])
      );
      const moved = measureWeek(
        {
          ...CHECKED,
          walks: [
            {
              groupId: "g1",
              name: "Bunk 1",
              total: 3,
              text: "Bunk 1: 3 changes of area. Monday: 3.",
              days: [{ dateValue: "2026-06-29", changes: 3 }]
            }
          ]
        },
        ACTIVITIES,
        DAYS
      );
      const listed = async (measure) => {
        const element = render({ measure, scheduleId: "s1" });
        await flush();
        expect(element.shadowRoot.textContent).not.toContain("Couldn't read");
        return element.shadowRoot.textContent;
      };
      expect(moved.movement).toHaveLength(1);
      expect(await listed(moved)).toBe(await listed(MEASURE));
      // An AI reads it apart, and nothing else it reads moves.
      const { movement, ...read } = counterWords(moved, []);
      expect(movement).toEqual(["Bunk 1: 3 changes of area. Monday: 3."]);
      expect(read).toEqual(counterWords(MEASURE, []));
    });

    it("goes once every line is accepted, and says so, for focus to go to the menu's word", async () => {
      const element = await open({
        measure: { ...NOTHING, under: MEASURE.under, over: MEASURE.over }
      });
      const looked = jest.fn();
      element.addEventListener("looked", looked);
      q(element, '.accept[data-key^="under|"]').click();
      await flush();
      expect(rowSays(element)).toBe("1 over");
      expect(looked).not.toHaveBeenCalled();
      q(element, '.accept[data-key^="over|"]').click();
      await flush();
      expect(rowSays(element)).toBeNull();
      expect(looked).toHaveBeenCalledTimes(1);
    });

    // A week whose Swim and Soccer counts are given: Swim needs 2 a bunk (goal 4), Soccer 1 a bunk.
    const swimSoccer = (swims, soccers, spread) =>
      measureWeek(
        {
          ...CHECKED,
          overlapping: [],
          placements: [
            ...swims.map((g) => ({ kind: "A", groupId: g, id: "a1" })),
            ...soccers.map((g) => ({ kind: "A", groupId: g, id: "a2" }))
          ],
          ...(spread || {})
        },
        ACTIVITIES,
        DAYS
      );
    const swimRow = (element) => q(element, 'button[data-activity="a1"]');
    const soccerRow = (element) => q(element, 'button[data-activity="a2"]');

    it("CORE-6.8: an accepted under line comes back when it gets worse, and stays away when the same or better", async () => {
      // Swim 2 of 4 accepted.
      const element = await open({ measure: swimSoccer(["g1", "g2"], []) });
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(swimRow(element)).toBeNull();
      // Better: 3 of 4. Still accepted.
      element.measure = swimSoccer(["g1", "g2", "g2"], []);
      await flush();
      expect(swimRow(element)).toBeNull();
      // Back to 2 of 4: the same as accepted. Still accepted.
      element.measure = swimSoccer(["g1", "g2"], []);
      await flush();
      expect(swimRow(element)).toBeNull();
      // Worse: 1 of 4. It comes back, no longer accepted.
      element.measure = swimSoccer(["g1"], []);
      await flush();
      expect(text(swimRow(element))).toBe("Swim 3 short · 2 groups");
      // Back to 2 of 4, what was accepted: tucked away again, as on the desktop.
      element.measure = swimSoccer(["g1", "g2"], []);
      await flush();
      expect(swimRow(element)).toBeNull();
    });

    it("CORE-6.8: an accepted over line comes back when further over, and stays away when the same or better", async () => {
      // Soccer 4 of 2, over by 2, accepted.
      const element = await open({
        measure: swimSoccer([], ["g1", "g1", "g2", "g2"])
      });
      expect(text(soccerRow(element))).toBe("Soccer 2 over · 2 groups");
      q(element, '.accept[data-key^="over|a2|"]').click();
      await flush();
      expect(soccerRow(element)).toBeNull();
      // Better: 3 of 2.
      element.measure = swimSoccer([], ["g1", "g1", "g2"]);
      await flush();
      expect(soccerRow(element)).toBeNull();
      // Worse: 5 of 2.
      element.measure = swimSoccer([], ["g1", "g1", "g1", "g2", "g2"]);
      await flush();
      // Back, and its words say it is worse: 3 over now, in the same two bunks.
      expect(text(soccerRow(element))).toBe("Soccer 3 over · 2 groups");
    });

    it("CORE-6.8: an accepted early-week goal comes back when more is missing by its day", async () => {
      const by = (missing) => ({
        hasSpreadTargets: true,
        spread: [`Swim · Bunk 2: ${missing} more needed by Wednesday`],
        spreadBy: [
          { groupId: "g2", activityId: "a1", missing, byDay: "Wednesday" }
        ]
      });
      const element = await open({ measure: swimSoccer(["g1"], [], by(1)) });
      q(element, '.accept[data-key^="spread|"]').click();
      await flush();
      expect(q(element, ".look-row")).toBeNull();
      element.measure = swimSoccer(["g1"], [], by(2));
      await flush();
      expect(text(q(element, ".look-row"))).toContain(
        "2 more needed by Wednesday"
      );
    });

    // The week's accepts as kept with it (WeekAccepts), as the server stores them.
    const kept = (lines) =>
      JSON.stringify(lines.map(([k, s, n]) => ({ k, s, n })));

    it("CORE-6.9: an Accept is kept with the week, and a later visit reads it back: the line stays away", async () => {
      const element = await open({
        measure: swimSoccer(["g1", "g2"], []),
        scheduleId: "s1"
      });
      expect(readAccepted).toHaveBeenCalledWith({ scheduleId: "s1" });
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(keepAccepted).toHaveBeenCalledWith({
        scheduleId: "s1",
        line: JSON.stringify({ k: "under|a1|2|4", s: "under|a1", n: 2 })
      });
      element.parentNode.removeChild(element);
      // Someone opens the week later: what was kept is read, and Swim 2 of 4 stays away.
      readAccepted.mockResolvedValue(kept([["under|a1|2|4", "under|a1", 2]]));
      const later = await open({
        measure: swimSoccer(["g1", "g2"], []),
        scheduleId: "s1"
      });
      expect(swimRow(later)).toBeNull();
    });

    it("CORE-6.9: a kept accept still comes back when the week is worse than when it was accepted (CORE-6.8)", async () => {
      readAccepted.mockResolvedValue(kept([["under|a1|2|4", "under|a1", 2]]));
      const worse = await open({
        measure: swimSoccer(["g1"], []),
        scheduleId: "s1"
      });
      expect(text(swimRow(worse))).toBe("Swim 3 short · 2 groups");
      worse.parentNode.removeChild(worse);
      const better = await open({
        measure: swimSoccer(["g1", "g2", "g2"], []),
        scheduleId: "s1"
      });
      expect(swimRow(better)).toBeNull();
    });

    it("CORE-6.9: an over line and an early-week goal are kept the same way", async () => {
      readAccepted.mockResolvedValue(
        kept([
          ["over|a2|4|2", "over|a2", 2],
          ["x", "spread|g2|a1|Wednesday", 1]
        ])
      );
      const element = await open({
        measure: swimSoccer(["g1"], ["g1", "g1", "g2", "g2"], {
          hasSpreadTargets: true,
          spread: ["Swim · Bunk 2: 1 more needed by Wednesday"],
          spreadBy: [
            { groupId: "g2", activityId: "a1", missing: 1, byDay: "Wednesday" }
          ]
        }),
        scheduleId: "s1"
      });
      expect(soccerRow(element)).toBeNull();
      expect(q(element, ".look-row")).toBeNull();
    });

    it("CORE-6.9: a rebuild (shown again with nothing kept) shows every line; another week's accepts never touch this one (CORE-6.8)", async () => {
      readAccepted.mockResolvedValue(kept([["under|a1|2|4", "under|a1", 2]]));
      const element = await open({
        measure: swimSoccer(["g1", "g2"], []),
        scheduleId: "s1"
      });
      expect(swimRow(element)).toBeNull();
      // Rebuilt: the server cleared the week's accepts, and the page shows it again.
      readAccepted.mockResolvedValue("[]");
      element.resetKey = 2;
      await flush();
      expect(swimRow(element)).not.toBeNull();
      // Another week, the same Swim numbers, nothing accepted there: this week's accept is not used.
      readAccepted.mockImplementation(({ scheduleId }) =>
        Promise.resolve(
          scheduleId === "s1" ? kept([["under|a1|2|4", "under|a1", 2]]) : "[]"
        )
      );
      element.scheduleId = "s2";
      await flush();
      expect(swimRow(element)).not.toBeNull();
    });

    it("CORE-6.9: an Accept made before the week has a draft is kept once its first save makes one", async () => {
      const element = await open({ measure: swimSoccer(["g1", "g2"], []) });
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(keepAccepted).not.toHaveBeenCalled();
      element.scheduleId = "s1";
      await flush();
      expect(swimRow(element)).toBeNull();
      expect(keepAccepted).toHaveBeenCalledWith({
        scheduleId: "s1",
        line: JSON.stringify({ k: "under|a1|2|4", s: "under|a1", n: 2 })
      });
    });

    it("CORE-6.9: an Accept still being kept stays away through a read of the week meanwhile", async () => {
      let done;
      keepAccepted.mockReturnValue(new Promise((resolve) => (done = resolve)));
      const element = await open({
        measure: swimSoccer(["g1", "g2"], []),
        scheduleId: "s1"
      });
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      // The same week shown again before the server answered: it doesn't know the accept yet.
      element.resetKey = 2;
      await flush();
      expect(swimRow(element)).toBeNull();
      done("[]");
      await flush();
    });

    it("WEEK-6.12: accepts that can't be read are said; every line shows", async () => {
      readAccepted.mockRejectedValue(new Error("offline"));
      const told = [];
      const element = await open({
        measure: swimSoccer(["g1", "g2"], []),
        scheduleId: "s1",
        onsaid: (e) => told.push(e.detail.text)
      });
      expect(swimRow(element)).not.toBeNull();
      const problem = q(element, '[data-id="accept-problem"]');
      expect(problem.textContent.trim()).toMatch(
        /^Couldn't read what you accepted for this week\. Try again\. For support: [\w-]+\.$/
      );
      // Said through the editor, and shown in the list: no alert of its own inside the menu.
      expect(problem.getAttribute("role")).toBeNull();
      expect(told).toEqual([
        expect.stringMatching(
          /^Couldn't read what you accepted for this week\./
        )
      ]);
      // Still said after another Accept: the week's earlier accepts are still unread.
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(
        q(element, '[data-id="accept-problem"]').textContent.trim()
      ).toMatch(/^Couldn't read what you accepted for this week\./);
    });

    it("CORE-6.9: an Accept Shoresh refused to keep says so with why", async () => {
      keepAccepted.mockRejectedValue({ body: { message: "No access." } });
      const element = await open({
        measure: swimSoccer(["g1", "g2"], ["g1", "g1", "g2", "g2"]),
        scheduleId: "s1"
      });
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(q(element, '[data-id="accept-problem"]').textContent.trim()).toBe(
        "Couldn't keep this Accept with the week: Swim, 2 short · 2 groups. No access."
      );
    });

    it("CORE-6.39: an Accept being kept is told to the page, with what to say if the week goes", async () => {
      keepAccepted.mockReturnValue(new Promise(() => {}));
      const element = await open({
        measure: swimSoccer(["g1", "g2"], ["g1", "g1", "g2", "g2"]),
        scheduleId: "s1"
      });
      const told = savesTold(element);
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      expect(
        told.map((save) => save.failed({ body: { message: "Offline." } }))
      ).toEqual([
        "Couldn't keep this Accept with the week: Swim, 2 short · 2 groups. Offline."
      ]);
    });

    it("CORE-6.9, CORE-6.25: an Accept whose keeping had no answer says Shoresh can't tell, on screen", async () => {
      keepAccepted.mockRejectedValue(new Error("timed out"));
      const told = [];
      const element = await open({
        measure: swimSoccer(["g1", "g2"], ["g1", "g1", "g2", "g2"]),
        scheduleId: "s1",
        onsaid: (e) => told.push(e.detail.text)
      });
      q(element, '.accept[data-key^="under|a1|"]').click();
      await flush();
      // On screen, in the dropdown, not only for screen readers.
      const problem = q(element, '[data-id="accept-problem"]');
      // Why, with a support code, so support can trace it (WEEK-6.12).
      expect(problem.textContent.trim()).toMatch(
        /^Shoresh can't tell whether the Accept on Swim, 2 short · 2 groups was kept with the week\. Open this week again to see whether it stayed\. For support: [\w-]+\.$/
      );
      expect(problem.getAttribute("role")).toBeNull();
      expect(problem.classList.contains("slds-text-color_error")).toBe(true);
      expect(told.pop()).toMatch(
        /^Shoresh can't tell whether the Accept on Swim/
      );
      await expect(element).toBeAccessible();
      // The next Accept that is kept clears it.
      keepAccepted.mockResolvedValue("[]");
      q(element, '.accept[data-key^="over|a2|"]').click();
      await flush();
      expect(q(element, '[data-id="accept-problem"]')).toBeNull();
    });
  });
  describe("the Why list's Open cells and notes", () => {
    // Generated: the editor adds the Open cells (with the engine's words) and the lines with no
    // cell to the measure.
    const WHY = {
      ...MEASURE,
      open: [
        {
          key: "open|2026-06-29|g2|t3|No activity fits here",
          kind: "open",
          text: "Bunk 2 · Monday · Period 3: No activity fits here",
          groupId: "g2",
          dateValue: "2026-06-29",
          blockId: "t3"
        }
      ],
      notes: [
        {
          key: "note|Arts: Groups at once is blank, so it counts as 1",
          kind: "note",
          text: "Arts: Groups at once is blank, so it counts as 1"
        }
      ]
    };
    const opened = async () => {
      const element = render({ measure: WHY });
      await flush();
      return element;
    };

    it("Open comes first and notes last, each under its own word, with no count", async () => {
      const element = await opened();
      expect(text(q(element, '[data-id="open"]'))).toBe("Open");
      expect(text(q(element, '[data-id="notes"]'))).toBe("Notes");
      expect(qa(element, "[data-line]").map(text)).toEqual([
        "Bunk 2 · Monday · Period 3: No activity fits here",
        "Swim 3 short · 2 groups",
        "Soccer 1 over · 1 group",
        "Bunk 1 · Monday · Period 2: Over its limit of 1 Bunk at once",
        // A note's row for focus is its Accept.
        "Accept"
      ]);
      expect(text(q(element, ".note"))).toBe(
        "Arts: Groups at once is blank, so it counts as 1"
      );
      await expect(element).toBeAccessible();
    });

    it("an Open cell takes the director there; a note names no cell, so it is not a button", async () => {
      const element = await opened();
      const located = [];
      element.addEventListener("locate", (e) => located.push(e.detail));
      // The first line is the Open cell's.
      q(element, ".look-row").click();
      expect(located).toEqual([
        expect.objectContaining({
          kind: "open",
          groupId: "g2",
          dateValue: "2026-06-29",
          blockId: "t3"
        })
      ]);
      expect(q(element, ".note").tagName).toBe("P");
    });

    it("both can be accepted for the visit", async () => {
      const element = await opened();
      const said = jest.fn();
      element.addEventListener("said", said);
      const accept = (label) =>
        qa(element, ".accept")
          .find((b) => b.getAttribute("aria-label") === label)
          .click();
      accept("Accept: Bunk 2 · Monday · Period 3: No activity fits here");
      await flush();
      accept("Accept: Arts: Groups at once is blank, so it counts as 1");
      await flush();
      expect(q(element, '[data-id="open"]')).toBeNull();
      expect(q(element, '[data-id="notes"]')).toBeNull();
      expect(said.mock.calls.pop()[0].detail.text).toBe(
        "Accepted: Arts: Groups at once is blank, so it counts as 1."
      );
    });

    it("accepting the line before a note puts focus on the note's Accept, a row the keys work on", async () => {
      // No clash: the line before the note is Soccer's over row.
      const element = render({ measure: { ...WHY, look: [] } });
      await flush();
      const key = (k) =>
        element.shadowRoot.activeElement.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: k,
            bubbles: true,
            composed: true
          })
        );
      qa(element, ".accept")
        .find(
          (b) =>
            b.getAttribute("aria-label") === "Accept: Soccer, 1 over · 1 group"
        )
        .click();
      await flush();
      const noteAccept = () =>
        qa(element, ".accept").find(
          (b) =>
            b.getAttribute("aria-label") ===
            "Accept: Arts: Groups at once is blank, so it counts as 1"
        );
      expect(element.shadowRoot.activeElement).toBe(noteAccept());
      // Up moves to the row before it.
      key("ArrowUp");
      await flush();
      expect(element.shadowRoot.activeElement).not.toBe(noteAccept());
      key("ArrowDown");
      await flush();
      expect(element.shadowRoot.activeElement).toBe(noteAccept());
    });
  });

  // CORE-6.4 CORE-1.33
  it("shows the week's measures under still needed: priorities met, then spread", async () => {
    const element = render({
      measure: {
        ...MEASURE,
        priorities: [
          { priority: "high", met: 9, total: 10 },
          { priority: "low", met: 4, total: 6 }
        ],
        spread: { days: 18, sessions: 20 }
      }
    });
    await flush();
    expect(text(q(element, '[data-id="priority-high"]'))).toBe(
      "High priority minimums met9of 10"
    );
    expect(text(q(element, '[data-id="priority-low"]'))).toBe(
      "Minimums met4of 6"
    );
    expect(text(q(element, '[data-id="spread"]'))).toBe(
      "Spread across the week18of 20 on different days"
    );
  });

  // Coordinator's wording (Greg: "use your picks", 2026-11-12): never "Low priority"; all met
  // reads "Every activity's minimum met · 39", in the camp's word.
  it("every minimum met reads Every activity's minimum met, with the count alone", async () => {
    const element = render({
      measure: {
        ...MEASURE,
        priorities: [{ priority: "low", met: 39, total: 39 }]
      }
    });
    await flush();
    expect(text(q(element, '[data-id="priority-low"]'))).toBe(
      "Every activity's minimum met39"
    );
  });

  // The AI reads the counter in the same words as the screen: the camp's Activity word.
  it("the counter read by the AI says every minimum met in the camp's word", () => {
    const words = counterWords(
      { ...MEASURE, priorities: [{ priority: "low", met: 39, total: 39 }] },
      [],
      undefined,
      "Chug"
    );
    expect(words.priorities).toEqual(["Every Chug's minimum met 39"]);
  });

  // "Spread across the week 54 of 54 on c" was cut at the dropdown's edge (UI pass, 2026-11-10):
  // a line's numbers go under it, on the right, when they don't fit beside it.
  it("a line's numbers wrap under it rather than run past the dropdown's edge", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../weekChecks.css"),
      "utf8"
    );
    expect(css.match(/\.list > p\.scheduler-pop-row\s*{[^}]*}/)[0]).toMatch(
      /flex-wrap: wrap;/
    );
  });

  // "Archery" was squeezed to nothing under "1 short · 1 group" (live check, 2026-11-27): the row
  // is nowrap and Accept keeps its width, so the name shrank. The name keeps its width and the
  // unit goes under it instead.
  it("a short row's name keeps its width and its unit wraps under it", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../weekChecks.css"),
      "utf8"
    );
    expect(css).toMatch(
      /\.line > button:first-child\s*{\s*flex-wrap: wrap;\s*}/
    );
    const name = css.match(/\n\.name\s*{[^}]*}/)[0];
    expect(name).toMatch(/flex: 1 0 auto;/);
    expect(name).toMatch(/max-width: 100%;/);
    expect(name).toMatch(/white-space: normal;/);
    expect(name).not.toMatch(/min-width: 0;/);
  });
});
