import { createElement } from "lwc";
import ListImport from "c/listImport";
import saveList from "@salesforce/apex/ImportController.saveList";
import getSetupToReview from "@salesforce/apex/ImportController.getSetupToReview";
import saveWorkbook from "@salesforce/apex/ImportController.saveWorkbook";
import getAnswers from "@salesforce/apex/ImportController.getAnswers";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import { answerAsk } from "test-support/ask";
import { buildTerms } from "c/terms";
import { bareRecord, nsRecord } from "test-support/namespace";
import { savesTold } from "test-support/saves-told";
import { flush } from "test-support/flush";

/** What a plan writes, without what its review showed (each record's seen, CORE-6.29). */
const written = (records) =>
  records.map((record) => {
    const copy = { ...record };
    delete copy.seen;
    return copy;
  });

// A made-up camp: two locations, one activity.
const SETUP = {
  season: { Id: "se1", Name: "Summer 2027", Camp__c: "c1" },
  weeks: [],
  locationTypes: [],
  locations: [
    { Id: "l1", Name: "Gym", GroupsThatFit__c: 2 },
    { Id: "l2", Name: "Pool", GroupsThatFit__c: 1 }
  ],
  activities: [
    {
      Id: "a1",
      Name: "Archery",
      Location__c: "l1",
      Length__c: 1,
      TimesPerWeekMin__c: 2,
      TimesPerWeekMax__c: 3,
      Priority__c: "Low",
      GroupsAtOnce__c: 1,
      Notes__c: "Bring arm guards"
    }
  ],
  programs: []
};

/** A program that runs Sunday to Thursday. */
const SUNDAY_TO_THURSDAY = {
  Id: "p1",
  Name: "Main",
  Sunday__c: true,
  Monday__c: true,
  Tuesday__c: true,
  Wednesday__c: true,
  Thursday__c: true
};

function file(name, text) {
  return { name, text: () => Promise.resolve(text) };
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];

/** Opens the screen and chooses a file over 10 MB, then (after the refusal) a normal one. */
async function refusedThenRead(text, { screenKey, setup }) {
  const element = createElement("c-list-import", {
    is: ListImport
  });
  element.screenKey = screenKey;
  element.setup = nsRecord(setup);
  element.terms = buildTerms([]);
  document.body.appendChild(element);
  $(element, 'lightning-button[data-id="open"]').click();
  await flush();
  const big = { ...file("big.csv", text), size: 10 * 1024 * 1024 + 1 };
  big.text = jest.fn(big.text);
  const input = $(element, 'input[data-id="file"]');
  Object.defineProperty(input, "files", { value: [big], configurable: true });
  // A browser lets the cursor fall when the button that has it starts to wait; jsdom doesn't.
  element.shadowRoot.activeElement.blur();
  input.dispatchEvent(new CustomEvent("change"));
  await flush();
  const refusal = $(element, '[data-id="error"]').textContent;
  expect(big.text).not.toHaveBeenCalled();
  expect(saveList).not.toHaveBeenCalled();
  // The button waited while the file was read: the cursor is back on it (WCAG 2.4.3).
  expect(element.shadowRoot.activeElement).toBe(
    $(element, 'button[data-id="choose"]')
  );
  // Closing it leaves the cursor there, never at the heading.
  $(element, '[data-id="error-close"]').focus();
  $(element, '[data-id="error-close"]').click();
  await flush();
  expect(element.shadowRoot.activeElement).toBe(
    $(element, 'button[data-id="choose"]')
  );
  Object.defineProperty(input, "files", {
    value: [file("list.csv", text)],
    configurable: true
  });
  input.dispatchEvent(new CustomEvent("change"));
  await flush();
  return { element, refusal };
}

async function openWith(
  text,
  { screenKey = "activities", setup = SETUP } = {}
) {
  const element = createElement("c-list-import", {
    is: ListImport
  });
  element.screenKey = screenKey;
  element.setup = nsRecord(setup);
  element.terms = buildTerms([]);
  document.body.appendChild(element);
  $(element, 'lightning-button[data-id="open"]').click();
  await flush();
  const input = $(element, 'input[data-id="file"]');
  Object.defineProperty(input, "files", {
    value: [file("activities.csv", text)]
  });
  input.dispatchEvent(new CustomEvent("change"));
  await flush();
  return element;
}

function buttonNamed(element, label, within = element.shadowRoot) {
  return [...within.querySelectorAll("lightning-button")].find(
    (b) => b.label === label || (b.label || "").startsWith(label)
  );
}

/** The rail's main button: it says what saving does ("Add 2"). */
const saveOf = (element) => $(element, 'button[data-id="save"]');
const textOf = (node) => node.textContent.replace(/\s+/g, " ").trim();
/** The table's rows of one kind (new, skipped, same, changed, unreadable, asked, leftOut). */
const rowsOf = (element, kind) =>
  $$(element, `tr[data-kind="${kind}"]`).map((tr) => tr.dataset.row);

/** A Keep or Change button (a plain button that says whether it is chosen). */
function choice(label, within) {
  return [...within.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === label
  );
}

describe("c-list-import", () => {
  beforeEach(() => {
    getAnswers.mockResolvedValue([]);
    saveList.mockResolvedValue({
      added: { Activity: 1, Location: 1 },
      changed: { Activity: 1 },
      importId: "imp1"
    });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("an activity deleted before is listed with Bring back, not added; brought back, the save forgets the deletion", async () => {
    getAnswers.mockResolvedValue([
      { key: "deleted|Activity||Canoeing", answer: "deleted" }
    ]);
    const element = await openWith(
      ["Activity,Length", "Canoeing,1", "Hiking,1"].join("\n")
    );
    const deleted = $(element, '[data-id="deleted"]');
    expect(deleted.textContent).toContain("Deleted before, not brought back");
    expect(deleted.textContent).toContain("Canoeing");
    expect(rowsOf(element, "new")).toEqual(["Hiking"]);
    const button = deleted.querySelector(
      'button[data-key="deleted|Activity||Canoeing"]'
    );
    expect(button.getAttribute("aria-label")).toBe(
      "Bring Back Canoeing, activity"
    );
    button.click();
    await flush();
    expect($(element, '[data-id="deleted"]')).toBeNull();
    expect(rowsOf(element, "new")).toEqual(["Canoeing", "Hiking"]);
    saveOf(element).click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(plan.records.map((r) => r.fields.Name)).toEqual([
      "Canoeing",
      "Hiking"
    ]);
    expect(plan.forget).toEqual(["deleted|Activity||Canoeing"]);
  });

  it("a place deleted before is listed with Bring back; the rows naming it save without it, with the rest", async () => {
    getAnswers.mockResolvedValue([
      { key: "deleted|Location||Lake", answer: "deleted" }
    ]);
    const element = await openWith(
      ["Activity,Location", "Canoeing,Lake", "Hiking,Pool"].join("\n")
    );
    const deleted = $(element, '[data-id="deleted"]');
    expect(deleted.textContent).toContain("Lake");
    expect($(element, '[data-id="also-add"]')).toBeNull();
    expect($(element, '[data-id="waiting"]')).toBeNull();
    const save = saveOf(element);
    expect(save.disabled).toBe(false);
    save.click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(
      plan.records.map((r) => [r.fields.Name, r.refs.Location__c || null])
    ).toEqual([
      ["Canoeing", null],
      ["Hiking", "l2"]
    ]);
    expect($(element, '[data-id="summary"]').textContent).toContain(
      "Canoeing · no location"
    );
  });

  it("Bring back keeps the cursor on the way: the next Bring back, Save, or the question it opens", async () => {
    const focused = [];
    const spy = jest
      .spyOn(HTMLElement.prototype, "focus")
      .mockImplementation(function record() {
        focused.push(this);
      });
    try {
      getAnswers.mockResolvedValue([
        { key: "deleted|Activity||Canoeing", answer: "deleted" },
        { key: "deleted|Activity||Hiking", answer: "deleted" }
      ]);
      const element = await openWith(
        ["Activity,Length", "Canoeing,1", "Hiking,1"].join("\n")
      );
      const bringBack = (key) => $(element, `button[data-key="${key}"]`);
      bringBack("deleted|Activity||Canoeing").click();
      await flush();
      // The clicked button is gone with the row (WCAG 2.4.3): on to the next Bring back.
      expect(focused.pop()).toBe(bringBack("deleted|Activity||Hiking"));
      bringBack("deleted|Activity||Hiking").click();
      await flush();
      // None left, nothing asked: Save.
      expect(focused.pop().dataset.id).toBe("save");

      // A program brought back asks its days: that question takes the cursor.
      getAnswers.mockResolvedValue([
        { key: "deleted|Program||Teens", answer: "deleted" }
      ]);
      const program = await openWith(
        ["Program,Division", "Main,Juniors", "Teens,Hikers"].join("\n"),
        {
          screenKey: "divisions",
          setup: {
            ...SETUP,
            programs: [
              {
                program: { Id: "p1", Name: "Main", Monday__c: true },
                timeBlocks: [],
                divisions: [],
                fixedActivities: [],
                recurringActivities: []
              },
              {
                program: { Id: "p2", Name: "Seniors", Monday__c: true },
                timeBlocks: [],
                divisions: [],
                fixedActivities: [],
                recurringActivities: []
              }
            ]
          }
        }
      );
      $(program, 'button[data-key="deleted|Program||Teens"]').click();
      await flush();
      const target = focused.pop();
      expect(target.closest("[data-card]").dataset.card).toBe(
        "programAdd|teens"
      );
    } finally {
      spy.mockRestore();
    }
  });

  // MEMO-6.5, MEMO-6.6
  it("a pattern in earlier answers marks a suggested answer: still asked, saved as followed", async () => {
    const earlier = (key, day) => ({
      key,
      answer: "different",
      byYou: false,
      byName: "Dana Levi",
      answeredOn: day,
      savedAt: `${day}T12:00:00.000Z`,
      shape: "file"
    });
    getAnswers.mockResolvedValue([
      earlier("similar|activity|potery|pottery|Potery|Pottery", "2026-07-03"),
      earlier(
        "similar|activity|canoing|canoeing|Canoing|Canoeing",
        "2026-07-03"
      )
    ]);
    const element = await openWith(["Activity", "Music", "Musik"].join("\n"));
    const id = "similar|activity|music|musik|Music|Musik";
    const card = $(element, `[data-card="${id}"]`);
    expect(card.querySelector('[data-id="suggested"]').textContent).toBe(
      "Suggested from Dana's answers for “Canoing” / “Canoeing” and “Potery” / “Pottery” on Jul 3"
    );
    const marked = [...card.querySelectorAll("lightning-button")].filter(
      (b) => b.variant === "brand-outline"
    );
    expect(marked.map((b) => b.dataset.key)).toEqual([`${id}::different`]);
    // Still a question: nothing answered until it is pressed.
    expect(card.querySelector(".card-done")).toBeNull();
    // CORE-6.12: one phrase, its count what is left.
    expect($(element, ".import-head").textContent).toBe("Needs a Look (1)");
    marked[0].click();
    await flush();
    expect($(element, ".import-head").textContent).toBe("Needs a Look");
    saveOf(element).click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(plan.remember).toContainEqual({
      key: id,
      answer: "different",
      shape: "file",
      suggested: true
    });
  });

  // MEMO-6.2
  it("a column remembered from before says whose answer it was and when", async () => {
    getAnswers.mockResolvedValue([
      {
        key: "columns|activities|colour",
        answer: "unused",
        byYou: false,
        byName: "Dana Levi",
        answeredOn: "2026-07-03"
      },
      {
        key: "columns|activities|notes",
        answer: "unused",
        byYou: false,
        byName: null,
        answeredOn: "2026-08-14"
      }
    ]);
    const element = await openWith(
      ["Activity,Notes,Colour", "Archery,,red"].join("\n")
    );
    $(element, 'button[data-id="columns"]').click();
    await flush();
    expect($$(element, ".list-heading").map((h) => h.textContent)).toEqual([
      "“Activity”",
      "“Notes”Answered as before · a former user, Aug 14",
      "“Colour”Answered as before · Dana, Jul 3"
    ]);
  });

  it("INGEST-1.8: says once that a Weeks column which never says weeks is not read", async () => {
    const element = await openWith(
      ["Activity,Location,Weeks", "Archery,Gym,8"].join("\n")
    );
    expect(
      $(element, 'button[data-id="columns"]').getAttribute("aria-expanded")
    ).toBe("true");
    expect($$(element, ".list-heading").map((h) => h.textContent)).toEqual([
      "“Activity”",
      "“Location”",
      "“Weeks”Weeks column not read: it doesn't say which weeks"
    ]);
    expect($(element, '[data-row="Archery"]').dataset.kind).not.toBe("problem");
  });

  it("shows the columns, what is new, what differs, and waits for Keep or Change", async () => {
    const element = await openWith(
      [
        "Activity,Location,Notes,Colour",
        "Archery,Gym,,red",
        "Canoeing,Lake,,blue",
        "Hiking,Field,maybe,green"
      ].join("\n")
    );
    // The camp's earlier answers are asked for by the season's camp.
    expect(getAnswers).toHaveBeenCalledWith({ campId: "c1" });
    // A heading not used needs a look: the file's columns are open by themselves.
    const columns = $(element, 'button[data-id="columns"]');
    expect(columns.getAttribute("aria-expanded")).toBe("true");
    const headings = $$(element, ".list-heading");
    expect(headings.map((h) => h.textContent)).toEqual([
      "“Activity”",
      "“Location”",
      "“Notes”",
      "“Colour”Not used"
    ]);
    expect(
      $$(element, '[data-id="also-add"] lightning-input').map((box) => [
        box.label,
        box.checked,
        box.disabled
      ])
    ).toEqual([
      ["Field · location", true, true],
      ["Lake · location", true, true]
    ]);
    // The file laid into the table: new rows dashed, the change crossed out beside the new.
    expect(rowsOf(element, "new")).toEqual(["Canoeing", "Hiking"]);
    const archery = $(element, '[data-row="Archery"]');
    expect(archery.dataset.kind).toBe("changed");
    expect(textOf(archery.querySelector(".old"))).toBe("was Bring arm guards");
    expect(archery.textContent).toContain("clears");
    expect(choice("Use the File's", archery).getAttribute("aria-label")).toBe(
      "Use the File's, Archery: Notes: Bring arm guards → none"
    );
    expect(textOf($(element, 'button[data-id="change-all"]'))).toBe(
      "Use the file's for all: 1 change, 1 of them clears a value"
    );
    expect(saveOf(element).disabled).toBe(true);
    expect($(element, '[data-id="waiting"]').textContent).toContain(
      "1 difference to answer"
    );
  });

  // Word walk W6: a row that can't be read is said after Save, never dropped without a word.
  it("says which rows weren't imported because they couldn't be read", async () => {
    const element = await openWith(
      ["Activity,Location,Length", "Canoeing,Gym,1", "Drama,Gym,lots"].join(
        "\n"
      )
    );
    const save = saveOf(element);
    expect(save.disabled).toBe(false);
    save.click();
    await flush();
    expect($(element, '[data-id="summary"]').textContent).toContain(
      "Not imported: Drama"
    );
  });

  // WEEK-2.7
  it("says under what it saved how the weeks followed a program's new days", async () => {
    saveList.mockResolvedValue({
      added: { Activity: 1 },
      changed: { Week: 2 },
      importId: "imp1",
      weeksFollowed: "Week 1 and Week 2 now run Monday to Saturday."
    });
    const element = await openWith(
      ["Activity,Location,Notes", "Canoeing,Lake,"].join("\n")
    );
    saveOf(element).click();
    await flush();
    expect(
      $$(element, '[data-id="summary"] li').map((li) => li.textContent)
    ).toContain("Week 1 and Week 2 now run Monday to Saturday.");
  });

  it("INGEST-5.10: saves the list once every difference is answered, then its Undo names what it removes and puts back", async () => {
    const element = await openWith(
      ["Activity,Location,Notes", "Archery,Gym,", "Canoeing,Lake,"].join("\n")
    );
    choice("Keep Ours", $(element, '[data-row="Archery"]')).click();
    await flush();
    const save = saveOf(element);
    expect(save.disabled).toBe(false);
    // Each count names its kind (word walk W1).
    expect(textOf(save)).toBe("Add 1 Activity and 1 Location");
    const told = savesTold(element);
    save.click();
    await flush();
    expect(told[0].work).toContain("activities.csv");
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(plan.files).toBe("activities.csv (Activities)");
    expect(plan.records.map((r) => r.key || r.id)).toEqual([
      "Location:Lake",
      "Activity:Canoeing"
    ]);
    expect($(element, '[data-id="summary"]').textContent).toContain(
      "Added 1 activity"
    );
    undoImport.mockResolvedValue({
      removed: 2,
      restored: 0,
      keptEdited: [],
      keptInUse: [],
      gone: []
    });
    $(element, 'button[data-id="undo"]').click();
    await flush();
    // Word walk W4: the question names the action ("Undo Import"), never "OK".
    expect(await answerAsk(element, true)).toEqual({
      heading: "Undo import of activities.csv?",
      // What goes, named (break-and-rebuild N7): never a bare count.
      lines: ["Remove 1 activity and 1 location · put back 1 activity"],
      confirmLabel: "Undo Import",
      tone: undefined
    });
    await flush();
    expect(undoImport).toHaveBeenCalledWith({ importId: "imp1" });
    expect($(element, '[data-id="undone"]')).not.toBeNull();
    // CORE-6.39: the page holds its pickers for both, and says how they went if this screen goes.
    expect(
      told.map(({ failed }) => failed({ body: { message: "Offline." } }))
    ).toEqual([
      "Nothing was saved. Offline.",
      "That import could not be undone. Offline."
    ]);
    expect(told[0].done()).toBe("Imported.");
    // Word walk W4: the old "Saved · Added …" line goes with what it said.
    expect($(element, '[data-id="summary"]')).toBeNull();
    // Undo is gone from the rail: the cursor is on Close beside it, never lost (WCAG 2.4.3).
    expect($(element, 'button[data-id="undo"]')).toBeNull();
    expect(element.shadowRoot.activeElement).toBe(
      $(element, 'button[data-id="done"]')
    );
  });

  // Architecture review 2026-11-30 part 2 (N10): every question was asked again with no word.
  it("CORE-6.1: says when the camp's earlier answers couldn't be read, and still opens the review", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      getAnswers.mockRejectedValue(new Error("timed out"));
      const element = await openWith(["Activity", "Canoeing"].join("\n"));
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^Earlier answers couldn't be read, so every question is asked\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect(saveOf(element)).not.toBeNull();
    } finally {
      console.error.mockRestore();
    }
  });

  // Architecture review 2026-11-30 part 2 (N8): "could not be undone" while it may have been.
  it("CORE-6.25: an Undo with no answer says Shoresh can't tell whether it was done", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const element = await openWith(["Activity", "Canoeing"].join("\n"));
      saveOf(element).click();
      await flush();
      undoImport.mockRejectedValue(new Error("timed out"));
      $(element, 'button[data-id="undo"]').click();
      await flush();
      await answerAsk(element, true);
      await flush();
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^Shoresh can't tell whether the import was undone\. Reload the page to see whether it went through before trying again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
    } finally {
      console.error.mockRestore();
    }
  });

  it("INGEST-1.9: never says nothing was saved when the save's outcome is unknown", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    saveList.mockRejectedValue(new Error("timed out"));
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    saveOf(element).click();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toMatch(
      /^Shoresh can't tell whether the list was saved\. Look at Activities before saving it again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });

  it("INGEST-1.9: a save Shoresh's server answered with its support code saved nothing, and says so", async () => {
    saveList.mockRejectedValue({
      body: {
        message: "Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
      }
    });
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    saveOf(element).click();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Nothing was saved. Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
    );
  });

  it("says why nothing was saved when the server refuses", async () => {
    saveList.mockRejectedValue({
      body: { message: "Canoeing: Must be 1 or more." }
    });
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    saveOf(element).click();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Nothing was saved. Canoeing: Must be 1 or more."
    );
  });

  // CORE-6.29 (architecture review 2026-11-30 #4): a worksheet or list saved over a colleague's
  // edit made after it was opened.
  it("CORE-6.29: the review is worked out from the setup it reads with its stamp, the save carries the stamp, and a change since is shown, not saved over", async () => {
    const message =
      "Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.";
    // The page's setup is older: the review reads its own, with its stamp, as it starts.
    getSetupToReview.mockResolvedValueOnce(
      nsRecord({
        ...SETUP,
        seen: "stamp-1",
        activities: [
          ...SETUP.activities,
          { ...SETUP.activities[0], Id: "a3", Name: "Kayaking" }
        ]
      })
    );
    saveList.mockRejectedValueOnce({ body: { message } });
    const element = await openWith(
      ["Activity", "Canoeing", "Kayaking"].join("\n")
    );
    expect(getSetupToReview).toHaveBeenCalledWith({
      seasonId: "se1",
      campId: "c1"
    });
    expect(rowsOf(element, "new")).toEqual(["Canoeing"]);
    const imported = jest.fn();
    element.addEventListener("imported", imported);
    // Someone else adds Canoeing meanwhile: read again after the refusal.
    getSetupToReview.mockResolvedValueOnce(
      nsRecord({
        ...SETUP,
        seen: "stamp-2",
        activities: [
          ...SETUP.activities,
          { ...SETUP.activities[0], Id: "a3", Name: "Kayaking" },
          { ...SETUP.activities[0], Id: "a2", Name: "Canoeing" }
        ]
      })
    );
    saveOf(element).click();
    await flush();
    await flush();
    expect(JSON.parse(saveList.mock.calls[0][0].plan).seen).toBe("stamp-1");
    expect($(element, '[data-id="error"]').textContent).toBe(
      `Nothing was saved. ${message}`
    );
    expect(imported).toHaveBeenCalledTimes(1);
    // The review now shows the setup as it is: nothing new to add.
    expect(rowsOf(element, "new")).toEqual([]);
    expect(saveList).toHaveBeenCalledTimes(1);
  });

  // CORE-6.29 (review of #648): the setup the review starts from that can't be read is said as
  // that, never as the file.
  it("CORE-6.29: a setup that can't be read as the review starts says so, not that the file couldn't be read", async () => {
    getSetupToReview.mockRejectedValueOnce({
      body: { message: "Couldn't open this. Reload the page." }
    });
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    const said = $(element, '[data-id="error"]').textContent;
    expect(said).toMatch(/^This season's setup couldn't be read\./);
    expect(element.shadowRoot.activeElement).toBe(
      $(element, 'button[data-id="choose"]')
    );
    expect(said).not.toContain("file");
    expect(saveList).not.toHaveBeenCalled();
  });

  // Word walk W4 review: Close puts the cursor back on what was refused, never at the page's top.
  it("Close on a refusal puts the cursor back on the button that caused it", async () => {
    saveList.mockRejectedValue({
      body: { message: "Canoeing: Must be 1 or more." }
    });
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    const save = saveOf(element);
    save.focus();
    save.click();
    await flush();
    $(element, '[data-id="error-close"]').focus();
    $(element, '[data-id="error-close"]').click();
    await flush();
    expect($(element, '[data-id="error"]')).toBeNull();
    expect(element.shadowRoot.activeElement).toBe(save);
  });

  it("Close on a refusal with nothing to go back to puts the cursor on the heading", async () => {
    saveList.mockRejectedValue({ body: { message: "Locked." } });
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    document.activeElement.blur();
    saveOf(element).click();
    await flush();
    $(element, '[data-id="error-close"]').focus();
    $(element, '[data-id="error-close"]').click();
    await flush();
    expect($(element, '[data-id="error"]')).toBeNull();
    expect(element.shadowRoot.activeElement).toBe($(element, "[data-heading]"));
  });

  // Word walk W4 review: the page hides a screen it leaves; the refusal goes with the visit.
  it("leaving the screen puts its refusal away", async () => {
    saveList.mockRejectedValue({ body: { message: "Locked." } });
    const element = await openWith(["Activity", "Canoeing"].join("\n"));
    saveOf(element).click();
    await flush();
    expect($(element, '[data-id="error"]')).not.toBeNull();
    element.leave();
    await flush();
    expect($(element, '[data-id="error"]')).toBeNull();
  });

  it("a rain plan to add can be unticked: the row is saved without it", async () => {
    const element = await openWith(
      ["Activity,Rain plan", "Hiking,Movies"].join("\n")
    );
    const box = $(element, '[data-id="also-add"] lightning-input');
    expect([box.label, box.checked, box.disabled]).toEqual([
      "Movies · activity",
      true,
      undefined
    ]);
    box.dispatchEvent(
      new CustomEvent("change", { detail: { checked: false } })
    );
    await flush();
    saveOf(element).click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(plan.records.map((r) => [r.key, r.refs.RainPlan__c])).toEqual([
      ["Activity:Hiking", null]
    ]);
    expect($(element, '[data-id="summary"]').textContent).toContain(
      "Hiking · no rain plan"
    );
  });

  it("Change all leaves a Keep already chosen", async () => {
    const element = await openWith(
      ["Activity,Location,Notes", "Archery,Field,x"].join("\n")
    );
    const archery = $(element, '[data-row="Archery"]');
    choice("Keep Ours", archery).click();
    await flush();
    const all = $(element, 'button[data-id="change-all"]');
    expect(textOf(all)).toBe("Use the file's for the other 1");
    all.click();
    await flush();
    saveOf(element).click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(written(plan.records)).toEqual([
      { kind: "Activity", id: "a1", fields: { Notes__c: "x" }, refs: {} }
    ]);
  });

  // PROG-1.3: a new program starts on the days the camp's programs run (here Sunday to Thursday),
  // as Camp Setup's new row does.
  it("a new program's days and a new time block's times are answered in the card", async () => {
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.screenKey = "fixedActivities";
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        {
          program: SUNDAY_TO_THURSDAY,
          timeBlocks: [],
          divisions: [],
          fixedActivities: [],
          recurringActivities: []
        }
      ]
    });
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    $(element, 'lightning-button[data-id="open"]').click();
    await flush();
    const input = $(element, 'input[data-id="file"]');
    Object.defineProperty(input, "files", {
      value: [
        file(
          "fixed.csv",
          ["Program,Fixed activity,Time block", "Teens,Snack,Break"].join("\n")
        )
      ]
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    const days = $(element, "lightning-checkbox-group");
    // The camp's days, ticked to start with.
    expect(days.value).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Sunday"
    ]);
    days.dispatchEvent(
      new CustomEvent("change", { detail: { value: ["Monday", "Friday"] } })
    );
    buttonNamed(element, "Use These Days").click();
    await flush();
    const [start, end] = $$(element, "lightning-input").filter(
      (box) => box.type === "time"
    );
    start.dispatchEvent(
      new CustomEvent("change", { detail: { value: "10:00:00.000" } })
    );
    end.dispatchEvent(
      new CustomEvent("change", { detail: { value: "10:30:00.000" } })
    );
    buttonNamed(element, "Use These Times").click();
    await flush();
    const labels = $$(element, '[data-id="also-add"] lightning-input').map(
      (box) => box.label
    );
    expect(labels).toEqual([
      "Teens · program · Monday, Friday",
      "Break · time block · 10:00 AM–10:30 AM"
    ]);
    expect(textOf(saveOf(element))).toBe(
      "Add 1 Fixed Activity, 1 Program and 1 Time Block"
    );
  });

  // PROG-1.3: days typed for a new program in one file are not carried to the next file opened.
  it("a new program's typed days are left behind when the list is cancelled", async () => {
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.screenKey = "fixedActivities";
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        {
          program: SUNDAY_TO_THURSDAY,
          timeBlocks: [],
          divisions: [],
          fixedActivities: [],
          recurringActivities: []
        }
      ]
    });
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    const choose = async () => {
      $(element, 'lightning-button[data-id="open"]').click();
      await flush();
      const input = $(element, 'input[data-id="file"]');
      Object.defineProperty(input, "files", {
        value: [
          file(
            "fixed.csv",
            ["Program,Fixed activity,Time block", "Teens,Snack,Break"].join(
              "\n"
            )
          )
        ],
        configurable: true
      });
      input.dispatchEvent(new CustomEvent("change"));
      await flush();
      return $(element, "lightning-checkbox-group");
    };
    const first = await choose();
    first.dispatchEvent(
      new CustomEvent("change", { detail: { value: ["Saturday"] } })
    );
    await flush();
    expect($(element, "lightning-checkbox-group").value).toEqual(["Saturday"]);
    $(element, 'button[data-id="close"]').click();
    await flush();
    const again = await choose();
    expect(again.value).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Sunday"
    ]);
  });

  it("keeps the cursor on the way: heading, next question, Save, Saved, then back to the button", async () => {
    const focused = [];
    const spy = jest
      .spyOn(HTMLElement.prototype, "focus")
      .mockImplementation(function record() {
        focused.push(this);
      });
    try {
      const element = createElement("c-list-import", {
        is: ListImport
      });
      element.screenKey = "fixedActivities";
      element.setup = nsRecord({
        ...SETUP,
        programs: [
          {
            program: { Id: "p1", Name: "Main", Monday__c: true },
            timeBlocks: [],
            divisions: [],
            fixedActivities: [],
            recurringActivities: []
          }
        ]
      });
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      $(element, 'lightning-button[data-id="open"]').click();
      await flush();
      expect(focused.pop().hasAttribute("data-heading")).toBe(true);
      const status = () => $(element, '[data-id="status"]');
      expect(status().getAttribute("role")).toBe("status");
      const input = $(element, 'input[data-id="file"]');
      Object.defineProperty(input, "files", {
        value: [
          file(
            "fixed.csv",
            ["Program,Fixed activity,Time block", "Teens,Snack,Break"].join(
              "\n"
            )
          )
        ]
      });
      input.dispatchEvent(new CustomEvent("change"));
      await flush();
      buttonNamed(element, "Use These Days").click();
      await flush();
      // On to the next open question: the times card's first box.
      const next = focused.pop();
      expect(next.type).toBe("time");
      const [start, end] = $$(element, "lightning-input").filter(
        (box) => box.type === "time"
      );
      start.dispatchEvent(
        new CustomEvent("change", { detail: { value: "10:00:00.000" } })
      );
      end.dispatchEvent(
        new CustomEvent("change", { detail: { value: "10:30:00.000" } })
      );
      buttonNamed(element, "Use These Times").click();
      await flush();
      expect(focused.pop().dataset.id).toBe("save");
      saveOf(element).click();
      await flush();
      expect(focused.pop().dataset.id).toBe("saved");
      expect(status().textContent.trim()).toBe("Saved");
      const close = $(element, 'button[data-id="done"]');
      expect(textOf(close)).toBe("Close");
      close.click();
      await flush();
      expect(focused.pop().dataset.id).toBe("open");
    } finally {
      spy.mockRestore();
    }
  });

  it("a new row's blank required cell shows its starting value", async () => {
    const element = await openWith(["Activity,Length", "Canoeing,"].join("\n"));
    const length = $(element, '[data-row="Canoeing"] td.cell_quiet');
    expect(textOf(length)).toBe("1, Guessed");
  });
  // INGEST-1.4
  it("refuses a file over 10 MB before reading it, saves nothing, and reads the next file chosen", async () => {
    const { element, refusal } = await refusedThenRead(
      ["Activity,Length", "Canoeing,1", "Hiking,1"].join("\n"),
      { screenKey: "activities", setup: SETUP }
    );
    expect(refusal).toBe(
      "That file is too large to import (over 10 MB). Nothing was imported."
    );
    expect($(element, '[data-id="error"]')).toBeNull();
    expect(rowsOf(element, "new")).toEqual(["Canoeing", "Hiking"]);
  });
});

describe("laid into the screen's own table (decision 56)", () => {
  // A made-up camp: one program, Juniors (Cedar, Birch) and Inters (Aspen).
  const GROUPS = {
    ...SETUP,
    programs: [
      {
        program: { Id: "p1", Name: "Main", Monday__c: true },
        timeBlocks: [],
        divisions: [
          {
            division: { Id: "d1", Name: "Juniors" },
            groups: [
              { Id: "g1", Name: "Cedar", Availability__c: "AllDay" },
              { Id: "g2", Name: "Birch", Availability__c: "AllDay" }
            ]
          },
          {
            division: { Id: "d2", Name: "Inters" },
            groups: [{ Id: "g3", Name: "Aspen", Availability__c: "AllDay" }]
          }
        ],
        fixedActivities: [],
        recurringActivities: []
      }
    ]
  };
  const FILE = [
    "Division,Bunk,Availability",
    "Juniors,Cedar,All day",
    "Juniors,Fern,All day",
    "Inters,Aspen,Morning only",
    ",Bunk 12,All day"
  ].join("\n");

  beforeEach(() => {
    getAnswers.mockResolvedValue([]);
    saveList.mockResolvedValue({ added: { Group: 1 }, importId: "imp1" });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  /** Each section of the table: its name, its count, and its rows as [name, kind]. */
  function table(element) {
    return $$(element, ".part").map((part) => ({
      label: part.dataset.partLabel,
      count: part.querySelector(".part-count")
        ? part.querySelector(".part-count").textContent
        : null,
      rows: [...part.querySelectorAll("tr[data-kind]")].map((tr) => [
        tr.dataset.row,
        tr.dataset.kind
      ])
    }));
  }

  it("CORE-6.12: a question it can't place in a section is asked once, under the one Needs a look", async () => {
    // Birch is in Juniors; a file naming "Brich" in a division the camp doesn't have is a
    // question (the same bunk?), and its row has no section to sit in.
    const element = await openWith(
      ["Activity,Length", "Archry,1", ",1"].join("\n"),
      { screenKey: "activities", setup: SETUP }
    );
    // One Needs a look, its count the one open question; the row is not drawn again below.
    const heads = [
      ...$$(element, ".import-head").map((h) => h.textContent),
      ...table(element).map((part) => part.label)
    ];
    expect(heads.filter((h) => h.startsWith("Needs a Look"))).toEqual([
      "Needs a Look (1)"
    ]);
    expect($$(element, "[data-card]")).toHaveLength(1);
    expect(rowsOf(element, "asked")).toEqual([]);
    // The row it can't read is plain information: not imported, with no count.
    expect(table(element)).toEqual([
      { label: "Low", count: "1", rows: [["Archery", "same"]] },
      { label: "Not Imported", count: "", rows: [["Row 3", "unreadable"]] }
    ]);
  });

  it("the bunks set up and the file's rows, in their units: new dashed, a change crossed out, a row it can't use marked", async () => {
    const element = await openWith(FILE, {
      screenKey: "groups",
      setup: GROUPS
    });
    expect(table(element)).toEqual([
      {
        label: "Juniors",
        count: "3",
        rows: [
          ["Cedar", "same"],
          ["Birch", "same"],
          ["Fern", "new"]
        ]
      },
      { label: "Inters", count: "1", rows: [["Aspen", "changed"]] },
      { label: "Not Imported", count: "", rows: [["Bunk 12", "unreadable"]] }
    ]);
    // The section's count is read with its name.
    expect(
      $(element, '.part[data-part-label="Juniors"] [role="heading"]')
        .textContent
    ).toContain("Juniors, 3");
    // The column names: the screen's own words, once, above the first section.
    expect(
      $$(element, ".part")[0]
        .querySelector("thead")
        .className.includes("head_hidden")
    ).toBe(false);
    expect(
      $$(element, ".part")[1]
        .querySelector("thead")
        .className.includes("head_hidden")
    ).toBe(true);
    const aspen = $(element, '[data-row="Aspen"]');
    expect(textOf(aspen.querySelector(".old"))).toBe("was All day");
    expect(textOf(aspen.querySelector("td.cell"))).toBe(
      "was All day, now Morning only"
    );
    expect(textOf(aspen.querySelector("th"))).toBe("Changes: Aspen");
    expect(textOf($(element, '[data-row="Fern"] th'))).toBe("New: Fern");
    // The row it can't use: why, and the corner mark.
    const bad = $(element, '[data-row="Bunk 12"]');
    expect(bad.querySelector(".end-note").textContent).toMatch(/^Row 5 · /);
    expect(bad.querySelector(".row-mark")).not.toBeNull();
    // The mark explains itself on hover and to a screen reader (word walk 2026-11-12).
    expect(bad.querySelector(".row-mark").title).toBe("Needs a look");
    expect(bad.querySelector('[data-id="row-look"]').textContent).toBe(
      "Needs a look"
    );
    // The rail it took the place of: the file, and what saving waits for.
    expect(textOf($(element, '[data-id="file-name"]'))).toBe("activities.csv");
    expect(textOf($(element, '[data-id="waiting"]'))).toContain(
      "1 difference to answer"
    );
    expect(textOf($(element, 'button[data-id="close"]'))).toBe("Cancel");
  });

  // DIV-1.1: the file's blank-division row stays unusable while the program has divisions.
  it("Leave out keeps a new row out of the save, and back in when pressed again", async () => {
    const focused = [];
    const spy = jest
      .spyOn(HTMLElement.prototype, "focus")
      .mockImplementation(function record() {
        focused.push(this);
      });
    try {
      const element = await openWith(FILE, {
        screenKey: "groups",
        setup: GROUPS
      });
      choice("Use the File's", $(element, '[data-row="Aspen"]')).click();
      await flush();
      expect(textOf(saveOf(element))).toBe("Add 1 Group, Change 1 Group");
      const leave = () => $(element, '[data-row="Fern"] button[data-leave]');
      expect(leave().getAttribute("aria-label")).toBe("Leave Out Fern");
      expect(leave().getAttribute("aria-pressed")).toBe("false");
      leave().click();
      await flush();
      // Still where it would go, faded, the same button pressed and keeping the cursor.
      expect(rowsOf(element, "skipped")).toEqual(["Fern"]);
      expect(leave().getAttribute("aria-pressed")).toBe("true");
      expect(focused.pop()).toBe(leave());
      expect(textOf(saveOf(element))).toBe("Change 1 Group");
      leave().click();
      await flush();
      expect(rowsOf(element, "new")).toEqual(["Fern"]);
      leave().click();
      await flush();
      saveOf(element).click();
      await flush();
      const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
      expect(written(plan.records)).toEqual([
        {
          kind: "Group",
          id: "g3",
          fields: { Availability__c: "MorningOnly" },
          refs: {}
        }
      ]);
      // Leaving a row out is not remembered for the next import.
      expect(plan.remember.map((r) => r.key)).not.toContain(
        expect.stringMatching(/^skip\|/)
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("tells the page when it opens, while a file is reviewed, and when it closes", async () => {
    const told = [];
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.screenKey = "groups";
    element.variant = "rail";
    element.setup = nsRecord(GROUPS);
    element.terms = buildTerms([]);
    element.addEventListener("listopen", (e) => told.push(e.detail));
    document.body.appendChild(element);
    $(element, 'button[data-id="open"]').click();
    await flush();
    expect(told).toEqual([{ open: true, review: false }]);
    const input = $(element, 'input[data-id="file"]');
    Object.defineProperty(input, "files", {
      value: [file("bunks.csv", FILE)]
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect(told.pop()).toEqual({ open: true, review: true });
    $(element, 'button[data-id="close"]').click();
    await flush();
    expect(told.pop()).toEqual({ open: false, review: false });
  });

  it("the file's columns are put away when every heading is known, and open on their button", async () => {
    const element = await openWith(FILE, {
      screenKey: "groups",
      setup: GROUPS
    });
    const columns = $(element, 'button[data-id="columns"]');
    expect(columns.getAttribute("aria-expanded")).toBe("false");
    expect($(element, '[data-id="headings"]')).toBeNull();
    columns.click();
    await flush();
    expect(columns.getAttribute("aria-expanded")).toBe("true");
    expect($$(element, ".list-heading-text").map((h) => h.textContent)).toEqual(
      ["“Division”", "“Bunk”", "“Availability”"]
    );
  });

  it("is accessible with a file laid into the table", async () => {
    const element = await openWith(FILE, {
      screenKey: "groups",
      setup: GROUPS
    });
    await expect(element).toBeAccessible();
  });
});

describe("the Special events list (SPECIAL-2.3)", () => {
  // A made-up camp: two special days and an event at the Pool.
  const SPECIAL = {
    ...SETUP,
    special: {
      specialDays: [
        { Id: "sd1", Name: "Color War", Notes__c: null },
        { Id: "sd2", Name: "Visiting Day", Notes__c: null }
      ],
      specialEvents: [
        { Id: "ev1", Name: "Carnival", Location__c: "l2", Notes__c: null }
      ],
      briefs: []
    }
  };
  const FILE = [
    "Name,Type,Where,Notes",
    "Color War,Special day,,",
    "Maccabiah,Special day,,Three days",
    "Carnival,Event,Gym,",
    "Talent Show,Event,Gym,",
    "Overnight,Trip,,"
  ].join("\n");

  beforeEach(() => {
    getAnswers.mockResolvedValue([]);
    saveList.mockResolvedValue({
      added: { SpecialEvent: 1 },
      changed: { SpecialEvent: 1 },
      importId: "imp1",
      seeded: {
        program: "Main",
        timeBlocks: 3,
        broughtIn: ["Lunch"],
        notEveryDay: ["Swim"],
        notEveryWeek: [],
        otherTimes: [],
        slotTaken: []
      }
    });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  function table(element) {
    return $$(element, ".part").map((part) => ({
      label: part.dataset.partLabel,
      rows: [...part.querySelectorAll("tr[data-kind]")].map((tr) => [
        tr.dataset.row,
        tr.dataset.kind
      ])
    }));
  }

  it("is laid into the screen's two sections: special days, then events, a row it can't read marked", async () => {
    const element = await openWith(FILE, {
      screenKey: "specialEvents",
      setup: SPECIAL
    });
    expect(table(element)).toEqual([
      {
        label: "Special days",
        rows: [
          ["Color War", "same"],
          ["Visiting Day", "same"],
          ["Maccabiah", "new"]
        ]
      },
      {
        label: "Events",
        rows: [
          ["Carnival", "changed"],
          ["Talent Show", "new"]
        ]
      },
      { label: "Not Imported", rows: [["Overnight", "unreadable"]] }
    ]);
    // A difference is Keep or Change; a new row has Leave out.
    const carnival = $(element, '[data-row="Carnival"]');
    expect(textOf(carnival.querySelector(".old"))).toBe("was Pool");
    choice("Use the File's", carnival).click();
    await flush();
    const leave = [...element.shadowRoot.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "Leave Out Maccabiah"
    );
    leave.click();
    await flush();
    expect(rowsOf(element, "skipped")).toEqual(["Maccabiah"]);
    saveOf(element).click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(plan.screen).toBe("specialEvents");
    // What a new special day left out of the regular day is said, as its blank row says it.
    expect(
      $$(element, '[data-id="summary"] li').map((li) => textOf(li))
    ).toContain("Not copied, since they don't run every day: Swim.");
    expect(written(plan.records)).toEqual([
      {
        kind: "SpecialEvent",
        id: "ev1",
        fields: {},
        refs: { Location__c: "l1" }
      },
      {
        kind: "SpecialEvent",
        key: "SpecialItem:SpecialEvent:Talent Show",
        fields: { Name: "Talent Show", Notes__c: null },
        refs: { Location__c: "l1" }
      }
    ]);
  });
});

describe("Download This List", () => {
  function panel(setup) {
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.screenKey = "activities";
    element.setup = nsRecord(setup);
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    return element;
  }

  it("saves this screen's list as a file", async () => {
    window.XLSX = require("xlsx");
    URL.createObjectURL = () => "blob:test";
    URL.revokeObjectURL = () => undefined;
    const saved = [];
    const spy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function click() {
        saved.push(this);
      });
    const element = panel(SETUP);
    $(element, 'lightning-button[data-id="download"]').click();
    await flush();
    expect(saved.map((a) => a.download)).toEqual([
      "Activities - Summer 2027.xlsx"
    ]);
    spy.mockRestore();
    delete window.XLSX;
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
  });

  // WEEK-1.10: an archived season's list is downloaded, never imported.
  it("WEEK-1.10: read-only, the rail offers Download this list and no Import a list", async () => {
    window.XLSX = require("xlsx");
    URL.createObjectURL = () => "blob:test";
    URL.revokeObjectURL = () => undefined;
    const saved = [];
    const spy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function click() {
        saved.push(this);
      });
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.screenKey = "activities";
    element.variant = "rail";
    element.readOnly = true;
    element.setup = nsRecord(SETUP);
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    await flush();
    expect($(element, '[data-id="open"]')).toBeNull();
    $(element, 'button[data-id="download"]').click();
    await flush();
    expect(saved.map((a) => a.download)).toEqual([
      "Activities - Summer 2027.xlsx"
    ]);
    spy.mockRestore();
    delete window.XLSX;
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
  });

  it("says so in a message when the list can't be written, naming the item", async () => {
    window.XLSX = require("xlsx");
    const toasts = [];
    const element = panel({
      ...SETUP,
      activities: [{ ...SETUP.activities[0], Notes__c: "x".repeat(32768) }]
    });
    element.addEventListener("lightning__showtoast", (e) =>
      toasts.push(e.detail)
    );
    $(element, 'lightning-button[data-id="download"]').click();
    await flush();
    expect(toasts).toHaveLength(1);
    expect(toasts[0].title).toBe("The list could not be downloaded");
    expect(toasts[0].message).toContain("“Archery”");
    // Ready again afterwards.
    expect($(element, 'lightning-button[data-id="download"]').disabled).toBe(
      false
    );
    delete window.XLSX;
  });
});

describe("Import worksheet (Roots)", () => {
  // The round-trip tests' made-up camp: two programs, two weeks, its own words.
  const { camp } = require("../../lists/__tests__/data/camp");
  const XLSX = require("xlsx");
  const { campWorkbookSheets, sheetName } = require("c/lists");

  function workbookBytes(setup, edit) {
    const sheets = campWorkbookSheets(
      nsRecord(setup),
      buildTerms(setup.labels)
    );
    const wb = XLSX.utils.book_new();
    sheets.forEach(({ name, rows }) => {
      if (edit) {
        edit(name, rows);
      }
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet(rows),
        sheetName(name)
      );
    });
    return XLSX.write(wb, { type: "array", bookType: "xlsx" });
  }

  async function openWorkbook(setup, bytes) {
    window.XLSX = XLSX;
    getAnswers.mockResolvedValue([]);
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.workbook = true;
    element.setup = nsRecord({
      ...setup,
      season: { ...setup.season, Name: "Summer 2027" }
    });
    element.terms = buildTerms(setup.labels);
    document.body.appendChild(element);
    $(element, 'lightning-button[data-id="open"]').click();
    await flush();
    const input = $(element, 'input[data-id="file"]');
    Object.defineProperty(input, "files", {
      value: [
        {
          name: "Summer 2027 - camp workbook.xlsx",
          arrayBuffer: () => Promise.resolve(bytes)
        }
      ]
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    return element;
  }

  afterEach(() => {
    delete window.XLSX;
    jest.clearAllMocks();
  });

  it("opens as Import worksheet, without a list download", () => {
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.workbook = true;
    element.setup = nsRecord(camp());
    element.terms = buildTerms(camp().labels);
    document.body.appendChild(element);
    expect($(element, 'lightning-button[data-id="open"]').label).toBe(
      "Import Worksheet"
    );
    expect($(element, 'lightning-button[data-id="download"]')).toBeNull();
  });

  it("the camp's own workbook: one section per sheet, nothing to change", async () => {
    const setup = camp();
    const element = await openWorkbook(setup, workbookBytes(setup));
    expect($$(element, ".list-sheet-title").map((h) => h.textContent)).toEqual([
      "Camp words",
      "Weeks",
      "Programs",
      "Units",
      "Bunks",
      "Time Blocks",
      "Location Types",
      "Locations",
      "Staff Members",
      "Activities",
      "Fixed Activities",
      "Recurring Activities",
      // The sheet W2 renamed (Greg's pick, 2026-11-12: never "Runs in").
      "Which weeks"
    ]);
    expect($(element, '[data-id="waiting"]').textContent).toContain(
      "Nothing to change"
    );
  });

  it("INGEST-1.9: a workbook whose save's outcome is unknown sends the director to Roots", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const setup = camp();
    const element = await openWorkbook(
      setup,
      workbookBytes(setup, (name, rows) => {
        if (name === "Weeks") {
          rows[1][0] = "Opening week";
        }
        if (name === "Runs in") {
          rows[0][4] = "Opening week";
        }
      })
    );
    choice(
      "Use the File's",
      $(element, '[data-section="section-weeks"]')
    ).click();
    await flush();
    saveWorkbook.mockRejectedValue(new Error("timed out"));
    saveOf(element).click();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toMatch(
      /^Shoresh can't tell whether the worksheet was saved\. Look at Roots before saving it again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });

  it("a renamed week is a Keep or Change, and Save sends the whole workbook", async () => {
    const setup = camp();
    const element = await openWorkbook(
      setup,
      workbookBytes(setup, (name, rows) => {
        if (name === "Weeks") {
          rows[1][0] = "Opening week";
        }
        if (name === "Runs in") {
          rows[0][4] = "Opening week";
        }
      })
    );
    const weeks = $(element, '[data-section="section-weeks"]');
    expect(weeks.textContent).toContain("Name: Week 1 → Opening week");
    // A plain rename is not a problem: no "Not imported" part for it.
    expect(
      [...weeks.querySelectorAll(".part")].map((part) => [
        part.dataset.partLabel,
        [...part.querySelectorAll("tr[data-kind]")].map(
          (tr) => `${tr.dataset.row}:${tr.dataset.kind}`
        )
      ])
    ).toEqual([["", ["Opening week:changed"]]]);
    // The rest of the camp, as it is, is counted rather than drawn.
    expect(
      $(element, '[data-section="section-groups"] [data-id="unchanged"]')
        .textContent
    ).toMatch(/^\s*\d+ the same as here\s*$/);
    expect(choice("Use the File's", weeks).getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(choice("Use the File's", weeks).getAttribute("aria-label")).toBe(
      "Use the File's, Opening week: Name: Week 1 → Opening week"
    );
    expect(weeks.querySelector("h4").textContent).toBe("Weeks");
    choice("Use the File's", weeks).click();
    await flush();
    expect(choice("Use the File's", weeks).getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(choice("Keep Ours", weeks).getAttribute("aria-pressed")).toBe(
      "false"
    );
    const save = saveOf(element);
    expect(textOf(save)).toBe("Change 1 Week");
    saveWorkbook.mockResolvedValue({
      importId: "i1",
      added: { CampLabel: 1, WeekException: 2 },
      changed: { Week: 1 }
    });
    save.click();
    await flush();
    // What has no camp word of its own is said plainly.
    expect(
      $$(element, '[data-id="summary"] li').map((li) => li.textContent)
    ).toEqual(["Added 1 camp word", "Added 2 weeks off", "Changed 1 week"]);
    const plan = bareRecord(JSON.parse(saveWorkbook.mock.calls[0][0].plan));
    expect(written(plan.records)).toEqual([
      { kind: "Week", id: "w1", fields: { Name: "Opening week" } }
    ]);
    expect($(element, '[data-id="saved"]')).not.toBeNull();
  });

  it("has no Leave out: a new place another sheet names is added once, with nothing to contradict", async () => {
    const setup = camp();
    const element = await openWorkbook(
      setup,
      workbookBytes(setup, (name, rows) => {
        if (name === "Locations") {
          rows.push(["Probe Lake", "", 1, ""]);
        }
        if (name === "Activities") {
          rows.push([
            "Probe Canoe",
            "Probe Lake",
            1,
            0,
            "No maximum",
            "Low",
            "No",
            "",
            "No limit",
            "No",
            "",
            "Everyone",
            ""
          ]);
        }
      })
    );
    const locations = $(element, '[data-section="section-locations"]');
    expect(
      locations.querySelector('[data-row="Probe Lake"]').dataset.kind
    ).toBe("new");
    // Under the sheet's title (h4), its own headings are one level down.
    expect(locations.querySelector("h4").textContent).toBe("Locations");
    const part = locations.querySelector('[role="heading"]');
    expect(part.getAttribute("aria-level")).toBe("5");
    expect(part.querySelector(".slds-assistive-text").textContent).toBe(
      "No location type, 1"
    );
    // Leaving the place out here would not hold: the Activities sheet would add it back.
    expect($$(element, "button[data-leave]")).toEqual([]);
    expect($(element, '[data-id="also-add"]')).toBeNull();
    expect(textOf(saveOf(element))).toBe("Add 1 Location and 1 Activity");
  });

  describe("the Electives list (plan §6.2)", () => {
    const ELECTIVES = {
      ...SETUP,
      electives: {
        sets: [{ Id: "es1", Name: "Chugim" }],
        offerings: [
          {
            Id: "o1",
            ElectiveSet__c: "es1",
            Activity__c: "a1",
            Seats__c: 12,
            NoSeatLimit__c: false,
            MinimumToRun__c: null,
            Proposed__c: false
          }
        ],
        linkedChoices: []
      }
    };

    // INGEST-1.4
    it("the Electives list refuses a file over 10 MB before reading it, saves nothing, and reads the next file chosen", async () => {
      const { element, refusal } = await refusedThenRead(
        ["Activity,Seats", "Archery,12", "Woodworking,10"].join("\n"),
        { screenKey: "electives", setup: ELECTIVES }
      );
      expect(refusal).toBe(
        "That file is too large to import (over 10 MB). Nothing was imported."
      );
      expect(rowsOf(element, "new")).toEqual(["Woodworking"]);
    });

    it("offerings of activities the season doesn't have: the activities are added with them, proposed", async () => {
      const element = await openWith(
        ["Activity,Seats", "Archery,12", "Woodworking,10"].join("\n"),
        { screenKey: "electives", setup: ELECTIVES }
      );
      expect(
        $$(element, '[data-id="also-add"] lightning-input').map((box) => [
          box.label,
          box.checked,
          box.disabled
        ])
      ).toEqual([["Woodworking · activity", true, true]]);
      expect(rowsOf(element, "new")).toEqual(["Woodworking"]);
      // CORE-1.36: an offering is said in the camp's Elective words, never "offering".
      expect(textOf(saveOf(element))).not.toMatch(/offering/i);
      saveList.mockResolvedValue({
        added: { Activity: 1, Offering: 1 },
        changed: {},
        importId: "imp1"
      });
      saveOf(element).click();
      await flush();
      expect(
        $$(element, '[data-id="summary"] li').map((li) => li.textContent)
      ).toEqual(["Added 1 activity", "Added 1 elective"]);
      const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
      expect(plan.screen).toBe("electives");
      expect(plan.records.map((r) => [r.kind, r.key])).toEqual([
        ["Activity", "Activity:Woodworking"],
        ["Offering", "Offering:es1:Woodworking"]
      ]);
      expect(plan.records[1].fields).toEqual({
        NoSeatLimit__c: false,
        Seats__c: 10,
        MinimumToRun__c: null,
        Proposed__c: true
      });
    });

    it("a file of camper choices is not read as offerings: it says so and offers Bring in choices", async () => {
      const element = await openWith(
        [
          "Camper ID,Child's name,Chug choice 1,Chug choice 2",
          "SYN-1,Maya Fernwood,Archery,Drama",
          "SYN-2,Eli Marblecrest,Drama,Archery"
        ].join("\n"),
        { screenKey: "electives", setup: ELECTIVES }
      );
      const note = $(element, '[data-id="choices-file"]');
      expect(note.textContent).toContain(
        "activities.csv: that file is camper choices, not electives."
      );
      expect($(element, 'tr[data-kind="new"]')).toBeNull();
      const button = $(element, 'lightning-button[data-id="bring-in-choices"]');
      expect(button.label).toBe("Import Choices");
      const heard = jest.fn();
      element.addEventListener("bringinchoices", heard);
      button.click();
      await flush();
      expect(heard).toHaveBeenCalledTimes(1);
      expect(saveList).not.toHaveBeenCalled();
      expect($(element, '[data-id="list-import"]')).toBeNull();
    });

    it("INGEST-1.6: pasted camper choices are said as those cells, not a file, and offer Bring in choices", async () => {
      const element = createElement("c-list-import", {
        is: ListImport
      });
      element.screenKey = "electives";
      element.setup = nsRecord(ELECTIVES);
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      $(element, 'lightning-button[data-id="open"]').click();
      await flush();
      const event = new CustomEvent("paste", {
        bubbles: true,
        cancelable: true
      });
      event.clipboardData = {
        getData: () =>
          [
            "Camper ID\tChild's name\tChug choice 1\tChug choice 2",
            "SYN-1\tMaya Fernwood\tArchery\tDrama",
            "SYN-2\tEli Marblecrest\tDrama\tArchery"
          ].join("\n")
      };
      $(element, '[data-id="list-import"]').dispatchEvent(event);
      await flush();
      expect($(element, '[data-id="choices-file"]').textContent).toContain(
        "Pasted cells: those are camper choices, not electives."
      );
      expect(saveList).not.toHaveBeenCalled();
    });

    it("its own download is not taken for camper choices", async () => {
      const element = await openWith(
        [
          "Elective set,Activity,Seats,Minimum,Proposed",
          "Chugim,Archery,12,,No"
        ].join("\n"),
        { screenKey: "electives", setup: ELECTIVES }
      );
      expect($(element, '[data-id="choices-file"]')).toBeNull();
      expect(saveOf(element)).not.toBeNull();
    });

    it("downloads as Electives - <season>", async () => {
      window.XLSX = require("xlsx");
      URL.createObjectURL = () => "blob:test";
      URL.revokeObjectURL = () => undefined;
      const saved = [];
      const spy = jest
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(function click() {
          saved.push(this);
        });
      const element = createElement("c-list-import", {
        is: ListImport
      });
      element.screenKey = "electives";
      element.setup = nsRecord(ELECTIVES);
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      $(element, 'lightning-button[data-id="download"]').click();
      await flush();
      expect(saved.map((a) => a.download)).toEqual([
        "Electives - Summer 2027.xlsx"
      ]);
      spy.mockRestore();
      delete window.XLSX;
      delete URL.createObjectURL;
      delete URL.revokeObjectURL;
    });
  });
});

describe("cells pasted from a spreadsheet (INGEST-1.6)", () => {
  beforeEach(() => {
    getAnswers.mockResolvedValue([]);
    saveList.mockResolvedValue({ added: 0, changed: 0 });
  });
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
    delete navigator.clipboard;
  });

  async function opened() {
    const element = createElement("c-list-import", {
      is: ListImport
    });
    element.screenKey = "activities";
    element.setup = nsRecord(SETUP);
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    $(element, 'lightning-button[data-id="open"]').click();
    await flush();
    return element;
  }

  /** ⌘V or Ctrl+V while Import a list is open: a paste event carrying the copied text. */
  async function paste(element, text) {
    const event = new CustomEvent("paste", { bubbles: true, cancelable: true });
    event.clipboardData = { getData: () => text };
    $(element, '[data-id="list-import"]').dispatchEvent(event);
    await flush();
    return event;
  }

  it("INGEST-1.6: cells pasted with ⌘V are laid into the same review a file is", async () => {
    const element = await opened();
    const event = await paste(
      element,
      ["Activity\tLength", "Canoeing\t1", "Hiking\t1"].join("\n")
    );
    expect(event.defaultPrevented).toBe(true);
    expect(rowsOf(element, "new")).toEqual(["Canoeing", "Hiking"]);
    expect($(element, '[data-id="file-name"]').textContent).toBe(
      "Pasted cells"
    );
    saveOf(element).click();
    await flush();
    const plan = bareRecord(JSON.parse(saveList.mock.calls[0][0].plan));
    expect(plan.records.map((r) => r.fields.Name)).toEqual([
      "Canoeing",
      "Hiking"
    ]);
  });

  it("CORE-6.39: two pastes are two works, though both read Pasted cells", async () => {
    const send = async (name) => {
      const element = await opened();
      const told = savesTold(element);
      await paste(element, ["Activity\tLength", `${name}\t1`].join("\n"));
      saveOf(element).click();
      await flush();
      return told[0].work;
    };
    const canoeing = await send("Canoeing");
    expect(await send("Hiking")).not.toBe(canoeing);
    expect(await send("Canoeing")).toBe(canoeing);
  });

  it("INGEST-1.6: Paste cells reads what was copied, as ⌘V does", async () => {
    navigator.clipboard = {
      readText: jest.fn(() =>
        Promise.resolve(["Activity", "Canoeing", "Hiking"].join("\n"))
      )
    };
    const element = await opened();
    $(element, 'button[data-id="paste"]').click();
    await flush();
    expect(navigator.clipboard.readText).toHaveBeenCalled();
    expect(rowsOf(element, "new")).toEqual(["Canoeing", "Hiking"]);
  });

  it("INGEST-1.6: a pasted column of names with commas in them stays one column", async () => {
    const element = await opened();
    await paste(element, ["Activity", "Arts, crafts", "Hiking"].join("\n"));
    expect(rowsOf(element, "new")).toEqual(["Arts, crafts", "Hiking"]);
  });

  it("INGEST-1.6: nothing but blanks is refused, nothing saved, and the next paste is read", async () => {
    const element = await opened();
    await paste(element, "\n\t\n");
    expect($(element, '[data-id="error"]').textContent).toBe(
      "There was nothing in what was pasted. Nothing was imported."
    );
    expect(element.shadowRoot.activeElement).toBe(
      $(element, 'button[data-id="paste"]')
    );
    expect(saveList).not.toHaveBeenCalled();
    await paste(element, ["Activity", "Hiking"].join("\n"));
    expect($(element, '[data-id="error"]')).toBeNull();
    expect(rowsOf(element, "new")).toEqual(["Hiking"]);
  });

  it.each([
    ["a blank paste", (element) => paste(element, "\n\t\n")],
    [
      "a kind of file it doesn't read",
      async (element) => {
        const input = $(element, 'input[data-id="file"]');
        Object.defineProperty(input, "files", {
          value: [file("notes.pdf", "hello")]
        });
        input.dispatchEvent(new CustomEvent("change"));
        await flush();
      }
    ]
  ])(
    "closing the refusal of %s goes to Choose a file, though the cursor was on the heading",
    async (_, give) => {
      const element = await opened();
      $(element, "[data-heading]").focus();
      await give(element);
      $(element, '[data-id="error-close"]').focus();
      $(element, '[data-id="error-close"]').click();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(element.shadowRoot.activeElement.dataset.id).toBe("choose");
    }
  );

  describe("closed while a file was read, and opened again", () => {
    const LIST = ["Activity", "Canoeing"].join("\n");
    const slowly = (mock) => {
      let finish;
      mock.mockReturnValueOnce(new Promise((done) => (finish = done)));
      return (value) => finish(value);
    };
    const failing = () => Promise.reject(new Error("gone"));

    /** Chooses the file, closes the list while `slow` waits, opens it again, then lets it answer. */
    async function closedMeanwhile(
      element,
      slow,
      { holds, answer, then = async () => {} }
    ) {
      const reading = jest.fn().mockResolvedValue(holds);
      const finish = slowly(slow === "file" ? reading : slow);
      const input = $(element, 'input[data-id="file"]');
      Object.defineProperty(input, "files", {
        value: [{ name: "slow.csv", text: reading }]
      });
      input.dispatchEvent(new CustomEvent("change"));
      await flush();
      expect($(element, '[data-id="choose"]').disabled).toBe(true);
      $(element, '[data-id="close"]').click();
      await flush();
      $(element, '[data-id="open"]').click();
      await flush();
      await then();
      finish(answer);
      await flush();
      await flush();
    }
    const shownOf = (element) =>
      ["error", "save", "choices-file"].filter((id) =>
        $(element, `[data-id="${id}"]`)
      );

    it.each([
      ["the file, a list", "file", () => LIST],
      ["the file, one that can't be read", "file", failing],
      ["the season's setup, which can't be read", getSetupToReview, failing],
      ["what was answered before", getAnswers, () => []],
      ["what was answered before, which can't be read", getAnswers, failing]
    ])("shows nothing of it: %s", async (_, slow, answer) => {
      const element = await opened();
      await closedMeanwhile(element, slow, { holds: LIST, answer: answer() });
      expect(shownOf(element)).toEqual([]);
      expect($(element, '[data-id="choose"]').disabled).toBe(false);
      await paste(element, ["Activity", "Hiking"].join("\n"));
      expect(rowsOf(element, "new")).toEqual(["Hiking"]);
    });

    it("never ends the read of the next file early", async () => {
      const element = await opened();
      let finishNext;
      await closedMeanwhile(element, getAnswers, {
        holds: LIST,
        answer: [],
        then: async () => {
          finishNext = slowly(getAnswers);
          await paste(element, ["Activity", "Hiking"].join("\n"));
        }
      });
      expect(shownOf(element)).toEqual([]);
      finishNext([]);
      await flush();
      expect(rowsOf(element, "new")).toEqual(["Hiking"]);
    });

    it("never gives the next file's review its older setup", async () => {
      const element = await opened();
      let finishNext;
      await closedMeanwhile(element, getSetupToReview, {
        holds: LIST,
        // As it was before: Hiking was still there.
        answer: nsRecord({
          ...SETUP,
          activities: [{ ...SETUP.activities[0], Name: "Hiking" }]
        }),
        then: async () => {
          finishNext = slowly(getAnswers);
          await paste(element, ["Activity", "Hiking"].join("\n"));
        }
      });
      finishNext([]);
      await flush();
      expect(rowsOf(element, "new")).toEqual(["Hiking"]);
    });

    it("doesn't say a file of camper choices is one", async () => {
      const element = await openWith("", {
        screenKey: "electives",
        setup: SETUP
      });
      $(element, '[data-id="close"]').click();
      await flush();
      $(element, '[data-id="open"]').click();
      await flush();
      await closedMeanwhile(element, "file", {
        answer: [
          "Camper ID,Child's name,Chug choice 1,Chug choice 2",
          "SYN-1,Maya Fernwood,Archery,Drama"
        ].join("\n")
      });
      expect(shownOf(element)).toEqual([]);
    });
  });

  it("INGEST-1.6: pasted cells keep a file's limits: over 20,000 rows is refused", async () => {
    const element = await opened();
    await paste(
      element,
      ["Activity", ...Array.from({ length: 20001 }, (_, i) => `A${i}`)].join(
        "\n"
      )
    );
    expect($(element, '[data-id="error"]').textContent).toBe(
      "A sheet in that file has too many rows (over 20,000) to import safely. Nothing was imported."
    );
    expect(saveList).not.toHaveBeenCalled();
  });

  it("INGEST-1.6: a paste while a list is in review changes nothing", async () => {
    const element = await opened();
    await paste(element, ["Activity", "Hiking"].join("\n"));
    const event = await paste(element, ["Activity", "Canoeing"].join("\n"));
    expect(event.defaultPrevented).toBe(false);
    expect(rowsOf(element, "new")).toEqual(["Hiking"]);
  });

  it("INGEST-1.6: when the browser won't hand over the clipboard, ⌘V or Ctrl+V is named", async () => {
    navigator.clipboard = {
      readText: jest.fn(() => Promise.reject(new Error("NotAllowedError")))
    };
    const element = await opened();
    $(element, 'button[data-id="paste"]').click();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Shoresh couldn't read what was copied. Paste with ⌘V or Ctrl+V."
    );
  });
});
