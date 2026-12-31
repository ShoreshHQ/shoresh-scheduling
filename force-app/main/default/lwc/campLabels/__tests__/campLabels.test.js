import { createElement } from "lwc";
import CampLabels from "c/campLabels";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import saveCampLabels from "@salesforce/apex/SeasonSetupController.saveCampLabels";
import campWordsBlockedReason from "@salesforce/apex/SeasonSetupController.campWordsBlockedReason";
import { flush } from "test-support/flush";

const LABELS = [
  {
    term: "Group",
    modelSingular: "Group",
    modelPlural: "Groups",
    singular: "Bunk",
    plural: "Bunks",
    isCustom: true,
    labelId: "a01"
  },
  {
    term: "Division",
    modelSingular: "Division",
    modelPlural: "Divisions",
    singular: "Division",
    plural: "Divisions",
    isCustom: false,
    labelId: null
  },
  {
    term: "Elective",
    modelSingular: "Elective",
    modelPlural: "Electives",
    singular: "Elective",
    plural: "Electives",
    isCustom: false,
    labelId: null
  },
  {
    term: "ElectiveSet",
    modelSingular: "Elective set",
    modelPlural: "Elective sets",
    singular: "Chug",
    plural: "Chugim",
    isCustom: true,
    labelId: "a02"
  },
  {
    term: "Version",
    modelSingular: "Version",
    modelPlural: "Versions",
    singular: "Version",
    plural: "Versions",
    isCustom: false,
    labelId: null
  }
];

/**
 * A camp words server, as CampLabelSaves saves (CORE-6.26): each word sent is saved only while it
 * still shows what was seen, and the answer is the words as they are now. someoneElse(term,
 * singular, plural) changes a word as another person or the AI would.
 */
let server;
function serve() {
  server = LABELS.map((row) => ({ ...row }));
  getLabels.mockImplementation(() =>
    Promise.resolve(server.map((row) => ({ ...row })))
  );
  saveCampLabels.mockImplementation(({ labels }) => {
    const shown = (row) => `${row.singular} / ${row.plural}`;
    const changed = labels.filter((sent) => {
      const now = server.find((row) => row.term === sent.term);
      return shown(now) !== sent.seen;
    });
    if (changed.length) {
      const now = server.find((row) => row.term === changed[0].term);
      return Promise.reject({
        body: {
          message: `Changed by someone else since you opened it: "${now.modelSingular}" is now "${shown(now)}".`
        }
      });
    }
    labels.forEach((sent) =>
      someoneElse(sent.term, sent.singular, sent.plural)
    );
    return Promise.resolve(server.map((row) => ({ ...row })));
  });
}
function someoneElse(term, singular, plural) {
  server = server.map((row) => {
    if (row.term !== term) {
      return row;
    }
    return singular
      ? { ...row, singular, plural, isCustom: true, labelId: "new" }
      : {
          ...row,
          singular: row.modelSingular,
          plural: row.modelPlural,
          isCustom: false,
          labelId: null
        };
  });
}

async function render(blockedReason = null) {
  serve();
  campWordsBlockedReason.mockResolvedValue(blockedReason);
  const element = createElement("c-camp-labels", {
    is: CampLabels
  });
  element.campId = "camp1";
  element.campName = "Camp Willow";
  document.body.appendChild(element);
  await flush();
  return element;
}

function input(element, term, field) {
  return element.shadowRoot.querySelector(
    `input[data-term="${term}"][data-field="${field}"]`
  );
}

describe("c-camp-labels", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("shows one box per word: the camp's own dark, the standard one quiet in the box", async () => {
    const element = await render();
    expect(input(element, "Group", "singular").value).toBe("Bunk");
    expect(input(element, "Group", "singular").className).toContain(
      "word-box_own"
    );
    expect(input(element, "Division", "singular").value).toBe("");
    // The standard word shows, quietly, in the box until the camp types its own.
    expect(input(element, "Division", "singular").placeholder).toBe("Division");
    expect(input(element, "Division", "singular").className).not.toContain(
      "word-box_own"
    );
    // Every word's plural is a box the camp can see and set: the standard plural in it.
    expect(input(element, "Division", "plural").value).toBe("");
    expect(input(element, "Division", "plural").placeholder).toBe("Divisions");
    // Each box is named for screen readers.
    expect(input(element, "Group", "singular").getAttribute("aria-label")).toBe(
      "Group"
    );
    expect(input(element, "Group", "plural").getAttribute("aria-label")).toBe(
      "Groups"
    );
    // The rail: how many words are the camp's own.
    expect(
      element.shadowRoot.querySelector('[data-id="count"]').textContent
    ).toBe("2 changed");
    expect(
      element.shadowRoot.querySelector("[data-heading]").textContent.trim()
    ).toBe("Camp Words");
  });

  // CORE-1.35
  it('CORE-6.13: no "0 changed" while every word is standard', async () => {
    getLabels.mockResolvedValue(
      LABELS.map((row) => ({
        ...row,
        singular: "",
        plural: "",
        isCustom: false
      }))
    );
    campWordsBlockedReason.mockResolvedValue(null);
    const element = createElement("c-camp-labels", {
      is: CampLabels
    });
    element.campId = "camp1";
    document.body.appendChild(element);
    await flush();
    expect(element.shadowRoot.querySelector('[data-id="count"]')).toBeNull();
  });

  it("a plural typed beside a standard word is saved with the standard word (word walk W1)", async () => {
    serve();
    const element = await render();
    await type(element, "Division", "plural", "Divisionim");
    leave(element, "Division", "plural");
    await flush();
    expect(
      saveCampLabels.mock.calls[0][0].labels.find((r) => r.term === "Division")
    ).toMatchObject({ singular: "Division", plural: "Divisionim" });
  });

  it("names its columns Shoresh word / Camp word, and leaves out words no screen shows (word walk W1)", async () => {
    getLabels.mockResolvedValue([
      ...LABELS,
      {
        term: "Conflict",
        modelSingular: "Conflict",
        modelPlural: "Conflicts",
        singular: "Conflict",
        plural: "Conflicts",
        isCustom: false,
        labelId: null
      },
      {
        term: "Offering",
        modelSingular: "Offering",
        modelPlural: "Offerings",
        singular: "Offering",
        plural: "Offerings",
        isCustom: false,
        labelId: null
      }
    ]);
    campWordsBlockedReason.mockResolvedValue(null);
    const element = createElement("c-camp-labels", {
      is: CampLabels
    });
    element.campId = "camp1";
    document.body.appendChild(element);
    await flush();
    expect(element.shadowRoot.querySelector(".words-head").textContent).toBe(
      "Shoresh wordCamp word"
    );
    expect(input(element, "Conflict", "singular")).toBeNull();
    // Word walk W2: no screen says "Offering" (the camp's Elective word instead).
    expect(input(element, "Offering", "singular")).toBeNull();
    expect(input(element, "Version", "singular")).not.toBeNull();
  });

  // CORE-1.34
  it("an empty box shows the word the screens use: the camp word a word follows", async () => {
    getLabels.mockResolvedValue([
      ...LABELS,
      {
        term: "GroupsThatFit",
        modelSingular: "Groups that fit",
        modelPlural: "Groups that fit",
        singular: "Bunks that fit",
        plural: "Bunks that fit",
        isCustom: false
      }
    ]);
    campWordsBlockedReason.mockResolvedValue(null);
    const element = createElement("c-camp-labels", {
      is: CampLabels
    });
    element.campId = "camp1";
    element.campName = "Camp Willow";
    document.body.appendChild(element);
    await flush();
    expect(input(element, "GroupsThatFit", "singular").placeholder).toBe(
      "Bunks that fit"
    );
    expect(input(element, "GroupsThatFit", "singular").value).toBe("");
  });

  it("guesses the plural beside the camp's word, and keeps a plural typed over the guess", async () => {
    const element = await render();
    // Bunks is what the guess gives: shown as the guess, so it follows the word.
    expect(input(element, "Group", "plural").value).toBe("");
    expect(input(element, "Group", "plural").placeholder).toBe("Bunks");
    // Chugim is not: shown as typed.
    expect(input(element, "ElectiveSet", "plural").value).toBe("Chugim");
    expect(input(element, "ElectiveSet", "plural").className).toContain(
      "plural-box_typed"
    );
  });

  it("puts the words in sections, as the menu groups the screens", async () => {
    const element = await render();
    const sections = [
      ...element.shadowRoot.querySelectorAll("[data-section]")
    ].map((section) => ({
      title: section.querySelector("h3").textContent,
      terms: [...section.querySelectorAll("[data-term]")]
        .filter((el) => el.tagName === "LI")
        .map((el) => el.dataset.term)
    }));
    expect(sections).toEqual([
      { title: "Camp", terms: ["Group", "Division"] },
      { title: "Electives", terms: ["Elective", "ElectiveSet"] },
      { title: "Schedules", terms: ["Version"] }
    ]);
  });

  /** Types into a box, as a director would. */
  async function type(element, term, field, value) {
    const box = input(element, term, field);
    box.value = value;
    box.dispatchEvent(new CustomEvent("input"));
    await flush();
  }
  /** Leaves a box (the cursor goes elsewhere on the page). */
  function leave(element, term, field) {
    input(element, term, field).dispatchEvent(new CustomEvent("focusout"));
  }
  const savedMark = (element) =>
    element.shadowRoot
      .querySelector("c-saved-mark")
      .shadowRoot.querySelector('[data-id="saved"]');

  it("has no Save or Cancel buttons: words save as you go", async () => {
    const element = await render();
    expect(element.shadowRoot.querySelectorAll("button").length).toBe(0);
  });

  it("saves what the scheduler typed when they leave the box, and says Saved quietly", async () => {
    serve();
    const element = await render();
    const saved = jest.fn();
    element.addEventListener("saved", saved);

    await type(element, "Division", "singular", "Unit");
    // Moving between boxes of one word saves each time something changed.
    leave(element, "Division", "singular");
    await flush();
    await type(element, "Division", "plural", "Unitim");
    await flush();
    expect(savedMark(element).textContent).toBe("");
    leave(element, "Division", "plural");
    await flush();

    expect(saveCampLabels).toHaveBeenCalledTimes(2);
    // CORE-6.27: only the word changed goes, with what it showed when it was changed.
    expect(saveCampLabels.mock.calls[0][0]).toEqual({
      campId: "camp1",
      labels: [
        {
          term: "Division",
          singular: "Unit",
          plural: "Units",
          seen: "Division / Divisions"
        }
      ]
    });
    expect(saveCampLabels.mock.calls[1][0].labels).toEqual([
      {
        term: "Division",
        singular: "Unit",
        plural: "Unitim",
        seen: "Unit / Units"
      }
    ]);
    expect(saved).toHaveBeenCalledTimes(2);
    const mark = savedMark(element);
    expect(mark.getAttribute("role")).toBe("status");
    expect(mark.textContent).toContain("Saved");
  });

  it("leaving a box with nothing changed sends nothing; Enter saves too", async () => {
    serve();
    const element = await render();
    leave(element, "Group", "singular");
    await flush();
    expect(saveCampLabels).not.toHaveBeenCalled();
    await type(element, "Group", "singular", "Cabin");
    input(element, "Group", "singular").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter" })
    );
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(1);
  });

  it("saves one at a time, each with the words as they were then", async () => {
    let finish;
    saveCampLabels.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    serve();
    const element = await render();
    await type(element, "Group", "singular", "Cabin");
    leave(element, "Group", "singular");
    await type(element, "Group", "plural", "Cabinim");
    leave(element, "Group", "plural");
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(1);
    finish();
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(2);
    const words = (call) =>
      saveCampLabels.mock.calls[call][0].labels.find((r) => r.term === "Group");
    // The first went with the guess, the second with the plural typed over it.
    expect(words(0)).toMatchObject({ singular: "Cabin", plural: "Cabins" });
    expect(words(1)).toMatchObject({ singular: "Cabin", plural: "Cabinim" });
  });

  it("guesses as the word is typed, and sends the guess when no plural is typed", async () => {
    serve();
    const element = await render();
    await type(element, "Division", "singular", "Unit");
    expect(input(element, "Division", "plural").placeholder).toBe("Units");
    expect(
      element.shadowRoot.querySelector('[data-id="count"]').textContent
    ).toBe("3 changed");
    await type(element, "Division", "singular", "Edah");
    expect(input(element, "Division", "plural").placeholder).toBe("Edahs");
    leave(element, "Division", "singular");
    await flush();
    const sent = saveCampLabels.mock.calls[0][0].labels;
    expect(sent.find((r) => r.term === "Division")).toMatchObject({
      singular: "Edah",
      plural: "Edahs"
    });
    // A word left as it was isn't sent (CORE-6.27).
    expect(sent.find((r) => r.term === "Version")).toBeUndefined();
    // Only what the server reads is sent: never a record of the screen's own (CORE-1.37).
    expect(Object.keys(sent[0]).sort()).toEqual([
      "plural",
      "seen",
      "singular",
      "term"
    ]);
  });

  it("electives are a camp word too, the plural guessed and typed over (wiki decision 66)", async () => {
    serve();
    const element = await render();
    expect(input(element, "Elective", "singular").placeholder).toBe("Elective");
    await type(element, "Elective", "singular", "Chug");
    expect(input(element, "Elective", "plural").placeholder).toBe("Chugs");
    await type(element, "Elective", "plural", "Chugim");
    leave(element, "Elective", "plural");
    await flush();
    const sent = saveCampLabels.mock.calls[0][0].labels;
    expect(sent.find((r) => r.term === "Elective")).toMatchObject({
      singular: "Chug",
      plural: "Chugim"
    });
  });

  it("keeps a plural typed over the guess when the word changes after", async () => {
    serve();
    const element = await render();
    await type(element, "ElectiveSet", "singular", "Chugi");
    expect(input(element, "ElectiveSet", "plural").value).toBe("Chugim");
    leave(element, "ElectiveSet", "singular");
    await flush();
    expect(
      saveCampLabels.mock.calls[0][0].labels.find(
        (r) => r.term === "ElectiveSet"
      )
    ).toMatchObject({
      singular: "Chugi",
      plural: "Chugim",
      seen: "Chug / Chugim"
    });
  });

  it("clearing the word puts the standard word back, its plural with it", async () => {
    serve();
    const element = await render();
    await type(element, "ElectiveSet", "singular", "");
    expect(input(element, "ElectiveSet", "plural").value).toBe("");
    expect(input(element, "ElectiveSet", "plural").placeholder).toBe(
      "Elective sets"
    );
    leave(element, "ElectiveSet", "singular");
    await flush();
    expect(
      saveCampLabels.mock.calls[0][0].labels.find(
        (r) => r.term === "ElectiveSet"
      )
    ).toMatchObject({ singular: "", plural: "", seen: "Chug / Chugim" });
    // Typed again, the plural is the guess, not the one cleared.
    await type(element, "ElectiveSet", "singular", "Chug");
    expect(input(element, "ElectiveSet", "plural").value).toBe("");
    expect(input(element, "ElectiveSet", "plural").placeholder).toBe("Chugs");
  });

  it("CORE-6.25: a save with no answer says under the box Shoresh can't tell whether it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      saveCampLabels.mockRejectedValueOnce({
        body: { message: "Disconnected or Canceled" }
      });
      const element = await render();
      await type(element, "Division", "singular", "Unit");
      leave(element, "Division", "singular");
      await flush();
      const why = element.shadowRoot.querySelector(
        '[data-error="Division"][data-field-error="singular"]'
      );
      expect(why.textContent.trim()).toMatch(
        /^Shoresh can't tell whether the camp words were saved\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("CORE-6.42: camp words done but not shown are not sent again when the next box is left, and no Done line sits under the box", async () => {
    saveCampLabels.mockRejectedValueOnce({
      body: {
        message: "Done, but the screen couldn't show it yet. Reload the page.",
        exceptionType: "System.AuraHandledException"
      }
    });
    const element = await render();
    const reads = getLabels.mock.calls.length;
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    await flush();
    expect(
      element.shadowRoot.querySelector(
        '[data-error="Division"][data-field-error="singular"]'
      )
    ).toBeNull();
    // Read again once.
    expect(getLabels.mock.calls.length).toBe(reads + 1);
    leave(element, "Group", "singular");
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(1);
  });

  it("a refusal shows under the box left, in camp words, and the typing stays to save again", async () => {
    saveCampLabels.mockRejectedValueOnce({
      body: {
        message:
          'Give "Division" both a singular and a plural word, or clear both.'
      }
    });
    serve();
    const element = await render();
    const saved = jest.fn();
    const failed = jest.fn();
    element.addEventListener("saved", saved);
    element.addEventListener("failed", failed);
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    const why = element.shadowRoot.querySelector(
      '[data-error="Division"][data-field-error="singular"]'
    );
    expect(why.textContent).toContain("both a singular and a plural word");
    expect(why.getAttribute("role")).toBe("alert");
    expect(saved).not.toHaveBeenCalled();
    // The setup page hears why too, to say it at the top if camp words is no longer showing.
    expect(failed.mock.calls[0][0].detail.message).toBe(why.textContent.trim());
    expect(input(element, "Division", "singular").value).toBe("Unit");
    expect(savedMark(element).textContent).toBe("");
    // Fixing it and leaving again sends it, and the message goes.
    await type(element, "Division", "plural", "Units");
    leave(element, "Division", "plural");
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(2);
    expect(saved).toHaveBeenCalledTimes(1);
    expect(element.shadowRoot.querySelector("[data-error]")).toBeNull();
  });

  it("explains, and blocks saving, when this person cannot change the camp words", async () => {
    const element = await render(
      "You can't edit this camp, so its words are view only."
    );
    expect(
      element.shadowRoot.querySelector('[data-id="read-only"]').textContent
    ).toContain("You can't edit this camp, so its words are view only.");
    expect(input(element, "Group", "singular").disabled).toBe(true);
    leave(element, "Group", "singular");
    await flush();
    expect(saveCampLabels).not.toHaveBeenCalled();
  });

  it("CORE-1.37: a word typed for the first time and then put back is removed, the screen keeping no record", async () => {
    const element = await render();
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    await type(element, "Division", "singular", "");
    leave(element, "Division", "singular");
    await flush();
    const division = (call) =>
      saveCampLabels.mock.calls[call][0].labels.find(
        (r) => r.term === "Division"
      );
    expect(division(0)).toEqual({
      term: "Division",
      singular: "Unit",
      plural: "Units",
      seen: "Division / Divisions"
    });
    // Put back, with what the save's answer showed: the server finds Unit's record itself.
    expect(division(1)).toEqual({
      term: "Division",
      singular: "",
      plural: "",
      seen: "Unit / Units"
    });
    expect(server.find((r) => r.term === "Division").isCustom).toBe(false);
    // What is on screen stays as typed.
    expect(input(element, "Division", "singular").value).toBe("");
  });

  // CORE-6.27 (architecture review 2026-11-30 #4): the screen sent every word on each save, so an
  // AI's change to another word went back to what the screen showed when the director next left
  // a box.
  it("CORE-6.27: a word the AI changed while the screen was open stays, and shows once a save answers", async () => {
    const element = await render();
    someoneElse("Group", "Cabin", "Cabins");
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    expect(saveCampLabels.mock.calls[0][0].labels.map((r) => r.term)).toEqual([
      "Division"
    ]);
    expect(server.find((r) => r.term === "Group").singular).toBe("Cabin");
    expect(input(element, "Group", "singular").value).toBe("Cabin");
    expect(input(element, "Division", "singular").value).toBe("Unit");
  });

  // CORE-6.27: a word someone else changed since it showed is refused, saying what it is now; the
  // other words show as they are, and the typing stays to save again.
  it("CORE-6.27: a word changed by someone else since is refused, naming what it is now", async () => {
    const element = await render();
    const failed = jest.fn();
    element.addEventListener("failed", failed);
    someoneElse("Group", "Cabin", "Cabins");
    someoneElse("Division", "Unit", "Units");
    await type(element, "Group", "singular", "Tent");
    leave(element, "Group", "singular");
    await flush();
    await flush();
    const why = element.shadowRoot.querySelector(
      '[data-error="Group"][data-field-error="singular"]'
    );
    expect(why.textContent.trim()).toBe(
      'Changed by someone else since you opened it: "Group" is now "Cabin / Cabins".'
    );
    expect(failed.mock.calls[0][0].detail.message).toBe(why.textContent.trim());
    expect(server.find((r) => r.term === "Group").singular).toBe("Cabin");
    // The word not typed shows what someone else made it; the typing stays.
    expect(input(element, "Division", "singular").value).toBe("Unit");
    expect(input(element, "Group", "singular").value).toBe("Tent");
    // Left again, it is saved over the word now said, with what it showed now.
    leave(element, "Group", "singular");
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(2);
    expect(saveCampLabels.mock.calls[1][0].labels).toEqual([
      {
        term: "Group",
        singular: "Tent",
        plural: "Tents",
        seen: "Cabin / Cabins"
      }
    ]);
    expect(server.find((r) => r.term === "Group").singular).toBe("Tent");
    expect(element.shadowRoot.querySelector("[data-error]")).toBeNull();
  });

  // CORE-1.37 (architecture review 2026-11-30, part 2): a word removed somewhere else left the
  // screen sending its old record after a refusal, so every later save was refused until the
  // director left the screen.
  it("CORE-1.37: a word put back somewhere else is said once, and the next save goes", async () => {
    const element = await render();
    someoneElse("ElectiveSet", "", "");
    await type(element, "ElectiveSet", "singular", "Chugi");
    leave(element, "ElectiveSet", "singular");
    await flush();
    await flush();
    expect(
      element.shadowRoot
        .querySelector('[data-error="ElectiveSet"]')
        .textContent.trim()
    ).toBe(
      'Changed by someone else since you opened it: "Elective set" is now "Elective set / Elective sets".'
    );
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(2);
    expect(server.find((r) => r.term === "Division").singular).toBe("Unit");
    // Its own box left again, the word goes, over what was said.
    leave(element, "ElectiveSet", "singular");
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(3);
    expect(element.shadowRoot.querySelector("[data-error]")).toBeNull();
    expect(server.find((r) => r.term === "ElectiveSet")).toMatchObject({
      singular: "Chugi",
      plural: "Chugim"
    });
  });

  // CORE-6.27 (review of #648): as the season box, a word refused because someone else changed
  // it goes again only when its own box is left again, never because another box was left.
  it("CORE-6.27: a refused word is not sent when another box is left, only its own", async () => {
    const element = await render();
    someoneElse("Group", "Cabin", "Cabins");
    await type(element, "Group", "singular", "Tent");
    leave(element, "Group", "singular");
    await flush();
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-error="Group"]')
    ).not.toBeNull();
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    expect(saveCampLabels.mock.calls[1][0].labels.map((r) => r.term)).toEqual([
      "Division"
    ]);
    expect(server.find((r) => r.term === "Group").singular).toBe("Cabin");
    expect(input(element, "Group", "singular").value).toBe("Tent");
  });

  // CORE-6.27 (re-review of #648): another word's save never takes away a held word's refusal,
  // nor says Saved over it.
  it("CORE-6.27: a held word's refusal stays, with no Saved, when another word is saved", async () => {
    const element = await render();
    someoneElse("Group", "Cabin", "Cabins");
    await type(element, "Group", "singular", "Tent");
    leave(element, "Group", "singular");
    await flush();
    await flush();
    const waits = [];
    element.addEventListener("saved", (e) => waits.push(e.detail.waits));
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    await flush();
    expect(server.find((r) => r.term === "Division").singular).toBe("Unit");
    expect(
      element.shadowRoot
        .querySelector('[data-error="Group"]')
        .textContent.trim()
    ).toBe(
      'Changed by someone else since you opened it: "Group" is now "Cabin / Cabins".'
    );
    expect(savedMark(element).textContent).toBe("");
    expect(input(element, "Group", "singular").value).toBe("Tent");
    // The page is told one still waits, so it keeps what it says of it (CORE-6.39).
    expect(waits).toEqual([true]);
    expect(server.find((r) => r.term === "Group").singular).toBe("Cabin");
  });

  // CORE-6.27 (re-review of #648): what is held is decided when a save's turn comes, so a box left
  // before the refusal answered never sends the refused word.
  it("CORE-6.27: a second box left before a refusal answers never sends the refused word", async () => {
    const element = await render();
    someoneElse("Group", "Cabin", "Cabins");
    input(element, "Group", "singular").value = "Tent";
    input(element, "Group", "singular").dispatchEvent(new CustomEvent("input"));
    leave(element, "Group", "singular");
    input(element, "Division", "singular").value = "Unit";
    input(element, "Division", "singular").dispatchEvent(
      new CustomEvent("input")
    );
    leave(element, "Division", "singular");
    await flush();
    await flush();
    await flush();
    const sent = saveCampLabels.mock.calls.map((call) =>
      call[0].labels.map((r) => r.term)
    );
    expect(sent[0]).toContain("Group");
    expect(sent.slice(1).flat()).not.toContain("Group");
    expect(server.find((r) => r.term === "Group").singular).toBe("Cabin");
    expect(server.find((r) => r.term === "Division").singular).toBe("Unit");
    expect(
      element.shadowRoot.querySelector('[data-error="Group"]')
    ).not.toBeNull();
  });

  // CORE-6.27 (second re-review of #648): a conflict found while another box was left is said
  // under the word someone else changed, so a later save of another word never takes it away.
  it("CORE-6.27: a refusal is kept under the changed word, whichever box was left", async () => {
    const element = await render();
    // No answer for Group's save; then someone else changes Group.
    saveCampLabels.mockRejectedValueOnce(new Error("offline"));
    await type(element, "Group", "singular", "Tent");
    leave(element, "Group", "singular");
    await flush();
    await flush();
    someoneElse("Group", "Cabin", "Cabins");
    // Division left: Group goes with it and is refused as changed since.
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    await flush();
    await flush();
    // Elective left: it saves; Group's refusal stays, under Group.
    await type(element, "Elective", "singular", "Chug");
    leave(element, "Elective", "singular");
    await flush();
    await flush();
    expect(server.find((r) => r.term === "Elective").singular).toBe("Chug");
    expect(
      element.shadowRoot
        .querySelector('[data-error="Group"]')
        .textContent.trim()
    ).toBe(
      'Changed by someone else since you opened it: "Group" is now "Cabin / Cabins".'
    );
    expect(savedMark(element).textContent).toBe("");
    expect(input(element, "Group", "singular").value).toBe("Tent");
    expect(server.find((r) => r.term === "Group").singular).toBe("Cabin");
  });

  /** Lets every queued save and read answer, one after another. */
  async function settle() {
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
  }

  // CORE-6.27 (final re-review of #648): with two words refused, saving the first again keeps the
  // refusal said for the second, which still waits.
  it("CORE-6.27: a second refused word keeps its refusal when the first goes again", async () => {
    const element = await render();
    saveCampLabels.mockRejectedValueOnce(new Error("offline"));
    await type(element, "Group", "singular", "Tent");
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    await flush();
    someoneElse("Group", "Cabin", "Cabins");
    someoneElse("Division", "Village", "Villages");
    await type(element, "Elective", "singular", "Chug");
    leave(element, "Elective", "singular");
    await settle();
    // Group's own box left again: it goes over what was said.
    leave(element, "Group", "singular");
    await settle();
    expect(server.find((r) => r.term === "Group").singular).toBe("Tent");
    expect(server.find((r) => r.term === "Division").singular).toBe("Village");
    expect(input(element, "Division", "singular").value).toBe("Unit");
    const why = element.shadowRoot.querySelector('[data-error="Division"]');
    expect(why).not.toBeNull();
    expect(why.textContent).toContain("Changed by someone else");
    expect(savedMark(element).textContent).toBe("");
  });

  it("CORE-1.37: a save refused after an earlier one said Saved takes the Saved away", async () => {
    let first;
    const element = await render();
    const served = saveCampLabels.getMockImplementation();
    saveCampLabels.mockImplementationOnce(
      (sent) =>
        new Promise((resolve) => {
          first = () => resolve(served(sent));
        })
    );
    await type(element, "Division", "singular", "Unit");
    leave(element, "Division", "singular");
    await flush();
    // A second word left while the first is still saving; then the connection drops.
    await type(element, "Group", "singular", "Cabin");
    leave(element, "Group", "singular");
    saveCampLabels.mockRejectedValueOnce(new Error("offline"));
    first();
    await flush();
    await flush();
    expect(saveCampLabels).toHaveBeenCalledTimes(2);
    expect(
      element.shadowRoot.querySelector('[data-error="Group"]')
    ).not.toBeNull();
    expect(savedMark(element).textContent).toBe("");
  });

  it("is accessible", async () => {
    const element = await render();
    await expect(element).toBeAccessible();
  });

  it("focusHeading puts the cursor on the screen's heading", async () => {
    const element = await render();
    element.focusHeading();
    expect(element.shadowRoot.activeElement).toBe(
      element.shadowRoot.querySelector("[data-heading]")
    );
  });
});
