import { createElement } from "lwc";
import Learned from "c/learned";
import getLearned from "@salesforce/apex/LearnedController.getLearned";
import getLearnedHistory from "@salesforce/apex/LearnedController.getLearnedHistory";
import changeLearned from "@salesforce/apex/LearnedController.changeLearned";
import changeLearnedIn from "@salesforce/apex/LearnedController.changeLearnedIn";
import forgetLearned from "@salesforce/apex/LearnedController.forgetLearned";
import restoreLearned from "@salesforce/apex/LearnedController.restoreLearned";
import undoChangeLearned from "@salesforce/apex/LearnedController.undoChangeLearned";
import forgetLearnedPattern from "@salesforce/apex/LearnedController.forgetLearnedPattern";
import installedVersion from "@salesforce/apex/AppVersion.installedVersion";
import { savesTold } from "test-support/saves-told";
import { flush } from "test-support/flush";
import { press } from "test-support/press";

jest.mock(
  "@salesforce/apex/AppVersion.installedVersion",
  () => {
    const { createApexTestWireAdapter } = require("@salesforce/sfdx-lwc-jest");
    return { default: createApexTestWireAdapter(jest.fn()) };
  },
  { virtual: true }
);

// One answer remembered now; with no history of its own it reads as answered in an import.
const answer = (id, question, value, day = "2026-07-03", extra = {}) => ({
  id,
  question,
  answer: value,
  byYou: false,
  byName: "Dana",
  answeredOn: day,
  savedAt: `${day}T12:00:00.000Z`,
  ...extra
});
// One stored event (LearnedEvents.forCamp).
const event = (id, what, question, value, day, answerId, extra = {}) => ({
  id,
  what,
  question,
  answer: value,
  answerId,
  byYou: true,
  byName: "Sam",
  answeredOn: day,
  savedAt: `${day}T15:00:00.000Z`,
  ...extra
});

function serve(answers, events = []) {
  getLearned.mockResolvedValue(answers);
  getLearnedHistory.mockResolvedValue(events);
}

async function mount(answers, events = [], setup, seasonId) {
  serve(answers, events);
  const element = createElement("c-learned", { is: Learned });
  element.campId = "a00";
  if (setup) {
    element.setup = setup;
  }
  if (seasonId) {
    element.seasonId = seasonId;
  }
  document.body.appendChild(element);
  element.active = true;
  await flush();
  return element;
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];
const text = (node, id) => {
  const found = node.querySelector(`[data-id="${id}"]`);
  return found ? found.textContent.trim() : null;
};
// The learned rows (not what Shoresh already knew): [what, state, when, mark].
const lines = (element) =>
  $$(element, "li[data-line]").map((li) => [
    text(li, "title"),
    text(li, "how"),
    text(li, "when"),
    text(li, "flag")
  ]);
const line = (element, n = 0) => $$(element, "li[data-line]")[n];

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
  jest.clearAllMocks();
});

describe("c-learned: one row per answer", () => {
  // MEMO-7.1
  it("says nothing is learned yet, then lists what Shoresh already knew", async () => {
    const element = await mount([]);
    expect($(element, '[data-id="empty"]').title).toBe("Nothing learned yet");
    expect($(element, '[data-id="search"]')).toBeNull();
    expect($(element, "[data-heading]").textContent.trim()).toBe("Settings");
    expect(text(element.shadowRoot, "list-title")).toBe(
      "What Shoresh Has Learned"
    );
  });

  it("shows a load failure with Try again", async () => {
    getLearned.mockRejectedValueOnce({ body: { message: "No access." } });
    getLearnedHistory.mockResolvedValue([]);
    const element = createElement("c-learned", { is: Learned });
    element.campId = "a00";
    document.body.appendChild(element);
    element.active = true;
    await flush();
    expect($(element, '[data-id="load-error"]').textContent).toContain(
      "Couldn't load what Shoresh has learned."
    );
    getLearned.mockResolvedValueOnce([answer("1", "kind|Lunch", "fixed")]);
    $(element, '[data-id="retry-load"]').click();
    await flush();
    expect(text(line(element), "title")).toBe("Lunch is a fixed activity");
  });

  // MEMO-7.2, MEMO-6.2
  it("lists what, how and when, newest first, with no groups", async () => {
    const element = await mount([
      answer("1", "kind|Carpool", "fixed", "2026-07-03"),
      answer("2", "deleted|Activity||Riflery", "deleted", "2026-07-10", {
        byYou: true
      }),
      answer("3", "kind|Swim", "activity", "2026-07-12", { byName: null })
    ]);
    expect(lines(element)).toEqual([
      [
        "Swim is an activity",
        "Answered as before · a former user",
        "Jul 12",
        null
      ],
      ["Riflery: Activity deleted", "Deleted by you", "Jul 10", null],
      [
        "Carpool is a fixed activity",
        "Answered as before · Dana",
        "Jul 3",
        null
      ]
    ]);
    // One running list: every line in one list, nothing to open or close.
    expect(
      new Set($$(element, "li[data-line]").map((li) => li.parentElement)).size
    ).toBe(1);
    expect(
      $$(element, "[aria-expanded]").map((n) => n.textContent.trim())
    ).toEqual([]);
    // Greg's pick (2026-11-12): "3 learned", not "answers".
    expect(text(element.shadowRoot, "count")).toBe("3 learned");
    await expect(element).toBeAccessible();
  });

  it("shows 25 lines, then 25 more", async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      answer(String(i), `kind|Item ${i}`, "activity")
    );
    const element = await mount(many);
    const answers = '[data-kind="answered"]';
    expect($$(element, answers).length).toBeLessThan(30);
    expect($$(element, "li[data-line]")).toHaveLength(25);
    $(element, '[data-id="more"]').click();
    await flush();
    expect($$(element, answers)).toHaveLength(30);
  });

  it("searches past 15 lines, by what, how or when", async () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      answer(String(i), `kind|Item ${i}`, "activity")
    );
    many.push(
      answer("d", "deleted|Activity||Riflery", "deleted", "2026-07-20")
    );
    const element = await mount(many);
    const search = $(element, '[data-id="search"]');
    search.value = "riflery";
    search.dispatchEvent(new CustomEvent("input"));
    await flush();
    expect(lines(element).map((l) => l[0])).toEqual([
      "Riflery: Activity deleted"
    ]);
    // What Shoresh already knew is not searched.
    expect($$(element, "[data-rule]")).toHaveLength(0);
    search.value = "jul 20";
    search.dispatchEvent(new CustomEvent("input"));
    await flush();
    expect(lines(element)).toHaveLength(1);
    search.value = "zzz";
    search.dispatchEvent(new CustomEvent("input"));
    await flush();
    expect($(element, '[data-id="no-matches"]').textContent).toContain(
      "Nothing matches “zzz”."
    );
    $(element, '[data-id="clear"]').click();
    await flush();
    expect(element.shadowRoot.activeElement.dataset.id).toBe("search");
  });

  // MEMO-6.4, MEMO-7.3
  it("Forget leaves the row saying Asks first, with Undo; Undo brings the answer back", async () => {
    const riflery = answer("2", "deleted|Activity||Riflery", "deleted");
    const deleted = event(
      "e0",
      "answered",
      riflery.question,
      "deleted",
      "2026-07-03",
      "2",
      {
        byYou: false,
        byName: "Dana"
      }
    );
    const element = await mount([riflery], [deleted]);
    forgetLearned.mockResolvedValue(true);
    const forgotten = event(
      "e1",
      "forgotten",
      riflery.question,
      "deleted",
      "2026-10-28",
      "2"
    );
    serve([], [deleted, forgotten]);
    await press($(element, '[data-id="forget"]'));
    expect(forgetLearned).toHaveBeenCalledWith({
      campId: "a00",
      answerId: "2"
    });
    // One row per answer, in its state now: no change log (word walk 2026-11-12).
    expect(lines(element)).toEqual([
      ["Riflery: Activity deleted", "Can come back", "Oct 28", null]
    ]);
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Forgotten. It can come back next import."
    );
    expect(element.shadowRoot.activeElement.dataset.id).toBe("undo");
    expect(element.shadowRoot.activeElement.getAttribute("aria-label")).toBe(
      "Undo forgetting Riflery: Activity deleted"
    );
    // Nothing remembered to change or forget on either line now.
    expect($(element, '[data-id="forget"]')).toBeNull();

    restoreLearned.mockResolvedValue(true);
    serve(
      [riflery],
      [
        deleted,
        forgotten,
        event("e2", "undone", riflery.question, "deleted", "2026-10-28", "2", {
          savedAt: "2026-10-28T15:01:00.000Z"
        })
      ]
    );
    await press($(element, '[data-id="undo"]'));
    expect(restoreLearned).toHaveBeenCalledWith({
      campId: "a00",
      answerId: "2"
    });
    expect(lines(element)).toEqual([
      ["Riflery: Activity deleted", "Deleted by Dana", "Oct 28", null]
    ]);
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Remembered again."
    );
    expect($(element, '[data-id="undo"]')).toBeNull();
    expect(element.shadowRoot.activeElement.dataset.id).toBe("forget");
  });

  // MEMO-6.4, MEMO-7.3, MEMO-7.2 (Greg 2026-11-12: a Change here reads "Set by you", dated)
  it("Change shows the new answer on its row with Undo; nothing of the one before stays", async () => {
    const lunch = answer("1", "kind|Lunch", "activity");
    const answered = event(
      "e0",
      "answered",
      "kind|Lunch",
      "activity",
      "2026-07-03",
      "1",
      {
        byYou: false,
        byName: "Dana"
      }
    );
    const element = await mount([lunch], [answered]);
    $(element, '[data-id="change"]').click();
    await flush();
    const choices = $$(element, '[data-id="choice"]');
    expect(choices.map((c) => c.textContent.trim())).toEqual([
      "A fixed activity",
      "A recurring activity",
      "An activity"
    ]);
    expect(element.shadowRoot.activeElement.dataset.value).toBe("activity");
    expect($(element, '[data-id="save"]')).toBeNull();
    choices[0].click();
    await flush();
    changeLearned.mockResolvedValue("7");
    const changed = event(
      "e1",
      "changed",
      "kind|Lunch",
      "fixed",
      "2026-10-26",
      "7"
    );
    serve(
      [
        answer("7", "kind|Lunch", "fixed", "2026-10-26", {
          fromLearned: true,
          byYou: true
        })
      ],
      [answered, changed]
    );
    await press($(element, '[data-id="save"]'));
    expect(changeLearned).toHaveBeenCalledWith({
      campId: "a00",
      answerId: "1",
      answer: "fixed"
    });
    expect(changeLearnedIn).not.toHaveBeenCalled();
    expect(lines(element)).toEqual([
      ["Lunch is a fixed activity", "Set by you", "Oct 26", null]
    ]);
    expect($(element, '[data-id="said"]').textContent.trim()).toBe("Updated.");
    expect(element.shadowRoot.activeElement.dataset.id).toBe("undo");
    expect(element.shadowRoot.activeElement.getAttribute("aria-label")).toBe(
      "Undo changing Lunch is a fixed activity"
    );

    undoChangeLearned.mockResolvedValue(true);
    serve(
      [lunch],
      [
        answered,
        changed,
        event("e2", "undone", "kind|Lunch", "activity", "2026-10-26", "1", {
          savedAt: "2026-10-26T15:01:00.000Z"
        })
      ]
    );
    await press($(element, '[data-id="undo"]'));
    expect(undoChangeLearned).toHaveBeenCalledWith({
      campId: "a00",
      newId: "7",
      oldId: "1"
    });
    expect(lines(element)).toEqual([
      ["Lunch is an activity", "Answered as before · Dana", "Oct 26", null]
    ]);
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Changed back."
    );
    expect($(element, '[data-id="undo"]')).toBeNull();
    expect(element.shadowRoot.activeElement.dataset.id).toBe("change");
  });

  // MEMO-6.4
  it("Undo lasts until the screen is next opened", async () => {
    const lunch = answer("1", "kind|Lunch", "fixed");
    const element = await mount([lunch]);
    forgetLearned.mockResolvedValue(true);
    serve(
      [],
      [event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-28", "1")]
    );
    await press($(element, '[data-id="forget"]'));
    expect($(element, '[data-id="undo"]')).not.toBeNull();
    element.active = false;
    element.active = true;
    await flush();
    expect($(element, '[data-id="undo"]')).toBeNull();
  });

  // MEMO-4.4: with a season open, the server checks a pair of similar names against its names.
  it("Change goes with the season the screen has open", async () => {
    const element = await mount(
      [answer("1", "kind|Lunch", "activity")],
      [],
      undefined,
      "s00"
    );
    $(element, '[data-id="change"]').click();
    await flush();
    $$(element, '[data-id="choice"]')[0].click();
    await flush();
    changeLearnedIn.mockResolvedValue("7");
    serve([answer("7", "kind|Lunch", "fixed")], []);
    await press($(element, '[data-id="save"]'));
    expect(changeLearnedIn).toHaveBeenCalledWith({
      seasonId: "s00",
      answerId: "1",
      answer: "fixed"
    });
    expect(changeLearned).not.toHaveBeenCalled();
  });

  // MEMO-4.3
  it("an Undo of a Change over a newer answer shows the latest instead", async () => {
    const element = await mount([answer("1", "kind|Lunch", "activity")]);
    $(element, '[data-id="change"]').click();
    await flush();
    $$(element, '[data-id="choice"]')[0].click();
    await flush();
    changeLearned.mockResolvedValue("7");
    serve(
      [answer("7", "kind|Lunch", "fixed")],
      [event("e1", "changed", "kind|Lunch", "fixed", "2026-10-26", "7")]
    );
    await press($(element, '[data-id="save"]'));
    undoChangeLearned.mockResolvedValue(false);
    serve([answer("8", "kind|Lunch", "recurring", "2026-10-27")]);
    await press($(element, '[data-id="undo"]'));
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Someone else changed this just now. Showing the latest."
    );
    expect(text(line(element), "title")).toBe("Lunch is a recurring activity");
  });

  // MEMO-4.3
  it("an Undo of a Forget over a newer answer shows the latest instead", async () => {
    const element = await mount([answer("1", "kind|Lunch", "fixed")]);
    forgetLearned.mockResolvedValue(true);
    serve(
      [],
      [event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-26", "1")]
    );
    await press($(element, '[data-id="forget"]'));
    restoreLearned.mockResolvedValue(false);
    serve([answer("5", "kind|Lunch", "activity", "2026-10-27")]);
    await press($(element, '[data-id="undo"]'));
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Someone else changed this just now. Showing the latest."
    );
    expect(text(line(element), "title")).toBe("Lunch is an activity");
  });

  it("closes Change with Escape, the cursor back on Change", async () => {
    const element = await mount([answer("1", "kind|Lunch", "activity")]);
    $(element, '[data-id="change"]').click();
    await flush();
    $(element, '[data-id="editor"]').dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape" })
    );
    await flush();
    expect($(element, '[data-id="editor"]')).toBeNull();
    expect(element.shadowRoot.activeElement.dataset.id).toBe("change");
  });

  it("shows a name a key keeps in lower case as the camp writes it now", async () => {
    const element = await mount(
      [answer("1", "tueThu|main|swim lessons", "Tuesday")],
      [],
      {
        programs: [{ program: { Name: "Main" } }],
        activities: [{ Name: "Swim  Lessons" }]
      }
    );
    expect(text(line(element), "title")).toBe("Swim  Lessons: Tuesday");
  });

  it("offers no Change for an answer that is a name, only Forget", async () => {
    const element = await mount([answer("1", "program|Group A", "Main")]);
    expect($(element, '[data-id="change"]')).toBeNull();
    expect($(element, '[data-id="forget"]')).not.toBeNull();
  });

  it("keeps a refused Forget on the line with Try again", async () => {
    const element = await mount([answer("1", "kind|Lunch", "fixed")]);
    forgetLearned.mockRejectedValueOnce({ body: { message: "No access." } });
    await press($(element, '[data-id="forget"]'));
    expect($(element, '[data-id="row-error"]').textContent).toContain(
      "Couldn't save that. No access."
    );
    forgetLearned.mockResolvedValueOnce(true);
    serve(
      [],
      [event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-28", "1")]
    );
    await press($(element, '[data-id="retry"]'));
    expect(text(line(element), "how")).toBe("Asks first");
    // The screen-reader line says what forgetting really does.
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Forgotten. Shoresh will ask this question again."
    );
  });

  // The kind first seen on Elective Seats' Clear (2026-12-30): Try again pressed again and refused
  // again left the cursor on nothing, its Try again having been taken away while it ran.
  it("CORE-6.43: a Forget refused, Try again pressed and refused again: the cursor is on the new Try again each time", async () => {
    const element = await mount([answer("1", "kind|Lunch", "fixed")]);
    forgetLearned.mockRejectedValue({ body: { message: "No access." } });
    let at = await press($(element, '[data-id="forget"]'));
    expect(at.dataset.id).toBe("retry");
    at = await press(at);
    expect(at.dataset.id).toBe("retry");
    at = await press(at);
    expect(at.dataset.id).toBe("retry");
    expect(forgetLearned).toHaveBeenCalledTimes(3);
    forgetLearned.mockResolvedValue(true);
    serve(
      [],
      [event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-28", "1")]
    );
    at = await press(at);
    expect(at.dataset.id).toBe("undo");
  });

  it("CORE-6.43: a Change refused keeps the editor, with the cursor on its Try again", async () => {
    const element = await mount([answer("1", "kind|Lunch", "activity")]);
    $(element, '[data-id="change"]').click();
    await flush();
    $$(element, '[data-id="choice"]')[0].click();
    await flush();
    changeLearned.mockRejectedValue({ body: { message: "No access." } });
    let at = await press($(element, '[data-id="save"]'));
    expect(at.dataset.id).toBe("retry");
    at = await press(at);
    expect(at.dataset.id).toBe("retry");
    expect(changeLearned).toHaveBeenLastCalledWith({
      campId: "a00",
      answerId: "1",
      answer: "fixed"
    });
  });

  // Independent review 2026-12-30: the line's closed state was shown before the list was read
  // again, taking Save, Undo and Try Again away (the cursor on nothing) for the whole reread.
  describe("CORE-6.43: the cursor stays on the button while the list is read again", () => {
    /** The next reread waits until release(answers) is called (its history is read at once). */
    function holdReread() {
      let release;
      getLearned.mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        })
      );
      return (answers) => {
        release(answers);
        return flush();
      };
    }

    async function changed() {
      const element = await mount([answer("1", "kind|Lunch", "activity")]);
      $(element, '[data-id="change"]').click();
      await flush();
      $$(element, '[data-id="choice"]')[0].click();
      await flush();
      return element;
    }
    const newAnswer = () => [
      answer("7", "kind|Lunch", "fixed", "2026-10-26", { byYou: true })
    ];
    const changedEvents = () => [
      event("e1", "changed", "kind|Lunch", "fixed", "2026-10-26", "7")
    ];

    it("CORE-6.43: Save keeps the cursor while the list is read again, then it goes to Undo", async () => {
      const element = await changed();
      changeLearned.mockResolvedValue("7");
      getLearnedHistory.mockResolvedValue(changedEvents());
      const release = holdReread();
      const at = await press($(element, '[data-id="save"]'));
      expect(at.dataset.id).toBe("save");
      expect(at.getAttribute("aria-disabled")).toBe("true");
      await release(newAnswer());
      expect(element.shadowRoot.activeElement.dataset.id).toBe("undo");
    });

    it("CORE-6.43: Undo keeps the cursor while the list is read again, then it goes to Change", async () => {
      const element = await changed();
      changeLearned.mockResolvedValue("7");
      serve(newAnswer(), changedEvents());
      await press($(element, '[data-id="save"]'));
      undoChangeLearned.mockResolvedValue(true);
      getLearnedHistory.mockResolvedValue([
        ...changedEvents(),
        event("e2", "undone", "kind|Lunch", "activity", "2026-10-26", "1", {
          savedAt: "2026-10-26T15:01:00.000Z"
        })
      ]);
      const release = holdReread();
      const at = await press($(element, '[data-id="undo"]'));
      expect(at.dataset.id).toBe("undo");
      await release([answer("1", "kind|Lunch", "activity")]);
      expect(element.shadowRoot.activeElement.dataset.id).toBe("change");
    });

    it("CORE-6.43: Try Again keeps the cursor while the list is read again, then it goes to Undo", async () => {
      const element = await mount([answer("1", "kind|Lunch", "fixed")]);
      forgetLearned.mockRejectedValueOnce({ body: { message: "No access." } });
      const retry = await press($(element, '[data-id="forget"]'));
      forgetLearned.mockResolvedValueOnce(true);
      const forgotten = [
        event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-28", "1")
      ];
      getLearnedHistory.mockResolvedValue(forgotten);
      const release = holdReread();
      const at = await press(retry);
      expect(at.dataset.id).toBe("retry");
      expect(at.textContent.trim()).toBe("Trying Again...");
      await release([]);
      expect(element.shadowRoot.activeElement.dataset.id).toBe("undo");
    });

    it("CORE-6.43: the load error's Try Again keeps the cursor while it reads, then it goes to the heading", async () => {
      getLearned.mockRejectedValueOnce({ body: { message: "No access." } });
      getLearnedHistory.mockResolvedValue([]);
      const element = createElement("c-learned", { is: Learned });
      element.campId = "a00";
      document.body.appendChild(element);
      element.active = true;
      await flush();
      const release = holdReread();
      const at = await press($(element, '[data-id="retry-load"]'));
      expect(at.dataset.id).toBe("retry-load");
      expect(at.textContent.trim()).toBe("Trying Again...");
      await release([answer("1", "kind|Lunch", "fixed")]);
      expect(
        element.shadowRoot.activeElement.hasAttribute("data-heading")
      ).toBe(true);
    });

    it("CORE-6.43: the load error's Try Again refused again: the cursor is on the new Try Again", async () => {
      getLearned.mockRejectedValue({ body: { message: "No access." } });
      getLearnedHistory.mockResolvedValue([]);
      const element = createElement("c-learned", { is: Learned });
      element.campId = "a00";
      document.body.appendChild(element);
      element.active = true;
      await flush();
      const at = await press($(element, '[data-id="retry-load"]'));
      expect(at.dataset.id).toBe("retry-load");
      expect(at.textContent.trim()).toBe("Try Again");
    });

    // Second review 2026-12-30: with Try again kept, the same refusal set the same words again, so
    // the alert's text never changed and a screen reader said nothing the second time.
    it("CORE-6.42: the same refusal on a line's Try again is said again: its words go while it tries", async () => {
      const element = await mount([answer("1", "kind|Lunch", "fixed")]);
      const refusal = { body: { message: "No access." } };
      forgetLearned.mockRejectedValueOnce(refusal);
      const retry = await press($(element, '[data-id="forget"]'));
      const words = () => $(element, '[data-id="row-error-words"]');
      expect(words().textContent).toBe("Couldn't save that. No access.");
      let refuse;
      forgetLearned.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          refuse = reject;
        })
      );
      const at = await press(retry);
      expect(at.dataset.id).toBe("retry");
      expect(words().textContent).toBe("");
      refuse(refusal);
      await flush();
      expect(words().textContent).toBe("Couldn't save that. No access.");
      expect(element.shadowRoot.activeElement.dataset.id).toBe("retry");
    });

    it("CORE-6.42: the same load refusal on Try again is said again: its words go while it reads", async () => {
      const refusal = { body: { message: "No access." } };
      getLearned.mockRejectedValueOnce(refusal);
      getLearnedHistory.mockResolvedValue([]);
      const element = createElement("c-learned", { is: Learned });
      element.campId = "a00";
      document.body.appendChild(element);
      element.active = true;
      await flush();
      const words = () => $(element, '[data-id="load-error-words"]');
      const said = words().textContent;
      expect(said).toContain("Couldn't load what Shoresh has learned.");
      let refuse;
      getLearned.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          refuse = reject;
        })
      );
      const at = await press($(element, '[data-id="retry-load"]'));
      expect(at.dataset.id).toBe("retry-load");
      expect(words().textContent).toBe("");
      refuse(refusal);
      await flush();
      expect(words().textContent).toBe(said);
    });

    it("CORE-6.43: another button pressed on a refused line leaves its Try Again saying Try Again", async () => {
      const element = await changed();
      changeLearned.mockResolvedValue("7");
      serve(newAnswer(), changedEvents());
      await press($(element, '[data-id="save"]'));
      undoChangeLearned.mockRejectedValueOnce({
        body: { message: "No access." }
      });
      const retry = await press($(element, '[data-id="undo"]'));
      expect(retry.dataset.id).toBe("retry");
      forgetLearned.mockReturnValueOnce(new Promise(() => {}));
      const at = await press($(element, '[data-id="forget"]'));
      expect(at.dataset.id).toBe("forget");
      expect(at.textContent.trim()).toBe("Forgetting...");
      expect($(element, '[data-id="retry"]').textContent.trim()).toBe(
        "Try Again"
      );
    });

    it("CORE-6.43: a reread overtaken by a later one still shows its line as done, with the latest list", async () => {
      const lunch = answer("1", "kind|Lunch", "fixed");
      const swim = answer("2", "kind|Swim", "fixed");
      const element = await mount([lunch, swim]);
      forgetLearned.mockResolvedValue(true);
      const both = [
        event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-28", "1"),
        event("e2", "forgotten", "kind|Swim", "fixed", "2026-10-28", "2", {
          savedAt: "2026-10-28T15:01:00.000Z"
        })
      ];
      getLearnedHistory.mockResolvedValue(both);
      const releaseFirst = holdReread();
      const forgets = $$(element, '[data-id="forget"]');
      await press(forgets[0]);
      const releaseSecond = holdReread();
      await press(forgets[1]);
      // The first answers after the second began: it shows nothing of its own, and waits.
      await releaseFirst([lunch, swim]);
      await releaseSecond([]);
      await flush();
      expect($$(element, '[data-id="undo"]').length).toBe(2);
      expect($$(element, '[aria-busy="true"]').length).toBe(0);
    });

    it("CORE-6.43: while a line works, its Change, Cancel and choices say so and send nothing", async () => {
      const element = await changed();
      changeLearned.mockReturnValueOnce(new Promise(() => {}));
      await press($(element, '[data-id="save"]'));
      const cancel = $(element, '[data-id="cancel"]');
      expect(cancel.getAttribute("aria-disabled")).toBe("true");
      $$(element, '[data-id="choice"]').forEach((choice) =>
        expect(choice.getAttribute("aria-disabled")).toBe("true")
      );
      cancel.click();
      $$(element, '[data-id="choice"]')[2].click();
      await flush();
      expect($(element, '[data-id="editor"]')).not.toBeNull();
      expect($(element, '[data-id="save"]')).not.toBeNull();
      expect(changeLearned).toHaveBeenCalledTimes(1);
    });
  });

  it("CORE-6.43: Forget keeps the cursor while it works, says Forgetting..., and ignores a second press", async () => {
    const element = mount([answer("1", "kind|Lunch", "fixed")]);
    const shown = await element;
    let finish;
    forgetLearned.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const forget = $(shown, '[data-id="forget"]');
    forget.focus();
    forget.click();
    await flush();
    expect(shown.shadowRoot.activeElement).toBe(forget);
    expect(forget.disabled).toBe(false);
    expect(forget.getAttribute("aria-disabled")).toBe("true");
    expect(forget.textContent.trim()).toBe("Forgetting...");
    forget.click();
    await flush();
    expect(forgetLearned).toHaveBeenCalledTimes(1);
    serve(
      [],
      [event("e1", "forgotten", "kind|Lunch", "fixed", "2026-10-28", "1")]
    );
    finish(true);
    await flush();
    expect(shown.shadowRoot.activeElement.dataset.id).toBe("undo");
  });

  it("CORE-6.43: while one write on a line runs, its other buttons stay pressable but send nothing", async () => {
    const element = await mount([answer("1", "kind|Lunch", "activity")]);
    $(element, '[data-id="change"]').click();
    await flush();
    $$(element, '[data-id="choice"]')[0].click();
    await flush();
    changeLearned.mockResolvedValue("7");
    serve(
      [answer("7", "kind|Lunch", "fixed", "2026-10-26", { byYou: true })],
      [event("e1", "changed", "kind|Lunch", "fixed", "2026-10-26", "7")]
    );
    await press($(element, '[data-id="save"]'));
    undoChangeLearned.mockReturnValueOnce(new Promise(() => {}));
    const undo = $(element, '[data-id="undo"]');
    undo.focus();
    undo.click();
    await flush();
    const forget = $(element, '[data-id="forget"]');
    expect(forget.disabled).toBe(false);
    forget.click();
    await flush();
    expect(forgetLearned).not.toHaveBeenCalled();
  });

  it("CORE-6.39: a write is told to the page, with what to say if this screen goes", async () => {
    const element = await mount([answer("1", "kind|Lunch", "fixed")]);
    const told = savesTold(element);
    forgetLearned.mockReturnValueOnce(new Promise(() => {}));
    await press($(element, '[data-id="forget"]'));
    const [save] = told;
    expect(save.done(true)).toBe("Forgotten.");
    expect(save.failed({ body: { message: "Offline." } })).toBe(
      "Couldn't save that. Offline."
    );
    expect(save.refused(true)).toBe(false);
    expect(save.refused(false)).toBe(
      "Couldn't save that. Someone else changed it just now."
    );
  });

  // Architecture review 2026-11-30 part 2 (N6): with no answer, Try again sent the Forget again;
  // the server took it as stale and said "Someone else changed this", and no Undo was offered.
  it("CORE-6.25: a Forget with no answer says Shoresh can't tell whether it was done, offers no Try again, and shows the latest", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const element = await mount([answer("1", "kind|Lunch", "fixed")]);
      forgetLearned.mockRejectedValueOnce({
        body: { message: "Disconnected or Canceled" }
      });
      const reads = getLearned.mock.calls.length;
      await press($(element, '[data-id="forget"]'));
      expect($(element, '[data-id="notice"]').textContent.trim()).toMatch(
        /^Shoresh can't tell whether your change was saved\. The list shows what Shoresh knows now: look at it before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect($(element, '[data-id="retry"]')).toBeNull();
      expect($(element, '[data-id="row-error"]')).toBeNull();
      expect(getLearned.mock.calls.length).toBeGreaterThan(reads);
      expect(forgetLearned).toHaveBeenCalledTimes(1);
    } finally {
      console.error.mockRestore();
    }
  });

  it("shows the latest when the answer was changed somewhere else", async () => {
    const element = await mount([answer("1", "kind|Lunch", "fixed")]);
    forgetLearned.mockResolvedValue(false);
    serve([]);
    await press($(element, '[data-id="forget"]'));
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Someone else changed this just now. Showing the latest."
    ); // The line it was on is gone: the cursor goes to the heading, not lost.
    expect(element.shadowRoot.activeElement.hasAttribute("data-heading")).toBe(
      true
    );
  });

  // Clicks "more" until it is gone, letting each click render before the next.
  const clickAllMore = async (el) => {
    const more = $(el, '[data-id="more"]');
    if (!more) return;
    more.click();
    await flush();
    await clickAllMore(el);
  };

  // MEMO-7.7
  it("says older entries are not shown when the history read hits its limit", async () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      event(`e${i}`, "auto", `kind|Item ${i}`, "fixed", "2026-07-17", null)
    );
    const element = await mount([], many);
    expect($(element, '[data-id="capped"]')).toBeNull();
    await clickAllMore(element);
    const all = $$(element, "li");
    expect(all[all.length - 1].dataset.id).toBe("capped");
    expect(all[all.length - 1].textContent.trim()).toBe(
      "Older entries not shown"
    );
    document.body.removeChild(element);
    const fewer = await mount([], many.slice(1));
    await clickAllMore(fewer);
    expect($(fewer, '[data-id="capped"]')).toBeNull();
  });

  // MEMO-7.5
  it("says when an import auto-applied an answer, with nothing to change on that line", async () => {
    const element = await mount(
      [],
      [
        event("e1", "auto", "kind|Specialty 4", "fixed", "2026-07-17", null, {
          byYou: false
        })
      ]
    );
    expect(lines(element)).toEqual([
      [
        "Specialty 4 is a fixed activity",
        "Auto-applied in the Jul 17 import",
        "Jul 17",
        null
      ]
    ]);
    expect($(element, '[data-id="change"]')).toBeNull();
    expect($(element, '[data-id="forget"]')).toBeNull();
  });
});

describe("patterns, and what Shoresh already knew", () => {
  // Lunch 1 to 3: the numbered and the meal patterns, from two imports.
  const lunches = (extra = {}) => [
    answer("1", "kind|Lunch 1", "recurring", "2026-07-03", {
      byYou: true,
      ...extra
    }),
    answer("2", "kind|Lunch 2", "recurring", "2026-07-03"),
    answer("3", "kind|Lunch 3", "recurring", "2026-07-10")
  ];
  const patternLines = (element) =>
    $$(element, "li[data-line]")
      .filter((li) => li.querySelector('[data-id="progress"]'))
      .map((li) => ({
        title: text(li, "title"),
        how: text(li, "how"),
        flag: text(li, "flag"),
        progress: text(li, "progress")
      }));

  // MEMO-6.8
  it("lists what Shoresh already knew last, apart, with nothing to change or forget", async () => {
    const element = await mount([]);
    const rules = $$(element, "[data-rule]");
    expect(rules.map((li) => text(li, "title"))).toContain(
      "Every group, the same time block, every day: a fixed activity"
    );
    expect(rules.map((li) => text(li, "how"))).toEqual(
      rules.map(() => "Shoresh already knew this")
    );
    expect($(element, '[data-id="forget"]')).toBeNull();
    await expect(element).toBeAccessible();
    document.body.removeChild(element);
    const learned = await mount([answer("1", "kind|Lunch", "fixed")]);
    const all = $$(learned, "li");
    expect(all[0].dataset.line).toBeDefined();
    expect(all[all.length - 1].dataset.rule).toBeDefined();
  });

  // MEMO-7.8, INGEST-3.10
  it("MEMO-7.8: lists the common camp names Shoresh already knew under each usual kind", async () => {
    const element = await mount([]);
    const titles = $$(element, '[data-rule="INGEST-3.10"]').map((li) =>
      text(li, "title")
    );
    expect(titles).toHaveLength(3);
    expect(titles[0]).toMatch(
      /^Usually a fixed activity, suggested when asked: Arrival, Boker Tov, Buses, Carpool/
    );
    expect(titles[1]).toMatch(
      /^Usually a recurring activity, suggested when asked: .*Shabbat/
    );
    expect(titles[2]).toMatch(
      /^Usually an activity, suggested when asked: Archery/
    );
    expect(
      $$(element, '[data-rule="INGEST-3.10"]').map((li) => text(li, "how"))
    ).toEqual(titles.map(() => "Shoresh already knew this"));
    await expect(element).toBeAccessible();
  });

  // MEMO-6.7, MEMO-7.4
  it("shows each pattern once, at its newest step, with its progress in counts", async () => {
    const element = await mount(lunches());
    expect(patternLines(element)).toEqual([
      {
        title: "Lunch 1, Lunch 2 and Lunch 3 are recurring activities",
        how: "Became Steady (after 3 answers)",
        flag: "Steady: suggested every time",
        progress: "3 of 3 answers - suggested every time"
      },
      {
        title: "Lunch 1, Lunch 2 and Lunch 3 are recurring activities",
        how: "Became Steady (after 3 answers)",
        flag: "Steady: suggested every time",
        progress: "3 of 3 answers - suggested every time"
      }
    ]);
    // No earlier step of either pattern stays on screen (no history log).
    expect(
      lines(element).filter((l) => l[1].startsWith("Became Suggested"))
    ).toHaveLength(0);
    expect($$(element, ".dot_on")).toHaveLength(6);
    await expect(element).toBeAccessible();
  });

  // MEMO-6.7, MEMO-4.1
  it("says what is missing, and when the latest answer disagrees", async () => {
    const one = await mount(lunches().slice(0, 2));
    expect(patternLines(one)[0].flag).toBe("Suggested");
    expect(patternLines(one)[0].progress).toBe(
      "2 of 3 answers - needs one more import"
    );
    document.body.removeChild(one);
    const followed = await mount(
      lunches().map((r) => ({ ...r, fromSuggestion: true }))
    );
    expect(patternLines(followed)[0].progress).toBe(
      "3 of 3 answers - needs one answer you picked yourself"
    );
    document.body.removeChild(followed);
    const disagreed = await mount([
      ...lunches(),
      answer("4", "kind|Lunch 4", "activity", "2026-07-17")
    ]);
    expect(patternLines(disagreed)[0]).toEqual(
      expect.objectContaining({
        how: "Demoted (an answer disagreed)",
        flag: "Still asks",
        progress:
          "Your latest answer disagrees - 2 more agreeing answers to suggest again"
      })
    );
  });

  // MEMO-5.1
  it("a steady fixed-activity pattern says it fills in on its own, with Undo in the import", async () => {
    const fixed = lunches().map((r) => ({
      ...r,
      answer: "fixed",
      shape: "scattered|everyone|one"
    }));
    const element = await mount(fixed);
    expect(patternLines(element).map((r) => [r.flag, r.progress])).toEqual([
      [
        "Steady: auto-applied where the name sits the same way; Undo in the import",
        "3 of 3 answers - auto-applied where the name sits the same way"
      ],
      [
        "Steady: auto-applied where the name sits the same way; Undo in the import",
        "3 of 3 answers - auto-applied where the name sits the same way"
      ]
    ]);
    document.body.removeChild(element);
    const mixed = await mount(
      fixed.map((r, i) => ({ ...r, shape: i ? r.shape : "days|all|one" }))
    );
    expect(patternLines(mixed)[0].flag).toBe("Steady: suggested every time");
  });

  // MEMO-4.5
  it("Forget pattern keeps its answers; its row says Asks first, with Undo", async () => {
    const element = await mount(lunches());
    forgetLearnedPattern.mockResolvedValue(["m1"]);
    const marker = event(
      "e1",
      "forgotten",
      "pattern|numbered|lunch",
      "forgotten",
      "2026-07-11",
      "m1"
    );
    serve(
      [
        ...lunches(),
        answer("m1", "pattern|numbered|lunch", "forgotten", "2026-07-11", {
          savedAt: marker.savedAt
        })
      ],
      [marker]
    );
    const numbered = $$(element, "li[data-line]").find(
      (li) =>
        li.dataset.line.startsWith("p:pattern:numbered") &&
        li.querySelector('[data-id="forget"]')
    );
    await press(numbered.querySelector('[data-id="forget"]'));
    expect(forgetLearnedPattern).toHaveBeenCalledWith({
      campId: "a00",
      template: "numbered",
      antecedent: "lunch"
    });
    expect(lines(element)[0]).toEqual([
      "Lunch 1, Lunch 2 and Lunch 3 are recurring activities",
      "Asks first",
      "Jul 11",
      null
    ]);
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Forgotten. It won't be suggested again. Its answers stay."
    );
    // The answers stay remembered, each with Forget.
    expect(text(element.shadowRoot, "count")).toBe("3 learned");
    expect(element.shadowRoot.activeElement.dataset.id).toBe("undo");
    forgetLearned.mockResolvedValue(true);
    serve(lunches());
    await press($(element, '[data-id="undo"]'));
    expect(forgetLearned).toHaveBeenCalledWith({
      campId: "a00",
      answerId: "m1"
    });
    expect($(element, '[data-id="said"]').textContent.trim()).toBe(
      "Remembered again."
    );
    // The cursor on the pattern's line again, on its Forget pattern.
    const focused = element.shadowRoot.activeElement;
    expect(focused.dataset.id).toBe("forget");
    expect(focused.dataset.line).toMatch(/^p:pattern:numbered:/);
  });

  // MEMO-4.5
  it("Undo of a second Forget pattern brings the first one back", async () => {
    const element = await mount(lunches());
    forgetLearnedPattern.mockResolvedValue(["m2", "m1"]);
    serve(lunches(), [
      event(
        "e1",
        "forgotten",
        "pattern|meal|lunch",
        "forgotten",
        "2026-07-11",
        "m2"
      )
    ]);
    $$(element, "li[data-line]")
      .find(
        (li) =>
          li.dataset.line.startsWith("p:pattern:meal") &&
          li.querySelector('[data-id="forget"]')
      )
      .querySelector('[data-id="forget"]')
      .click();
    await flush();
    undoChangeLearned.mockResolvedValue(true);
    await press($(element, '[data-id="undo"]'));
    expect(undoChangeLearned).toHaveBeenCalledWith({
      campId: "a00",
      newId: "m2",
      oldId: "m1"
    });
  });

  // MEMO-4.5
  it("a forgotten pattern's marker is no answer of its own", async () => {
    const element = await mount([
      ...lunches(),
      answer("m", "pattern|numbered|lunch", "forgotten", "2026-07-11")
    ]);
    expect(text(element.shadowRoot, "count")).toBe("3 learned");
    expect(lines(element).map((l) => l[0])).not.toContain(
      "pattern, numbered, lunch: forgotten"
    );
    // Only the meal pattern is there now: only it has progress and Forget pattern.
    expect(patternLines(element)).toHaveLength(1);
  });
});

describe("c-learned: Help", () => {
  it("gives the support email as a real link, even when nothing is learned", async () => {
    const element = await mount([]);
    const help = $(element, '[data-id="help"]');
    expect(help.querySelector("h3").textContent).toBe("Help");
    const link = $(element, 'a[data-id="support-email"]');
    expect(link.textContent).toBe("imshoresh@gmail.com");
    expect(link.getAttribute("href")).toBe("mailto:imshoresh@gmail.com");
    await expect(element).toBeAccessible();
  });

  it("CORE-6.16: shows the installed version beside the support email", async () => {
    const element = await mount([]);
    installedVersion.emit("1.4");
    await Promise.resolve();
    expect($(element, '[data-id="version"]').textContent).toBe("Version 1.4");
    expect(
      $(element, '[data-id="help"]').contains($(element, '[data-id="version"]'))
    ).toBe(true);
    await expect(element).toBeAccessible();
  });

  it("CORE-6.16: says no version outside an installed package", async () => {
    const element = await mount([]);
    installedVersion.emit(null);
    await Promise.resolve();
    expect($(element, '[data-id="version"]')).toBeNull();
  });

  it("CORE-6.17: Getting started sits after Help and before About", async () => {
    const element = await mount([]);
    const guide = $(element, "c-guide");
    const about = $(element, "c-about");
    expect(guide).not.toBeNull();
    expect(
      $(element, '[data-id="help"]').compareDocumentPosition(guide) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      guide.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("has About and Legal after Help", async () => {
    const element = await mount([]);
    const about = $(element, "c-about");
    expect(about).not.toBeNull();
    expect(
      $(element, '[data-id="help"]').compareDocumentPosition(about) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
