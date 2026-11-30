import { setDayNaming } from "c/shoreshDayNames";
import { createElement } from "lwc";
import ShoreshActivityDetails from "c/shoreshActivityDetails";
import { buildTerms } from "c/shoreshTerms";
import { answerAsk, openQuestion } from "shoresh-jest/ask";
import { bareRecord, nsName, nsRecord } from "shoresh-jest/namespace";
import { flush } from "shoresh-jest/flush";

const terms = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  {
    term: "Division",
    singular: "Unit",
    plural: "Units",
    isCustom: true
  },
  {
    term: "Activity",
    singular: "Activity",
    plural: "Activities",
    isCustom: false
  }
]);

const SETUP = {
  programs: [
    {
      program: { Id: "p1", Name: "Main" },
      divisions: [
        {
          division: { Id: "d1", Name: "Juniors" },
          groups: [
            { Id: "g1", Name: "Bunk 1" },
            { Id: "g2", Name: "Bunk 2" }
          ]
        }
      ]
    }
  ],
  activities: [
    {
      Id: "a1",
      Name: "Archery",
      SameDivisionOnly__c: false,
      Eligibilities__r: [{ Id: "e1", Group__c: "g2" }]
    },
    {
      Id: "a2",
      Name: "Swim test",
      EarlyWeekCount__c: 1,
      EarlyWeekByDay__c: "Tuesday"
    }
  ]
};

/** The details, opened (as from the activity's row) on its first activity unless told not to. */
async function render(
  setup = SETUP,
  openId = setup.activities.length ? setup.activities[0].Id : null
) {
  const element = createElement("c-shoresh-activity-details", {
    is: ShoreshActivityDetails
  });
  element.terms = terms;
  element.setup = nsRecord(setup);
  document.body.appendChild(element);
  if (openId) {
    await element.open(openId);
  }
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
/** Leaves a field (the cursor goes elsewhere on the page). */
const leave = (input) => input.dispatchEvent(new CustomEvent("focusout"));
/** The saves sent, with bare names. */
const sent = (handler) =>
  handler.mock.calls.map((call) => bareRecord(call[0].detail));
const savedMark = (element) =>
  q(element, "c-shoresh-saved-mark").shadowRoot.querySelector(
    '[data-id="saved"]'
  );

function change(input, value) {
  if (input.type === "checkbox") {
    input.checked = value;
  } else {
    input.value = value;
  }
  input.dispatchEvent(
    new CustomEvent("change", { detail: { value, checked: value } })
  );
}

function allValid(element) {
  element.shadowRoot
    .querySelectorAll("lightning-input, lightning-combobox, lightning-textarea")
    .forEach((input) => {
      input.reportValidity = () => true;
    });
}

describe("c-shoresh-activity-details", () => {
  afterEach(() => {
    jest.clearAllMocks();
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("shows nothing until an activity is opened from its row; no picker of its own", async () => {
    const element = await render(SETUP, null);
    expect(q(element, '[data-id="details"]')).toBeNull();
    expect(element.openActivityId).toBeNull();
    expect(await element.open("a2")).toBe(true);
    await flush();
    expect(q(element, '[data-id="details"]')).not.toBeNull();
    expect(q(element, '[data-id="activity-picker"]')).toBeNull();
    expect(q(element, "h2").textContent.trim()).toBe("Swim test details");
    expect(element.openActivityId).toBe("a2");
    // The cursor lands on the heading.
    expect(element.shadowRoot.activeElement).toBe(q(element, "[data-heading]"));
  });

  it("shows the activity's choices as ticks, in the camp words (desktop's checkboxes)", async () => {
    const element = await render();
    const who = q(element, '[data-id="who-can-do-it"]');
    // One labelled group of ticks (a fieldset, keyboard-reachable), not a two-list picker.
    expect(who.tagName).toBe("LIGHTNING-CHECKBOX-GROUP");
    expect(q(element, "lightning-dual-listbox")).toBeNull();
    expect(who.value).toEqual(["g2"]);
    expect(who.options.map((o) => o.label)).toEqual([
      "Unit: Juniors",
      "Bunk 1 (Juniors)",
      "Bunk 2 (Juniors)"
    ]);
    // No sentence explaining the ticks: the label says it.
    expect(
      [...who.parentElement.querySelectorAll("p")].map((p) => p.textContent)
    ).toEqual([]);
    expect(element.shadowRoot.textContent).not.toMatch(
      /only the chosen|every bunk can/i
    );
    expect(who.label).toBe("Who can do it");
    expect(element.shadowRoot.textContent).not.toContain("rules most");
    // One button: the panel's close (an ×, named for what it closes).
    expect(element.shadowRoot.querySelectorAll("lightning-button").length).toBe(
      0
    );
    expect(
      [...element.shadowRoot.querySelectorAll("button")].map((b) => [
        b.dataset.id,
        b.getAttribute("aria-label")
      ])
    ).toEqual([["close", "Close Archery details"]]);
    // A bare tool of the design system (text colour at rest, the highlight on hover and focus),
    // not Salesforce's blue icon button.
    expect(q(element, '[data-id="close"]').className).toContain(
      "shoresh-item_tool"
    );
  });

  it("nobody chosen means every group", async () => {
    const element = await render();
    await element.open("a2");
    await flush();
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual([]);
    expect(q(element, '[data-id="who-can-do-it"]').label).toBe(
      "Who can do it: everyone"
    );
    expect(q(element, '[data-field="earlyDay"]').value).toBe("Tuesday");
  });

  // WEEK-1.7: as the check line says it; what is stored stays the weekday.
  it("offers the early-week day by number, in the week's order, in a numbered season", async () => {
    setDayNaming({ numbered: true, firstDay: 7 });
    const element = await render();
    await element.open("a2");
    await flush();
    const day = q(element, '[data-field="earlyDay"]');
    setDayNaming(null);
    expect(day.options.slice(0, 3)).toEqual([
      { label: "No day", value: "" },
      { label: "Day 1", value: "Sunday" },
      { label: "Day 2", value: "Monday" }
    ]);
    expect(day.value).toBe("Tuesday");
  });

  it("Close hides the details and says which activity they were for", async () => {
    const element = await render();
    const closed = jest.fn();
    element.addEventListener("close", closed);
    q(element, '[data-id="close"]').click();
    await flush();
    expect(q(element, '[data-id="details"]')).toBeNull();
    expect(closed.mock.calls[0][0].detail).toEqual({ activityId: "a1" });
  });

  it("an activity deleted meanwhile closes its details", async () => {
    const element = await render();
    element.setup = nsRecord({ ...SETUP, activities: [SETUP.activities[1]] });
    await flush();
    expect(q(element, '[data-id="details"]')).toBeNull();
    expect(element.openActivityId).toBeNull();
  });

  it("shows each saved rule and who can do it, by division or group", async () => {
    const element = await render({
      ...SETUP,
      activities: [
        {
          Id: "a3",
          Name: "Canoe",
          SameDivisionOnly__c: true,
          EarlyWeekCount__c: 2,
          EarlyWeekByDay__c: "Wednesday",
          Notes__c: "Life jackets",
          Eligibilities__r: [
            { Id: "e2", Division__c: "d1" },
            { Id: "e3", Group__c: "g2" }
          ]
        }
      ]
    });
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual(["d1", "g2"]);
    expect(q(element, '[data-field="sameDivision"]').value).toBe("same");
    expect(q(element, '[data-field="earlyCount"]').value).toBe(2);
    expect(q(element, '[data-field="earlyDay"]').value).toBe("Wednesday");
    expect(q(element, '[data-field="notes"]').value).toBe("Life jackets");
  });

  // Word walk W4: a field's refusal names the field and its limit, never "The number is too low."
  it("each number's refusal names the field and its limit", async () => {
    const element = await render();
    const early = q(element, '[data-field="earlyCount"]');
    expect(early.messageWhenRangeUnderflow).toBe(`${early.label}: at least 1.`);
    expect(early.messageWhenStepMismatch).toBe(
      `${early.label}: a whole number.`
    );
    const length = q(element, '[data-field="length"]');
    expect(length.messageWhenValueMissing).toBe(`${length.label}: needed.`);
  });

  it("a tick or a dropdown saves at once; only that rule is sent, and who can do it is left out", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    allValid(element);
    change(q(element, '[data-field="sameDivision"]'), "same");
    change(q(element, '[data-field="earlyDay"]'), "Wednesday");
    await flush();
    const saves = sent(handler);
    expect(saves.map((save) => save.rules)).toEqual([
      { sobjectType: "Activity__c", Id: "a1", SameDivisionOnly__c: true },
      // The early-week day goes with its count: the server takes both or neither.
      {
        sobjectType: "Activity__c",
        Id: "a1",
        EarlyWeekCount__c: null,
        EarlyWeekByDay__c: "Wednesday"
      }
    ]);
    // API-1.103: who can do it is sent only when it changes, so a rule never resets it.
    expect(saves[0].whoCanDoIt).toBeUndefined();
    expect(bareRecord(saves[0].seen().seen)).toEqual({
      sobjectType: "Activity__c",
      Id: "a1",
      Name: "Archery",
      SameDivisionOnly__c: false
    });
    expect(saves[0].seen().seenWho).toBeNull();
    expect(typeof saves[0].onSaved).toBe("function");
    expect(typeof saves[0].onFailure).toBe("function");
  });

  it("a tick in who can do it saves at once, the whole list", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    change(q(element, '[data-id="who-can-do-it"]'), ["d1"]);
    await flush();
    const saves = sent(handler);
    expect(saves.map((save) => save.rules)).toEqual([
      { sobjectType: "Activity__c", Id: "a1" }
    ]);
    expect(saves[0].whoCanDoIt).toEqual(["d1"]);
  });

  // API-1.103: screen over AI. Someone (through their AI) chose who can do it since the panel
  // was shown: the panel hands back what it saw and asks, never overwriting theirs unseen.
  it("API-1.103: who can do it hands back what it saw, and someone else's choice since is asked about", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    change(q(element, '[data-id="who-can-do-it"]'), ["d1"]);
    await flush();
    const save = sent(handler)[0];
    expect(save.seen().seenWho).toEqual(["g2"]);
    save.onSaved({ id: null, changed: [], theirWho: ["g1"] });
    await flush();
    expect(q(element, ".conflict-where").textContent.trim()).toBe(
      "Archery · Who can do it"
    );
    expect(q(element, '[data-id="theirs"]').textContent.trim()).toBe(
      "Bunk 1 (Juniors)"
    );
    expect(q(element, '[data-id="yours"]').textContent.trim()).toBe(
      "Unit: Juniors"
    );
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual(["g1"]);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("a number and the notes save when the director leaves them", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    allValid(element);
    change(q(element, '[data-field="earlyCount"]'), "2");
    change(q(element, '[data-field="notes"]'), "Helmets");
    await flush();
    expect(handler).not.toHaveBeenCalled();
    leave(q(element, '[data-field="earlyCount"]'));
    leave(q(element, '[data-field="notes"]'));
    await flush();
    const saves = sent(handler);
    expect(saves.map((save) => save.rules)).toEqual([
      {
        sobjectType: "Activity__c",
        Id: "a1",
        EarlyWeekCount__c: 2,
        EarlyWeekByDay__c: null
      },
      { sobjectType: "Activity__c", Id: "a1", Notes__c: "Helmets" }
    ]);
    // Leaving again with nothing changed sends nothing more.
    leave(q(element, '[data-field="notes"]'));
    await flush();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("an early count the field refuses is not sent", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    const count = q(element, '[data-field="earlyCount"]');
    count.reportValidity = () => false;
    change(count, "0");
    leave(count);
    await flush();
    expect(handler).not.toHaveBeenCalled();
  });

  it("clearing the early-week day sends nothing, not an empty word", async () => {
    const element = await render();
    await element.open("a2");
    await flush();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    allValid(element);
    change(q(element, '[data-field="earlyCount"]'), "");
    leave(q(element, '[data-field="earlyCount"]'));
    change(q(element, '[data-field="earlyDay"]'), "");
    await flush();
    const [first, second] = sent(handler);
    expect(first.rules.EarlyWeekCount__c).toBeNull();
    expect(second.rules.EarlyWeekByDay__c).toBeNull();
  });

  it("an early-week rule can be set one field at a time: a refused count goes again with the day", async () => {
    // Archery has neither the count nor the day.
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    allValid(element);
    const count = q(element, '[data-field="earlyCount"]');
    change(count, "2");
    leave(count);
    await flush();
    handler.mock.calls[0][0].detail.onFailure(
      "Give both how many times and by which day, or neither."
    );
    await flush();
    expect(q(element, '[data-error="earlyCount"]').textContent).toContain(
      "Give both"
    );
    change(q(element, '[data-field="earlyDay"]'), "Wednesday");
    await flush();
    expect(sent(handler)[1].rules).toEqual({
      sobjectType: "Activity__c",
      Id: "a1",
      EarlyWeekCount__c: 2,
      EarlyWeekByDay__c: "Wednesday"
    });
    handler.mock.calls[1][0].detail.onSaved();
    await flush();
    expect(q(element, '[data-error="earlyCount"]')).toBeNull();
    expect(savedMark(element).textContent).toContain("Saved");
  });

  it("an early-week rule can be cleared one field at a time", async () => {
    const element = await render();
    await element.open("a2");
    await flush();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    allValid(element);
    change(q(element, '[data-field="earlyDay"]'), "");
    await flush();
    handler.mock.calls[0][0].detail.onFailure("Give both, or neither.");
    await flush();
    expect(q(element, '[data-error="earlyDay"]').textContent).toContain(
      "Give both"
    );
    const count = q(element, '[data-field="earlyCount"]');
    change(count, "");
    leave(count);
    await flush();
    expect(sent(handler)[1].rules).toEqual({
      sobjectType: "Activity__c",
      Id: "a2",
      EarlyWeekCount__c: null,
      EarlyWeekByDay__c: null
    });
    handler.mock.calls[1][0].detail.onSaved();
    await flush();
    expect(q(element, '[data-error="earlyDay"]')).toBeNull();
  });

  it("says Saved quietly once the screen saved it", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    change(q(element, '[data-field="sameDivision"]'), true);
    await flush();
    expect(savedMark(element).textContent).toBe("");
    handler.mock.calls[0][0].detail.onSaved();
    await flush();
    expect(savedMark(element).textContent).toContain("Saved");
    expect(savedMark(element).getAttribute("role")).toBe("status");
    // Changing something again takes the mark away until that is saved.
    change(q(element, '[data-field="notes"]'), "x");
    await flush();
    expect(savedMark(element).textContent).toBe("");
  });

  it("a refusal shows next to the field, and what was typed stays to save again", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    const who = q(element, '[data-id="who-can-do-it"]');
    change(who, ["g1", "g2"]);
    await flush();
    handler.mock.calls[0][0].detail.onFailure(
      "Activity details not saved. Your changes are still here. Try again."
    );
    await flush();
    const why = q(element, '[data-error="who"]');
    expect(why.textContent).toContain("Activity details not saved.");
    expect(why.getAttribute("role")).toBe("alert");
    // A reload from something else saved keeps it.
    element.setup = nsRecord({ ...SETUP });
    await flush();
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual(["g1", "g2"]);
    // Another tick sends the list again, as it now shows.
    change(q(element, '[data-id="who-can-do-it"]'), ["g1"]);
    await flush();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(sent(handler)[1].whoCanDoIt).toEqual(["g1"]);
  });

  it("keeps choices being saved when something else on the screen is saved", async () => {
    const element = await render();
    change(q(element, '[data-id="who-can-do-it"]'), ["g1", "g2"]);
    await flush();
    element.setup = nsRecord({ ...SETUP });
    await flush();
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual(["g1", "g2"]);
  });

  it("a choice being saved is not put back by a reload that answers before it", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    change(q(element, '[data-field="sameDivision"]'), "same");
    await flush();
    element.setup = nsRecord({ ...SETUP });
    await flush();
    expect(q(element, '[data-field="sameDivision"]').value).toBe("same");
    handler.mock.calls[0][0].detail.onSaved();
    const saved = JSON.parse(JSON.stringify(SETUP));
    saved.activities[0].SameDivisionOnly__c = true;
    element.setup = nsRecord(saved);
    await flush();
    expect(q(element, '[data-field="sameDivision"]').value).toBe("same");
  });

  it("with no activities there is nothing to open", async () => {
    const element = await render({ ...SETUP, activities: [] });
    expect(await element.open("a1")).toBe(false);
    expect(q(element, '[data-id="details"]')).toBeNull();
  });

  it("groups the early-in-the-week rule's two fields under one label", async () => {
    const element = await render();
    const group = q(element, '[data-id="early"]');
    expect(group.tagName).toBe("FIELDSET");
    expect(group.querySelector("legend").textContent.trim()).toBe(
      "Early in the week"
    );
    expect(group.querySelector('[data-field="earlyCount"]').label).toBe(
      "How many"
    );
    expect(group.querySelector('[data-field="earlyDay"]').label).toBe("By");
  });

  it("switching activities with a refused change asks first, and staying keeps it", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    change(q(element, '[data-id="who-can-do-it"]'), ["g1", "g2"]);
    await flush();
    handler.mock.calls[0][0].detail.onFailure("Not saved.");
    await flush();
    // Word walk W4: the question names the action ("Discard"), never "OK".
    const leaving = element.open("a2");
    await flush();
    const asked = await answerAsk(element, false);
    expect(await leaving).toBe(false);
    await flush();
    expect(asked).toEqual({
      heading: "Discard changes to Archery?",
      lines: [],
      confirmLabel: "Discard",
      tone: undefined
    });
    expect(element.openActivityId).toBe("a1");
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual(["g1", "g2"]);
    // Close asks too.
    q(element, '[data-id="close"]').click();
    await flush();
    expect(openQuestion(element)).not.toBeNull();
    await answerAsk(element, false);
    await flush();
    expect(element.openActivityId).toBe("a1");

    const again = element.open("a2");
    await flush();
    await answerAsk(element, true);
    expect(await again).toBe(true);
    await flush();
    expect(q(element, '[data-id="who-can-do-it"]').value).toEqual([]);
    expect(q(element, '[data-error="who"]')).toBeNull();
  });

  it("a save answered after the director switched activities says it is no longer shown", async () => {
    const element = await render();
    const handler = jest.fn();
    element.addEventListener("save", handler);
    change(q(element, '[data-id="who-can-do-it"]'), ["g1", "g2"]);
    await flush();
    const detail = handler.mock.calls[0][0].detail;
    expect(detail.shown()).toBe(true);
    // Sent, so nothing is unsaved: switching does not ask. It waits for the answer, so someone
    // else's change since is always asked about (API-1.103).
    const leaving = element.open("a2");
    await flush();
    detail.onSaved({ id: "a1", changed: [] });
    await leaving;
    await flush();
    expect(openQuestion(element)).toBeNull();
    expect(detail.shown()).toBe(false);
    // The refusal is said at the top by the page, not next to another activity's field.
    detail.onFailure("Not saved.");
    await flush();
    expect(q(element, '[data-error="who"]')).toBeNull();
  });

  it("switching with nothing typed does not ask", async () => {
    const element = await render();
    await element.open("a2");
    await flush();
    expect(openQuestion(element)).toBeNull();
  });

  describe("the panel beside the table (step 3b, activities.html)", () => {
    const PANEL = {
      ...SETUP,
      activities: [
        {
          Id: "a1",
          Name: "Archery",
          Length__c: 2,
          GroupsAtOnce__c: 3,
          NoGroupLimit__c: false,
          NoWeeklyMax__c: true,
          Priority__c: "High",
          Outdoor__c: true,
          RainPlan__c: "a3",
          SameDivisionOnly__c: true
        },
        { Id: "a2", Name: "Lake", Outdoor__c: true },
        { Id: "a3", Name: "Arts", Outdoor__c: false },
        { Id: "a4", Name: "Drama", Outdoor__c: false }
      ]
    };

    it("holds the table's other fields: length, groups at once, priority, outdoors, rain plan, no weekly maximum", async () => {
      const element = await render(PANEL);
      const value = (key) => {
        const input = q(element, `[data-field="${key}"]`);
        return input.type === "checkbox" ? input.checked : input.value;
      };
      expect(
        [
          "rainPlan",
          "sameDivision",
          "length",
          "priority",
          "groupsAtOnce",
          "noGroupLimit",
          "outdoor",
          "noWeeklyMax"
        ].map((key) => [key, value(key)])
      ).toEqual([
        ["rainPlan", "a3"],
        ["sameDivision", "same"],
        ["length", 2],
        ["priority", "High"],
        ["groupsAtOnce", 3],
        ["noGroupLimit", false],
        ["outdoor", true],
        ["noWeeklyMax", true]
      ]);
      // Bunks together, in the camp's words.
      expect(
        q(element, '[data-field="sameDivision"]').options.map((o) => o.label)
      ).toEqual(["Any Bunks", "Same Unit"]);
      expect(q(element, '[data-field="sameDivision"]').label).toBe(
        "Bunks together"
      );
      // A rain plan: none, or an indoor activity; never itself, never an outdoor one.
      expect(
        q(element, '[data-field="rainPlan"]').options.map((o) => o.label)
      ).toEqual(["None", "Arts", "Drama"]);
      // The name heads the panel; its full name is read out.
      expect(q(element, "h2").textContent).toBe("Archery details");
      await expect(element).toBeAccessible();
    });

    it("a dropdown or tick of the activity's own saves at once, that field only, with what it held when seen", async () => {
      const element = await render(PANEL);
      const handler = jest.fn();
      element.addEventListener("save", handler);
      allValid(element);
      change(q(element, '[data-field="priority"]'), "Low");
      change(q(element, '[data-field="outdoor"]'), false);
      change(q(element, '[data-field="rainPlan"]'), "");
      change(q(element, '[data-field="noWeeklyMax"]'), false);
      await flush();
      const saves = sent(handler);
      expect(saves.map((save) => save.record)).toEqual([
        { sobjectType: "Activity__c", Id: "a1", Priority__c: "Low" },
        { sobjectType: "Activity__c", Id: "a1", Outdoor__c: false },
        { sobjectType: "Activity__c", Id: "a1", RainPlan__c: null },
        { sobjectType: "Activity__c", Id: "a1", NoWeeklyMax__c: false }
      ]);
      // Compared and set, as the table's rows (ADR 0011 choice 5): what each held when seen.
      expect(
        handler.mock.calls.map((call) => bareRecord(call[0].detail.seen()))
      ).toEqual([
        {
          sobjectType: "Activity__c",
          Id: "a1",
          Name: "Archery",
          Priority__c: "High"
        },
        {
          sobjectType: "Activity__c",
          Id: "a1",
          Name: "Archery",
          Outdoor__c: true
        },
        {
          sobjectType: "Activity__c",
          Id: "a1",
          Name: "Archery",
          RainPlan__c: "a3"
        },
        {
          sobjectType: "Activity__c",
          Id: "a1",
          Name: "Archery",
          NoWeeklyMax__c: true
        }
      ]);
      expect(saves[0].records).toBeUndefined();
      // Not a rule: who can do it is not sent with it.
      expect(saves[0].whoCanDoIt).toBeUndefined();
      expect(typeof saves[0].shown).toBe("function");
    });

    it("a number of its own saves on leaving it, or Enter; a blank length is not sent", async () => {
      const element = await render(PANEL);
      const handler = jest.fn();
      element.addEventListener("save", handler);
      allValid(element);
      const length = q(element, '[data-field="length"]');
      change(length, "3");
      await flush();
      expect(handler).not.toHaveBeenCalled();
      length.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      const groups = q(element, '[data-field="groupsAtOnce"]');
      change(groups, "");
      leave(groups);
      await flush();
      expect(sent(handler).map((save) => save.record)).toEqual([
        { sobjectType: "Activity__c", Id: "a1", Length__c: 3 },
        { sobjectType: "Activity__c", Id: "a1", GroupsAtOnce__c: null }
      ]);
      // A blank length: the field says it needs one, nothing is sent.
      change(length, "");
      length.reportValidity = () => false;
      leave(length);
      await flush();
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it("a refusal of its own field shows next to that field, and the typing stays", async () => {
      const element = await render(PANEL);
      const handler = jest.fn();
      element.addEventListener("save", handler);
      allValid(element);
      change(q(element, '[data-field="priority"]'), "Low");
      await flush();
      handler.mock.calls[0][0].detail.onFailure("Not saved. No.");
      await flush();
      expect(q(element, '[data-error="priority"]').textContent.trim()).toBe(
        "Not saved. No."
      );
      element.setup = nsRecord({ ...PANEL });
      await flush();
      expect(q(element, '[data-field="priority"]').value).toBe("Low");
    });

    describe("someone else changed the field since it was shown (ADR 0011 choice 5)", () => {
      const theirLength = (length) =>
        nsRecord({
          id: null,
          changed: [nsName("Length__c")],
          theirs: { Id: "a1", Name: "Archery", Length__c: length }
        });
      const dialog = (element) => q(element, '[data-id="conflict"]');

      /** Types 3 into Length (it was 2) and saves it; returns the save the page heard. */
      async function typeLength(element, handler) {
        allValid(element);
        const length = q(element, '[data-field="length"]');
        change(length, "3");
        length.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        await flush();
        return handler.mock.calls[handler.mock.calls.length - 1][0].detail;
      }

      it("nothing is overwritten unseen: the setup tables' question, Theirs and Yours", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        element.addEventListener("save", handler);
        const save = await typeLength(element, handler);
        expect(bareRecord(save.seen())).toEqual({
          sobjectType: "Activity__c",
          Id: "a1",
          Name: "Archery",
          Length__c: 2
        });
        save.onSaved(theirLength(4));
        await flush();
        expect(dialog(element)).not.toBeNull();
        expect(q(element, ".slds-modal__title").textContent.trim()).toBe(
          "Changed by someone else"
        );
        expect(q(element, ".conflict-where").textContent.trim()).toBe(
          "Archery · Length"
        );
        expect(q(element, '[data-id="theirs"]').textContent.trim()).toBe("4");
        expect(q(element, '[data-id="yours"]').textContent.trim()).toBe("3");
        // Not saved: no quiet "Saved", and the typing stays.
        expect(savedMark(element).textContent).toBe("");
        expect(q(element, '[data-field="length"]').value).toBe(3);
        // The cursor is on Use yours; Tab stays on the two buttons.
        expect(element.shadowRoot.activeElement.dataset.id).toBe("use-yours");
        dialog(element).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
        );
        expect(element.shadowRoot.activeElement.dataset.id).toBe("keep-theirs");
        await expect(element).toBeAccessible();
      });

      it("Use yours sends the same change again, naming what is there now", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        element.addEventListener("save", handler);
        const first = await typeLength(element, handler);
        first.onSaved(theirLength(4));
        await flush();
        const length = q(element, '[data-field="length"]');
        length.focus = jest.fn();
        q(element, '[data-id="use-yours"]').click();
        await flush();
        expect(dialog(element)).toBeNull();
        expect(handler).toHaveBeenCalledTimes(2);
        const again = handler.mock.calls[1][0].detail;
        expect(bareRecord(again.record)).toEqual({
          sobjectType: "Activity__c",
          Id: "a1",
          Length__c: 3
        });
        expect(bareRecord(again.seen()).Length__c).toBe(4);
        again.onSaved(nsRecord({ id: "a1", changed: [] }));
        await flush();
        expect(savedMark(element).textContent).toContain("Saved");
        // The cursor is back in the field.
        expect(length.focus).toHaveBeenCalled();
      });

      it("Keep theirs (or Escape) shows what someone else saved, and sends nothing", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        element.addEventListener("save", handler);
        const save = await typeLength(element, handler);
        save.onSaved(theirLength(4));
        await flush();
        const length = q(element, '[data-field="length"]');
        length.focus = jest.fn();
        dialog(element).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        );
        await flush();
        expect(dialog(element)).toBeNull();
        expect(handler).toHaveBeenCalledTimes(1);
        expect(length.value).toBe(4);
        expect(length.focus).toHaveBeenCalled();
        // The reload brings theirs; nothing is left unsaved, so switching does not ask.
        element.setup = nsRecord({
          ...PANEL,
          activities: [
            { ...PANEL.activities[0], Length__c: 4 },
            ...PANEL.activities.slice(1)
          ]
        });
        await flush();
        await element.open("a2");
        expect(openQuestion(element)).toBeNull();
      });

      it("a tick or a rain plan is named as the director reads it", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        element.addEventListener("save", handler);
        change(q(element, '[data-field="rainPlan"]'), "a4");
        await flush();
        handler.mock.calls[0][0].detail.onSaved(
          nsRecord({
            changed: [nsName("RainPlan__c")],
            theirs: { Id: "a1", RainPlan__c: null }
          })
        );
        await flush();
        expect(q(element, ".conflict-where").textContent.trim()).toBe(
          "Archery · Rain plan"
        );
        expect(
          [...element.shadowRoot.querySelectorAll("dd")].map((d) =>
            d.textContent.trim()
          )
        ).toEqual(["None", "Drama"]);
        q(element, '[data-id="keep-theirs"]').click();
        change(q(element, '[data-field="outdoor"]'), false);
        await flush();
        handler.mock.calls[1][0].detail.onSaved(
          nsRecord({
            changed: [nsName("Outdoor__c")],
            theirs: { Id: "a1", Outdoor__c: true }
          })
        );
        await flush();
        expect(
          [...element.shadowRoot.querySelectorAll("dd")].map((d) =>
            d.textContent.trim()
          )
        ).toEqual(["Yes", "No"]);
      });

      it("closing before the answer waits for it: the question is asked and the details stay", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        const closed = jest.fn();
        element.addEventListener("save", handler);
        element.addEventListener("close", closed);
        const save = await typeLength(element, handler);
        // Sent, so nothing is unsaved; the close waits for the answer.
        q(element, '[data-id="close"]').click();
        await flush();
        expect(closed).not.toHaveBeenCalled();
        expect(element.openActivityId).toBe("a1");
        save.onSaved(theirLength(4));
        await flush();
        expect(closed).not.toHaveBeenCalled();
        expect(element.openActivityId).toBe("a1");
        expect(dialog(element)).not.toBeNull();
        expect(q(element, '[data-id="theirs"]').textContent.trim()).toBe("4");
        expect(q(element, '[data-id="yours"]').textContent.trim()).toBe("3");
        expect(openQuestion(element)).toBeNull();
        // Answered, the close works as ever.
        q(element, '[data-id="keep-theirs"]').click();
        await flush();
        q(element, '[data-id="close"]').click();
        await flush();
        expect(closed).toHaveBeenCalledTimes(1);
      });

      it("switching before the answer waits for it: the question is asked and the details stay", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        element.addEventListener("save", handler);
        const save = await typeLength(element, handler);
        const switching = element.open("a2");
        await flush();
        expect(element.openActivityId).toBe("a1");
        save.onSaved(theirLength(4));
        expect(await switching).toBe(false);
        await flush();
        expect(element.openActivityId).toBe("a1");
        expect(dialog(element)).not.toBeNull();
        expect(q(element, '[data-field="length"]').value).toBe(3);
        // Use yours sends it again; once saved, switching goes ahead without asking.
        q(element, '[data-id="use-yours"]').click();
        await flush();
        const again = handler.mock.calls[1][0].detail;
        const next = element.open("a2");
        again.onSaved(nsRecord({ id: "a1", changed: [] }));
        expect(await next).toBe(true);
        expect(element.openActivityId).toBe("a2");
        expect(openQuestion(element)).toBeNull();
      });

      it("closing before a save that goes through closes once it is saved", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        const closed = jest.fn();
        element.addEventListener("save", handler);
        element.addEventListener("close", closed);
        const save = await typeLength(element, handler);
        q(element, '[data-id="close"]').click();
        await flush();
        expect(closed).not.toHaveBeenCalled();
        save.onSaved(nsRecord({ id: "a1", changed: [] }));
        await flush();
        expect(closed).toHaveBeenCalledTimes(1);
        expect(element.openActivityId).toBeNull();
      });

      it("closing before a refused save asks first, as for any refused change", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        const closed = jest.fn();
        element.addEventListener("save", handler);
        element.addEventListener("close", closed);
        const save = await typeLength(element, handler);
        q(element, '[data-id="close"]').click();
        await flush();
        save.onFailure("Not saved.");
        await flush();
        // The refusal leaves the typing unsaved: leaving asks, as for any refused change.
        expect(openQuestion(element)).not.toBeNull();
      });

      it("a save waiting behind another of the same field compares with what that one saved", async () => {
        const element = await render(PANEL);
        const handler = jest.fn();
        element.addEventListener("save", handler);
        const first = await typeLength(element, handler);
        const length = q(element, '[data-field="length"]');
        change(length, "5");
        length.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        await flush();
        const second = handler.mock.calls[1][0].detail;
        first.onSaved(nsRecord({ id: "a1", changed: [] }));
        await flush();
        // Its turn comes after the first is saved: it was seen as 3, the director's own.
        expect(bareRecord(second.seen()).Length__c).toBe(3);
      });
    });
  });
});

// DIV-1.1
describe("a group in no division", () => {
  it("is offered by its own name; its holding record is never a division", async () => {
    const setup = {
      ...SETUP,
      programs: [
        {
          ...SETUP.programs[0],
          divisions: [
            ...SETUP.programs[0].divisions,
            {
              division: { Id: "d9", Name: "Tent 1", NoDivision__c: true },
              groups: [{ Id: "g9", Name: "Tent 1" }]
            }
          ]
        }
      ]
    };
    const element = await render(setup);
    const who = q(element, '[data-id="who-can-do-it"]');
    const labels = who.options.map((o) => o.label);
    expect(labels).toContain("Tent 1");
    expect(labels).not.toContain("Unit: Tent 1");
    expect(labels).not.toContain("Tent 1 (Tent 1)");
  });
});

// ADR 0031 piece A: When it runs, a grid per program of its days by its time blocks.
describe("When it runs", () => {
  afterEach(() => {
    setDayNaming(null);
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  const RUNS = {
    ...SETUP,
    programs: [
      {
        ...SETUP.programs[0],
        program: {
          Id: "p1",
          Name: "Main",
          Monday__c: true,
          Tuesday__c: true,
          Wednesday__c: false
        },
        timeBlocks: [
          { Id: "tb1", Name: "Period 1" },
          { Id: "tb2", Name: "Period 2" }
        ]
      }
    ],
    activities: [
      {
        ...SETUP.activities[0],
        OffTimes__r: [
          {
            Id: "o1",
            Activity__c: "a1",
            TimeBlock__c: "tb2",
            Day__c: "Tuesday"
          }
        ]
      },
      SETUP.activities[1]
    ]
  };
  const boxes = (element) => [
    ...element.shadowRoot.querySelectorAll('[data-field="whenItRuns"]')
  ];
  const ticks = (element) =>
    boxes(element).map((box) => `${box.dataset.box}:${box.checked ? 1 : 0}`);

  it("shows the program's days by its time blocks, every box ticked but the ones unticked", async () => {
    const element = await render(RUNS);
    const table = q(element, "table.runs");
    expect(q(element, ".runs-caption").textContent.trim()).toBe("When it runs");
    expect(
      [...table.querySelectorAll(".runs-day")].map((th) =>
        th.textContent.trim()
      )
    ).toEqual(["Mon", "Tue"]);
    expect(
      [...table.querySelectorAll(".runs-block")].map((th) =>
        th.textContent.trim()
      )
    ).toEqual(["Period 1", "Period 2"]);
    expect(ticks(element)).toEqual([
      "tb1|Monday:1",
      "tb1|Tuesday:1",
      "tb2|Monday:1",
      "tb2|Tuesday:0"
    ]);
    expect(boxes(element)[3].getAttribute("aria-label")).toBe(
      "Period 2, Tuesday"
    );
    await expect(element).toBeAccessible();
  });

  it("a numbered season says Day 1, Day 2 over the boxes", async () => {
    setDayNaming({ numbered: true, firstDay: 1 });
    const element = await render(RUNS);
    expect(
      [...element.shadowRoot.querySelectorAll(".runs-day")].map((th) =>
        th.textContent.trim()
      )
    ).toEqual(["Day 1", "Day 2"]);
    expect(boxes(element)[0].getAttribute("aria-label")).toBe(
      "Period 1, Day 1"
    );
  });

  it("names each program's grid when there are several, and a program without time blocks has none", async () => {
    const element = await render({
      ...RUNS,
      programs: [
        RUNS.programs[0],
        {
          program: { Id: "p2", Name: "Teens", Monday__c: true },
          divisions: [],
          timeBlocks: []
        }
      ]
    });
    expect(
      [...element.shadowRoot.querySelectorAll(".runs-caption")].map((c) =>
        c.textContent.trim()
      )
    ).toEqual(["When it runs (Main)"]);
  });

  // GEN-3.18
  it("unticking a box saves at once, the whole list, with what was seen", async () => {
    const element = await render(RUNS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    const box = boxes(element)[0];
    box.checked = false;
    box.dispatchEvent(new CustomEvent("change"));
    await flush();
    const save = sent(handler)[0];
    expect(save.activityId).toBe("a1");
    expect(save.offTimes).toEqual(["tb1|Monday", "tb2|Tuesday"]);
    expect(save.seen()).toEqual(["tb2|Tuesday"]);
    expect(save.rules).toBeUndefined();
    save.onSaved({ id: "a1", changed: [] });
    await flush();
    expect(savedMark(element)).not.toBeNull();
  });

  it("ticking it again saves the box back on", async () => {
    const element = await render(RUNS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    const box = boxes(element)[3];
    box.checked = true;
    box.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(sent(handler)[0].offTimes).toEqual([]);
  });

  it("someone else's change since is asked about, and Keep theirs shows theirs", async () => {
    const element = await render(RUNS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    const box = boxes(element)[0];
    box.checked = false;
    box.dispatchEvent(new CustomEvent("change"));
    await flush();
    sent(handler)[0].onSaved({
      id: null,
      changed: [],
      theirOffTimes: ["tb1|Tuesday"]
    });
    await flush();
    expect(q(element, ".conflict-where").textContent.trim()).toBe(
      "Archery · When it runs"
    );
    expect(q(element, '[data-id="theirs"]').textContent.trim()).toBe(
      "Not Period 1, Tuesday"
    );
    expect(q(element, '[data-id="yours"]').textContent.trim()).toBe(
      "Not Period 1, Monday; Period 2, Tuesday"
    );
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(ticks(element)).toEqual([
      "tb1|Monday:1",
      "tb1|Tuesday:0",
      "tb2|Monday:1",
      "tb2|Tuesday:1"
    ]);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("a refusal shows under the grid, and the box stays as the director left it", async () => {
    const element = await render(RUNS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    const box = boxes(element)[0];
    box.checked = false;
    box.dispatchEvent(new CustomEvent("change"));
    await flush();
    sent(handler)[0].onFailure("Activity details not saved.");
    await flush();
    expect(q(element, '[data-error="runs"]').textContent.trim()).toBe(
      "Activity details not saved."
    );
    expect(boxes(element)[0].checked).toBe(false);
  });

  it("an archived season shows the boxes and takes no changes", async () => {
    const element = createElement("c-shoresh-activity-details", {
      is: ShoreshActivityDetails
    });
    element.terms = terms;
    element.readOnly = true;
    element.setup = nsRecord(RUNS);
    document.body.appendChild(element);
    await element.open("a1");
    await flush();
    expect(boxes(element).every((box) => box.disabled)).toBe(true);
  });
});

describe("Who leads it", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  const LEADS = {
    ...SETUP,
    staff: [
      { Id: "s1", Name: "Dana" },
      { Id: "s2", Name: "Eli" }
    ],
    activities: [
      {
        ...SETUP.activities[0],
        Leaders__r: [{ Id: "l1", Activity__c: "a1", StaffMember__c: "s2" }]
      },
      SETUP.activities[1]
    ]
  };
  const group = (element) => q(element, '[data-id="who-leads-it"]');
  const choose = (element, value) => {
    group(element).dispatchEvent(
      new CustomEvent("change", { detail: { value } })
    );
  };

  it("ticks the season's staff, the activity's leaders ticked", async () => {
    const element = await render(LEADS);
    expect(group(element).label).toBe("Who leads it");
    expect(group(element).options).toEqual([
      { label: "Dana", value: "s1" },
      { label: "Eli", value: "s2" }
    ]);
    expect(group(element).value).toEqual(["s2"]);
    await expect(element).toBeAccessible();
  });

  it("a season with no staff has no Who leads it", async () => {
    const element = await render(SETUP);
    expect(group(element)).toBeNull();
  });

  // CORE-1.40
  it("a leader ticked saves at once, the whole list, with what was seen", async () => {
    const element = await render(LEADS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    choose(element, ["s1", "s2"]);
    await flush();
    const save = sent(handler)[0];
    expect(save.activityId).toBe("a1");
    expect(save.leaders).toEqual(["s1", "s2"]);
    expect(save.seen()).toEqual(["s2"]);
    expect(save.offTimes).toBeUndefined();
    expect(save.rules).toBeUndefined();
    save.onSaved({ id: "a1", changed: [] });
    await flush();
    expect(savedMark(element)).not.toBeNull();
  });

  // CORE-1.40
  it("someone else's change since is asked about by name, and Keep theirs shows theirs", async () => {
    const element = await render(LEADS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    choose(element, []);
    await flush();
    sent(handler)[0].onSaved({ id: null, changed: [], theirLeaders: ["s1"] });
    await flush();
    expect(q(element, ".conflict-where").textContent.trim()).toBe(
      "Archery · Who leads it"
    );
    expect(q(element, '[data-id="theirs"]').textContent.trim()).toBe("Dana");
    expect(q(element, '[data-id="yours"]').textContent.trim()).toBe("Nobody");
    q(element, '[data-id="keep-theirs"]').click();
    await flush();
    expect(group(element).value).toEqual(["s1"]);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("a refusal shows under the ticks, and they stay as the director left them", async () => {
    const element = await render(LEADS);
    const handler = jest.fn();
    element.addEventListener("save", handler);
    choose(element, ["s1"]);
    await flush();
    sent(handler)[0].onFailure("Activity details not saved.");
    await flush();
    expect(q(element, '[data-error="leads"]').textContent.trim()).toBe(
      "Activity details not saved."
    );
    expect(group(element).value).toEqual(["s1"]);
  });

  it("an archived season shows the leaders and takes no changes", async () => {
    const element = createElement("c-shoresh-activity-details", {
      is: ShoreshActivityDetails
    });
    element.terms = terms;
    element.readOnly = true;
    element.setup = nsRecord(LEADS);
    document.body.appendChild(element);
    await element.open("a1");
    await flush();
    expect(group(element).disabled).toBe(true);
  });
});
