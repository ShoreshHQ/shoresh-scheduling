import { createElement } from "lwc";
import { readFileSync } from "fs";
import { join } from "path";
import * as XLSX from "xlsx";
import ImportScreen from "c/importScreen";
import saveSetup from "@salesforce/apex/ImportController.saveSetup";
import getAnswers from "@salesforce/apex/ImportController.getAnswers";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import getImported from "@salesforce/apex/ImportController.getImported";
import getOpenFiles from "@salesforce/apex/ImportController.getOpenFiles";
import getLastYearToReview from "@salesforce/apex/ImportController.getLastYearToReview";
import { answerAsk } from "test-support/ask";
import { buildTerms } from "c/terms";
import { comingIn, withoutHolders } from "../summary";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";

jest.mock(
  "@salesforce/apex/ImportController.saveSetup",
  () => ({ default: jest.fn() }),
  {
    virtual: true
  }
);

jest.mock(
  "@salesforce/apex/ImportController.getAnswers",
  () => ({ default: jest.fn() }),
  {
    virtual: true
  }
);
jest.mock(
  "@salesforce/apex/ImportController.getImported",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/ImportController.getLastYearToReview",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/ImportController.getOpenFiles",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/ImportController.undoImport",
  () => ({ default: jest.fn() }),
  {
    virtual: true
  }
);

const SAMPLES = join(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "docs",
  "samples",
  "import"
);
const SETUP = {
  season: { Id: "se1", Name: "Summer 2027" },
  weeks: [],
  programs: [],
  activities: [],
  locations: []
};

/** A file as the browser hands it over (from the samples, or the text given). */
function file(name, text) {
  const bytes =
    text === undefined
      ? readFileSync(join(SAMPLES, name))
      : Buffer.from(text, "utf8");
  return {
    name,
    text: () => Promise.resolve(bytes.toString("utf8")),
    arrayBuffer: () =>
      Promise.resolve(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength
        )
      )
  };
}

async function render() {
  const element = createElement("c-import-screen", { is: ImportScreen });
  element.setup = nsRecord(SETUP);
  element.terms = buildTerms([]);
  document.body.appendChild(element);
  await flush();
  return element;
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const $$ = (element, selector) => [
  ...element.shadowRoot.querySelectorAll(selector)
];

async function choose(element, names, texts = {}) {
  const input = $(element, 'input[data-id="files"]');
  Object.defineProperty(input, "files", {
    value: names.map((name) => file(name, texts[name])),
    configurable: true
  });
  input.dispatchEvent(new CustomEvent("change"));
  await flush();
}

async function answer(element, cardId, value) {
  const button = $$(element, `[data-card="${cardId}"] button`).find(
    (b) => b.dataset.key === `${cardId}::${value}`
  );
  button.click();
  await flush();
}

/** The first question about similar names (the file's names come first). */
const similarId = (element) =>
  $$(element, "[data-card]").find((c) => c.dataset.card.startsWith("similar|"))
    .dataset.card;

const add = (element) => $(element, 'button[data-id="save"]');

describe("c-import-screen", () => {
  beforeEach(() => {
    window.XLSX = XLSX;
    saveSetup.mockResolvedValue({
      added: {
        Program: 1,
        TimeBlock: 7,
        Division: 2,
        Group: 6,
        Activity: 7,
        FixedActivity: 1,
        RecurringActivity: 2
      },
      changed: {}
    });
  });

  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
    jest.clearAllMocks();
  });

  it("starts with the drop well, and says what it reads", async () => {
    const element = await render();
    const drop = $(element, '[data-id="drop"]');
    expect(drop.textContent).toContain("Drop last year's files");
    expect(drop.textContent).toContain(".xlsx · .xls · .csv");
    // The rail: the way back to Roots and the screen's name; nothing to add yet.
    expect($(element, '[data-id="close"]').getAttribute("aria-label")).toBe(
      "Back to Roots"
    );
    expect($(element, "[data-heading]").textContent.trim()).toBe(
      "Import Last Year"
    );
    expect(add(element)).toBeNull();
    // The hidden file input is hidden from screen readers too, so "Choose Files" is said once
    // (word walk 2026-11-12), and Choose files is its only tab stop.
    const input = $(element, 'input[data-id="files"]');
    expect(input.getAttribute("aria-hidden")).toBe("true");
    expect(input.getAttribute("tabindex")).toBe("-1");
    expect($(element, 'button[data-id="choose"]').textContent.trim()).toBe(
      "Choose Files"
    );
  });

  it("refuses a file it cannot read, and adds nothing", async () => {
    const element = await render();
    const input = $(element, 'input[data-id="files"]');
    Object.defineProperty(input, "files", {
      value: [{ name: "schedule.pdf" }],
      configurable: true
    });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "schedule.pdf: Shoresh reads Excel (.xlsx, .xls), CSV and TSV files. Nothing was imported."
    );
    // Word walk W4: it floats over the page, never moving it, and Close puts it away.
    expect($(element, '[data-id="error"]').parentElement.className).toBe(
      "scheduler-refusal_float"
    );
    $(element, '[data-id="error-close"]').click();
    await flush();
    expect($(element, '[data-id="error"]')).toBeNull();
  });

  // INGEST-1.4
  it("refuses a file over 10 MB before reading it, saves nothing, and reads the next file chosen", async () => {
    const element = await render();
    const big = {
      ...file("big.csv", "Time,Bunk 1\n"),
      size: 10 * 1024 * 1024 + 1
    };
    big.text = jest.fn(big.text);
    const input = $(element, 'input[data-id="files"]');
    Object.defineProperty(input, "files", { value: [big], configurable: true });
    input.dispatchEvent(new CustomEvent("change"));
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "That file is too large to import (over 10 MB). Nothing was imported."
    );
    expect(big.text).not.toHaveBeenCalled();
    expect(saveSetup).not.toHaveBeenCalled();
    // The button went away while the file was read: the cursor is back on it (WCAG 2.4.3).
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );

    const text =
      "Time,Bunk 1,Bunk 2\n9:00-10:00,Relay races,Tug of war\n10:00-11:00,Tug of war,Relay races\n";
    await choose(element, ["field-day.csv"], { "field-day.csv": text });
    expect($(element, '[data-id="error"]')).toBeNull();
  });

  // INGEST-1.5
  it("takes a .tsv as the desktop does, and never a .txt copied from a PDF: a PDF comes in through the AI", async () => {
    const element = await render();
    expect($(element, 'input[data-id="files"]').accept).toBe(
      ".xlsx,.xlsm,.xls,.csv,.tsv"
    );
    await choose(element, ["camp.txt"], { "camp.txt": "Time  Bunk 1\n" });
    expect($(element, '[data-id="error"]').textContent).toBe(
      "camp.txt: Shoresh reads Excel (.xlsx, .xls), CSV and TSV files. Nothing was imported."
    );
    const text =
      "Time\tBunk 1\tBunk 2\n9:00-10:00\tRelay races\tTug of war\n10:00-11:00\tTug of war\tRelay races\n";
    await choose(element, ["field-day.tsv"], { "field-day.tsv": text });
    expect($(element, '[data-id="error"]')).toBeNull();
    expect($(element, '[data-card="oneDay|field-day.tsv"]')).not.toBeNull();
  });

  it("INGEST-4.14: a one-day file naming no day is not refused; it asks which day", async () => {
    const element = await render();
    const text =
      "Time,Bunk 1,Bunk 2\n9:00-10:00,Relay races,Tug of war\n10:00-11:00,Tug of war,Relay races\n";
    await choose(element, ["field-day.csv"], { "field-day.csv": text });
    expect($(element, '[data-id="error"]')).toBeNull();
    const card = $(element, '[data-card="oneDay|field-day.csv"]');
    expect(card.textContent).toContain(
      "This looks like a single-day schedule. Which day is field-day.csv?"
    );
  });

  it("INGEST-4.14: which day can't wait when no other file gives a schedule: Add stays unavailable", async () => {
    const element = await render();
    const text =
      "Time,Bunk 1,Bunk 2\n9:00-10:00,Relay races,Tug of war\n10:00-11:00,Tug of war,Relay races\n";
    await choose(element, ["field-day.csv"], { "field-day.csv": text });
    const save = $(element, '[data-id="save"]');
    expect(!save || save.disabled).toBe(true);
    await answer(element, "oneDay|field-day.csv", "Thursday");
    expect($(element, '[data-id="save"]').disabled).toBe(false);
  });

  it("INGEST-4.14: leaving out the only file goes back to choosing a file", async () => {
    const element = await render();
    const text =
      "Time,Bunk 1,Bunk 2\n9:00-10:00,Relay races,Tug of war\n10:00-11:00,Tug of war,Relay races\n";
    await choose(element, ["field-day.csv"], { "field-day.csv": text });
    await answer(element, "oneDay|field-day.csv", "leaveOut");
    expect($(element, 'input[data-id="files"]')).not.toBeNull();
    expect($(element, '[data-card="oneDay|field-day.csv"]')).toBeNull();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "field-day.csv: left out, so nothing was imported."
    );
  });

  it("a file with no schedule in it is still refused, and says so", async () => {
    const element = await render();
    await choose(element, ["notes.csv"], { "notes.csv": "Bring a hat\n" });
    expect($(element, '[data-id="error"]').textContent).toBe(
      "notes.csv: no schedule Shoresh could read was found. Nothing was imported."
    );
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );
    // Closing it leaves the cursor there, never at the heading (WCAG 2.4.3).
    $(element, '[data-id="error-close"]').focus();
    $(element, '[data-id="error-close"]').click();
    await flush();
    expect(element.shadowRoot.activeElement).toBe(
      $(element, '[data-id="choose"]')
    );
  });

  it.each([
    ["notes.pdf", "hello"],
    ["notes.csv", "Bring a hat"]
  ])(
    "closing a dropped file's refusal goes to Choose a file, though the cursor was on the heading: %s",
    async (name, text) => {
      const element = await render();
      $(element, "[data-heading]").focus();
      const drop = new CustomEvent("drop", { cancelable: true });
      drop.dataTransfer = { files: [file(name, text)] };
      $(element, '[data-id="drop"]').dispatchEvent(drop);
      await flush();
      expect($(element, '[data-id="error"]').textContent).toContain(name);
      $(element, '[data-id="error-close"]').focus();
      $(element, '[data-id="error-close"]').click();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(element.shadowRoot.activeElement.dataset.id).toBe("choose");
    }
  );

  // INGEST-3.11, CORE-6.12
  it("INGEST-3.11: a recurring activity over the camp's fixed Lunch is a row in Needs a look, its answer pre-selected, and Add saves no clash", async () => {
    const element = createElement("c-import-screen", { is: ImportScreen });
    const at = (h, m = 0) => h * 60 * 60000 + m * 60000;
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        {
          program: {
            Id: "p1",
            Name: "Main",
            Monday__c: true,
            Tuesday__c: true,
            Wednesday__c: true,
            Thursday__c: true,
            Friday__c: true
          },
          timeBlocks: [
            ["tb1", "Period 1", at(9), at(9, 45)],
            ["tb2", "Period 2", at(9, 50), at(10, 35)],
            ["tb3", "Lunch", at(11, 30), at(12, 15)],
            ["tb4", "Period 3", at(13), at(13, 45)]
          ].map(([Id, Name, StartTime__c, EndTime__c], i) => ({
            Id,
            Name,
            StartTime__c,
            EndTime__c,
            SortOrder__c: i + 1
          })),
          divisions: [],
          fixedActivities: [
            { Id: "f1", Name: "Lunch", TimeBlock__c: "tb3", Length__c: 1 }
          ],
          recurringActivities: []
        }
      ]
    });
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    await flush();
    // Two weeks: Field day fills each Friday, the Lunch block too.
    const rotation = ["Swim", "Art", "Soccer", "Drama"];
    const texts = {};
    [1, 2].forEach((w) =>
      ["Bunk 1", "Bunk 2"].forEach((g, gi) => {
        const rows = [
          "Period 1 9:00-9:45",
          "Period 2 9:50-10:35",
          "Lunch 11:30-12:15",
          "Period 3 1:00-1:45"
        ].map((b, bi) =>
          [
            b,
            ...[0, 1, 2, 3, 4].map((d) => {
              if (d === 4) return "Field day";
              return bi === 2 ? "Lunch" : rotation[(gi + bi + d) % 4];
            })
          ].join(",")
        );
        texts[`Camp - ${g} - Week ${w}.csv`] = [
          "Time,Monday,Tuesday,Wednesday,Thursday,Friday",
          ...rows
        ].join("\n");
      })
    );
    await choose(element, Object.keys(texts), texts);

    const id = "clash|Main|Field day";
    const row = $(element, `[data-id="questions"] [data-card="${id}"]`);
    expect(row.textContent).toContain(
      "What is “Field day” at Lunch on Friday, where “Lunch” is?"
    );
    // Pre-selected, so not counted as left.
    expect(
      row.querySelector('button[aria-pressed="true"]').textContent.trim()
    ).toContain("A recurring activity, not at Lunch");
    const left = $$(element, '[data-id="questions"] [data-card]').filter((r) =>
      r.querySelector(".corner .scheduler-look-mark")
    );
    expect(left.map((r) => r.dataset.card)).not.toContain(id);

    await answer(element, id, "special");
    expect($(element, '[data-id="not-set-up"]').textContent).toContain(
      "Field day"
    );
    add(element).click();
    await flush();
    await flush();
    const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
    expect(plan.recurringActivities.map((r) => r.name)).not.toContain(
      "Field day"
    );
  });

  // CORE-6.12: the questions are headed Needs a look, and its count drops to nothing as they are answered.
  it("one page: the questions first, then what comes in as counts; Add says how many, then the summary", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);

    // The rail names the file.
    expect($(element, '[data-id="file-name"]').textContent).toContain(
      "maple-grove-2026-all-camp.xlsx"
    );
    // Needs a look: every question on the one page, the file's names first, each marked
    // until it is answered (word walk W3: one phrase).
    const questions = $(element, '[data-id="questions"]');
    expect(questions.querySelector("h3").textContent).toContain("Needs a Look");
    const rows = $$(element, '[data-id="questions"] [data-card]');
    // Library time (all of Juniors on Wednesday) is recurring (rule 7, Greg 2026-10-27), not asked.
    expect(rows.map((r) => r.dataset.card)).toEqual([similarId(element)]);
    expect(questions.querySelector("h3").textContent).toContain("1");
    // What Shoresh chose itself (the program, each bunk's unit) is listed below, changeable,
    // not asked.
    expect(
      $(element, '[data-id="program-choices"] lightning-combobox').value
    ).toBeTruthy();
    expect(
      $$(element, '[data-id="unit-choices"] lightning-combobox')
    ).toHaveLength(6);
    rows.forEach((row) =>
      expect(row.querySelector(".corner .scheduler-look-mark")).not.toBeNull()
    );
    // The file's layout, changeable, in the Files section.
    expect(
      $(
        element,
        'lightning-combobox[data-file="maple-grove-2026-all-camp.xlsx"]'
      ).value
    ).toBe("allCamp");
    // Noted, not set up yet: dashed.
    const noted = $(element, '[data-id="not-set-up"]');
    expect(noted.textContent).toContain("Field day");
    expect(noted.textContent).not.toContain("Chugim");
    expect(noted.querySelector(".chip_dashed")).not.toBeNull();
    // Chugim is read as an elective set (slice E9): said, not asked, with its one escape.
    const electives = $(element, '[data-id="electives"]');
    const chugim = electives.querySelector('[data-card="elective|Chugim"]');
    expect(chugim.textContent).toContain(
      "Read as electives: Tuesday, Period 6, every group."
    );
    // Word walk W4: no instruction ("add them later").
    expect(chugim.textContent).not.toContain("add them later");
    expect(
      chugim.querySelector('button[aria-pressed="true"]').textContent.trim()
    ).toBe("Electives");
    expect(chugim.querySelector(".corner")).toBeNull();

    // INGEST-5.5: Add can keep an open question for later, and says so.
    expect(add(element).disabled).toBe(false);
    expect(add(element).textContent.trim()).toMatch(
      /^Add, 1 Question for Later$/
    );
    await answer(element, similarId(element), "a");
    // Answered: the choice is pressed and raised, and the row loses its mark.
    const similar = $(element, `[data-card="${similarId(element)}"]`);
    const pressed = similar.querySelector('button[aria-pressed="true"]');
    expect(pressed.textContent).toContain("Same: call it");
    expect(pressed.classList).toContain("scheduler-raised");
    expect(similar.querySelector(".corner")).toBeNull();
    // CORE-6.12: a needs-a-look count counts what is left, so it drops to nothing (no "0").
    expect($(element, '[data-id="questions-count"]').textContent).toBe("");

    // Comes in: a count per kind, and Add says the total.
    const tiles = $$(element, "[data-tile]");
    const count = (kind) =>
      Number(
        tiles.find((x) => x.dataset.tile === kind).querySelector("b")
          .textContent
      );
    expect(count("Group")).toBe(6);
    expect(tiles.find((x) => x.dataset.tile === "Group").textContent).toContain(
      "Groups"
    );
    expect(add(element).disabled).toBe(false);
    // The tiles count each kind; one bare number over all of them says nothing (word walk W1).
    expect(add(element).textContent.trim()).toBe("Add");

    const imported = jest.fn();
    element.addEventListener("imported", imported);
    add(element).click();
    await flush();
    await flush();
    const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
    expect(plan.seasonId).toBe("se1");
    expect(plan.groups).toHaveLength(6);
    expect(plan.activities.map((a) => a.name)).not.toContain("Musik");
    expect(imported).toHaveBeenCalled();

    // Done: what was added as counts, Undo and Done on the rail.
    const added = $(element, '[data-id="added"]');
    // No bare total over several kinds: the tiles count each (word walk W1).
    expect(added.querySelector("h3").textContent.trim()).toBe("Added");
    expect(
      added.querySelector('[data-tile="Group"] .slds-assistive-text')
        .textContent
    ).toBe("6 groups");
    expect($(element, '[data-id="noted"]').textContent).toContain("Zoo trip");
    expect($(element, 'button[data-id="continue"]').textContent.trim()).toBe(
      "Done"
    );
    expect($(element, 'button[data-id="save"]')).toBeNull();
  });

  it("each answer and Add use the setup and the camp's words as the screen has them now, not as they were when the files were read", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    // The Activity tile opened into its names, and left open.
    $$(element, "[data-tile]")
      .find((x) => x.dataset.tile === "Activity")
      .click();
    await flush();
    const names = () => $(element, '[data-id="names"]').textContent;
    expect(names()).toContain("Boating");
    // The season changes on another screen, and one of the file's activities is set up there.
    element.setup = nsRecord({
      ...SETUP,
      season: { Id: "se2", Name: "Summer 2027" },
      activities: [{ Id: "a9", Name: "Boating", Length__c: 1 }]
    });
    element.terms = buildTerms([]);
    await answer(element, similarId(element), "a");
    // The answer is worked out with Boating set up: it no longer comes in.
    expect(names()).not.toContain("Boating");
    add(element).click();
    await flush();
    await flush();
    const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
    expect(plan.seasonId).toBe("se2");
    expect(plan.activities.map((a) => a.name)).not.toContain("Boating");
  });

  // CORE-6.33: Import last year saved over a colleague's (or the AI's) change made after the
  // review was opened; only the AI's door compared what it had read.
  describe("CORE-6.33: nothing saved over a change made since the review", () => {
    const CHANGED =
      "Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.";
    // The setup as the server reads it now: Boating is already set up there.
    const readNow = (seen, extra = {}) => ({
      ...nsRecord({
        ...SETUP,
        season: { Id: "se1", Name: "Summer 2027", Camp__c: "c1" },
        activities: [{ Id: "a9", Name: "Boating", Length__c: 1 }],
        ...extra
      }),
      seen
    });
    afterEach(() => {
      getLastYearToReview.mockReset();
      getAnswers.mockReset();
    });
    /** A server answer that waits until let go. */
    const held = () => {
      let release;
      const promise = new Promise((resolve) => {
        release = resolve;
      });
      return { promise, release };
    };
    const names = (element) => {
      $$(element, "[data-tile]")
        .find((x) => x.dataset.tile === "Activity")
        .click();
      return flush().then(() => $(element, '[data-id="names"]').textContent);
    };

    it("CORE-6.33: the review is worked out from the setup it reads with its stamp, the save carries the stamp, and a change since is shown, not saved over", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockResolvedValueOnce(readNow("stamp-2"));
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      const imported = jest.fn();
      element.addEventListener("imported", imported);
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      // Read first, before the answers and earlier imports the review also reads.
      expect(getLastYearToReview).toHaveBeenCalledWith({
        seasonId: "se1",
        campId: undefined
      });
      const readAt = getLastYearToReview.mock.invocationCallOrder[0];
      expect(readAt).toBeLessThan(getAnswers.mock.invocationCallOrder[0]);
      expect(readAt).toBeLessThan(getImported.mock.invocationCallOrder[0]);
      // The page's setup has no Boating; the setup the review read does, so it doesn't come in.
      expect(await names(element)).not.toContain("Boating");
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[0][0].plan).seen).toBe("stamp-1");
      // Refused: said in the import screens' words, the setup read again, the page told.
      expect($(element, '[data-id="error"]').textContent).toBe(
        `Nothing was saved. ${CHANGED}`
      );
      expect(getLastYearToReview).toHaveBeenCalledTimes(2);
      // The camp's remembered answers are read again after the new stamp, never kept from before.
      expect(getAnswers).toHaveBeenCalledTimes(2);
      expect(getAnswers.mock.invocationCallOrder[1]).toBeGreaterThan(
        getLastYearToReview.mock.invocationCallOrder[1]
      );
      expect(imported).toHaveBeenCalled();
      // Still the review, with the answer kept; Add now carries the stamp read again.
      expect(add(element)).not.toBeNull();
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[1][0].plan).seen).toBe("stamp-2");
    });

    it("CORE-6.33: the page reading the season again during a review reads the review's setup again", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1", { activities: [] }))
        .mockResolvedValueOnce(
          readNow("stamp-2", { season: { Id: "se2", Name: "Summer 2028" } })
        );
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      expect(await names(element)).toContain("Boating");
      element.setup = nsRecord({
        ...SETUP,
        season: { Id: "se2", Name: "Summer 2028" }
      });
      await flush();
      await flush();
      expect(getLastYearToReview).toHaveBeenLastCalledWith({
        seasonId: "se2",
        campId: undefined
      });
      expect($(element, '[data-id="names"]').textContent).not.toContain(
        "Boating"
      );
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.seasonId).toBe("se2");
      expect(plan.seen).toBe("stamp-2");
    });

    it("CORE-6.33: Add waits while the review is read again, and the latest read is the one used", async () => {
      const slow = held();
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce(readNow("stamp-3"));
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      expect(add(element).disabled).toBe(false);
      // The page reads the season again twice; the first read answers last.
      element.setup = nsRecord(SETUP);
      await flush();
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect(add(element).disabled).toBe(true);
      slow.release(readNow("stamp-2"));
      await flush();
      await flush();
      expect(add(element).disabled).toBe(false);
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[0][0].plan).seen).toBe("stamp-3");
    });

    it("CORE-6.33: a review read again that can't be read keeps Add waiting, and a refusal says the setup couldn't be read, not that it is shown", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockRejectedValueOnce({ body: { message: "Couldn't open this." } });
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      await flush();
      const said = $(element, '[data-id="error"]').textContent;
      expect(said).toMatch(
        /^Nothing was saved\. This season's setup couldn't be read\./
      );
      expect(said).not.toContain("now shows");
      expect(add(element).disabled).toBe(true);
      expect(saveSetup).toHaveBeenCalledTimes(1);
    });

    it("CORE-6.33: an older read that fails after a newer one succeeded neither holds Add nor says the setup couldn't be read", async () => {
      const slow = held();
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce(readNow("stamp-3"));
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      element.setup = nsRecord(SETUP);
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      slow.release(
        Promise.reject({ body: { message: "Couldn't open this." } })
      );
      await flush();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(add(element).disabled).toBe(false);
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[0][0].plan).seen).toBe("stamp-3");
    });

    it("CORE-6.33: after a refusal whose read failed, the next read that succeeds takes the message away and lets Add go", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockRejectedValueOnce({ body: { message: "Couldn't open this." } })
        .mockResolvedValueOnce(readNow("stamp-2"));
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^Nothing was saved\. This season's setup couldn't be read\./
      );
      expect(add(element).disabled).toBe(true);
      // The page reads the season again, as it does after a refusal: now shown as it is, the
      // refusal is said in its own words again.
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toBe(
        `Nothing was saved. ${CHANGED}`
      );
      expect(add(element).disabled).toBe(false);
    });

    it("CORE-6.33: a setup read that fails after the page handed over another one while the files were read is read again, never left reading", async () => {
      const first = held();
      getLastYearToReview
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(readNow("stamp-2"));
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      element.setup = nsRecord(SETUP);
      first.release(
        Promise.reject({ body: { message: "Couldn't open this." } })
      );
      await flush();
      await flush();
      await flush();
      expect(getLastYearToReview).toHaveBeenCalledTimes(2);
      expect($(element, '[data-id="error"]')).toBeNull();
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[0][0].plan).seen).toBe("stamp-2");
    });

    // A setup the review can't be worked out from: read, but its activities aren't a list.
    const unworkable = (seen) => ({ ...readNow(seen), activities: {} });

    it("CORE-6.33: a review read again that can't be worked out keeps Add waiting, and the next one that can takes its message away", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockResolvedValueOnce(unworkable("stamp-2"))
        .mockResolvedValueOnce(readNow("stamp-3"));
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^This file can't be added yet\./
      );
      expect(add(element).disabled).toBe(true);
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(add(element).disabled).toBe(false);
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[0][0].plan).seen).toBe("stamp-3");
    });

    it("CORE-6.33: after a refusal whose review can't be worked out again, Add waits, and the next good read says the refusal in its own words", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockResolvedValueOnce(unworkable("stamp-2"))
        .mockResolvedValueOnce(readNow("stamp-3"));
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      await flush();
      const said = $(element, '[data-id="error"]').textContent;
      expect(said).toMatch(
        /^Nothing was saved\. This file can't be added yet\./
      );
      expect(said).not.toContain("now shows");
      expect(add(element).disabled).toBe(true);
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toBe(
        `Nothing was saved. ${CHANGED}`
      );
      expect(add(element).disabled).toBe(false);
    });

    it("CORE-6.33: an older read that fails after its setup was read, once a newer read succeeded, neither holds Add nor says anything", async () => {
      const slow = held();
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce(readNow("stamp-3"));
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      // The newer read's answers are read first (the older one waits on its setup), then the
      // older one's, which can't be made sense of.
      getAnswers.mockResolvedValueOnce([]).mockResolvedValueOnce([null]);
      element.setup = nsRecord(SETUP);
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      slow.release(readNow("stamp-2"));
      await flush();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(add(element).disabled).toBe(false);
      add(element).click();
      await flush();
      await flush();
      expect(JSON.parse(saveSetup.mock.calls[0][0].plan).seen).toBe("stamp-3");
    });

    it("CORE-6.33: a refusal while Add waits for a newer read that failed says the setup couldn't be read, never that the review shows it", async () => {
      const slow = held();
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockReturnValueOnce(slow.promise)
        .mockRejectedValueOnce({ body: { message: "Couldn't open this." } });
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      // The refusal's read waits; the page reads the season again meanwhile, and that read fails.
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      slow.release(readNow("stamp-2"));
      await flush();
      await flush();
      const said = $(element, '[data-id="error"]').textContent;
      expect(said).toMatch(
        /^Nothing was saved\. This season's setup couldn't be read\./
      );
      expect(said).not.toContain("now shows");
      expect(add(element).disabled).toBe(true);
    });

    it("CORE-6.33: a refusal the director closed never comes back with a later read", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockResolvedValueOnce(readNow("stamp-2"))
        .mockRejectedValueOnce({ body: { message: "Couldn't open this." } })
        .mockResolvedValueOnce(readNow("stamp-3"));
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toBe(
        `Nothing was saved. ${CHANGED}`
      );
      $(element, '[data-id="error-close"]').click();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      // The page reads the season again and can't; then again and can. No save since.
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^This season's setup couldn't be read\./
      );
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(add(element).disabled).toBe(false);
    });

    it("CORE-6.33: a refusal already said and shown as it is never comes back after a failed read and a good one", async () => {
      getLastYearToReview
        .mockResolvedValueOnce(readNow("stamp-1"))
        .mockResolvedValueOnce(readNow("stamp-2"))
        .mockRejectedValueOnce({ body: { message: "Couldn't open this." } })
        .mockResolvedValueOnce(readNow("stamp-3"));
      saveSetup.mockRejectedValueOnce({ body: { message: CHANGED } });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toBe(
        `Nothing was saved. ${CHANGED}`
      );
      // The page reads the season again and can't; then again and can. No save since.
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^This season's setup couldn't be read\./
      );
      element.setup = nsRecord(SETUP);
      await flush();
      await flush();
      expect($(element, '[data-id="error"]')).toBeNull();
      expect(add(element).disabled).toBe(false);
    });

    it("CORE-6.33: another season chosen while the files are read: the review starts from that season's setup", async () => {
      const first = held();
      getLastYearToReview
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(
          readNow("stamp-2", { season: { Id: "se2", Name: "Summer 2028" } })
        );
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      element.setup = nsRecord({
        ...SETUP,
        season: { Id: "se2", Name: "Summer 2028" }
      });
      first.release(readNow("stamp-1"));
      await flush();
      await flush();
      await flush();
      expect(getLastYearToReview).toHaveBeenLastCalledWith({
        seasonId: "se2",
        campId: undefined
      });
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.seasonId).toBe("se2");
      expect(plan.seen).toBe("stamp-2");
    });

    it("CORE-6.33: a setup that can't be read as the review starts says so, not that the file couldn't be read", async () => {
      getLastYearToReview.mockRejectedValueOnce({
        body: { message: "Couldn't open this. Reload the page." }
      });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const said = $(element, '[data-id="error"]').textContent;
      expect(said).toContain("This season's setup couldn't be read.");
      expect(said).not.toContain("file");
      expect(saveSetup).not.toHaveBeenCalled();
      expect($(element, 'input[data-id="files"]')).not.toBeNull();
    });
  });

  it("electives read from the file: counted in Comes in, and Not electives takes the set away", async () => {
    // One bunk's week, CSV, with a list of choices held on Tuesday Periods 1 and 2.
    const rows = [
      "Time,Monday,Tuesday,Wednesday,Thursday,Friday",
      'Period 1 9:00-9:45,Swim,"Hiking, Fishing, Kayaking",Art,Swim,Art',
      'Period 2 9:50-10:35,Art,"Hiking, Fishing, Kayaking",Swim,Art,Swim'
    ].join("\n");
    const element = await render();
    await choose(element, ["Camp - Bunk 1.csv"], { "Camp - Bunk 1.csv": rows });
    const name = "Electives (Fishing, Hiking, Kayaking)";
    const row = $(
      element,
      `[data-id="electives"] [data-card="elective|${name}"]`
    );
    expect(row.textContent).toContain(
      "Read as electives: Tuesday, Period 1 and Period 2, every group."
    );
    expect(row.textContent).toContain(
      "3 choices proposed: Fishing, Hiking, and Kayaking. Each choice taken as a set across Period 1 and Period 2 on Tuesday."
    );
    // Not a question: nothing in Needs a look is about it.
    expect(
      $$(element, '[data-id="questions"] [data-card]').some((r) =>
        r.dataset.card.startsWith("elective|")
      )
    ).toBe(false);
    const tile = (kind) =>
      $$(element, "[data-tile]").find((x) => x.dataset.tile === kind);
    // The bunk's unit is still open: nothing of it is guessed, so nothing of it comes in yet.
    expect(tile("ElectiveSet")).toBeUndefined();
    $(element, 'lightning-combobox[data-id="division|Bunk 1"]').dispatchEvent(
      new CustomEvent("change", { detail: { value: "Camp" } })
    );
    await flush();
    expect(tile("ElectiveSet").textContent).toContain("1");
    expect(tile("Elective").textContent).toContain("3");
    expect(tile("LinkedChoice").textContent).toContain("3");

    await answer(element, `elective|${name}`, "not");
    const pressed = $(
      element,
      `[data-card="elective|${name}"] button[aria-pressed="true"]`
    );
    expect(pressed.textContent).toContain("Not electives");
    // The cursor stays on the choice pressed.
    expect(element.shadowRoot.activeElement).toBe(pressed);
    expect(tile("ElectiveSet")).toBeUndefined();
    expect(tile("LinkedChoice")).toBeUndefined();
  });

  it("a count opens into its names, and closes again", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    expect($(element, '[data-id="names"]')).toBeNull();
    const groups = $(element, 'button[data-tile="Group"]');
    expect(groups.getAttribute("aria-expanded")).toBe("false");
    groups.click();
    await flush();
    expect(groups.getAttribute("aria-expanded")).toBe("true");
    const names = $(element, '[data-id="names"]');
    expect(names.getAttribute("aria-label")).toBe("Groups");
    expect(names.querySelectorAll("li")).toHaveLength(6);
    groups.click();
    await flush();
    expect($(element, '[data-id="names"]')).toBeNull();
  });

  it("INGEST-5.1: Shoresh read these as: counts that open into lines, one click changes a line and keeps the cursor", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    const section = $(element, '[data-id="read-as"]');
    expect(section.querySelector("h3").textContent).toContain(
      "Shoresh Read These As"
    );
    const tiles = $$(element, "button[data-read-as]");
    expect(tiles.map((t) => t.dataset.readAs)).toEqual(
      expect.arrayContaining(["activity", "fixed"])
    );
    expect($(element, '[data-id="read-as-lines"]')).toBeNull();
    const fixed = $(element, 'button[data-read-as="fixed"]');
    fixed.click();
    await flush();
    expect(fixed.getAttribute("aria-expanded")).toBe("true");
    const row = $(element, '[data-id="read-as-lines"] [data-line]');
    const name = row.querySelector(".n").textContent.trim();
    expect(
      row.querySelector('button[aria-pressed="true"]').textContent.trim()
    ).not.toBe("Activity");
    const toActivity = [...row.querySelectorAll("button")].find(
      (b) => b.textContent.trim() === "Activity"
    );
    const key = toActivity.dataset.key;
    toActivity.click();
    await flush();
    // The line moved to the activities, which opened, and the button pressed keeps the cursor.
    expect(
      $(element, 'button[data-read-as="activity"]').getAttribute(
        "aria-expanded"
      )
    ).toBe("true");
    const moved = $(element, `button[data-key="${key}"]`);
    expect(moved.getAttribute("aria-pressed")).toBe("true");
    expect(element.shadowRoot.activeElement).toBe(moved);
    expect(
      $$(element, '[data-id="read-as-lines"] .n').map((n) =>
        n.textContent.trim()
      )
    ).toContain(name);
  });

  // INGEST-5.11
  it("days by number: each line shows the weekday its number became, and a screen reader hears it said, not an arrow", async () => {
    const element = createElement("c-import-screen", { is: ImportScreen });
    element.setup = nsRecord({
      ...SETUP,
      weeks: [
        {
          Id: "w1",
          Name: "Week 1",
          StartDate__c: "2027-06-28",
          EndDate__c: "2027-07-02"
        }
      ]
    });
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    await flush();
    const text = [
      "Time,Day 1,Day 2,Day 3",
      "9:00-9:45,Swim,Art,Drama",
      "10:00-10:45,Art,Drama,Swim"
    ].join("\n");
    await choose(element, ["Camp - Bunk 1.csv"], { "Camp - Bunk 1.csv": text });
    const tile = $(element, 'button[data-read-as="dayNumbers"]');
    expect(tile.textContent).toContain("3 days by number");
    // Seen: the number once, then its words ("3", "Days by number"), never "3", "3 days by
    // number" (UX pass 2026-11-10); a screen reader hears "3 days by number" once.
    expect(
      [...tile.querySelectorAll('[aria-hidden="true"]')].map((n) =>
        n.textContent.trim()
      )
    ).toEqual(["3", "Days by number"]);
    tile.click();
    await flush();
    const names = $$(element, '[data-id="read-as-lines"] .n');
    expect(
      names.map((n) => n.querySelector('[aria-hidden="true"]').textContent)
    ).toEqual(["Day 1 → Monday", "Day 2 → Tuesday", "Day 3 → Wednesday"]);
    expect(
      names.map((n) => n.querySelector(".slds-assistive-text").textContent)
    ).toEqual(["Day 1 is Monday", "Day 2 is Tuesday", "Day 3 is Wednesday"]);
  });

  describe("review.md: questions for later, and a second import", () => {
    beforeEach(() => {
      saveSetup.mockClear();
      getImported.mockResolvedValue({ untouched: [], inUse: {} });
      getAnswers.mockResolvedValue([]);
    });

    it("INGEST-5.5: Add saves what is settled; the open question is kept with the files, and nothing it decides is guessed", async () => {
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const open = similarId(element);
      // The two names asked about, from the question: "Are “Musik” and “Music” the same …?"
      const title = $(element, `[data-card="${open}"] .n`).textContent;
      const pair = [...title.matchAll(/“([^”]+)”/g)].map((m) => m[1]);
      expect(pair).toHaveLength(2);
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.open).toEqual([
        { key: open, title: expect.stringContaining("the same") }
      ]);
      expect(JSON.parse(plan.fileData).map((f) => f.name)).toEqual([
        "maple-grove-2026-all-camp.xlsx"
      ]);
      // "Neither is added this time" until it is answered: neither name is guessed.
      const names = plan.activities.map((a) => a.name);
      expect(names.length).toBeGreaterThan(0);
      pair.forEach((name) => expect(names).not.toContain(name));
      expect(plan.remember.map((r) => r.key)).not.toContain(open);
      expect(plan.forget).not.toContain(open);
      expect($(element, '[data-id="later"] h3').textContent.trim()).toBe(
        "1 import question left"
      );
    });

    it("INGEST-5.6: answering later opens the same files, asks only what is left, and Add applies it", async () => {
      const first = await render();
      await choose(first, ["maple-grove-2026-all-camp.xlsx"]);
      const open = similarId(first);
      add(first).click();
      await flush();
      await flush();
      const saved = JSON.parse(saveSetup.mock.calls[0][0].plan);
      saveSetup.mockClear();
      document.body.removeChild(first);

      getOpenFiles.mockResolvedValue(saved.fileData);
      const element = await render();
      element.resume("im1");
      await flush();
      await flush();
      expect(getOpenFiles).toHaveBeenCalledWith({ importId: "im1" });
      // CORE-6.33: the import's files are read after the setup's stamp, as the rest of the review is.
      expect(getOpenFiles.mock.invocationCallOrder[0]).toBeGreaterThan(
        getLastYearToReview.mock.invocationCallOrder.at(-1)
      );
      expect(
        $$(element, '[data-id="questions"] [data-card]').map(
          (r) => r.dataset.card
        )
      ).toEqual([open]);
      await answer(element, open, "a");
      expect(add(element).textContent.trim()).not.toMatch(/for later/);
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.open).toEqual([]);
      expect(plan.fileData).toBeUndefined();
      expect(plan.remember).toContainEqual(
        expect.objectContaining({ key: open, answer: "a" })
      );
    });

    it("INGEST-5.5: Add says how many questions wait; the tiles count what comes in (word walk W1)", async () => {
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      expect($$(element, "[data-tile]").length).toBeGreaterThan(0);
      expect(add(element).textContent.trim()).toBe("Add, 1 Question for Later");
    });

    it("INGEST-5.5 and 5.7: after Add, questions that did not fit and updates left as they were are said", async () => {
      saveSetup.mockResolvedValue({
        added: { Activity: 1 },
        changed: {},
        removed: {},
        leftAsIs: ["Swim"],
        openNotKept: 12
      });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      add(element).click();
      await flush();
      await flush();
      expect($(element, '[data-id="left-as-is"]').textContent).toContain(
        "Swim was changed since you opened the files; it was left as it is."
      );
      expect($(element, '[data-id="not-kept"]').textContent).toBe(
        "12 more questions will be asked next time you import these files."
      );
    });

    // WEEK-2.7
    it("after Add, says how the weeks followed a program's new days, or why they couldn't", async () => {
      saveSetup.mockResolvedValue({
        added: {},
        changed: { Program: 1, Week: 2 },
        removed: {},
        leftAsIs: [],
        openNotKept: 0,
        weeksFollowed: "Week 1 and Week 2 now run Monday to Saturday."
      });
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      add(element).click();
      await flush();
      await flush();
      expect($(element, '[data-id="weeks-followed"]').textContent.trim()).toBe(
        "Week 1 and Week 2 now run Monday to Saturday."
      );
    });

    it("INGEST-5.8: says when what earlier imports brought in couldn't be read, and still opens the review", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      getImported.mockRejectedValue(new Error("timed out"));
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^What earlier imports brought in couldn't be read\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect(similarId(element)).toBeTruthy();
      console.error.mockRestore();
    });

    it("INGEST-5.8: Remove says the cells it also takes out of a superseded imported week", async () => {
      getImported.mockResolvedValue({
        untouched: ["a2"],
        inUse: {},
        versionUses: {
          a2: [
            {
              scheduleId: "s0",
              dayId: "sd0",
              programId: "p1",
              weekId: "w1",
              name: "last import's Week 1"
            }
          ]
        }
      });
      const element = createElement("c-import-screen", { is: ImportScreen });
      element.setup = nsRecord({
        ...SETUP,
        weeks: [
          {
            Id: "w1",
            Name: "Week 1",
            StartDate__c: "2027-06-28",
            EndDate__c: "2027-07-02"
          }
        ],
        programs: [
          {
            program: {
              Id: "p1",
              Name: "Main",
              Monday__c: true,
              Tuesday__c: true,
              Wednesday__c: true,
              Thursday__c: true,
              Friday__c: true
            },
            timeBlocks: [],
            divisions: [],
            fixedActivities: [],
            recurringActivities: []
          }
        ],
        activities: [{ Id: "a2", Name: "Arhcery", Length__c: 1 }]
      });
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      await flush();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const row = $(element, '[data-id="missing"] [data-missing]');
      expect(row.textContent).toContain("Arhcery");
      expect(row.textContent).toContain(
        "also taken out of last import's Week 1"
      );
      expect(row.querySelectorAll("button")).toHaveLength(2);
    });

    it("INGEST-5.8: something still uses it: kept with why, no Remove", async () => {
      getImported.mockResolvedValue({
        untouched: ["a2"],
        inUse: { a2: "Pottery is Swim's rain plan" }
      });
      const element = createElement("c-import-screen", { is: ImportScreen });
      element.setup = nsRecord({
        ...SETUP,
        activities: [{ Id: "a2", Name: "Pottery", Length__c: 1 }]
      });
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      await flush();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const row = $(element, '[data-id="missing"] [data-missing]');
      expect(row.textContent).toContain(
        "Pottery is Swim's rain plan, so it stays"
      );
      expect(row.querySelectorAll("button")).toHaveLength(0);
    });

    it("INGEST-5.8: what an earlier import brought in and these files lack: Keep pressed, Remove one click, sent with Add", async () => {
      getImported.mockResolvedValue({ untouched: ["a2"], inUse: {} });
      saveSetup.mockResolvedValue({
        added: {},
        changed: {},
        removed: { Activity: 1 }
      });
      const element = createElement("c-import-screen", { is: ImportScreen });
      element.setup = nsRecord({
        ...SETUP,
        activities: [{ Id: "a2", Name: "Pottery", Length__c: 1 }]
      });
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      await flush();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const row = $(element, '[data-id="missing"] [data-missing]');
      expect(row.textContent).toContain("Pottery");
      expect(
        row.querySelector('button[aria-pressed="true"]').textContent.trim()
      ).toBe("Keep");
      // Each button names its item: a screen reader's list has one Remove a row (WCAG 2.4.6).
      expect(
        [...row.querySelectorAll("button")].map((b) =>
          b.getAttribute("aria-label")
        )
      ).toEqual(["Keep Pottery", "Remove Pottery"]);
      const remove = [...row.querySelectorAll("button")].find(
        (b) => b.textContent.trim() === "Remove"
      );
      remove.click();
      await flush();
      const pressed = $(
        element,
        '[data-id="missing"] button[aria-pressed="true"]'
      );
      expect(pressed.textContent.trim()).toBe("Remove");
      expect(element.shadowRoot.activeElement).toBe(pressed);
      await answer(element, similarId(element), "a");
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.removals).toEqual([{ id: "a2", name: "Pottery" }]);
      expect($(element, '[data-id="removed"]').textContent).toContain("1");
      // Nothing was added, so no "Added" stands with nothing under it; the cursor is on the heading.
      expect($(element, '[data-id="added"]')).toBeNull();
      expect(element.shadowRoot.activeElement).toBe(
        $(element, "[data-heading]")
      );
    });
  });

  it("keeps the cursor on the way: the first question, the choice pressed, Add, then the summary; and says what happens", async () => {
    const focused = [];
    const spy = jest
      .spyOn(HTMLElement.prototype, "focus")
      .mockImplementation(function record() {
        focused.push(this);
      });
    try {
      const element = await render();
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const status = () => $(element, '[data-id="status"]');
      expect(status().getAttribute("role")).toBe("status");
      // The files read: to the first question's first choice.
      expect(focused.pop().closest("[data-card]").dataset.card).toBe(
        similarId(element)
      );
      // A choice keeps the cursor: it stays, pressed.
      await answer(element, similarId(element), "a");
      const kept = focused.pop();
      expect(kept.dataset.key).toBe(`${similarId(element)}::a`);
      expect(kept.getAttribute("aria-pressed")).toBe("true");
      // Another choice in the same row changes the answer.
      await answer(element, similarId(element), "b");
      expect(focused.pop().dataset.key).toBe(`${similarId(element)}::b`);
      add(element).click();
      await flush();
      await flush();
      expect(focused.pop().dataset.id).toBe("done");
      expect(status().textContent.trim()).toBe(
        "Imported from maple-grove-2026-all-camp.xlsx."
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("is accessible at each step: the drop well, the one page, and done", async () => {
    const element = await render();
    await expect(element).toBeAccessible();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    $(element, 'button[data-tile="Group"]').click();
    await flush();
    await expect(element).toBeAccessible();
    await answer(element, similarId(element), "a");
    add(element).click();
    await flush();
    await flush();
    await expect(element).toBeAccessible();
  });

  it("puts the cursor on its heading when the page opens it", async () => {
    const element = await render();
    element.focusHeading();
    expect(element.shadowRoot.activeElement).toBe($(element, "[data-heading]"));
  });

  it("Start again goes back to the drop well, with nothing kept", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    $(element, 'button[data-id="start-again"]').click();
    await flush();
    expect($(element, '[data-id="drop"]')).not.toBeNull();
    expect($(element, "[data-card]")).toBeNull();
    expect($(element, '[data-id="file-name"]')).toBeNull();
  });

  it("lists what was left out for now after saving", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    await answer(element, similarId(element), "leaveOut");
    add(element).click();
    await flush();
    await flush();
    const leftOut = $(element, '[data-id="left-out"]').textContent;
    expect(leftOut).toContain("Music and Musik");
  });

  it("asks which file is right where two files disagree", async () => {
    const element = await render();
    await choose(element, [
      "maple-grove-2026-all-camp.xlsx",
      "Maple Grove 2026 - Bunk 3.csv"
    ]);
    expect($(element, '[data-id="file-name"]').textContent).toContain("+ 1");
    const card = $$(element, "[data-card]").find((c) =>
      c.dataset.card.startsWith("cross|")
    );
    expect(card.textContent).toContain(
      "The files disagree about Bunk 3, Tuesday, Period 2. Which is right?"
    );
  });

  it("shows a save the server refused, and stays on the page", async () => {
    saveSetup.mockRejectedValue({
      body: { message: "Two things at Lunch for Bunk 1." }
    });
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    await answer(element, similarId(element), "a");
    add(element).click();
    await flush();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Nothing was saved. Two things at Lunch for Bunk 1."
    );
    expect(add(element)).not.toBeNull();
  });

  it("INGEST-1.9: never says nothing was saved when the save's outcome is unknown", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    saveSetup.mockRejectedValue(new Error("timed out"));
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    await answer(element, similarId(element), "a");
    add(element).click();
    await flush();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toMatch(
      /^Shoresh can't tell whether the import was saved\. Look at Roots before adding these files again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
    );
    console.error.mockRestore();
  });

  it("INGEST-1.9: a save Shoresh's server answered with its support code saved nothing, and says so", async () => {
    saveSetup.mockRejectedValue({
      body: {
        message: "Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
      }
    });
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    await answer(element, similarId(element), "a");
    add(element).click();
    await flush();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toBe(
      "Nothing was saved. Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
    );
  });

  it("INGEST-1.9: a save Salesforce's limit stopped saved nothing, and says so", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    saveSetup.mockRejectedValue({
      body: {
        exceptionType: "System.LimitException",
        message: "Apex CPU time limit exceeded"
      }
    });
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    await answer(element, similarId(element), "a");
    add(element).click();
    await flush();
    await flush();
    expect($(element, '[data-id="error"]').textContent).toMatch(
      /^Nothing was saved\. This camp is bigger than Salesforce lets Shoresh handle in one go/
    );
    console.error.mockRestore();
  });

  it("a choice's reason is in its words for screen readers and its tooltip", async () => {
    const element = await render();
    await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
    const id = similarId(element);
    const leave = $(
      element,
      `[data-card="${id}"] button[data-key="${id}::leaveOut"]`
    );
    expect(leave.getAttribute("title")).toBe("Neither is added this time.");
    expect(leave.querySelector(".slds-assistive-text").textContent).toContain(
      "Neither is added this time."
    );
  });

  it("INGEST-5.5: an open division choice can wait for later, and its bunk is not guessed", async () => {
    const element = createElement("c-import-screen", { is: ImportScreen });
    element.setup = nsRecord({
      ...SETUP,
      programs: [
        {
          program: {
            Id: "p1",
            Name: "Main",
            Monday__c: true,
            Tuesday__c: true,
            Wednesday__c: true,
            Thursday__c: true,
            Friday__c: true
          },
          timeBlocks: [],
          divisions: [
            { division: { Id: "d1", Name: "Juniors" }, groups: [] },
            { division: { Id: "d2", Name: "Seniors" }, groups: [] }
          ],
          fixedActivities: [],
          recurringActivities: []
        }
      ]
    });
    element.terms = buildTerms([]);
    document.body.appendChild(element);
    await flush();
    await choose(element, ["Maple Grove 2026 - Bunk 1.csv"]);
    const choice = $(element, 'lightning-combobox[data-id="division|Bunk 1"]');
    expect(choice.value).toBeNull();
    // The dropdown sits in its question's row, marked until it is chosen.
    const row = choice.closest("[data-card]");
    expect(row.querySelector(".corner")).not.toBeNull();
    expect(add(element).disabled).toBe(false);
    expect(add(element).textContent.trim()).toMatch(/, 1 Question for Later$/);
    // Bunk 1's unit is open: Bunk 1 does not come in.
    expect($(element, 'button[data-tile="Group"]')).toBeNull();
  });

  it("INGEST-5.5: while a question waits, the review never promises a week or version the save won't add", async () => {
    const program = (divisions) => ({
      program: {
        Id: "p1",
        Name: "Main",
        Monday__c: true,
        Tuesday__c: true,
        Wednesday__c: true,
        Thursday__c: true,
        Friday__c: true
      },
      timeBlocks: [],
      divisions,
      fixedActivities: [],
      recurringActivities: []
    });
    const dated = {
      ...SETUP,
      season: {
        Id: "se1",
        Name: "Summer 2027",
        StartDate__c: "2027-06-28",
        EndDate__c: "2027-07-02"
      }
    };
    const review = async (divisions) => {
      const element = createElement("c-import-screen", { is: ImportScreen });
      element.setup = nsRecord({ ...dated, programs: [program(divisions)] });
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      await flush();
      await choose(element, ["Maple Grove 2026 - Bunk 1.csv"]);
      return element.shadowRoot.textContent;
    };
    // Bunk 1's division waits: Add saves no week from it, so none is promised.
    const waiting = await review([
      { division: { Id: "d1", Name: "Juniors" }, groups: [] },
      { division: { Id: "d2", Name: "Seniors" }, groups: [] }
    ]);
    expect(waiting).toMatch(/1 Question for Later/);
    expect(waiting).not.toMatch(/added from its dates/);
    expect(waiting).not.toMatch(/Kept as a version/);
  });

  describe("part 2: version, remembered answers, undo", () => {
    const WITH_WEEK = {
      ...SETUP,
      season: { Id: "se1", Name: "Summer 2027", Camp__c: "c1" },
      weeks: [
        {
          Id: "w1",
          Name: "Week 1",
          StartDate__c: "2027-06-28",
          EndDate__c: "2027-07-02"
        }
      ]
    };

    async function renderWith(setup) {
      const element = createElement("c-import-screen", { is: ImportScreen });
      element.setup = nsRecord(setup);
      element.terms = buildTerms([]);
      document.body.appendChild(element);
      await flush();
      return element;
    }

    // Architecture review 2026-11-30 part 2 (N10): every question was asked again with no word.
    it("CORE-6.1: says when the camp's earlier answers couldn't be read, and still opens the review", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      getAnswers.mockRejectedValue(new Error("timed out"));
      const element = await renderWith(WITH_WEEK);
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      expect($(element, '[data-id="error"]').textContent).toMatch(
        /^Earlier answers couldn't be read, so every question is asked\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/
      );
      expect(similarId(element)).toBeTruthy();
      console.error.mockRestore();
    });

    // MEMO-6.1
    it("answers from an earlier import are filled in, marked remembered, and can be changed", async () => {
      const music = "similar|activity|music|musik|Music|Musik";
      getAnswers.mockResolvedValue([
        {
          key: music,
          answer: "a",
          byYou: true,
          byName: "Greg",
          answeredOn: "2026-07-03"
        }
      ]);
      const element = await renderWith(WITH_WEEK);
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      expect(getAnswers).toHaveBeenCalledWith({ campId: "c1" });
      const similar = $(element, `[data-card="${music}"]`);
      expect(similar.querySelector(".tag").textContent).toBe(
        "Answered as before · Jul 3"
      );
      expect(similar.querySelector(".corner")).toBeNull();
      // Changed by pressing another choice in the row: no longer the remembered one.
      await answer(element, music, "b");
      expect($(element, `[data-card="${music}"]`).textContent).not.toContain(
        "Answered as before"
      );
      expect(add(element).disabled).toBe(false);
      expect(add(element).textContent.trim()).toBe("Add");
    });

    // MEMO-6.5, MEMO-6.6, MEMO-3.2
    it("a pattern in earlier answers suggests one: marked, still asked, and saved as followed", async () => {
      const music = "similar|activity|music|musik|Music|Musik";
      const earlier = (key, day, byYou, byName) => ({
        key,
        answer: "a",
        byYou,
        byName,
        answeredOn: day,
        savedAt: `${day}T12:00:00.000Z`,
        shape: "file"
      });
      getAnswers.mockResolvedValue([
        earlier(
          "similar|activity|potery|pottery|Potery|Pottery",
          "2026-07-03",
          true,
          "Greg"
        ),
        earlier(
          "similar|activity|archary|archery|Archary|Archery",
          "2026-07-10",
          false,
          "Dana"
        )
      ]);
      const element = await renderWith(WITH_WEEK);
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      const card = $(element, `[data-card="${music}"]`);
      expect(card.querySelector('[data-id="suggested"]').textContent).toBe(
        "Suggested from answers for “Archary” / “Archery” and “Potery” / “Pottery” (Dana's Jul 10, yours Jul 3)"
      );
      // Marked, not chosen: the question is still open, nothing pressed.
      expect(card.querySelector(".corner")).not.toBeNull();
      expect(card.querySelector(".choice_suggested")).not.toBeNull();
      expect(
        [...card.querySelectorAll("button")].filter(
          (b) => b.getAttribute("aria-pressed") === "true"
        )
      ).toHaveLength(0);
      const suggested = card
        .querySelector(".choice_suggested")
        .dataset.key.split("::")[1];
      await answer(element, music, suggested);
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.remember).toContainEqual({
        key: music,
        answer: suggested,
        shape: "file",
        suggested: true
      });
    });

    // MEMO-5.1
    describe("a steady fixed-activity pattern fills in on its own", () => {
      const spec = "kind|Specialty 4";
      const earlier = (n, day, extra = {}) => ({
        key: `kind|Specialty ${n}`,
        answer: "fixed",
        byYou: true,
        byName: "Greg",
        answeredOn: day,
        savedAt: `${day}T12:00:00.000Z`,
        shape: "scattered|everyone|one",
        fromSuggestion: false,
        ...extra
      });
      const steady = [
        earlier(1, "2026-07-03"),
        earlier(2, "2026-07-03", { fromSuggestion: true }),
        earlier(3, "2026-07-10", { fromSuggestion: true })
      ];
      const open = async (rows) => {
        getAnswers.mockResolvedValue(rows);
        const element = await renderWith(WITH_WEEK);
        const day = (bunk2) =>
          [
            "Time,Bunk 1,Bunk 2",
            "9:00-9:45,Specialty 4,Specialty 4",
            "10:00-10:45,Lunch,Lunch",
            `11:00-11:45,Swim,${bunk2}`
          ].join("\n");
        await choose(element, ["Monday.csv", "Tuesday.csv"], {
          "Monday.csv": day("Swim"),
          "Tuesday.csv": day("Specialty 4")
        });
        return element;
      };
      const pressed = (element) =>
        [...$(element, `[data-card="${spec}"]`).querySelectorAll("button")]
          .filter((b) => b.getAttribute("aria-pressed") === "true")
          .map((b) => b.dataset.key);
      const saved = async (element) => {
        add(element).click();
        await flush();
        await flush();
        return JSON.parse(saveSetup.mock.calls[0][0].plan);
      };

      it("is listed as Auto-applied with whose answers and when, and is not saved as anyone's answer", async () => {
        const element = await open(steady);
        const section = $(element, '[data-id="auto"]');
        expect(section.querySelector(".scheduler-num").textContent).toBe("1");
        const row = section.querySelector(`[data-auto="${spec}"]`);
        expect(row.textContent).toContain("A fixed activity");
        expect(row.querySelector(".tag").textContent).toBe(
          "Auto-applied from your answers for Specialty 1, Specialty 2 and Specialty 3 on Jul 10 and Jul 3"
        );
        expect(pressed(element)).toEqual([`${spec}::fixed`]);
        expect(
          $(element, `[data-card="${spec}"] [data-id="auto-note"]`)
        ).not.toBeNull();
        await expect(element).toBeAccessible();
        const plan = await saved(element);
        expect(plan.remember.map((r) => r.key)).not.toContain(spec);
        // MEMO-7.5: sent apart, so the history can say it was auto-applied in this import.
        expect(plan.autoApplied).toEqual([{ key: spec, answer: "fixed" }]);
      });

      it("Undo asks the question again, and it is not filled in again in this import", async () => {
        const element = await open(steady);
        $(element, `[data-auto="${spec}"] button`).click();
        await flush();
        expect($(element, '[data-id="auto"]')).toBeNull();
        expect(pressed(element)).toEqual([]);
        expect(
          $(element, `[data-card="${spec}"] [data-id="suggested"]`)
        ).not.toBeNull();
        // Answered by a person now: theirs, and saved as theirs.
        await answer(element, spec, "activity");
        await answer(element, spec, "fixed");
        expect($(element, '[data-id="auto"]')).toBeNull();
        const plan = await saved(element);
        expect(plan.remember).toContainEqual(
          expect.objectContaining({ key: spec, answer: "fixed" })
        );
        expect(plan.autoApplied).toEqual([]);
      });

      it("is marked Auto-applied where it comes in, never as simply read", async () => {
        const element = await open(steady);
        const tile = [
          ...element.shadowRoot.querySelectorAll("[data-tile]")
        ].find((t) => t.querySelector('[data-id="auto-mark"]'));
        expect(tile.querySelector('[data-id="auto-mark"]').textContent).toBe(
          "1 auto-applied"
        );
        expect(tile.querySelector(".slds-assistive-text").textContent).toMatch(
          /, 1 auto-applied$/
        );
        tile.click();
        await flush();
        const name = [
          ...element.shadowRoot.querySelectorAll('[data-id="names"] li')
        ].find((li) => li.textContent.includes("Specialty 4"));
        expect(name.querySelector('[data-id="auto-mark"]').textContent).toBe(
          "Auto-applied"
        );
        // Not among what Shoresh read without asking.
        const readAs = $(element, '[data-id="read-as"]');
        expect(readAs ? readAs.textContent : "").not.toContain("Specialty 4");
      });

      it("names each Undo, and says when answers are auto-applied and undone", async () => {
        const element = await open(steady);
        const status = () =>
          $(element, '[data-id="status"]').textContent.trim();
        expect(status()).toBe("1 answer auto-applied from earlier answers.");
        const undo = $(element, `[data-auto="${spec}"] button`);
        expect(undo.getAttribute("aria-label")).toBe("Undo Specialty 4");
        undo.click();
        await flush();
        expect(status()).toBe("Undone: Specialty 4. Asked again.");
      });

      it("Undo leaves no auto-applied answer hidden", async () => {
        const element = await open(steady);
        $(element, '[data-id="undo-auto"]').click();
        await flush();
        const plan = await saved(element);
        // Asked again and left open: nothing of it saved as answered.
        expect(plan.remember.map((r) => r.key)).not.toContain(spec);
        expect(plan.open.map((o) => o.key)).toContain(spec);
      });

      it("Undo for this import undoes them all", async () => {
        const element = await open(steady);
        $(element, '[data-id="undo-auto"]').click();
        await flush();
        expect($(element, '[data-id="auto"]')).toBeNull();
        expect(pressed(element)).toEqual([]);
      });

      it("a changed answer is the person's own, no longer listed", async () => {
        const element = await open(steady);
        await answer(element, spec, "recurring");
        expect($(element, '[data-id="auto"]')).toBeNull();
        const plan = await saved(element);
        expect(plan.remember).toContainEqual(
          expect.objectContaining({ key: spec, answer: "recurring" })
        );
      });

      it("only a steady fixed-activity pattern: a recurring one is suggested and still asks", async () => {
        const element = await open(
          steady.map((r) => ({ ...r, answer: "recurring" }))
        );
        expect($(element, '[data-id="auto"]')).toBeNull();
        expect(pressed(element)).toEqual([]);
        expect(
          $(element, `[data-card="${spec}"] [data-id="suggested"]`)
        ).not.toBeNull();
      });
    });

    // INGEST-3.10, MEMO-6.9: a common camp name's usual kind, on a question already asked.
    it("INGEST-3.10 / MEMO-6.9: a camp word is a suggestion on the card the grid asks, marked, not chosen", async () => {
      getAnswers.mockResolvedValue([]);
      const element = await renderWith(WITH_WEEK);
      const day = (bunk2) =>
        [
          "Time,Bunk 1,Bunk 2",
          "9:00-9:45,Gaga,Gaga",
          "10:00-10:45,Lunch,Lunch",
          `11:00-11:45,Swim,${bunk2}`
        ].join("\n");
      await choose(element, ["Monday.csv", "Tuesday.csv"], {
        "Monday.csv": day("Swim"),
        "Tuesday.csv": day("Gaga")
      });
      const spec = "kind|Gaga";
      const card = $(element, `[data-card="${spec}"]`);
      expect(card).not.toBeNull();
      expect(card.querySelector('[data-id="suggested"]').textContent).toBe(
        "Suggested from what Shoresh already knew"
      );
      const marked = card.querySelector(".choice_suggested");
      expect(marked.dataset.key).toBe(`${spec}::activity`);
      // Marked, never chosen: nothing pressed, and the card still needs an answer.
      expect(
        [...card.querySelectorAll("button")].filter(
          (b) => b.getAttribute("aria-pressed") === "true"
        )
      ).toEqual([]);
      expect($(element, '[data-id="auto"]')).toBeNull();
      await expect(element).toBeAccessible();
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.open.map((o) => o.key)).toContain(spec);
      expect(plan.remember.map((r) => r.key)).not.toContain(spec);
      expect(plan.autoApplied).toEqual([]);
    });

    it("a place ticked at an earlier import is ticked again and marked remembered", async () => {
      getAnswers.mockResolvedValue([
        {
          key: "place|Pool",
          answer: "add",
          byYou: false,
          byName: "",
          answeredOn: "2026-10-26"
        }
      ]);
      const element = await renderWith(WITH_WEEK);
      const rows = [
        "Time,Bunk 1,Bunk 2",
        "9:00-9:45,Swim @ Pool,Art @ Art room",
        "12:00-12:45,Lunch,Lunch"
      ].join("\n");
      await choose(element, ["Monday.csv", "Tuesday.csv"], {
        "Monday.csv": rows,
        "Tuesday.csv": rows
      });
      const pool = $(element, '[data-place="place|Pool"]');
      expect(pool.querySelector("lightning-input").checked).toBe(true);
      expect(pool.querySelector(".tag").textContent).toBe(
        "Answered as before · a former user, Oct 26"
      );
      const artRoom = $(element, '[data-place="place|Art room"]');
      expect(artRoom.querySelector("lightning-input").checked).toBe(false);
      expect(artRoom.textContent).not.toContain("Answered as before");
      // Headed in the camp's word, with what it was named with in plain text: no help icon.
      const places = $(element, '[data-id="places"]');
      expect(places.querySelector("h3").textContent.trim()).toBe("Locations");
      expect(pool.querySelector("lightning-input").fieldLevelHelp).toBeFalsy();
      expect(pool.textContent).toContain("Swim");
      expect(places.querySelector("p")).toBeNull();
    });

    it("INGEST-2.27: a place unticked is remembered as left out", async () => {
      getAnswers.mockResolvedValue([{ key: "place|Pool", answer: "add" }]);
      const element = await renderWith(WITH_WEEK);
      const rows = [
        "Time,Bunk 1,Bunk 2",
        "9:00-9:45,Swim @ Pool,Art",
        "12:00-12:45,Lunch,Lunch"
      ].join("\n");
      await choose(element, ["Monday.csv", "Tuesday.csv"], {
        "Monday.csv": rows,
        "Tuesday.csv": rows
      });
      const box = $(element, '[data-place="place|Pool"] lightning-input');
      expect(box.checked).toBe(true);
      box.checked = false;
      box.dispatchEvent(new CustomEvent("change"));
      await flush();
      add(element).click();
      await flush();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.remember).toContainEqual({
        key: "place|Pool",
        answer: "leave"
      });
    });

    it("INGEST-2.33: an activity at two places ticked is asked its usual one, none until picked", async () => {
      getAnswers.mockResolvedValue([]);
      const element = await renderWith(WITH_WEEK);
      const rows = [
        "Time,Bunk 1,Bunk 2",
        "9:00-9:45,Swim @ Pool,Art",
        "10:00-10:45,Art,Swim @ Lake",
        "12:00-12:45,Lunch,Lunch"
      ].join("\n");
      await choose(element, ["Monday.csv", "Tuesday.csv"], {
        "Monday.csv": rows,
        "Tuesday.csv": rows
      });
      expect($(element, '[data-card="usualPlace|Swim"]')).toBeNull();
      const tick = (id) => {
        const box = $(element, `[data-place="${id}"] lightning-input`);
        expect(box.checked).toBe(false);
        box.checked = true;
        box.dispatchEvent(new CustomEvent("change"));
      };
      tick("place|Pool");
      await flush();
      tick("place|Lake");
      await flush();
      const row = $(element, '[data-card="usualPlace|Swim"]');
      expect(row.textContent).toContain("Swim");
      const pressed = [...row.querySelectorAll("button")].filter(
        (b) => b.getAttribute("aria-pressed") === "true"
      );
      expect(pressed.map((b) => b.textContent.trim())).toEqual([
        "No usual location"
      ]);
    });

    it("a place deleted before is not brought back silently: it is listed with Bring back", async () => {
      // Deleted on the Locations screen after an earlier import that ticked it.
      getAnswers.mockResolvedValue([
        { key: "place|Pool", answer: "add" },
        { key: "deleted|Location||Pool", answer: "deleted" }
      ]);
      const element = await renderWith(WITH_WEEK);
      const rows = [
        "Time,Bunk 1,Bunk 2",
        "9:00-9:45,Swim @ Pool,Art @ Art room",
        "12:00-12:45,Lunch,Lunch"
      ].join("\n");
      await choose(element, ["Monday.csv", "Tuesday.csv"], {
        "Monday.csv": rows,
        "Tuesday.csv": rows
      });
      expect($(element, '[data-place="place|Pool"]')).toBeNull();
      const deleted = $(element, '[data-id="not-set-up"]');
      expect(deleted.querySelector("h3").textContent).toContain(
        "Not Set Up Yet"
      );
      const row = deleted.querySelector(
        '[data-deleted="deleted|Location||Pool"]'
      );
      expect(row.textContent).toContain("Deleted before: Pool");
      expect(row.textContent).toContain("location");
      const button = row.querySelector("button");
      expect(button.getAttribute("aria-label")).toBe(
        "Bring Back Pool, location"
      );
      button.click();
      await flush();
      expect($(element, "[data-deleted]")).toBeNull();
      const pool = $(element, '[data-place="place|Pool"]');
      expect(pool.querySelector("lightning-input").checked).toBe(true);
    });

    it("Bring back keeps the cursor on the way: the next Bring back, then the question it opens", async () => {
      const focused = [];
      const spy = jest
        .spyOn(HTMLElement.prototype, "focus")
        .mockImplementation(function record() {
          focused.push(this);
        });
      try {
        getAnswers.mockResolvedValue([
          { key: "deleted|Location||Pool", answer: "deleted" },
          { key: "deleted|Group|Main|Bunk 2", answer: "deleted" },
          { key: "deleted|Activity||Art", answer: "deleted" }
        ]);
        const element = await renderWith({
          ...WITH_WEEK,
          programs: [
            {
              program: {
                Id: "p1",
                Name: "Main",
                Monday__c: true,
                Tuesday__c: true,
                Wednesday__c: true,
                Thursday__c: true,
                Friday__c: true
              },
              timeBlocks: [],
              divisions: [
                {
                  division: { Id: "d1", Name: "Juniors" },
                  groups: [{ Id: "g1", Name: "Bunk 1" }]
                },
                { division: { Id: "d2", Name: "Seniors" }, groups: [] }
              ],
              fixedActivities: [],
              recurringActivities: []
            }
          ]
        });
        const rows = [
          "Time,Bunk 1,Bunk 2",
          "9:00-9:45,Swim @ Pool,Art",
          "10:00-10:45,Art,Swim @ Pool",
          "12:00-12:45,Lunch,Lunch"
        ].join("\n");
        await choose(element, ["Monday.csv", "Tuesday.csv"], {
          "Monday.csv": rows,
          "Tuesday.csv": rows
        });
        const bringBack = (key) => $(element, `[data-deleted="${key}"] button`);
        // The clicked button is gone with the item (WCAG 2.4.3). The last one: the one before it.
        bringBack("deleted|Location||Pool").click();
        await flush();
        expect(focused.pop()).toBe(bringBack("deleted|Group|Main|Bunk 2"));
        // Art comes back as an activity, with nothing to ask: on to the next Bring back.
        bringBack("deleted|Activity||Art").click();
        await flush();
        expect(focused.pop()).toBe(bringBack("deleted|Group|Main|Bunk 2"));
        // Bunk 2 back opens its division, the question that takes the cursor.
        bringBack("deleted|Group|Main|Bunk 2").click();
        await flush();
        expect(focused.pop()).toBe(
          $(element, 'lightning-combobox[data-id="division|Bunk 2"]')
        );
        expect($(element, "[data-deleted]")).toBeNull();
      } finally {
        spy.mockRestore();
      }
    });

    it("an activity deleted before is left out until Bring back", async () => {
      getAnswers.mockResolvedValue([
        { key: "deleted|Activity||Art", answer: "deleted" }
      ]);
      const element = await renderWith(WITH_WEEK);
      // Art for everyone at 9:00, and once more for Bunk 2 on Tuesday: a question once back.
      const rows = (bunk2) =>
        [
          "Time,Bunk 1,Bunk 2",
          "9:00-9:45,Art,Art",
          "10:00-10:45,Lunch,Lunch",
          `11:00-11:45,Swim,${bunk2}`
        ].join("\n");
      await choose(element, ["Monday.csv", "Tuesday.csv"], {
        "Monday.csv": rows("Swim"),
        "Tuesday.csv": rows("Art")
      });
      expect(
        $(element, '[data-deleted="deleted|Activity||Art"]').textContent
      ).toContain("Art");
      const focus = jest.spyOn(HTMLElement.prototype, "focus");
      try {
        $(element, '[data-deleted="deleted|Activity||Art"] button').click();
        await flush();
        expect($(element, "[data-deleted]")).toBeNull();
        // Art back opens its question (set time or activity?), on the same page: the cursor
        // goes to its first choice.
        expect(
          focus.mock.contexts.pop().closest("[data-card]").dataset.card
        ).toBe("kind|Art");
      } finally {
        focus.mockRestore();
      }
    });

    it("the summary says where last year's schedule went, and the import can be undone", async () => {
      getAnswers.mockResolvedValue([
        { key: "similar|activity|music|musik|Music|Musik", answer: "a" }
      ]);
      saveSetup.mockResolvedValue({
        added: { Version: 1 },
        changed: {},
        importId: "im1"
      });
      undoImport.mockResolvedValue({
        removed: 30,
        restored: 0,
        keptEdited: [],
        keptInUse: []
      });
      const element = await renderWith(WITH_WEEK);
      await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
      add(element).click();
      await flush();
      const plan = JSON.parse(saveSetup.mock.calls[0][0].plan);
      expect(plan.versions).toHaveLength(1);
      expect(plan.remember.map((r) => r.key)).toContain(
        "similar|activity|music|musik|Music|Musik"
      );
      const version = $(element, '[data-id="version"]');
      expect(version.textContent).toContain(
        "Imported from maple-grove-2026-all-camp.xlsx"
      );
      expect(version.textContent).toContain("Week 1 (Main)");
      // INGEST-5.15: a link that opens Saved versions.
      const toVersions = $(element, 'button[data-id="to-versions"]');
      expect(toVersions.textContent).toContain("Saved Versions");
      // Last year's schedule drawn small beside its words, hidden from screen readers.
      const mini = version.querySelector(".mini");
      expect(mini.getAttribute("aria-hidden")).toBe("true");
      expect(mini.querySelectorAll(".mini-cell").length).toBeGreaterThan(0);
      $(element, 'button[data-id="undo"]').click();
      await flush();
      // Word walk W4: the question names the action, never "OK".
      const asked = await answerAsk(element, true);
      expect(asked.heading).toBe(
        "Undo import of maple-grove-2026-all-camp.xlsx?"
      );
      expect(asked.confirmLabel).toBe("Undo Import");
      await flush();
      expect(undoImport).toHaveBeenCalledWith({ importId: "im1" });
      expect($(element, '[data-id="undone"]').textContent).toBe(
        "Import undone. Removed what it added."
      );
      expect($(element, 'button[data-id="undo"]')).toBeNull();
      // The cursor isn't left on the Undo that is gone: it is on Done (WCAG 2.4.3).
      expect(element.shadowRoot.activeElement).toBe(
        $(element, 'button[data-id="continue"]')
      );
      // Word walk W4: what it had added is gone from the page too.
      expect($(element, '[data-id="added"]')).toBeNull();
      expect($(element, '[data-id="version"]')).toBeNull();
    });
    describe("INGEST-5.15: Saved versions from the done page", () => {
      it("INGEST-5.15: opens Saved versions and leaves the import ready for the next files", async () => {
        const element = await renderWith(WITH_WEEK);
        await choose(element, ["maple-grove-2026-all-camp.xlsx"]);
        add(element).click();
        await flush();
        const navigated = jest.fn();
        element.addEventListener("navigate", navigated);
        $(element, 'button[data-id="to-versions"]').click();
        await flush();
        expect(navigated.mock.calls[0][0].detail).toEqual({
          screen: "schedules"
        });
        expect($(element, '[data-id="drop"]')).not.toBeNull();
      });
    });
  });
});

// At 768 and 390 the review's file name ran under "Use This Setup" and off the screen, and "6 days
// by number" spilled out of its tile (UI pass, 2026-11-10, measured in Chrome: the page scrolled
// 105 and 318 px). Jest draws no layout: these hold the rules the browser measurement checked.
describe("c-import-screen: a narrow window", () => {
  const css = require("fs").readFileSync(
    require("path").join(__dirname, "../importScreen.css"),
    "utf8"
  );
  const rule = (selector) =>
    css.match(
      new RegExp(`(^|\\n)${selector.replace(".", "\\.")}\\s*{[^}]*}`)
    )[0];

  it("the rail wraps, the buttons going under the files' name", () => {
    expect(rule(".rail")).toMatch(/flex-wrap: wrap;/);
    expect(rule(".side_left")).toMatch(/flex: 1 1 12rem;/);
  });

  it("a long file name ends in …", () => {
    const name = rule(".file-name");
    expect(name).toMatch(/display: block;/);
    // An item (.scheduler-item) never shrinks; the name must, or the "…" never comes.
    expect(name).toMatch(/flex: 0 1 auto;/);
    expect(name).toMatch(/text-overflow: ellipsis;/);
    expect(name).toMatch(/white-space: nowrap;/);
  });

  it("a tile grows with its words, never spilling", () => {
    expect(rule(".tile")).toMatch(/min-height: var\(--scheduler-tile-h\);/);
    expect(rule(".tile")).not.toMatch(/[^-]height:/);
  });
});

describe("the tiles in a camp's words", () => {
  it("a camp's Elective word followed by its sets: the two tiles never read the same", () => {
    const chugim = buildTerms([
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true }
    ]);
    const tiles = comingIn(
      {
        electiveSets: [{ name: "Chugim A" }],
        offerings: [{ name: "Archery" }, { name: "Drama" }]
      },
      chugim
    );
    expect(tiles.map((x) => [x.label, x.spoken])).toEqual([
      ["Chug set", "1 Chug set"],
      ["Chugim", "2 Chugim"]
    ]);
  });
});

describe("INGEST-5.13: records that hold a group in no division are no division to count", () => {
  const t = {
    s: (x) => x,
    p: (x) => `${x}s`,
    sFirst: (x) => x,
    pFirst: (x) => `${x}s`,
    sIn: (x) => x,
    pIn: (x) => `${x}s`
  };
  const plan = {
    groups: [{ name: "Otters" }, { name: "Wolves" }],
    divisions: [
      { name: "Otters", noDivision: true },
      { name: "Wolves", noDivision: true },
      { name: "Juniors" }
    ]
  };

  it("INGEST-5.13: Comes in counts only the divisions the director will see", () => {
    const tiles = comingIn(plan, t);
    expect(tiles.find((x) => x.key === "Division")).toMatchObject({
      count: 1,
      names: ["Juniors"]
    });
  });

  it("INGEST-5.13: Added counts only the divisions the director will see", () => {
    expect(withoutHolders({ Group: 2, Division: 3 }, plan)).toEqual({
      Group: 2,
      Division: 1
    });
    expect(
      withoutHolders(
        { Group: 2, Division: 2 },
        { divisions: plan.divisions.slice(0, 2) }
      )
    ).toEqual({ Group: 2 });
  });
});

describe("INGEST-5.16: a name added more than once says when and for whom", () => {
  const t = {
    s: (x) => x,
    p: (x) => `${x}s`,
    sFirst: (x) => x,
    pFirst: (x) => `${x}s`,
    sIn: (x) => x,
    pIn: (x) => `${x}s`
  };
  it("INGEST-5.16: three Free Swims are told apart by time and group", () => {
    const plan = {
      timeBlocks: [
        { key: "b1", name: "1:15 – 1:55 PM" },
        { key: "b2", name: "2:00 – 2:40 PM" }
      ],
      groups: [
        { key: "g1", name: "Otters" },
        { key: "g2", name: "Wolves" }
      ],
      recurringActivities: [
        { name: "Free Swim", blockKey: "b1", who: ["g1"] },
        { name: "Free Swim", blockKey: "b2", who: ["g2"] },
        { name: "Lunch", blockKey: "b1", who: ["g1", "g2"] }
      ]
    };
    const tile = comingIn(plan, t).find((x) => x.key === "RecurringActivity");
    expect(tile.names).toEqual([
      "Free Swim · 1:15 – 1:55 PM · Otters",
      "Free Swim · 2:00 – 2:40 PM · Wolves",
      "Lunch"
    ]);
  });
});

describe("INGEST-5.16: names told apart by the camp's own blocks and groups", () => {
  const t = {
    s: (x) => x,
    p: (x) => `${x}s`,
    sFirst: (x) => x,
    pFirst: (x) => `${x}s`,
    sIn: (x) => x,
    pIn: (x) => `${x}s`
  };
  it("INGEST-5.16: a block and a group the camp has name a repeated item", () => {
    const setup = {
      programs: [
        {
          timeBlocks: [{ Id: "b1", Name: "Period 5" }],
          divisions: [
            {
              division: { Id: "d1", Name: "Juniors" },
              groups: [{ Id: "g1", Name: "Otters" }]
            }
          ]
        }
      ]
    };
    const plan = {
      recurringActivities: [
        { name: "Free Swim", blockKey: "b1", who: ["g1"] },
        { name: "Free Swim", blockKey: "b1", who: ["d1"] }
      ]
    };
    expect(
      comingIn(plan, t, setup).find((x) => x.key === "RecurringActivity").names
    ).toEqual([
      "Free Swim · Period 5 · Otters",
      "Free Swim · Period 5 · Juniors"
    ]);
  });
});
