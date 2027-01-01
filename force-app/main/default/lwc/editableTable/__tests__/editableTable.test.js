import { createElement } from "lwc";
import EditableTable, { timeText } from "c/editableTable";
import { looseKey } from "c/importEngine";
import { bareRecord, nsName, nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";

const COLUMNS = [
  { fieldName: "Name", label: "Name", type: "text", required: true },
  { fieldName: "StartTime__c", label: "Start", type: "time", required: true },
  { fieldName: "Outdoor__c", label: "Outdoors", type: "checkbox" },
  {
    fieldName: "PartOfDay__c",
    label: "Part of day",
    type: "picklist",
    options: [
      { label: "Morning", value: "Morning" },
      { label: "Afternoon", value: "Afternoon" }
    ]
  }
];

const ROWS = [
  {
    Id: "a1",
    Name: "Period 1",
    StartTime__c: 32400000,
    Outdoor__c: false,
    PartOfDay__c: "Morning",
    SortOrder__c: 1
  },
  {
    Id: "a2",
    Name: "Lunch",
    StartTime__c: 43200000,
    Outdoor__c: true,
    PartOfDay__c: "Morning",
    SortOrder__c: 2
  }
];

// Properties naming objects or fields, and the records, as a screen of the package hands them
// over (nsName / nsRecord: unchanged normally, HereComesThe__-prefixed in the namespaced run).
const NAME_PROPS = ["objectApiName", "filterField", "sameNameScope"];
const RECORD_PROPS = ["rows", "weekExceptions", "newRowDefaults", "rowActions"];

function packaged(props) {
  const result = { ...props };
  NAME_PROPS.filter((k) => result[k]).forEach((k) => {
    result[k] = nsName(result[k]);
  });
  RECORD_PROPS.filter((k) => result[k]).forEach((k) => {
    result[k] = nsRecord(result[k]);
  });
  if (result.columns) {
    result.columns = result.columns.map((c) => ({
      ...c,
      fieldName: nsName(c.fieldName)
    }));
  }
  return result;
}

function render(props = {}) {
  const element = createElement("c-editable-table", {
    is: EditableTable
  });
  Object.assign(
    element,
    packaged({
      title: "Time blocks",
      objectApiName: "TimeBlock__c",
      addLabel: "Add Time block",
      ...props
    })
  );
  document.body.appendChild(element);
  return element;
}

/** The screen's side: every row the table sends, as sent (bare names). */
function listen(element) {
  const sent = [];
  element.addEventListener("save", (event) => {
    sent.push(bareRecord(event.detail));
  });
  return sent;
}

/** Answers a row save as the screen does: the result, a reload, then done. */
async function answer(element, detail, result, saved) {
  detail.onSaved(result);
  if (saved) {
    element.rows = packaged({ rows: saved }).rows;
  }
  await flush();
  detail.onDone();
  await flush();
}

function field(element, rowIndex, name) {
  return element.shadowRoot.querySelectorAll(`[data-field="${nsName(name)}"]`)[
    rowIndex
  ];
}

/** The table's rows, the blank row last (not the empty state or a who picker). */
function rows(element) {
  return [...element.shadowRoot.querySelectorAll("tbody tr[data-row]")].filter(
    (tr) => !tr.dataset.whoRow && !tr.dataset.moreRow
  );
}

function leave(element, rowIndex, to = null) {
  rows(element)[rowIndex].dispatchEvent(
    new FocusEvent("focusout", { bubbles: true, relatedTarget: to })
  );
}

function press(input, key) {
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
  );
}

function addButton(element) {
  return element.shadowRoot.querySelector('[data-id="add"]');
}

// The test stand-ins for Salesforce inputs have no validity check of their own.
function allValid(element) {
  element.shadowRoot
    .querySelectorAll("lightning-input, lightning-combobox")
    .forEach((input) => {
      if (!jest.isMockFunction(input.reportValidity)) {
        input.reportValidity = () => true;
      }
      if (!jest.isMockFunction(input.checkValidity)) {
        input.checkValidity = () => true;
      }
    });
}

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

describe("c-editable-table", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("an object it doesn't know is an error, said on screen and in the console, never a table", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    // A name with no package prefix in the namespaced run, or not Shoresh's at all.
    const element = createElement("c-editable-table", {
      is: EditableTable
    });
    Object.assign(element, {
      title: "Mystery",
      objectApiName: "Mystery__c",
      columns: COLUMNS,
      rows: ROWS
    });
    document.body.appendChild(element);
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="unknown-object"]').textContent
    ).toContain("can't be shown");
    expect(element.shadowRoot.querySelector("table")).toBeNull();
    expect(addButton(element)).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toContain('unknown object "Mystery__c"');
    error.mockRestore();
  });

  it("a table given no object at all shows the same error, and can't add a row", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    const element = createElement("c-editable-table", {
      is: EditableTable
    });
    Object.assign(element, { title: "Nothing named", columns: COLUMNS });
    document.body.appendChild(element);
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="unknown-object"]')
    ).not.toBeNull();
    expect(element.shadowRoot.querySelector("lightning-icon").iconName).toBe(
      "utility:error"
    );
    expect(addButton(element)).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("turns Salesforce times into what the time field shows", () => {
    expect(timeText(32400000)).toBe("09:00:00.000");
    expect(timeText(45900000)).toBe("12:45:00.000");
    expect(timeText("09:00:00.000")).toBe("09:00:00.000");
    expect(timeText(undefined)).toBeUndefined();
  });

  it("shows each row with times readable, whichever setting arrives first", async () => {
    const element = render({ rows: ROWS, columns: COLUMNS });
    await flush();
    expect(field(element, 0, "StartTime__c").value).toBe("09:00:00.000");
    expect(field(element, 1, "Outdoor__c").checked).toBe(true);
    await expect(element).toBeAccessible();

    const other = render({ columns: COLUMNS, rows: ROWS });
    await flush();
    expect(field(other, 1, "StartTime__c").value).toBe("12:00:00.000");
  });

  describe("the blank last row", () => {
    it("is always there, under the empty message when nothing is saved yet", async () => {
      const element = render({
        columns: COLUMNS,
        rows: [],
        emptyMessage: "No time blocks yet."
      });
      await flush();
      const empty = element.shadowRoot.querySelector('[data-id="none-shown"]');
      // The same empty state as every screen: an icon and a title (c-empty-state).
      expect(empty.querySelector("c-empty-state").title).toBe(
        "No time blocks yet."
      );
      expect(rows(element).length).toBe(1);
      expect(field(element, 0, "Name").value).toBeUndefined();
      expect(field(element, 0, "Name").placeholder).toBe("Add Time block");
      // Its fields say what they add, for screen readers.
      expect(field(element, 0, "Name").label).toBe("Add Time block: Name");
      await expect(element).toBeAccessible();
      expect(field(element, 0, "StartTime__c").label).toBe(
        "Add Time block: Start"
      );
      // As the desktop's "+ Add", named for what it adds.
      expect(addButton(element).textContent.trim()).toBe("Add");
      // Its spoken name says which table it adds to.
      expect(addButton(element).getAttribute("aria-label")).toBe(
        "Add Time block"
      );

      const full = render({ columns: COLUMNS, rows: ROWS });
      await flush();
      expect(full.shadowRoot.querySelector('[data-id="none-shown"]')).toBe(
        null
      );
      expect(rows(full).length).toBe(3);
    });

    it("starts with the screen's values, and adds on Enter with everything in it", async () => {
      const element = render({
        columns: COLUMNS,
        rows: ROWS,
        newRowDefaults: { Program__c: "p1", PartOfDay__c: "Morning" }
      });
      const sent = listen(element);
      await flush();
      expect(field(element, 2, "PartOfDay__c").value).toBe("Morning");
      expect(addButton(element).disabled).toBe(true);
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30:00.000");
      await flush();
      expect(addButton(element).disabled).toBe(false);
      allValid(element);
      press(field(element, 2, "StartTime__c"), "Enter");
      expect(sent.length).toBe(1);
      expect(sent[0].record).toEqual({
        sobjectType: "TimeBlock__c",
        SortOrder__c: 3,
        Program__c: "p1",
        PartOfDay__c: "Morning",
        Name: "Swim",
        StartTime__c: "13:30:00.000Z"
      });
      expect(sent[0].seen).toBeNull();
      expect(typeof sent[0].onSaved).toBe("function");
      expect(typeof sent[0].onFailure).toBe("function");
      expect(typeof sent[0].onDone).toBe("function");
    });

    // WEEK-6.10 (camp-director review 2026-11-21: on Weeks, Return or Add "did nothing until I
    // left the date box"). Salesforce's date and time fields hand over what was typed only when
    // left; the stub stands in for that with its blur.
    describe("WEEK-6.10: a date or time typed and not yet handed over", () => {
      function typeWithoutLeaving(input, value) {
        input.tabIndex = 0;
        input.focus();
        input.dispatchEvent(new CustomEvent("input", { bubbles: true }));
        input.blur = () => change(input, value);
      }

      it("Enter adds the row with it, and the cursor stays in that field", async () => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        change(field(element, 2, "Name"), "Swim");
        const start = field(element, 2, "StartTime__c");
        typeWithoutLeaving(start, "13:30:00.000");
        allValid(element);
        press(start, "Enter");
        expect(sent.length).toBe(1);
        expect(sent[0].record).toMatchObject({
          Name: "Swim",
          StartTime__c: "13:30:00.000Z"
        });
        expect(element.shadowRoot.activeElement).toBe(start);
      });

      it("Add is ready for it, and pressing it adds the row with it", async () => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        change(field(element, 2, "Name"), "Swim");
        await flush();
        expect(addButton(element).disabled).toBe(true);
        const start = field(element, 2, "StartTime__c");
        typeWithoutLeaving(start, "13:30:00.000");
        await flush();
        expect(addButton(element).disabled).toBe(false);
        allValid(element);
        // Pressing Add takes the cursor out of the field: it hands its value over.
        start.blur();
        addButton(element).click();
        expect(sent.length).toBe(1);
        expect(sent[0].record).toMatchObject({
          Name: "Swim",
          StartTime__c: "13:30:00.000Z"
        });
      });

      it("typed all away, Add waits again; one that isn't a time, pressed, says why in its field", async () => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        change(field(element, 2, "Name"), "Swim");
        const start = field(element, 2, "StartTime__c");
        typeWithoutLeaving(start, "13:30:00.000");
        await flush();
        expect(addButton(element).disabled).toBe(false);
        // The box emptied while the cursor is still in it.
        const box = document.createElement("input");
        box.value = "";
        start.dispatchEvent(
          Object.assign(new CustomEvent("input"), {
            composedPath: () => [box, start]
          })
        );
        await flush();
        expect(addButton(element).disabled).toBe(true);
        // Something not a time, handed over as no value: Add waits, and Enter shows why.
        typeWithoutLeaving(start, null);
        await flush();
        expect(addButton(element).disabled).toBe(false);
        allValid(element);
        start.reportValidity = jest.fn(() => false);
        press(start, "Enter");
        await flush();
        expect(sent.length).toBe(0);
        expect(start.reportValidity).toHaveBeenCalled();
        expect(addButton(element).disabled).toBe(true);
      });

      it("a saved row's Enter saves the time typed into it", async () => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        const start = field(element, 0, "StartTime__c");
        typeWithoutLeaving(start, "08:30:00.000");
        allValid(element);
        press(start, "Enter");
        expect(sent.length).toBe(1);
        expect(sent[0].record).toMatchObject({
          Id: "a1",
          StartTime__c: "08:30:00.000Z"
        });
      });
    });

    it("a time block can be added with no name: the server names it by its times", async () => {
      // As program.blockColumns: Name not required (TimeBlockTriggerHandler fills it).
      const columns = COLUMNS.map((c) => {
        return c.fieldName === "Name" ? { ...c, required: false } : c;
      });
      const element = render({ columns, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      expect(addButton(element).disabled).toBe(false);
      allValid(element);
      addButton(element).click();
      expect(sent.length).toBe(1);
      expect(sent[0].record.Name).toBeUndefined();
    });

    it("adds with its button, or when the director leaves it filled in", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      addButton(element).click();
      expect(sent.length).toBe(1);

      const other = render({ columns: COLUMNS, rows: ROWS });
      const otherSent = listen(other);
      await flush();
      change(field(other, 2, "Name"), "Swim");
      change(field(other, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(other);
      leave(other, 2);
      expect(otherSent.length).toBe(1);
    });

    it("moving between its own fields adds nothing", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      leave(element, 2, field(element, 2, "Outdoor__c"));
      expect(sent.length).toBe(0);
    });

    it("left half typed or untouched, adds nothing and keeps the typing", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      allValid(element);
      leave(element, 2);
      change(field(element, 2, "Name"), "Swim");
      await flush();
      allValid(element);
      leave(element, 2);
      press(field(element, 2, "Name"), "Enter");
      expect(sent.length).toBe(0);
      expect(field(element, 2, "Name").value).toBe("Swim");
      expect(addButton(element).disabled).toBe(true);
    });

    it("shows the new row at once, then clears, ready for the next", async () => {
      const element = render({
        columns: COLUMNS,
        rows: ROWS,
        newRowDefaults: { PartOfDay__c: "Morning" }
      });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30:00.000");
      await flush();
      allValid(element);
      press(field(element, 2, "Name"), "Enter");
      await flush();
      expect(addButton(element).disabled).toBe(true);
      sent[0].onSaved({ id: "a3", changed: [] });
      await flush();
      await flush();
      expect(rows(element).length).toBe(4);
      expect(field(element, 2, "Name").value).toBe("Swim");
      expect(field(element, 3, "Name").value).toBeUndefined();
      expect(field(element, 3, "PartOfDay__c").value).toBe("Morning");
      expect(
        element.shadowRoot.querySelector('[data-id="announce"]').saying
      ).toContain("Swim added");
      // The reload brings the same row: still one of it.
      element.rows = packaged({
        rows: [
          ...ROWS,
          {
            Id: "a3",
            Name: "Swim",
            StartTime__c: 48600000,
            PartOfDay__c: "Morning",
            SortOrder__c: 3
          }
        ]
      }).rows;
      sent[0].onDone();
      await flush();
      expect(rows(element).length).toBe(4);
      expect(field(element, 2, "StartTime__c").value).toBe("13:30:00.000");
    });

    it("CORE-6.44: a new row read again before its own answer comes (a kept save) shows once", async () => {
      const element = render({
        columns: COLUMNS,
        rows: ROWS,
        newRowDefaults: { PartOfDay__c: "Morning" }
      });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30:00.000");
      await flush();
      allValid(element);
      press(field(element, 2, "Name"), "Enter");
      await flush();
      element.rows = packaged({
        rows: [
          ...ROWS,
          {
            Id: "a3",
            Name: "Swim",
            StartTime__c: 48600000,
            PartOfDay__c: "Morning",
            SortOrder__c: 3
          }
        ]
      }).rows;
      await flush();
      sent[0].onSaved({ id: "a3", changed: [] });
      await flush();
      expect(rows(element).length).toBe(4);
    });

    it("is locked while it is being added, so fast entry adds each row once", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      // Swim, Enter …
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      press(field(element, 2, "Name"), "Enter");
      await flush();
      expect(field(element, 2, "Name").disabled).toBe(true);
      expect(field(element, 2, "StartTime__c").disabled).toBe(true);
      // … a second Enter while it is being added sends nothing more.
      press(field(element, 2, "Name"), "Enter");
      leave(element, 2);
      expect(sent.length).toBe(1);
      await answer(element, sent[0], { id: "a3", changed: [] }, [
        ...ROWS,
        { Id: "a3", Name: "Swim", StartTime__c: 48600000, SortOrder__c: 3 }
      ]);
      // … the blank row is empty and open again, with the cursor back in it.
      expect(field(element, 3, "Name").value).toBeUndefined();
      expect(field(element, 3, "Name").disabled).toBe(false);
      // … Archery, Enter.
      change(field(element, 3, "Name"), "Archery");
      change(field(element, 3, "StartTime__c"), "14:30");
      await flush();
      allValid(element);
      press(field(element, 3, "Name"), "Enter");
      expect(sent.map((d) => d.record.Name)).toEqual(["Swim", "Archery"]);
      expect(sent[1].record.StartTime__c).toBe("14:30:00.000Z");
    });

    it("after Enter or +, the cursor is back in the blank row's first field", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      addButton(element).click();
      await flush();
      const focus = jest.spyOn(HTMLElement.prototype, "focus");
      sent[0].onSaved({ id: "a3", changed: [] });
      await flush();
      const focused = focus.mock.contexts.map(
        (el) => `${el.dataset.rowKey}:${el.dataset.field}`
      );
      focus.mockRestore();
      expect(focused).toContain(`add:${nsName("Name")}`);
    });

    it("its required values never show as missing; a value its field refuses stops the add", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      expect(field(element, 2, "Name").required).toBe(false);
      expect(field(element, 0, "Name").required).toBe(true);
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      const time = field(element, 2, "StartTime__c");
      time.reportValidity = jest.fn(() => false);
      press(field(element, 2, "Name"), "Enter");
      expect(time.reportValidity).toHaveBeenCalled();
      expect(sent.length).toBe(0);
    });

    it("refused, keeps what was typed", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      press(field(element, 2, "Name"), "Enter");
      sent[0].onFailure();
      sent[0].onDone();
      await flush();
      expect(rows(element).length).toBe(3);
      expect(field(element, 2, "Name").value).toBe("Swim");
      expect(addButton(element).disabled).toBe(false);
    });

    it("adds with a value left blank when its column doesn't require it, sent as nothing", async () => {
      // Time blocks: a blank name and part of day are filled in on the server.
      const element = render({
        columns: [
          { fieldName: "Name", label: "Name", type: "text" },
          COLUMNS[1],
          {
            ...COLUMNS[3],
            options: [
              { label: "From start time", value: "" },
              ...COLUMNS[3].options
            ]
          }
        ],
        rows: ROWS,
        newRowDefaults: { PartOfDay__c: "" }
      });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      addButton(element).click();
      expect(sent[0].record).toEqual({
        sobjectType: "TimeBlock__c",
        SortOrder__c: 3,
        PartOfDay__c: null,
        StartTime__c: "13:30:00.000Z"
      });
    });

    it("goes after the last row in the order, whatever their numbers", async () => {
      const element = render({
        columns: COLUMNS,
        rows: [
          { ...ROWS[0], SortOrder__c: 4 },
          { ...ROWS[1], SortOrder__c: 9 }
        ]
      });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      addButton(element).click();
      expect(sent[0].record.SortOrder__c).toBe(10);
    });

    it("shows a saved-only column as text", async () => {
      const unit = {
        fieldName: "Division__c",
        label: "Unit",
        type: "picklist",
        required: true,
        savedOnly: true,
        options: [
          { label: "Juniors", value: "d1" },
          { label: "Seniors", value: "d2" }
        ]
      };
      const element = render({
        objectApiName: "Group__c",
        columns: [COLUMNS[0], unit],
        rows: [{ Id: "g1", Name: "Bunk 1", Division__c: "d1" }],
        newRowDefaults: { Division__c: "d1" }
      });
      await flush();
      expect(
        element.shadowRoot.querySelectorAll("lightning-combobox").length
      ).toBe(1);
      expect(
        element.shadowRoot.querySelector('[data-id="fixed"]').textContent
      ).toBe("Juniors");
      change(field(element, 1, "Name"), "Bunk 2");
      await flush();
      expect(addButton(element).disabled).toBe(false);
    });
  });

  describe("saved rows save as you go", () => {
    it("leaving a row sends only what changed, with what the director saw", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "Period One");
      change(field(element, 0, "PartOfDay__c"), "Afternoon");
      await flush();
      allValid(element);
      leave(element, 0, field(element, 0, "Outdoor__c"));
      expect(sent.length).toBe(0);
      leave(element, 0, field(element, 1, "Name"));
      expect(sent.length).toBe(1);
      expect(sent[0].record).toEqual({
        sobjectType: "TimeBlock__c",
        Id: "a1",
        Name: "Period One",
        PartOfDay__c: "Afternoon"
      });
      expect(sent[0].seen).toEqual({
        sobjectType: "TimeBlock__c",
        Name: "Period 1",
        PartOfDay__c: "Morning"
      });
      expect(sent[0].extras).toEqual({ weeksOff: [], weeksBackOn: [] });
    });

    it("Enter saves the row", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 1, "Name"), "Lunch break");
      await flush();
      allValid(element);
      press(field(element, 1, "Name"), "Enter");
      expect(sent.map((d) => d.record.Name)).toEqual(["Lunch break"]);
    });

    it("a row with nothing changed, or changed back, sends nothing", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      allValid(element);
      leave(element, 0);
      change(field(element, 0, "Name"), "Other");
      change(field(element, 0, "Name"), "Period 1");
      await flush();
      leave(element, 0);
      expect(sent.length).toBe(0);
    });

    it("checkboxes send true or false", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Outdoor__c"), true);
      await flush();
      allValid(element);
      leave(element, 0);
      expect(sent[0].record).toEqual({
        sobjectType: "TimeBlock__c",
        Id: "a1",
        Outdoor__c: true
      });
      expect(sent[0].seen).toEqual({
        sobjectType: "TimeBlock__c",
        Outdoor__c: false
      });
    });

    it("Escape in a date or time field closes its picker, and keeps the row's typing", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      await flush();
      change(field(element, 0, "Name"), "Changed");
      await flush();
      press(field(element, 0, "StartTime__c"), "Escape");
      await flush();
      expect(field(element, 0, "Name").value).toBe("Changed");
    });

    it("Escape puts the row back as saved", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "Changed");
      change(field(element, 0, "Outdoor__c"), true);
      await flush();
      press(field(element, 0, "Name"), "Escape");
      await flush();
      expect(field(element, 0, "Name").value).toBe("Period 1");
      expect(field(element, 0, "Outdoor__c").checked).toBe(false);
      allValid(element);
      leave(element, 0);
      expect(sent.length).toBe(0);
    });

    it("does not save a row with a value missing, and shows why", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "");
      await flush();
      allValid(element);
      const name = field(element, 0, "Name");
      name.reportValidity = jest.fn(() => false);
      leave(element, 0);
      expect(name.reportValidity).toHaveBeenCalled();
      expect(sent.length).toBe(0);
      expect(field(element, 0, "Name").value).toBe("");
    });

    it("asks the screen to delete a saved row; the blank row has no delete", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const handler = jest.fn();
      element.addEventListener("delete", handler);
      await flush();
      const deletes = element.shadowRoot.querySelectorAll('[data-id="delete"]');
      expect(deletes.length).toBe(2);
      expect(deletes[0].getAttribute("aria-label")).toBe("Delete Period 1");
      // A bare tool of the design system, not Salesforce's blue icon button.
      expect(deletes[0].className).toContain("scheduler-item_tool");
      deletes[0].click();
      const { onDeleted, ...detail } = handler.mock.calls[0][0].detail;
      expect(bareRecord(detail)).toEqual({
        recordId: "a1",
        name: "Period 1"
      });
      expect(typeof onDeleted).toBe("function");
    });

    describe("once the screen has deleted a row", () => {
      const THREE = [
        ...ROWS,
        { ...ROWS[1], Id: "a3", Name: "Swim", SortOrder__c: 3 }
      ];

      /** Clicks the row's delete; returns the screen's onDeleted. */
      async function askToDelete(element, rowIndex) {
        const handler = jest.fn();
        element.addEventListener("delete", handler);
        const deletes =
          element.shadowRoot.querySelectorAll('[data-id="delete"]');
        deletes[rowIndex].click();
        await flush();
        return handler.mock.calls[0][0].detail.onDeleted;
      }

      /** Reloads without the row, as the screen does, and lists what took the focus. */
      async function reloadWithout(element, rowsLeft, onDeleted) {
        const focus = jest.spyOn(HTMLElement.prototype, "focus");
        element.rows = nsRecord(rowsLeft);
        onDeleted();
        await flush();
        await flush();
        const focused = focus.mock.contexts.map(
          (el) => `${el.dataset.rowKey}:${el.dataset.field}`
        );
        focus.mockRestore();
        return focused;
      }

      const live = (element) =>
        element.shadowRoot.querySelector('[data-id="announce"]').saying;

      it("says so, and moves the cursor to the next row", async () => {
        const element = render({ columns: COLUMNS, rows: THREE });
        await flush();
        const onDeleted = await askToDelete(element, 1);
        const focused = await reloadWithout(
          element,
          [THREE[0], THREE[2]],
          onDeleted
        );
        expect(live(element)).toBe("Deleted Lunch");
        expect(focused).toEqual([`row-a3:${nsName("Name")}`]);
      });

      it("the last saved row: the cursor moves to the row above", async () => {
        const element = render({ columns: COLUMNS, rows: THREE });
        await flush();
        const onDeleted = await askToDelete(element, 2);
        const focused = await reloadWithout(
          element,
          [THREE[0], THREE[1]],
          onDeleted
        );
        expect(live(element)).toBe("Deleted Swim");
        expect(focused).toEqual([`row-a2:${nsName("Name")}`]);
      });

      it("the only row: the cursor moves to the blank row", async () => {
        const element = render({ columns: COLUMNS, rows: [ROWS[0]] });
        await flush();
        const onDeleted = await askToDelete(element, 0);
        const focused = await reloadWithout(element, [], onDeleted);
        expect(live(element)).toBe("Deleted Period 1");
        expect(focused).toEqual([`add:${nsName("Name")}`]);
      });

      it("the cursor waits until the row is gone from the table", async () => {
        const element = render({ columns: COLUMNS, rows: THREE });
        await flush();
        const onDeleted = await askToDelete(element, 0);
        let focus = jest.spyOn(HTMLElement.prototype, "focus");
        onDeleted();
        await flush();
        expect(live(element)).toBe("Deleted Period 1");
        expect(focus).not.toHaveBeenCalled();
        focus.mockRestore();
        focus = jest.spyOn(HTMLElement.prototype, "focus");
        element.rows = nsRecord(THREE.slice(1));
        await flush();
        const focused = focus.mock.contexts.map(
          (el) => `${el.dataset.rowKey}:${el.dataset.field}`
        );
        focus.mockRestore();
        expect(focused).toEqual([`row-a2:${nsName("Name")}`]);
      });

      it("a delete that was cancelled moves nothing when the rows reload", async () => {
        const element = render({ columns: COLUMNS, rows: THREE });
        await flush();
        await askToDelete(element, 0);
        const focus = jest.spyOn(HTMLElement.prototype, "focus");
        element.rows = nsRecord([...THREE]);
        await flush();
        element.rows = nsRecord(THREE.slice(1));
        await flush();
        expect(focus).not.toHaveBeenCalled();
        focus.mockRestore();
        expect(live(element)).toBe("");
      });
    });

    it("leaves a name that looks like a clock time alone", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "10:30");
      change(field(element, 0, "StartTime__c"), "10:30");
      await flush();
      allValid(element);
      leave(element, 0);
      expect(sent[0].record).toEqual({
        sobjectType: "TimeBlock__c",
        Id: "a1",
        Name: "10:30",
        StartTime__c: "10:30:00.000Z"
      });
      expect(sent[0].seen.StartTime__c).toBe("09:00:00.000Z");
    });

    it("number columns send numbers, and an emptied number as nothing", async () => {
      const element = render({
        objectApiName: "Location__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            fieldName: "GroupsThatFit__c",
            label: "Groups that fit",
            type: "number",
            min: 1
          }
        ],
        rows: [
          { Id: "l1", Name: "Pool", GroupsThatFit__c: 2 },
          { Id: "l2", Name: "Field", GroupsThatFit__c: 4 }
        ]
      });
      const sent = listen(element);
      await flush();
      expect(field(element, 0, "GroupsThatFit__c").min).toBe(1);
      change(field(element, 0, "GroupsThatFit__c"), "3");
      await flush();
      allValid(element);
      leave(element, 0);
      await answer(element, sent[0], { id: "l1", changed: [] });
      change(field(element, 1, "GroupsThatFit__c"), "");
      await flush();
      allValid(element);
      leave(element, 1);
      expect(sent.map((d) => d.record)).toEqual([
        { sobjectType: "Location__c", Id: "l1", GroupsThatFit__c: 3 },
        { sobjectType: "Location__c", Id: "l2", GroupsThatFit__c: null }
      ]);
    });

    // Word walk W4: a field's refusal names the field and its limit, never "The number is too
    // low." or "Complete this field."
    it("a field's refusal names the field and its limit", async () => {
      const element = render({
        objectApiName: "Location__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            fieldName: "GroupsThatFit__c",
            label: "Bunks that fit",
            type: "number",
            min: 1
          }
        ],
        rows: [{ Id: "l1", Name: "Pool", GroupsThatFit__c: 2 }]
      });
      await flush();
      const fits = field(element, 0, "GroupsThatFit__c");
      expect(fits.messageWhenRangeUnderflow).toBe(
        "Bunks that fit: at least 1."
      );
      expect(fits.messageWhenStepMismatch).toBe(
        "Bunks that fit: a whole number."
      );
      expect(field(element, 0, "Name").messageWhenValueMissing).toBe(
        "Name: needed."
      );
    });

    it("a picklist of records can leave out the row's own record", async () => {
      const element = render({
        objectApiName: "Activity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text" },
          {
            fieldName: "RainPlan__c",
            label: "Rain plan",
            type: "picklist",
            excludeSelf: true,
            options: [
              { label: "None", value: "" },
              { label: "Soccer", value: "a1" },
              { label: "Gym games", value: "a2" }
            ]
          }
        ],
        rows: [
          { Id: "a1", Name: "Soccer" },
          { Id: "a2", Name: "Gym games" }
        ]
      });
      await flush();
      const labels = (i) =>
        field(element, i, "RainPlan__c").options.map((o) => o.label);
      expect(labels(0)).toEqual(["None", "Gym games"]);
      expect(labels(1)).toEqual(["None", "Soccer"]);
      expect(labels(2)).toEqual(["None", "Soccer", "Gym games"]);
    });

    it("a picklist can offer each row its own choices (optionsFor its saved record)", async () => {
      const all = [
        { label: "None", value: "" },
        { label: "Swim", value: "a1" },
        { label: "Hike (outdoor, choose another)", value: "a2" }
      ];
      const element = render({
        objectApiName: "Activity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text" },
          {
            fieldName: "RainPlan__c",
            label: "Rain plan",
            type: "picklist",
            excludeSelf: true,
            options: all,
            // Hike only where it is already held.
            optionsFor: (saved) =>
              all.filter(
                (o) => o.value !== "a2" || saved[nsName("RainPlan__c")] === "a2"
              )
          }
        ],
        rows: [
          { Id: "a1", Name: "Swim", RainPlan__c: "a2" },
          { Id: "a3", Name: "Archery" }
        ]
      });
      await flush();
      const labels = (i) =>
        field(element, i, "RainPlan__c").options.map((o) => o.label);
      expect(labels(0)).toEqual(["None", "Hike (outdoor, choose another)"]);
      expect(labels(1)).toEqual(["None", "Swim"]);
      // The blank row: no saved record, so the column's indoor choices.
      expect(labels(2)).toEqual(["None", "Swim"]);
    });
  });

  describe("one row at a time", () => {
    it("sends the next row only once the screen is done with the last", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "One");
      await flush();
      allValid(element);
      leave(element, 0);
      change(field(element, 1, "Name"), "Two");
      await flush();
      allValid(element);
      leave(element, 1);
      expect(sent.length).toBe(1);
      sent[0].onSaved({ id: "a1", changed: [] });
      element.rows = packaged({
        rows: [{ ...ROWS[0], Name: "One" }, ROWS[1]]
      }).rows;
      await flush();
      expect(sent.length).toBe(1);
      sent[0].onDone();
      await flush();
      expect(sent.map((d) => d.record.Name)).toEqual(["One", "Two"]);
    });

    it("typing while a row is being saved stays, and is saved next against what was saved", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "One");
      await flush();
      allValid(element);
      leave(element, 0);
      change(field(element, 0, "Name"), "Uno");
      await flush();
      allValid(element);
      leave(element, 0);
      await answer(element, sent[0], { id: "a1", changed: [] }, [
        { ...ROWS[0], Name: "One" },
        ROWS[1]
      ]);
      expect(field(element, 0, "Name").value).toBe("Uno");
      expect(sent.length).toBe(2);
      expect(sent[1].record.Name).toBe("Uno");
      expect(sent[1].seen.Name).toBe("One");
    });

    it("keeps unsaved typing when something else on the screen is saved", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      await flush();
      change(field(element, 0, "Name"), "Typed");
      change(field(element, 2, "Name"), "Unsaved new block");
      await flush();
      // The screen reloads after another table saved: Lunch was renamed elsewhere.
      element.rows = packaged({
        rows: [ROWS[0], { ...ROWS[1], Name: "Lunch (renamed)" }]
      }).rows;
      await flush();
      expect(field(element, 0, "Name").value).toBe("Typed");
      expect(field(element, 1, "Name").value).toBe("Lunch (renamed)");
      expect(field(element, 2, "Name").value).toBe("Unsaved new block");
    });

    it("keeps typing when the screen hands over the columns again", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      await flush();
      change(field(element, 0, "Name"), "Typed");
      change(field(element, 2, "Name"), "New");
      await flush();
      element.columns = packaged({ columns: [...COLUMNS] }).columns;
      await flush();
      expect(field(element, 0, "Name").value).toBe("Typed");
      expect(field(element, 2, "Name").value).toBe("New");
    });

    it("a refused save keeps the typing, to be saved again on the next leave", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "Typed");
      await flush();
      allValid(element);
      leave(element, 0);
      sent[0].onFailure();
      element.rows = packaged({ rows: ROWS }).rows;
      sent[0].onDone();
      await flush();
      expect(field(element, 0, "Name").value).toBe("Typed");
      allValid(element);
      leave(element, 0);
      expect(sent.length).toBe(2);
      expect(sent[1].seen.Name).toBe("Period 1");
    });

    /**
     * Property: whatever order the director types, leaves rows, and the screen answers in, at
     * most one row is being saved at a time, nothing typed is lost or saved over by an older
     * value, a save never clashes with the director's own earlier save, and what someone else
     * changed in a field the director never touched stays.
     */
    /* eslint-disable no-await-in-loop -- each step waits for the table to redraw */
    it("save as you go keeps every edit, in order, over many random sessions", async () => {
      const random = seeded(20261017);
      const pick = (list) => list[Math.floor(random() * list.length)];
      const columns = [
        { fieldName: "Name", label: "Name", type: "text", required: true },
        { fieldName: "GroupsThatFit__c", label: "Fits", type: "number" },
        { fieldName: "Notes__c", label: "Notes", type: "text" }
      ];
      for (let run = 0; run < 200; run++) {
        const server = new Map(
          ["l1", "l2", "l3"].map((id, i) => [
            id,
            {
              Id: id,
              Name: `Place ${i}`,
              GroupsThatFit__c: i + 1,
              Notes__c: ""
            }
          ])
        );
        const snapshot = () => [...server.values()].map((r) => ({ ...r }));
        const element = render({
          objectApiName: "Location__c",
          columns,
          rows: snapshot()
        });
        const open = [];
        let clashes = 0;
        element.addEventListener("save", (event) => {
          open.push(bareRecord(event.detail));
          expect(open.length).toBe(1);
        });
        await flush();
        // What the director last typed, and what someone else wrote into Notes.
        const typed = new Map();
        const theirNotes = new Map();
        const finish = async () => {
          const detail = open.shift();
          const now = server.get(detail.record.Id);
          const conflict = Object.keys(detail.seen || {})
            .filter((f) => f !== "sobjectType")
            .some(
              (f) =>
                !sameOnServer(now[f], detail.seen[f]) &&
                !sameOnServer(now[f], detail.record[f])
            );
          if (conflict) {
            clashes += 1;
          } else {
            Object.assign(now, detail.record);
            delete now.sobjectType;
          }
          detail.onSaved({ id: detail.record.Id, changed: [] });
          element.rows = packaged({ rows: snapshot() }).rows;
          await flush();
          detail.onDone();
          await flush();
        };
        for (let step = 0; step < 30; step++) {
          const roll = random();
          const row = Math.floor(random() * 3);
          if (roll < 0.45) {
            const name = pick(["Name", "GroupsThatFit__c"]);
            const value =
              name === "Name"
                ? pick(["Pool", "Lake", "Gym", "Field"]) + step
                : 1 + Math.floor(random() * 5);
            change(field(element, row, name), String(value));
            typed.set(`${row}|${name}`, value);
            await flush();
          } else if (roll < 0.75) {
            allValid(element);
            leave(element, row);
            await flush();
          } else if (roll < 0.9 && open.length) {
            await finish();
          } else {
            const id = `l${row + 1}`;
            const note = `Theirs ${step}`;
            server.get(id).Notes__c = note;
            theirNotes.set(id, note);
          }
        }
        allValid(element);
        for (let row = 0; row < 3; row++) {
          leave(element, row);
          while (open.length) {
            await finish();
          }
        }
        expect(clashes).toBe(0);
        typed.forEach((value, key) => {
          const [row, name] = key.split("|");
          expect(server.get(`l${Number(row) + 1}`)[name]).toEqual(value);
        });
        theirNotes.forEach((note, id) => {
          expect(server.get(id).Notes__c).toBe(note);
        });
        document.body.removeChild(element);
      }
    });
    /* eslint-enable no-await-in-loop */
  });

  describe("changed by someone else", () => {
    async function clash(extra = {}) {
      const element = render({ columns: COLUMNS, rows: ROWS, ...extra });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "PartOfDay__c"), "Afternoon");
      change(field(element, 0, "Name"), "Period One");
      await flush();
      allValid(element);
      leave(element, 0);
      const theirs = { ...ROWS[0], PartOfDay__c: "Morning", Name: "First" };
      sent[0].onSaved(
        nsRecord({ changed: [nsName("Name")], theirs: { ...theirs } })
      );
      element.rows = packaged({ rows: [theirs, ROWS[1]] }).rows;
      await flush();
      sent[0].onDone();
      await flush();
      return { element, sent };
    }

    const dialog = (element) =>
      element.shadowRoot.querySelector('[data-id="conflict"]');

    it("asks, naming the row and the field, theirs and yours", async () => {
      const { element, sent } = await clash();
      expect(dialog(element).textContent).toContain("Changed by Someone Else");
      expect(dialog(element).querySelector(".conflict-where").textContent).toBe(
        "Period One · Name"
      );
      expect(
        dialog(element).querySelector('[data-id="theirs"]').textContent
      ).toBe("First");
      expect(
        dialog(element).querySelector('[data-id="yours"]').textContent
      ).toBe("Period One");
      // Nothing more is sent while the question is open.
      change(field(element, 1, "Name"), "Lunch break");
      await flush();
      allValid(element);
      leave(element, 1);
      expect(sent.length).toBe(1);
    });

    it("Keep theirs: their value stays, the director's other changes are still saved", async () => {
      const { element, sent } = await clash();
      dialog(element).querySelector('[data-id="keep-theirs"]').click();
      await flush();
      expect(dialog(element)).toBeNull();
      expect(field(element, 0, "Name").value).toBe("First");
      expect(sent.length).toBe(2);
      expect(sent[1].record).toEqual({
        sobjectType: "TimeBlock__c",
        Id: "a1",
        PartOfDay__c: "Afternoon"
      });
    });

    it("Use yours: the same change again, naming what is there now", async () => {
      const { element, sent } = await clash();
      dialog(element).querySelector('[data-id="use-yours"]').click();
      await flush();
      expect(sent.length).toBe(2);
      expect(sent[1].record).toEqual({
        sobjectType: "TimeBlock__c",
        Id: "a1",
        Name: "Period One",
        PartOfDay__c: "Afternoon"
      });
      expect(sent[1].seen).toEqual({
        sobjectType: "TimeBlock__c",
        Name: "First",
        PartOfDay__c: "Morning"
      });
    });

    it("Tab stays on the question's two buttons; afterwards the director is back in the row", async () => {
      const { element } = await clash();
      await flush();
      const keep = dialog(element).querySelector('[data-id="keep-theirs"]');
      const use = dialog(element).querySelector('[data-id="use-yours"]');
      const tab = new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true
      });
      keep.focus();
      keep.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(true);
      expect(element.shadowRoot.activeElement).toBe(use);
      // The test stand-in for a Salesforce input can't take focus itself.
      const name = field(element, 0, "Name");
      name.focus = jest.fn();
      use.click();
      await flush();
      await flush();
      expect(name.focus).toHaveBeenCalled();
    });

    it("Escape keeps theirs, and the question has the first choice focused", async () => {
      const { element } = await clash();
      await flush();
      expect(
        dialog(element).querySelector('[data-id="keep-theirs"]')
      ).toBeTruthy();
      dialog(element).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
      await flush();
      expect(dialog(element)).toBeNull();
      expect(field(element, 0, "Name").value).toBe("First");
    });

    it("shows choices, ticks and times as the director reads them", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "PartOfDay__c"), "Afternoon");
      change(field(element, 0, "Outdoor__c"), true);
      change(field(element, 0, "StartTime__c"), "13:30:00.000");
      await flush();
      allValid(element);
      leave(element, 0);
      sent[0].onSaved(
        nsRecord({
          changed: [
            nsName("PartOfDay__c"),
            nsName("Outdoor__c"),
            nsName("StartTime__c")
          ],
          theirs: {
            Id: "a1",
            PartOfDay__c: null,
            Outdoor__c: false,
            StartTime__c: 36000000
          }
        })
      );
      await flush();
      const shown = [
        ...element.shadowRoot.querySelectorAll(".conflict-row")
      ].map((row) => [
        row.querySelector('[data-id="theirs"]').textContent,
        row.querySelector('[data-id="yours"]').textContent
      ]);
      expect(shown).toEqual([
        ["None", "Afternoon"],
        ["No", "Yes"],
        ["10:00 AM", "1:30 PM"]
      ]);
    });
  });

  describe("what someone else changed, kept straight", () => {
    // Each of these guards stops an unseen change of someone else's being saved over.
    it("typing again after a reload still compares with what the director first saw", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "One");
      await flush();
      // Someone else renamed it meanwhile; the reload brings theirs under the typing.
      element.rows = packaged({
        rows: [{ ...ROWS[0], Name: "Theirs" }, ROWS[1]]
      }).rows;
      await flush();
      change(field(element, 0, "Name"), "Uno");
      await flush();
      allValid(element);
      leave(element, 0);
      expect(sent[0].seen.Name).toBe("Period 1");
    });

    it("Keep theirs on a time puts back their time as the field shows it", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "StartTime__c"), "13:30:00.000");
      await flush();
      allValid(element);
      leave(element, 0);
      sent[0].onSaved(
        nsRecord({
          changed: [nsName("StartTime__c")],
          theirs: { Id: "a1", StartTime__c: 36000000 }
        })
      );
      sent[0].onDone();
      await flush();
      element.shadowRoot.querySelector('[data-id="keep-theirs"]').click();
      await flush();
      expect(field(element, 0, "StartTime__c").value).toBe("10:00:00.000");
    });

    it("names a choice someone else just added once the reload brings it, never its Id; dates as a director reads them", async () => {
      const columns = [
        COLUMNS[0],
        {
          fieldName: "Location__c",
          label: "Location",
          type: "picklist",
          options: [{ label: "Gym", value: "l1" }]
        },
        { fieldName: "StartDate__c", label: "Start date", type: "date" }
      ];
      const rowList = [
        {
          Id: "a1",
          Name: "Swim",
          Location__c: "l1",
          StartDate__c: "2027-07-05"
        }
      ];
      const element = render({ columns, rows: rowList });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "StartDate__c"), "2027-07-06");
      change(field(element, 0, "Location__c"), "");
      await flush();
      allValid(element);
      leave(element, 0);
      sent[0].onSaved(
        nsRecord({
          changed: [nsName("Location__c"), nsName("StartDate__c")],
          theirs: { Id: "a1", Location__c: "l9", StartDate__c: "2027-07-03" }
        })
      );
      await flush();
      const theirs = () =>
        [...element.shadowRoot.querySelectorAll('[data-id="theirs"]')].map(
          (dd) => dd.textContent
        );
      expect(theirs()).toEqual(["None", "Sat, Jul 3, 2027"]);
      expect(
        element.shadowRoot.querySelectorAll('[data-id="yours"]')[1].textContent
      ).toBe("Tue, Jul 6, 2027");
      element.columns = packaged({
        columns: [
          columns[0],
          {
            ...columns[1],
            options: [...columns[1].options, { label: "Lake", value: "l9" }]
          },
          columns[2]
        ]
      }).columns;
      await flush();
      expect(theirs()[0]).toBe("Lake");
    });

    it("the question takes the focus, says it is a question, and Enter on a row's buttons saves nothing", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "One");
      await flush();
      press(
        element.shadowRoot.querySelectorAll('[data-id="delete"]')[0],
        "Enter"
      );
      expect(sent.length).toBe(0);
      allValid(element);
      leave(element, 0);
      const focus = jest.spyOn(HTMLElement.prototype, "focus");
      sent[0].onSaved(
        nsRecord({ changed: ["Name"], theirs: { Id: "a1", Name: "Theirs" } })
      );
      await flush();
      const focused = focus.mock.contexts.map((el) => el.dataset.id);
      focus.mockRestore();
      expect(focused).toContain("keep-theirs");
      const question = element.shadowRoot.querySelector('[data-id="conflict"]');
      expect(question.getAttribute("role")).toBe("dialog");
      expect(question.getAttribute("aria-modal")).toBe("true");
      expect(question.getAttribute("aria-labelledby")).toBeTruthy();
      expect(question.querySelector("h2").textContent.trim()).toBe(
        "Changed by Someone Else"
      );
    });
  });

  describe("saving, as the director sees it", () => {
    it("says each save to screen readers, the same words again too", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      const live = element.shadowRoot.querySelector('[data-id="announce"]');
      // Read when the reader is free (c/said), not as a problem.
      expect(live.urgent).toBe(false);
      // What the live region holds, inside c/said.
      const heard = () => live.shadowRoot.querySelector('[data-id="said"]');
      const saveAs = async (name) => {
        change(field(element, 1, "Name"), name);
        await flush();
        allValid(element);
        leave(element, 1);
        const detail = sent[sent.length - 1];
        detail.onSaved({ id: "a2", changed: [] });
        await flush();
        await flush();
        expect(heard().textContent.trim()).toBe(`${name} saved`);
        element.rows = packaged({
          rows: [ROWS[0], { ...ROWS[1], Name: name }]
        }).rows;
        detail.onDone();
        await flush();
      };
      await saveAs("Again");
      await saveAs("Lunch");
      // "Lunch saved" again (another change to the same row): the text still changes.
      const before = heard().textContent;
      change(field(element, 1, "Outdoor__c"), false);
      await flush();
      leave(element, 1);
      sent[sent.length - 1].onSaved({ id: "a2", changed: [] });
      await flush();
      expect(heard().textContent.trim()).toBe("Lunch saved");
      expect(heard().textContent).not.toBe(before);
    });

    it("a refused change keeps a mark until it is saved or put back", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 1, "Name"), "Clash");
      await flush();
      allValid(element);
      leave(element, 1);
      sent[0].onFailure();
      sent[0].onDone();
      await flush();
      const marked = () =>
        rows(element).map((tr) => tr.classList.contains("not-saved"));
      expect(marked()).toEqual([false, true, false]);
      expect(
        rows(element)[1].querySelector('[data-id="not-saved"]').textContent
      ).toBe("Not saved");
      press(field(element, 1, "Name"), "Escape");
      await flush();
      expect(marked()).toEqual([false, false, false]);
    });

    it("Escape in a dropdown puts the row back, unless the dropdown used it to close", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      await flush();
      change(field(element, 0, "PartOfDay__c"), "Afternoon");
      await flush();
      const closing = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true
      });
      closing.preventDefault();
      field(element, 0, "PartOfDay__c").dispatchEvent(closing);
      await flush();
      expect(field(element, 0, "PartOfDay__c").value).toBe("Afternoon");
      press(field(element, 0, "PartOfDay__c"), "Escape");
      await flush();
      expect(field(element, 0, "PartOfDay__c").value).toBe("Morning");
    });

    it("Escape in a picker that takes new names puts the row back too", async () => {
      const addName = { to: "parts of day", make: jest.fn() };
      const columns = COLUMNS.map((col) => {
        return col.fieldName === "PartOfDay__c" ? { ...col, addName } : col;
      });
      const element = render({ columns, rows: ROWS });
      await flush();
      const pick = () => field(element, 0, "PartOfDay__c");
      expect(pick().tagName).not.toBe("LIGHTNING-COMBOBOX");
      change(pick(), "Afternoon");
      await flush();
      expect(pick().value).toBe("Afternoon");
      press(pick(), "Escape");
      await flush();
      expect(pick().value).toBe("Morning");
    });
  });

  describe("the third look", () => {
    it("a blank row added while another row is saving waits, locked, and goes next", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 0, "Name"), "Period One");
      await flush();
      allValid(element);
      leave(element, 0);
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      press(field(element, 2, "Name"), "Enter");
      await flush();
      expect(sent.length).toBe(1);
      await answer(element, sent[0], { id: "a1", changed: [] }, [
        { ...ROWS[0], Name: "Period One" },
        ROWS[1]
      ]);
      expect(sent.map((d) => d.record.Name)).toEqual(["Period One", "Swim"]);
      expect(field(element, 2, "Name").disabled).toBe(true);
      expect(addButton(element).textContent.trim()).toBe("Adding…");
      expect(addButton(element).getAttribute("aria-label")).toBe(
        "Adding Time block…"
      );
    });

    // Word walk W6: a picklist's options sit inside the picklist; choosing one isn't leaving.
    it("focus going into a picklist's own options isn't leaving the blank row", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      // An option inside a component of the blank row, behind that component's shadow root.
      const picklist = document.createElement("div");
      picklist.dataset.row = "add";
      const option = document.createElement("div");
      picklist.attachShadow({ mode: "open" }).appendChild(option);
      leave(element, 2, option);
      await flush();
      expect(sent.length).toBe(0);
      leave(element, 2);
      await flush();
      expect(sent.map((d) => d.record.Name)).toEqual(["Swim"]);
    });

    it("while the blank row is being added, its ticks and who wait too", async () => {
      const element = render({
        objectApiName: "RecurringActivity__c",
        columns: [
          COLUMNS[0],
          {
            fieldName: "Coverages__r",
            label: "Who",
            type: "who",
            options: [{ label: "Bunk 1", value: "g1" }]
          }
        ],
        rows: [{ Id: "r1", Name: "Swim" }],
        weeks: [{ Id: "w1", Name: "Week 1" }],
        weeksHeading: "Runs in"
      });
      listen(element);
      await flush();
      change(field(element, 1, "Name"), "Art");
      await flush();
      allValid(element);
      press(field(element, 1, "Name"), "Enter");
      await flush();
      const blank = rows(element)[1];
      expect(blank.querySelector("input[data-week]").disabled).toBe(true);
      expect(blank.querySelector('[data-id="who-toggle"]').disabled).toBe(true);
      // Every Change button is named for its row.
      expect(
        rows(element)[0]
          .querySelector('[data-id="who-toggle"]')
          .getAttribute("aria-label")
      ).toBe("Edit: Who, Swim");
    });

    it("CORE-6.39: a new row says its name, and what the page called it when it was last refused", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      const add = async (name) => {
        change(field(element, 2, "Name"), name);
        change(field(element, 2, "StartTime__c"), "09:00");
        await flush();
        allValid(element);
        addButton(element).click();
        await flush();
      };
      await add("Carpool");
      expect(sent[0].name).toBe("Carpool");
      expect(sent[0].sentBefore).toBeNull();
      sent[0].onFailure(["the first"]);
      sent[0].onDone();
      await flush();
      await add("Bus");
      expect(sent[1].name).toBe("Bus");
      expect(sent[1].sentBefore).toEqual(["the first"]);
    });

    it("a refused add puts the cursor back where it was: the field, or the Add button", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Carpool");
      change(field(element, 2, "StartTime__c"), "09:00");
      await flush();
      allValid(element);
      press(field(element, 2, "StartTime__c"), "Enter");
      await flush();
      let focus = jest.spyOn(HTMLElement.prototype, "focus");
      sent[0].onFailure();
      sent[0].onDone();
      await flush();
      let focused = focus.mock.contexts.map(
        (el) => el.dataset.field || el.dataset.id
      );
      focus.mockRestore();
      expect(focused).toContain(nsName("StartTime__c"));
      allValid(element);
      addButton(element).click();
      await flush();
      focus = jest.spyOn(HTMLElement.prototype, "focus");
      sent[1].onFailure();
      sent[1].onDone();
      await flush();
      focused = focus.mock.contexts.map((el) => el.dataset.id);
      focus.mockRestore();
      expect(focused).toContain("add");
    });

    it("CORE-6.25: a new row with no answer comes back empty, so it can't be sent twice", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Carpool");
      change(field(element, 2, "StartTime__c"), "09:00");
      await flush();
      allValid(element);
      addButton(element).click();
      await flush();
      sent[0].onUnknown();
      sent[0].onDone();
      await flush();
      expect(field(element, 2, "Name").value || "").toBe("");
      addButton(element).click();
      await flush();
      expect(sent).toHaveLength(1);
    });

    it("CORE-6.44: a new row done but not shown adds no row without an Id, and the blank row is emptied", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Carpool");
      change(field(element, 2, "StartTime__c"), "09:00");
      await flush();
      allValid(element);
      addButton(element).click();
      await flush();
      expect(typeof sent[0].onDoneUnshown).toBe("function");
      sent[0].onDoneUnshown();
      sent[0].onDone();
      await flush();
      // Only the rows there were, then the blank row, empty: nothing to edit into a second one.
      expect(field(element, 2, "Name").value || "").toBe("");
      expect(field(element, 3, "Name")).toBeUndefined();
      addButton(element).click();
      await flush();
      expect(sent).toHaveLength(1);
    });

    describe("CORE-6.25: a new row with no answer, once the screen has read what is there", () => {
      const typeAndAdd = async (element, name) => {
        change(field(element, 2, "Name"), name);
        change(field(element, 2, "StartTime__c"), "09:00");
        await flush();
        allValid(element);
        addButton(element).click();
        await flush();
      };
      /** Sent with no answer; then the screen's rows, then told they were read. */
      const unsure = async (name, { list, before } = {}) => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        await typeAndAdd(element, name);
        sent[0].onUnknown();
        sent[0].onDone();
        await flush();
        if (before) await before(element);
        if (list) element.rows = list;
        sent[0].onRead();
        await flush();
        await flush();
        return element;
      };
      const blankName = (element, row = 2) =>
        field(element, row, "Name").value || "";

      it("not there: its words come back, and that is said", async () => {
        const element = await unsure("Carpool", { list: ROWS });
        expect(blankName(element)).toBe("Carpool");
        expect(
          element.shadowRoot.querySelector('[data-id="announce"]').saying
        ).toMatch(/Carpool isn't in the list: what you typed is back\./);
      });

      it("made after all: it is a row, and the blank row stays empty", async () => {
        const list = [...ROWS, { ...ROWS[0], Id: "new1", Name: "Carpool" }];
        expect(blankName(await unsure("Carpool", { list }), 3)).toBe("");
      });

      it("made, kept by Salesforce without the space typed after it", async () => {
        const list = [...ROWS, { ...ROWS[0], Id: "new1", Name: "Carpool" }];
        expect(blankName(await unsure("Carpool ", { list }), 3)).toBe("");
      });

      it("CORE-6.44: made, kept by Salesforce with the spaces inside it made one", async () => {
        const list = [...ROWS, { ...ROWS[0], Id: "new1", Name: "Free Swim" }];
        expect(blankName(await unsure("Free  Swim", { list }), 3)).toBe("");
      });

      it("a row of that name that was there before isn't it: its words come back", async () => {
        const list = [{ ...ROWS[0], Name: "Carpool" }, ROWS[1]];
        const element = render({ columns: COLUMNS, rows: list });
        const sent = listen(element);
        await flush();
        await typeAndAdd(element, "Carpool");
        sent[0].onUnknown();
        sent[0].onDone();
        await flush();
        element.rows = list;
        sent[0].onRead();
        await flush();
        await flush();
        expect(blankName(element)).toBe("Carpool");
      });

      it("told nothing (the read failed): the blank row stays empty, so it isn't sent again", async () => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        await typeAndAdd(element, "Carpool");
        sent[0].onUnknown();
        sent[0].onDone();
        await flush();
        await flush();
        expect(blankName(element)).toBe("");
        // Leaving the blank row doesn't send it either.
        field(element, 2, "Name").dispatchEvent(
          new CustomEvent("focusout", { bubbles: true })
        );
        await flush();
        expect(sent).toHaveLength(1);
      });

      it("rows given again before the read are not the read: the blank row stays empty", async () => {
        const element = render({ columns: COLUMNS, rows: ROWS });
        const sent = listen(element);
        await flush();
        await typeAndAdd(element, "Carpool");
        sent[0].onUnknown();
        sent[0].onDone();
        await flush();
        element.rows = [...ROWS];
        await flush();
        expect(blankName(element)).toBe("");
      });

      it("something typed in the blank row since stays", async () => {
        const element = await unsure("Carpool", {
          rows: ROWS,
          before: async (el) => {
            change(field(el, 2, "Name"), "Bus");
            await flush();
          }
        });
        expect(blankName(element)).toBe("Bus");
      });
    });

    it("keeps the row's week strip shown while the question is open (focus comes back to the tick)", async () => {
      let reply;
      const ask = jest.fn(
        () =>
          new Promise((resolve) => {
            reply = resolve;
          })
      );
      const element = render({
        objectApiName: "Group__c",
        columns: [COLUMNS[0]],
        rows: [{ Id: "g1", Name: "Bunk 1" }],
        weeks: [{ Id: "w1", Name: "Week 1" }],
        weeksHeading: "Runs in",
        beforeWeekOff: ask
      });
      await flush();
      const row = () => rows(element)[0];
      expect(row().classList).not.toContain("row_asking");
      change(row().querySelector("input[data-week]"), false);
      await flush();
      expect(row().classList).toContain("row_asking");
      // Only the row asked about.
      expect(rows(element)[1].classList).not.toContain("row_asking");
      // The page redraws while it looks (it is busy): the columns come again, the row with them.
      element.columns = packaged({ columns: [COLUMNS[0]] }).columns;
      await flush();
      expect(row().classList).toContain("row_asking");
      // The question had focus; the page put it elsewhere (it can't reach inside the table).
      document.body.focus();
      reply(false);
      await flush();
      await flush();
      expect(row().classList).not.toContain("row_asking");
      expect(row().querySelector("input[data-week]").checked).toBe(true);
      // The table puts it back on the tick itself.
      expect(element.shadowRoot.activeElement).toBe(
        row().querySelector("input[data-week]")
      );
    });

    it("asks before a week is turned off on a saved row; no puts the tick back", async () => {
      const ask = jest.fn();
      const element = render({
        objectApiName: "Group__c",
        columns: [COLUMNS[0]],
        rows: [{ Id: "g1", Name: "Bunk 1" }],
        weeks: [{ Id: "w1", Name: "Week 1" }],
        weeksHeading: "Runs in",
        beforeWeekOff: ask
      });
      const sent = listen(element);
      await flush();
      const box = () => rows(element)[0].querySelector("input[data-week]");
      ask.mockResolvedValueOnce(false);
      change(box(), false);
      await flush();
      await flush();
      expect(ask).toHaveBeenCalledWith({
        recordId: "g1",
        name: "Bunk 1",
        weekId: "w1",
        weekName: "Week 1"
      });
      expect(box().checked).toBe(true);
      expect(sent.length).toBe(0);
      ask.mockResolvedValueOnce(true);
      allValid(element);
      change(box(), false);
      await flush();
      await flush();
      expect(sent[0].extras.weeksOff).toEqual([{ target: "g1", week: "w1" }]);
      // The blank row's weeks are not asked about.
      change(rows(element)[1].querySelector("input[data-week]"), false);
      await flush();
      expect(ask).toHaveBeenCalledTimes(2);
    });

    it("the not-saved mark: kept across a reload, read with each field, and gone once typed back, saved or put back", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      const refuse = async (value) => {
        change(field(element, 1, "Name"), value);
        await flush();
        allValid(element);
        leave(element, 1);
        const detail = sent[sent.length - 1];
        detail.onFailure();
        detail.onDone();
        await flush();
      };
      const marked = () => rows(element)[1].classList.contains("not-saved");
      await refuse("Clash");
      // Another row's save reloads the table: the mark stays.
      element.rows = packaged({ rows: [...ROWS] }).rows;
      await flush();
      expect(marked()).toBe(true);
      expect(field(element, 1, "Name").label).toBe("Name, not saved");
      // Typed back: nothing unsaved; typing again is not marked before any save.
      change(field(element, 1, "Name"), "Lunch");
      await flush();
      change(field(element, 1, "Name"), "Lunch 2");
      await flush();
      expect(marked()).toBe(false);
      // A refusal, then Escape, then new typing: no mark.
      await refuse("Clash");
      press(field(element, 1, "Name"), "Escape");
      change(field(element, 1, "Name"), "Lunch 3");
      await flush();
      expect(marked()).toBe(false);
      // A refusal, then a save that goes through, then new typing: no mark.
      await refuse("Clash");
      leave(element, 1);
      const detail = sent[sent.length - 1];
      detail.onSaved({ id: "a2", changed: [] });
      element.rows = packaged({
        rows: [ROWS[0], { ...ROWS[1], Name: "Clash" }]
      }).rows;
      detail.onDone();
      await flush();
      change(field(element, 1, "Name"), "Lunch 4");
      await flush();
      expect(marked()).toBe(false);
    });

    it("after a refused save, typing back to the saved value is nothing to save", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      const sent = listen(element);
      await flush();
      change(field(element, 1, "Name"), "Clash");
      await flush();
      allValid(element);
      leave(element, 1);
      sent[0].onFailure();
      sent[0].onDone();
      await flush();
      change(field(element, 1, "Name"), "Lunch");
      await flush();
      leave(element, 1);
      expect(sent.length).toBe(1);
    });

    it("the page handing over the same starting values again keeps the blank row's typing", async () => {
      const element = render({
        columns: COLUMNS,
        rows: ROWS,
        newRowDefaults: { PartOfDay__c: "Morning" }
      });
      await flush();
      change(field(element, 2, "Name"), "Half typed");
      await flush();
      element.newRowDefaults = nsRecord({ PartOfDay__c: "Morning" });
      await flush();
      expect(field(element, 2, "Name").value).toBe("Half typed");
    });

    it("leaving a filled-in blank row checks its fields quietly; Enter shows what's wrong", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      listen(element);
      await flush();
      change(field(element, 2, "Name"), "Swim");
      change(field(element, 2, "StartTime__c"), "13:30");
      await flush();
      allValid(element);
      const time = field(element, 2, "StartTime__c");
      time.checkValidity = jest.fn(() => false);
      time.reportValidity = jest.fn(() => false);
      leave(element, 2);
      expect(time.checkValidity).toHaveBeenCalled();
      expect(time.reportValidity).not.toHaveBeenCalled();
    });
  });

  describe("showing only some rows", () => {
    const LOCATION_COLUMNS = [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: "LocationType__c",
        label: "Location type",
        type: "picklist",
        options: [
          { label: "None", value: "" },
          { label: "Field", value: "t1" }
        ]
      }
    ];
    const LOCATIONS = [
      { Id: "l1", Name: "Pool" },
      { Id: "l2", Name: "Field A", LocationType__c: "t1" },
      { Id: "l3", Name: "Field B", LocationType__c: "t1" }
    ];
    const names = (element) =>
      [...element.shadowRoot.querySelectorAll('[data-field="Name"]')].map(
        (input) => input.value
      );

    it("shows only the chosen type, or rows with no type; the blank row always", async () => {
      const element = render({
        objectApiName: "Location__c",
        addLabel: "Add Location",
        columns: LOCATION_COLUMNS,
        rows: LOCATIONS,
        filterField: "LocationType__c",
        filterValue: "t1"
      });
      await flush();
      expect(names(element)).toEqual(["Field A", "Field B", undefined]);
      element.filterValue = "";
      await flush();
      expect(names(element)).toEqual(["Pool", undefined]);
      element.filterValue = undefined;
      await flush();
      expect(names(element)).toEqual(["Pool", "Field A", "Field B", undefined]);
    });

    it("a row whose type is changed stays until it is saved; the blank row starts with the chosen type", async () => {
      const element = render({
        objectApiName: "Location__c",
        addLabel: "Add Location",
        columns: LOCATION_COLUMNS,
        rows: LOCATIONS,
        filterField: "LocationType__c",
        filterValue: "t1"
      });
      const sent = listen(element);
      await flush();
      expect(field(element, 2, "LocationType__c").value).toBe("t1");
      change(field(element, 0, "LocationType__c"), "");
      await flush();
      expect(names(element)).toEqual(["Field A", "Field B", undefined]);
      allValid(element);
      leave(element, 0);
      expect(sent[0].record).toEqual({
        sobjectType: "Location__c",
        Id: "l2",
        LocationType__c: null
      });
      // Saved: the reload has it with no type, so it leaves this view.
      await answer(element, sent[0], { id: "l2", changed: [] }, [
        LOCATIONS[0],
        { Id: "l2", Name: "Field A" },
        LOCATIONS[2]
      ]);
      expect(names(element)).toEqual(["Field B", undefined]);
    });

    it("says so when nothing matches", async () => {
      const element = render({
        objectApiName: "Location__c",
        columns: LOCATION_COLUMNS,
        rows: [LOCATIONS[0]],
        filterField: "LocationType__c",
        filterValue: "t1"
      });
      await flush();
      expect(
        element.shadowRoot.querySelector('[data-id="none-shown"] c-empty-state')
          .title
      ).toBe("Nothing to show with this choice.");
    });
  });

  describe("Runs in weeks", () => {
    const GROUP_COLUMNS = [
      { fieldName: "Name", label: "Name", type: "text", required: true }
    ];
    const GROUPS = [
      { Id: "g1", Name: "Bunk 1" },
      { Id: "g2", Name: "Bunk 2" }
    ];
    const WEEKS = [
      { Id: "w1", Name: "Week 1" },
      { Id: "w2", Name: "Week 2" },
      { Id: "w3", Name: "Week 3" }
    ];
    // Bunk 2 does not run in Week 3; an activity's week exception is not this table's.
    const EXCEPTIONS = [
      { Id: "x1", Week__c: "w3", Group__c: "g2" },
      { Id: "x2", Week__c: "w1", Activity__c: "a9" }
    ];

    function renderGroups(props = {}) {
      return render({
        title: "Bunks in Juniors",
        objectApiName: "Group__c",
        addLabel: "Add Bunk",
        columns: GROUP_COLUMNS,
        rows: GROUPS,
        weeks: WEEKS,
        weekExceptions: EXCEPTIONS,
        weeksHeading: "Runs in",
        newRowDefaults: { Division__c: "d1" },
        ...props
      });
    }

    function rowTicks(element, rowIndex) {
      return [...rows(element)[rowIndex].querySelectorAll("input[data-week]")];
    }
    const ticks = (element, rowIndex) =>
      rowTicks(element, rowIndex).map((box) => box.checked);
    const tick = (element, rowIndex, weekIndex) =>
      rowTicks(element, rowIndex)[weekIndex];

    it("ticks every week a row runs in, under the heading", async () => {
      const element = renderGroups();
      await flush();
      expect(
        element.shadowRoot.querySelector('[data-id="weeks-heading"]')
          .textContent
      ).toContain("Runs in");
      expect(ticks(element, 0)).toEqual([true, true, true]);
      expect(ticks(element, 1)).toEqual([true, true, false]);
      expect(tick(element, 1, 2).getAttribute("aria-label")).toBe(
        "Bunk 2 · Week 3"
      );
      expect(ticks(element, 2)).toEqual([true, true, true]);
      expect(tick(element, 2, 0).getAttribute("aria-label")).toBe(
        "Add Bunk · Week 1"
      );
    });

    it("has no week ticks without a heading", async () => {
      const element = renderGroups({ weeksHeading: undefined });
      await flush();
      expect(
        element.shadowRoot.querySelectorAll("input[data-week]").length
      ).toBe(0);
    });

    it("unticking stores a week exception; ticking again removes it", async () => {
      const element = renderGroups();
      const sent = listen(element);
      await flush();
      change(tick(element, 0, 1), false);
      change(tick(element, 1, 2), true);
      await flush();
      allValid(element);
      leave(element, 0);
      await answer(element, sent[0], { id: "g1", changed: [] });
      leave(element, 1);
      expect(sent.map((d) => d.record)).toEqual([
        { sobjectType: "Group__c", Id: "g1" },
        { sobjectType: "Group__c", Id: "g2" }
      ]);
      expect(sent[0].extras).toEqual({
        weeksOff: [{ target: "g1", week: "w2" }],
        weeksBackOn: []
      });
      expect(sent[1].extras).toEqual({ weeksOff: [], weeksBackOn: ["x1"] });
    });

    it("the blank row runs in every week until a week is unticked", async () => {
      const element = renderGroups();
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Bunk 3");
      change(tick(element, 2, 0), false);
      await flush();
      allValid(element);
      addButton(element).click();
      expect(sent[0].record.Name).toBe("Bunk 3");
      expect(sent[0].extras.weeksOff).toEqual([{ row: 0, week: "w1" }]);
    });

    it("a tick on a saved row is saved the moment it is clicked, as on the desktop", async () => {
      const element = renderGroups();
      const sent = listen(element);
      await flush();
      allValid(element);
      change(tick(element, 0, 1), false);
      await flush();
      expect(sent.length).toBe(1);
      expect(sent[0].extras.weeksOff).toEqual([{ target: "g1", week: "w2" }]);
      // The blank row's ticks wait for it to be added.
      change(tick(element, 2, 0), false);
      await flush();
      expect(sent.length).toBe(1);
    });

    it("unticking and ticking again is no change", async () => {
      const element = renderGroups();
      const sent = listen(element);
      await flush();
      change(tick(element, 0, 0), false);
      change(tick(element, 0, 0), true);
      await flush();
      allValid(element);
      leave(element, 0);
      expect(sent.length).toBe(0);
    });

    it("keeps unsaved ticks when something else is saved, and drops them once saved", async () => {
      const element = renderGroups();
      const sent = listen(element);
      await flush();
      change(tick(element, 0, 0), false);
      element.rows = packaged({ rows: [...GROUPS] }).rows;
      element.weekExceptions = packaged({
        weekExceptions: [...EXCEPTIONS]
      }).weekExceptions;
      await flush();
      expect(ticks(element, 0)).toEqual([false, true, true]);

      allValid(element);
      leave(element, 0);
      sent[0].onSaved({ id: "g1", changed: [] });
      element.rows = packaged({ rows: [...GROUPS] }).rows;
      element.weekExceptions = packaged({
        weekExceptions: [
          ...EXCEPTIONS,
          { Id: "x3", Week__c: "w1", Group__c: "g1" }
        ]
      }).weekExceptions;
      sent[0].onDone();
      await flush();
      expect(ticks(element, 0)).toEqual([false, true, true]);
      // Someone else ticks it again later: the table shows theirs.
      element.weekExceptions = packaged({
        weekExceptions: [...EXCEPTIONS]
      }).weekExceptions;
      await flush();
      expect(ticks(element, 0)).toEqual([true, true, true]);
      leave(element, 0);
      expect(sent.length).toBe(1);
    });

    it("Escape puts the saved ticks back", async () => {
      const element = renderGroups();
      await flush();
      change(tick(element, 1, 2), true);
      await flush();
      press(field(element, 1, "Name"), "Escape");
      await flush();
      expect(ticks(element, 1)).toEqual([true, true, false]);
    });

    it("each kind of item reads its own weeks off", async () => {
      const kinds = [
        "Activity__c",
        "Location__c",
        "FixedActivity__c",
        "RecurringActivity__c"
      ];
      // The week exception's field naming each kind of item has the kind's own name.
      const tables = kinds.map((kind) =>
        render({
          objectApiName: kind,
          columns: GROUP_COLUMNS,
          rows: [{ Id: "i1", Name: "Item" }],
          weeks: WEEKS,
          weekExceptions: [{ Id: "x9", Week__c: "w2", [kind]: "i1" }],
          weeksHeading: "Runs in"
        })
      );
      await flush();
      expect(tables.map((element) => ticks(element, 0))).toEqual(
        kinds.map(() => [true, false, true])
      );
    });

    it("sends a row and its week ticks together", async () => {
      const element = renderGroups();
      const sent = listen(element);
      await flush();
      change(field(element, 1, "Name"), "Bunk Two");
      change(tick(element, 1, 0), false);
      await flush();
      allValid(element);
      leave(element, 1);
      expect(sent[0].record).toEqual({
        sobjectType: "Group__c",
        Id: "g2",
        Name: "Bunk Two"
      });
      expect(sent[0].extras).toEqual({
        weeksOff: [{ target: "g2", week: "w1" }],
        weeksBackOn: []
      });
    });
  });

  describe("who a row covers", () => {
    const WHO = {
      fieldName: "Coverages__r",
      label: "Who",
      type: "who",
      everyone: "Everyone in Main",
      options: [
        { label: "Unit: Juniors", value: "d1" },
        { label: "Bunk 1 (Juniors)", value: "g1" },
        { label: "Bunk 2 (Juniors)", value: "g2" }
      ]
    };
    const SWIM = [
      {
        Id: "r1",
        Name: "Swim",
        Monday__c: true,
        Coverages__r: [{ Id: "c1", Group__c: "g1" }]
      },
      { Id: "r2", Name: "Lunch", Monday__c: true }
    ];

    function renderRecurring(rowList = SWIM) {
      return render({
        objectApiName: "RecurringActivity__c",
        addLabel: "Add Recurring activity",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          { fieldName: "Monday__c", label: "Monday", type: "checkbox" },
          WHO
        ],
        rows: rowList,
        newRowDefaults: { Program__c: "p1", Monday__c: false },
        notesHeading: "Left out",
        rowNotes: { r1: "Bunk 3 is morning only and is left out." }
      });
    }

    const summaries = (element) =>
      [...element.shadowRoot.querySelectorAll('[data-id="who"]')].map((w) =>
        w.textContent.trim()
      );
    const toggle = (element, row) =>
      element.shadowRoot.querySelectorAll('[data-id="who-toggle"]')[row];
    const picker = (element) =>
      element.shadowRoot.querySelector('[data-id="who-picker"]');

    it("shows who each row covers, everyone when it names nobody", async () => {
      const element = renderRecurring();
      await flush();
      expect(summaries(element)).toEqual([
        "Bunk 1 (Juniors)",
        "Everyone in Main",
        "Everyone in Main"
      ]);
      expect(picker(element)).toBeNull();
    });

    // CORE-6.6: a who this column doesn't offer (another program's) is counted, never shown as
    // its record Id.
    it("a who the column doesn't offer is counted, never shown as an Id", async () => {
      const element = renderRecurring([
        {
          Id: "r1",
          Name: "Swim",
          Monday__c: true,
          Coverages__r: [
            { Id: "c1", Group__c: "g1" },
            { Id: "c2", Group__c: "a0Bxx0000000009" }
          ]
        },
        {
          Id: "r2",
          Name: "Lunch",
          Monday__c: true,
          Coverages__r: [{ Id: "c3", Group__c: "a0Bxx0000000009" }]
        }
      ]);
      await flush();
      expect(summaries(element).slice(0, 2)).toEqual([
        "Bunk 1 (Juniors) and 1 other",
        "1 other"
      ]);
      expect(element.shadowRoot.textContent).not.toContain("a0Bxx");
    });

    it("an activity's who can do it: its own rows, by division or group", async () => {
      const element = render({
        objectApiName: "Activity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          { ...WHO, fieldName: "Eligibilities__r", everyone: "Everyone" }
        ],
        rows: [
          {
            Id: "a1",
            Name: "Swim",
            Eligibilities__r: [{ Id: "e1", Division__c: "d1" }]
          },
          {
            Id: "a2",
            Name: "Art",
            Eligibilities__r: [{ Id: "e2", Group__c: "g2" }]
          }
        ]
      });
      await flush();
      expect(summaries(element).slice(0, 2)).toEqual([
        "Unit: Juniors",
        "Bunk 2 (Juniors)"
      ]);
    });

    it("opens ticks under the row; Done saves the choice with who it covered", async () => {
      const element = renderRecurring();
      const sent = listen(element);
      await flush();
      toggle(element, 1).click();
      await flush();
      const listbox = picker(element);
      // A labelled group of ticks, as the desktop's (FixedEventsScreen.jsx), not two lists.
      expect(listbox.tagName).toBe("LIGHTNING-CHECKBOX-GROUP");
      expect(listbox.options).toEqual(WHO.options);
      expect(listbox.value).toEqual([]);
      expect(listbox.label).toBe("Who: Lunch (Everyone in Main)");
      listbox.dispatchEvent(
        new CustomEvent("change", { detail: { value: ["d1"] } })
      );
      await flush();
      expect(summaries(element)[1]).toBe("Unit: Juniors");
      // Moving from the row into its picker is staying in the row.
      leave(element, 1, picker(element));
      expect(sent.length).toBe(0);
      allValid(element);
      toggle(element, 1).click();
      expect(sent[0].record).toEqual({
        sobjectType: "RecurringActivity__c",
        Id: "r2"
      });
      expect(sent[0].extras.who).toEqual([{ target: "r2", targets: ["d1"] }]);
      expect(sent[0].seenWho).toEqual([]);
    });

    // ELECT-7.4: a set's who follows its time block's program, and what it names stays offered.
    it("a row's own who ticks (optionsForValues) keep what it names, so it can be unticked", async () => {
      const element = render({
        objectApiName: "RecurringActivity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            ...WHO,
            optionsForValues: (values) => {
              return values.Name === "Swim" ? [WHO.options[0]] : WHO.options;
            }
          }
        ],
        rows: SWIM
      });
      await flush();
      toggle(element, 0).click();
      await flush();
      // Swim's own choice is the division; Bunk 1, which it names, stays; Bunk 2 doesn't show.
      expect(picker(element).options).toEqual([WHO.options[0], WHO.options[1]]);
      expect(picker(element).value).toEqual(["g1"]);
    });

    it("who is compared with what the director first saw, across reloads and a save in between", async () => {
      const element = renderRecurring();
      const sent = listen(element);
      await flush();
      toggle(element, 0).click();
      await flush();
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: ["g2"] } })
      );
      await flush();
      // Someone else's who arrives with a reload, under the director's choice.
      element.rows = packaged({
        rows: [
          { ...SWIM[0], Coverages__r: [{ Id: "c9", Division__c: "d1" }] },
          SWIM[1]
        ]
      }).rows;
      await flush();
      // A second change keeps what was first seen.
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: ["g1", "g2"] } })
      );
      await flush();
      allValid(element);
      // Leaving into the picker is staying; leaving the picker's row saves.
      const whoRow = element.shadowRoot.querySelector("tr[data-who-row]");
      whoRow.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: null })
      );
      expect(sent.length).toBe(1);
      expect(sent[0].seenWho).toEqual(["g1"]);
      // Changed again while that save is going: compared with what was just sent.
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: ["g1"] } })
      );
      sent[0].onSaved({ id: "r1", changed: [] });
      element.rows = packaged({
        rows: [
          {
            ...SWIM[0],
            Coverages__r: [
              { Id: "c1", Group__c: "g1" },
              { Id: "c2", Group__c: "g2" }
            ]
          },
          SWIM[1]
        ]
      }).rows;
      sent[0].onDone();
      await flush();
      leave(element, 0);
      expect(sent[1].seenWho).toEqual(["g1", "g2"]);
      expect(sent[1].extras.who).toEqual([{ target: "r1", targets: ["g1"] }]);
    });

    it("someone else changed who: theirs and yours by name", async () => {
      const element = renderRecurring();
      const sent = listen(element);
      await flush();
      toggle(element, 0).click();
      await flush();
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: ["g2"] } })
      );
      await flush();
      allValid(element);
      toggle(element, 0).click();
      expect(sent[0].seenWho).toEqual(["g1"]);
      sent[0].onSaved({
        changed: [],
        theirs: { Id: "r1" },
        theirWho: ["d1", "g9"]
      });
      sent[0].onDone();
      await flush();
      const dialog = element.shadowRoot.querySelector('[data-id="conflict"]');
      expect(dialog.querySelector(".conflict-where").textContent).toBe(
        "Swim · Who"
      );
      expect(dialog.querySelector('[data-id="theirs"]').textContent).toBe(
        "Unit: Juniors"
      );
      expect(dialog.querySelector('[data-id="yours"]').textContent).toBe(
        "Bunk 2 (Juniors)"
      );
      dialog.querySelector('[data-id="use-yours"]').click();
      await flush();
      expect(sent[1].seenWho).toEqual(["d1", "g9"]);
      expect(sent[1].extras.who).toEqual([{ target: "r1", targets: ["g2"] }]);
    });

    it("the blank row is added with its who", async () => {
      const element = renderRecurring();
      const sent = listen(element);
      await flush();
      change(field(element, 2, "Name"), "Gym");
      toggle(element, 2).click();
      await flush();
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: ["g2"] } })
      );
      await flush();
      allValid(element);
      addButton(element).click();
      expect(sent[0].record).toEqual({
        sobjectType: "RecurringActivity__c",
        SortOrder__c: 3,
        Program__c: "p1",
        Monday__c: false,
        Name: "Gym"
      });
      expect(sent[0].extras.who).toEqual([{ row: 0, targets: ["g2"] }]);
    });

    it("keeps a chosen who when something else on the screen is saved; Escape puts it back", async () => {
      const element = renderRecurring();
      await flush();
      toggle(element, 0).click();
      await flush();
      picker(element).dispatchEvent(
        new CustomEvent("change", { detail: { value: ["g1", "g2"] } })
      );
      await flush();
      element.rows = packaged({ rows: SWIM.map((row) => ({ ...row })) }).rows;
      await flush();
      expect(summaries(element)[0]).toBe("Bunk 1 (Juniors), Bunk 2 (Juniors)");
      expect(picker(element)).not.toBeNull();
      press(field(element, 0, "Name"), "Escape");
      await flush();
      expect(summaries(element)[0]).toBe("Bunk 1 (Juniors)");
    });

    it("a fix offered in a row's note is saved at once", async () => {
      const element = renderRecurring();
      element.rowActions = packaged({
        rowActions: {
          r2: [
            {
              key: "keep",
              label: "Keep Period 2 – Snack",
              changes: { LastTimeBlock__c: "b9" }
            },
            {
              key: "stretch",
              label: "Stretch to Period 2 – Period 3",
              changes: { Length__c: 3 }
            }
          ]
        }
      }).rowActions;
      const sent = listen(element);
      await flush();
      const buttons = element.shadowRoot.querySelectorAll(
        '[data-id="row-action"]'
      );
      expect([...buttons].map((b) => b.label)).toEqual([
        "Keep Period 2 – Snack",
        "Stretch to Period 2 – Period 3"
      ]);
      allValid(element);
      buttons[1].click();
      expect(sent[0].record).toEqual({
        sobjectType: "RecurringActivity__c",
        Id: "r2",
        Length__c: 3
      });
      expect(sent[0].seen).toEqual({
        sobjectType: "RecurringActivity__c",
        Length__c: null
      });
    });

    it("shows each saved row's note", async () => {
      const element = renderRecurring();
      await flush();
      const notes = [
        ...element.shadowRoot.querySelectorAll('[data-id="note"]')
      ].map((n) => n.textContent.trim());
      expect(notes).toEqual([
        "Bunk 3 is morning only and is left out.",
        "",
        ""
      ]);
    });
  });

  it("shows a note worked out from a saved row's unsaved values while it applies", async () => {
    const element = render({
      columns: COLUMNS,
      rows: ROWS,
      draftNoteHeading: "Moving",
      draftNote: (values, original) => {
        return values.Name !== original.Name
          ? `Renamed to ${values.Name}`
          : null;
      }
    });
    await flush();
    expect(element.shadowRoot.querySelector('[data-id="note"]')).toBe(null);
    change(field(element, 0, "Name"), "Swim time");
    await flush();
    const notes = [...element.shadowRoot.querySelectorAll('[data-id="note"]')];
    expect(notes.map((n) => n.textContent.trim())).toEqual([
      "Renamed to Swim time",
      "",
      ""
    ]);
    expect(element.shadowRoot.textContent).toContain("Moving");
    // Read out once, in the table's one live region; no note cell is a live region of its own,
    // so a reload never reads every note at once.
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="announce"]').saying
    ).toBe("Renamed to Swim time");
    expect(
      element.shadowRoot.querySelectorAll('[data-id="note"][aria-live]').length
    ).toBe(0);
    // Another row's new note is said in its turn.
    change(field(element, 1, "Name"), "Archery");
    await flush();
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="announce"]').saying
    ).toBe("Renamed to Archery");
  });

  describe("a row's details", () => {
    const ACTIVITIES = [
      { Id: "a1", Name: "Swim" },
      { Id: "a2", Name: "Art" }
    ];
    const renderActivities = (props = {}) =>
      render({
        objectApiName: "Activity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true }
        ],
        rows: ACTIVITIES,
        detailsLabel: "Details",
        ...props
      });
    const buttons = (element) => [
      ...element.shadowRoot.querySelectorAll('[data-id="details"]')
    ];

    it("each saved row has a Details button that asks to open its details (desktop's row Edit)", async () => {
      const element = renderActivities({ detailsOpenFor: "a2" });
      await flush();
      const handler = jest.fn();
      element.addEventListener("details", handler);
      // Saved rows only: the blank row has nothing to open yet.
      expect(buttons(element).map((b) => b.getAttribute("aria-label"))).toEqual(
        ["Swim Details", "Art Details"]
      );
      // The row's chevron (step 3b): no words, named for its row, among the row's end tools.
      expect(buttons(element)[0].textContent.trim()).toBe("");
      expect(buttons(element)[0].closest(".tools")).not.toBeNull();
      expect(
        buttons(element).map((b) => b.getAttribute("aria-expanded"))
      ).toEqual(["false", "true"]);
      // The row whose details are open carries the selection line; the chevron turns.
      expect(
        rows(element).map((tr) => tr.classList.contains("row_selected"))
      ).toEqual([false, true, false]);
      expect(
        buttons(element)[1].querySelector("svg").getAttribute("class")
      ).toContain("turned");
      buttons(element)[0].click();
      expect(handler.mock.calls[0][0].detail).toEqual({ recordId: "a1" });
    });

    it("the cursor goes back to the row's button when its details close", async () => {
      const element = renderActivities();
      await flush();
      element.focusDetailsOf("a2");
      expect(element.shadowRoot.activeElement).toBe(buttons(element)[1]);
    });

    it("no button without a label", async () => {
      const element = renderActivities({ detailsLabel: undefined });
      await flush();
      expect(buttons(element)).toEqual([]);
    });
  });

  describe("the shared table pattern (ADR 0015 choice 11)", () => {
    const WEEKS = [
      { Id: "w1", Name: "Week 1" },
      { Id: "w2", Name: "Week 2" },
      { Id: "w3", Name: "Week 3" },
      { Id: "w4", Name: "Week 4" }
    ];
    const GROUPS = [
      { Id: "g1", Name: "Sprouts", Division__c: "d1" },
      { Id: "g2", Name: "Cedar", Division__c: "d1" },
      { Id: "g3", Name: "Pine", Division__c: "d1" },
      { Id: "g4", Name: "Oak", Division__c: "d1" }
    ];
    // Cedar is off week 3; Pine off weeks 1, 2 and 4; Oak off every week.
    const EXCEPTIONS = [
      { Id: "x1", Week__c: "w3", Group__c: "g2" },
      { Id: "x2", Week__c: "w1", Group__c: "g3" },
      { Id: "x3", Week__c: "w2", Group__c: "g3" },
      { Id: "x4", Week__c: "w4", Group__c: "g3" },
      ...WEEKS.map((w, i) => ({
        Id: `x${5 + i}`,
        Week__c: w.Id,
        Group__c: "g4"
      }))
    ];
    const DIVISIONS = [
      { label: "Juniors", value: "d1" },
      { label: "Seniors", value: "d2" }
    ];
    const COLUMNS_MORE = [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: "Division__c",
        label: "Division",
        type: "picklist",
        required: true,
        savedOnly: true,
        more: true,
        options: DIVISIONS
      }
    ];
    const renderSection = (props = {}) =>
      render({
        title: "Bunks in Juniors",
        objectApiName: "Group__c",
        addLabel: "Add Bunk",
        columns: COLUMNS_MORE,
        rows: GROUPS,
        weeks: WEEKS,
        weekExceptions: EXCEPTIONS,
        weeksHeading: "Weeks",
        newRowDefaults: { Division__c: "d1" },
        ...props
      });
    const words = (element) =>
      [...element.shadowRoot.querySelectorAll('[data-id="weeks-text"]')].map(
        (el) => [el.textContent.trim(), el.classList.contains("exception")]
      );
    const q = (element, selector) => element.shadowRoot.querySelector(selector);

    it("shows the weeks as the exception, in words, the rule quiet", async () => {
      const element = renderSection();
      await flush();
      expect(words(element)).toEqual([
        ["Every week", false],
        ["Off Week 3", true],
        ["Off Weeks 1–2, 4", true],
        ["No weeks", true],
        // The blank row runs in every week until a week is unticked.
        ["Every week", false]
      ]);
    });

    it("a place says Closed; the camp's own word for a week can replace Wk", async () => {
      const element = renderSection({
        weekWords: { every: "Every session", off: "Closed", one: "Session" }
      });
      await flush();
      expect(words(element).map(([text]) => text)).toEqual([
        "Every session",
        "Closed Session 3",
        "Closed Weeks 1–2, 4",
        "No weeks",
        "Every session"
      ]);
    });

    it("one Weeks column with a fine strip of numbered ticks, not a column per week", async () => {
      const element = renderSection();
      await flush();
      const heads = [
        ...element.shadowRoot.querySelectorAll("table[aria-label] thead th")
      ].map((th) => th.textContent.trim());
      // The division is a detail, not a column; the weeks are one column.
      expect(heads).toEqual(["Name", "Weeks", "Actions"]);
      const strip = rows(element)[1].querySelector('[data-id="week-strip"]');
      expect(strip.getAttribute("role")).toBe("group");
      expect(strip.getAttribute("aria-label")).toBe("Cedar: Weeks");
      expect(
        [...strip.querySelectorAll(".chip-face")].map((f) => f.textContent)
      ).toEqual(["1", "2", "3", "4"]);
      expect(
        [...strip.querySelectorAll("input[data-week]")].map((i) => i.checked)
      ).toEqual([true, true, false, true]);
    });

    it("the words follow a tick at once, before it is saved", async () => {
      const element = renderSection();
      listen(element);
      await flush();
      allValid(element);
      change(rows(element)[0].querySelector('input[data-week="w2"]'), false);
      await flush();
      expect(words(element)[0]).toEqual(["Off Week 2", true]);
    });

    it("a section's heading names it with its count; the column names show only when asked", async () => {
      const element = renderSection({ heading: "Juniors" });
      await flush();
      const head = q(element, '[data-id="section-head"]');
      expect(head.tagName).toBe("H3");
      expect(head.textContent.replace(/\s+/g, " ").trim()).toBe("Juniors, 4");
      // The table's own column names are read out with every cell, never shown.
      expect(q(element, "table[aria-label] thead").classList).toContain(
        "head_hidden"
      );
      expect(q(element, '[data-id="column-names"]')).toBeNull();
      element.showColumns = true;
      await flush();
      // Shown once, above the heading, for the eye only (the table reads its own out).
      const names = q(element, '[data-id="column-names"]');
      expect(names.getAttribute("aria-hidden")).toBe("true");
      expect(
        [...names.querySelectorAll("th")].map((th) => th.textContent.trim())
      ).toEqual(["Name", "Weeks", "Actions"]);
      expect(
        names.compareDocumentPosition(q(element, '[data-id="section-head"]')) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // The table is still named for screen readers.
      expect(
        q(element, "table.list:not(.list_head)").getAttribute("aria-label")
      ).toBe("Bunks in Juniors");
    });

    // At 1024, 768 and on a phone a wide table's column names pushed the whole page sideways,
    // and with a row's details open one section scrolled while the names stayed put (UI pass,
    // 2026-11-10): on a setup screen the list scrolls as one, never the page.
    it("on a setup screen the whole list scrolls sideways as one, not each table", () => {
      const read = (bundle) =>
        require("fs").readFileSync(
          require("path").join(__dirname, `../../${bundle}/${bundle}.css`),
          "utf8"
        );
      expect(
        read("editableTable").match(/\.table-scroll\s*{[^}]*}/)[0]
      ).toMatch(/overflow-x: var\(--scheduler-table-scroll, auto\);/);
      // Never the class "scroll": Salesforce's own .forceStyle .scroll { overflow: auto } reached
      // in and kept each table scrolling apart from its column names (seen in Chrome, 2026-11-10).
      expect(
        read("editableTable").replace(/\/\*[\s\S]*?\*\//g, "")
      ).not.toMatch(/(^|[\s,])\.scroll\b/m);
      const css = read("campSetup");
      const list = css.match(/\.setup-list\s*{[^}]*}/)[0];
      expect(list).toMatch(/position: relative;/);
      // It scrolls only while too wide (listFit.js): a box that scrolls cuts off what opens
      // below its last row.
      expect(list).not.toMatch(/overflow/);
      expect(css.match(/\.setup-list\.too-wide\s*{[^}]*}/)[0]).toMatch(
        /overflow-x: auto;/
      );
      // A details panel's long name, with its hidden " details", stays inside the panel too.
      // (The three panels draw it from one shared sheet, which each imports.)
      for (const panel of [
        "activityDetails",
        "electiveDetails",
        "specialDetails"
      ]) {
        expect(read(panel)).toMatch(/@import "c\/detailsPanel";/);
      }
      expect(read("detailsPanel").match(/\.panel-title\s*{[^}]*}/)[0]).toMatch(
        /position: relative;/
      );
      expect(list).toMatch(/--scheduler-table-scroll: visible;/);
    });

    it("the count is what the section shows", async () => {
      const element = renderSection({
        heading: "Juniors",
        filterField: "Division__c",
        filterValue: "d1",
        rows: [...GROUPS, { Id: "g9", Name: "Elm", Division__c: "d2" }]
      });
      await flush();
      expect(q(element, '[data-id="section-count"]').textContent).toBe("4");
    });

    it("says its count with its unit when given one (word walk W1)", async () => {
      const element = renderSection({
        heading: "Juniors",
        filterField: "Division__c",
        filterValue: "d1",
        rows: GROUPS,
        countWords: ["Bunk", "Bunks"]
      });
      await flush();
      expect(q(element, '[data-id="section-count"]').textContent).toMatch(
        /^\d+ Bunks?$/
      );
    });

    it('CORE-6.13: an empty section shows no count (no "Main track 0")', async () => {
      const element = renderSection({
        heading: "Seniors",
        filterField: "Division__c",
        filterValue: "d9",
        rows: GROUPS,
        countWords: ["Bunk", "Bunks"]
      });
      await flush();
      expect(q(element, '[data-id="section-count"]')).toBeNull();
      expect(q(element, '[data-id="section-head"]').textContent).not.toMatch(
        /0/
      );
    });

    it("without a heading the table's title is read out, not shown", async () => {
      const element = renderSection();
      await flush();
      expect(q(element, '[data-id="section-head"]')).toBeNull();
      expect(q(element, "h3").classList.contains("slds-assistive-text")).toBe(
        true
      );
    });

    it("never squeezes the name: the table is at least its fixed columns plus room for it", async () => {
      const element = renderSection();
      await flush();
      const table = q(element, "table[aria-label]");
      // Name 12rem, Weeks 9rem (4 weeks), the end 5.5rem.
      expect(table.getAttribute("style")).toContain("min-width: 26.5rem");
      const widths = [...table.querySelectorAll("col")].map((c) =>
        c.getAttribute("style")
      );
      expect(widths).toEqual([null, "width: 9rem", "width: 5.5rem"]);
    });

    it("the blank row is dashed, with a + before its name box", async () => {
      const element = renderSection();
      await flush();
      const blank = rows(element)[4];
      expect(blank.classList.contains("add-row")).toBe(true);
      expect(blank.querySelector("svg.plus")).not.toBeNull();
      expect(rows(element)[0].querySelector("svg.plus")).toBeNull();
    });

    it("a row's details open from its chevron, under it, and save with the row", async () => {
      const element = renderSection();
      const sent = listen(element);
      await flush();
      // Not a column: the division is in no row until its details open.
      expect(
        element.shadowRoot.querySelectorAll(
          `[data-field="${nsName("Division__c")}"]`
        ).length
      ).toBe(0);
      const chevrons = () => [
        ...element.shadowRoot.querySelectorAll('[data-id="more"]')
      ];
      // Saved rows only: the blank row has no details yet.
      expect(chevrons().map((b) => b.getAttribute("aria-label"))).toEqual([
        "Sprouts Details",
        "Cedar Details",
        "Pine Details",
        "Oak Details"
      ]);
      expect(chevrons()[1].getAttribute("aria-expanded")).toBe("false");
      chevrons()[1].click();
      await flush();
      expect(chevrons()[1].getAttribute("aria-expanded")).toBe("true");
      const more = q(element, "tr[data-more-row]");
      expect(more.dataset.row).toBe("row-g2");
      const division = more.querySelector(
        `[data-field="${nsName("Division__c")}"]`
      );
      expect(division.label).toBe("Division");
      expect(division.variant).not.toBe("label-hidden");
      change(division, "d2");
      await flush();
      allValid(element);
      // Moving from the row into its details is not leaving it.
      const name = field(element, 1, "Name");
      rows(element)[1].dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: division })
      );
      expect(sent.length).toBe(0);
      more.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: name })
      );
      expect(sent.length).toBe(0);
      more.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: null })
      );
      expect(sent[0].record).toEqual({
        sobjectType: "Group__c",
        Id: "g2",
        Division__c: "d2"
      });
      // Closing them keeps the row as it is.
      chevrons()[1].click();
      await flush();
      expect(q(element, "tr[data-more-row]")).toBeNull();
    });

    it("details stay open across a reload", async () => {
      const element = renderSection();
      await flush();
      element.shadowRoot.querySelectorAll('[data-id="more"]')[0].click();
      await flush();
      element.rows = packaged({ rows: [...GROUPS] }).rows;
      await flush();
      expect(q(element, "tr[data-more-row]").dataset.row).toBe("row-g1");
    });

    describe("a row that moved here from another section takes the cursor (WCAG 2.4.3)", () => {
      /** Calls takeFocus and lists what took the focus, as row:field. */
      async function take(element, ...args) {
        const focus = jest.spyOn(HTMLElement.prototype, "focus");
        element.takeFocus(...args);
        await flush();
        await flush();
        const focused = focus.mock.contexts.map(
          (el) => `${el.dataset.rowKey}:${el.dataset.field}`
        );
        focus.mockRestore();
        return focused;
      }
      const said = (element) => q(element, '[data-id="announce"]').saying;

      it("the same field, its details opened again, and the move said", async () => {
        const element = renderSection();
        await flush();
        const focused = await take(
          element,
          "g2",
          nsName("Division__c"),
          true,
          "Cedar moved to Juniors"
        );
        expect(focused).toEqual([`row-g2:${nsName("Division__c")}`]);
        expect(q(element, "tr[data-more-row]").dataset.row).toBe("row-g2");
        expect(said(element)).toContain("Cedar moved to Juniors");
      });

      it("a field in the row itself, with its details left closed", async () => {
        const element = renderSection();
        await flush();
        const focused = await take(element, "g3", nsName("Name"), false);
        expect(focused).toEqual([`row-g3:${nsName("Name")}`]);
        expect(q(element, "tr[data-more-row]")).toBeNull();
      });

      it("a row this section doesn't show: the blank row", async () => {
        const element = renderSection({
          filterField: "Division__c",
          filterValue: "d2"
        });
        await flush();
        const focused = await take(
          element,
          "g2",
          nsName("Division__c"),
          true,
          "Cedar moved to Juniors"
        );
        expect(focused).toEqual([`add:${nsName("Name")}`]);
        expect(said(element)).toContain("Cedar moved to Juniors");
      });

      it("focusedRow names the saved row and field with the cursor, never the blank row", async () => {
        const element = renderSection();
        await flush();
        element.shadowRoot.querySelectorAll('[data-id="more"]')[1].click();
        await flush();
        const division = q(
          element,
          `tr[data-more-row] [data-field="${nsName("Division__c")}"]`
        );
        division.tabIndex = 0;
        division.focus();
        expect(element.focusedRow()).toEqual({
          recordId: "g2",
          field: nsName("Division__c"),
          inDetails: true
        });
        const blank = field(element, 4, "Name");
        blank.tabIndex = 0;
        blank.focus();
        expect(element.focusedRow()).toBeNull();
      });
    });

    it("a readonly column shows words from the saved row, and is never sent", async () => {
      const element = render({
        objectApiName: "Location__c",
        addLabel: "Add Location",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            fieldName: "held",
            label: "Activities held here",
            type: "readonly",
            textFor: (saved) => (saved.Id === "l1" ? "Swim, Canoe" : "")
          }
        ],
        rows: [
          { Id: "l1", Name: "Lake" },
          { Id: "l2", Name: "Barn" }
        ]
      });
      const sent = listen(element);
      await flush();
      const held = [
        ...element.shadowRoot.querySelectorAll('[data-id="readonly"]')
      ].map((el) => el.textContent);
      expect(held).toEqual(["Swim, Canoe", "", ""]);
      // No tooltip repeats the words already shown (guide §2; word walk 2026-11-12).
      const titled = [
        ...element.shadowRoot.querySelectorAll(
          '[data-id="readonly"], .head-text'
        )
      ].filter((el) => el.hasAttribute("title"));
      expect(titled).toEqual([]);
      change(field(element, 2, "Name"), "Field");
      await flush();
      allValid(element);
      addButton(element).click();
      expect(Object.keys(sent[0].record)).not.toContain("held");
    });

    it("its end tools: delete and details, named for the row", async () => {
      const element = renderSection();
      await flush();
      const tools = rows(element)[0].querySelector(".tools");
      expect(
        [...tools.querySelectorAll("[data-id]")].map((b) => b.dataset.id)
      ).toEqual(["delete", "more"]);
    });

    it("is accessible, with a section heading, its strip and its details open", async () => {
      const element = renderSection({ heading: "Juniors", showColumns: true });
      await flush();
      element.shadowRoot.querySelectorAll('[data-id="more"]')[0].click();
      await flush();
      await expect(element).toBeAccessible();
    });
  });

  describe("same names", () => {
    const named = (names) =>
      names.map((Name, i) => ({ Id: `r${i}`, Name, PartOfDay__c: "Morning" }));
    const tags = (element) =>
      rows(element).map((tr) => !!tr.querySelector('[data-id="same-name"]'));

    it("tags each row whose name another row has, ignoring capitals and spacing", async () => {
      const element = render({
        columns: COLUMNS,
        rows: named(["Swim", "Archery", "  swim "]),
        flagSameNames: true
      });
      await flush();
      expect(tags(element)).toEqual([true, false, true, false]);
      expect(
        element.shadowRoot.querySelector('[data-id="same-name"]').label
      ).toBe("Same name as another");
      // The words are on the dot (hover, focus, tap, screen readers), not beside it.
      expect(
        element.shadowRoot.querySelector('[data-id="same-name"]').focusable
      ).toBe(true);
      expect(rows(element)[0].querySelector("td").textContent).not.toContain(
        "Same name as another"
      );
    });

    it("follows what is typed, the blank row too, and stays off unless asked for", async () => {
      const element = render({
        columns: COLUMNS,
        rows: named(["Swim", "Archery"]),
        flagSameNames: true
      });
      await flush();
      change(field(element, 1, "Name"), "SWIM");
      await flush();
      expect(tags(element)).toEqual([true, true, false]);
      change(field(element, 2, "Name"), "archery");
      change(field(element, 1, "Name"), "Archery");
      await flush();
      expect(tags(element)).toEqual([false, true, true]);
      const plain = render({ columns: COLUMNS, rows: named(["Swim", "swim"]) });
      await flush();
      expect(tags(plain)).toEqual([false, false, false]);
    });

    it("compares a row moved to another scope with that scope's names", async () => {
      const unit = {
        fieldName: "Division__c",
        label: "Unit",
        type: "picklist",
        options: [
          { label: "Juniors", value: "d1" },
          { label: "Seniors", value: "d2" }
        ]
      };
      const element = render({
        objectApiName: "Group__c",
        columns: [COLUMNS[0], unit],
        rows: [
          { Id: "g1", Name: "Bunk 1", Division__c: "d1" },
          { Id: "g2", Name: "Bunk 2", Division__c: "d1" }
        ],
        flagSameNames: true,
        sameNameScope: "Division__c",
        sameNamesElsewhere: { d2: ["Bunk 2", "Bunk 9"] }
      });
      const moves = jest.fn();
      element.addEventListener("pendingnames", moves);
      await flush();
      expect(tags(element)).toEqual([false, false, false]);
      change(field(element, 1, "Division__c"), "d2");
      await flush();
      expect(tags(element)).toEqual([false, true, false]);
      expect(bareRecord(moves.mock.calls.at(-1)[0].detail)).toEqual({
        moved: { d2: ["Bunk 2"] }
      });
    });

    it("offers a merge on saved rows whose saved names match, naming them all", async () => {
      const element = render({
        objectApiName: "Location__c",
        columns: COLUMNS,
        rows: named(["Pool", "Gym", " pool", "POOL"]),
        flagSameNames: true,
        mergeLabel: "Same location?"
      });
      const merges = jest.fn();
      element.addEventListener("merge", merges);
      await flush();
      const buttons = () => [
        ...element.shadowRoot.querySelectorAll('[data-id="merge"]')
      ];
      expect(buttons().map((b) => b.textContent.trim())).toEqual([
        "Same location?",
        "Same location?",
        "Same location?"
      ]);
      // Each named for its row, so a screen reader can tell them apart.
      expect(buttons().map((b) => b.getAttribute("aria-label"))).toEqual([
        "Same location? Pool",
        "Same location?  pool",
        "Same location? POOL"
      ]);
      buttons()[1].click();
      expect(merges.mock.calls[0][0].detail).toEqual({
        recordIds: ["r2", "r0", "r3"]
      });
      // Typing a matching name is a heads-up only: nothing saved to merge yet.
      change(field(element, 1, "Name"), "pool");
      change(field(element, 4, "Name"), "Gym");
      await flush();
      expect(tags(element)).toEqual([true, true, true, true, false]);
      expect(buttons().length).toBe(3);
      // Afterwards: back to the row's button, its first field once merged, or the blank row.
      const button = buttons()[1];
      button.focus = jest.fn();
      element.focusRowOf("r2");
      expect(button.focus).toHaveBeenCalled();
      const gym = field(element, 1, "Name");
      gym.focus = jest.fn();
      element.focusRowOf("r1");
      expect(gym.focus).toHaveBeenCalled();
      const blank = field(element, 4, "Name");
      blank.focus = jest.fn();
      element.focusRowOf("gone");
      expect(blank.focus).toHaveBeenCalled();
      // A row renamed to something else (not saved yet) is no longer offered a merge.
      change(field(element, 0, "Name"), "Lake");
      await flush();
      expect(buttons().length).toBe(2);
      // While the page is busy (a delete, an import), the buttons wait.
      element.busy = true;
      await flush();
      expect(buttons().every((b) => b.disabled)).toBe(true);
      const plain = render({
        objectApiName: "Location__c",
        columns: COLUMNS,
        rows: named(["Pool", "pool"]),
        flagSameNames: true
      });
      await flush();
      expect(plain.shadowRoot.querySelector('[data-id="merge"]')).toBeNull();
    });

    it("matches names exactly as the import's looseKey does", async () => {
      const pairs = [
        ["Bunk  3", "bunk 3"],
        ["Arts & Crafts", "arts and crafts"],
        ["Lunch 1", "Lunch 2"],
        ["Pool", " POOL"]
      ];
      const elements = pairs.map((pair) =>
        render({ columns: COLUMNS, rows: named(pair), flagSameNames: true })
      );
      await flush();
      pairs.forEach((pair, i) => {
        const same = looseKey(pair[0]) === looseKey(pair[1]);
        expect(tags(elements[i])).toEqual([same, same, false]);
      });
    });
  });

  it("marks no date box for a style of its own: the calendar button keeps Salesforce's size", async () => {
    const element = render({
      objectApiName: "Week__c",
      columns: [
        { fieldName: "Name", label: "Name", type: "text", required: true },
        { fieldName: "StartDate__c", label: "Start date", type: "date" }
      ],
      rows: [{ Id: "w1", Name: "Week 1", StartDate__c: "2027-06-28" }]
    });
    await flush();
    const dates = [
      ...element.shadowRoot.querySelectorAll(
        `[data-field="${nsName("StartDate__c")}"]`
      )
    ];
    expect(dates.length).toBe(2);
    dates.forEach((input) => {
      expect(input.type).toBe("date");
      expect(input.classList.contains("scheduler-date")).toBe(false);
    });
  });

  // Word walk W6: a row's note as the needs-a-look dot by its name, no column coming and going.
  it("with notesAsDot, a row's note is a dot beside its name and there is no notes column", async () => {
    const element = render({
      columns: COLUMNS,
      rows: ROWS,
      rowNotes: { a2: "Bunk 1 is morning only and is left out." },
      notesAsDot: true
    });
    await flush();
    expect(element.shadowRoot.querySelector('[data-id="note"]')).toBeNull();
    const dots = [
      ...element.shadowRoot.querySelectorAll('[data-id="look-note"]')
    ];
    expect(dots.map((d) => d.label)).toEqual([
      "Bunk 1 is morning only and is left out."
    ]);
    expect(rows(element)[1].contains(dots[0])).toBe(true);
  });

  // Word walk W6: overlapping time blocks are marked, as overlapping weeks are.
  describe("overlapping time blocks", () => {
    it("tags each time block whose times overlap another's; one ending as the next starts doesn't", async () => {
      const element = render({
        title: "Time blocks",
        objectApiName: "TimeBlock__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          { fieldName: "StartTime__c", label: "Start", type: "time" },
          { fieldName: "EndTime__c", label: "End", type: "time" }
        ],
        rows: [
          // 12:00–12:45, 12:30–1:15, 1:15–2:00
          {
            Id: "t1",
            Name: "Lunch",
            StartTime__c: 43200000,
            EndTime__c: 45900000
          },
          {
            Id: "t2",
            Name: "Peula 3",
            StartTime__c: 45000000,
            EndTime__c: 47700000
          },
          {
            Id: "t3",
            Name: "Peula 4",
            StartTime__c: 47700000,
            EndTime__c: 50400000
          }
        ],
        overlapLabel: "Overlaps another time block"
      });
      await flush();
      const tags = () =>
        rows(element).map((tr) => {
          const tag = tr.querySelector('[data-id="overlaps"]');
          return tag ? tag.label : null;
        });
      expect(tags()).toEqual([
        "Overlaps another time block",
        "Overlaps another time block",
        null,
        null
      ]);
      // Typed times count as saved ones do.
      change(field(element, 1, "StartTime__c"), "12:45");
      await flush();
      expect(tags()).toEqual([null, null, null, null]);
    });
  });

  describe("overlapping weeks", () => {
    const WEEK_COLUMNS = [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      { fieldName: "StartDate__c", label: "Start date", type: "date" },
      { fieldName: "EndDate__c", label: "End date", type: "date" }
    ];
    const weeks = [
      {
        Id: "w1",
        Name: "Week 1",
        StartDate__c: "2027-06-28",
        EndDate__c: "2027-07-02"
      },
      {
        Id: "w2",
        Name: "Week 2",
        StartDate__c: "2027-07-01",
        EndDate__c: "2027-07-09"
      },
      {
        Id: "w3",
        Name: "Week 3",
        StartDate__c: "2027-07-12",
        EndDate__c: "2027-07-16"
      }
    ];
    const tags = (element) =>
      rows(element).map((tr) => {
        const tag = tr.querySelector('[data-id="overlaps"]');
        return tag ? tag.label : null;
      });

    it("tags each week whose dates overlap another's, without stopping the save", async () => {
      const element = render({
        title: "Weeks",
        objectApiName: "Week__c",
        columns: WEEK_COLUMNS,
        rows: weeks,
        overlapLabel: "Overlaps another session"
      });
      const sent = listen(element);
      await flush();
      // Drawn differently from the same-name dot, so the two don't depend on colour.
      expect(
        element.shadowRoot.querySelector('[data-id="overlaps"]').shape
      ).toBe("overlap");
      expect(tags(element)).toEqual([
        "Overlaps another session",
        "Overlaps another session",
        null,
        null
      ]);
      change(field(element, 1, "StartDate__c"), "2027-07-05");
      await flush();
      expect(tags(element)).toEqual([null, null, null, null]);
      change(field(element, 2, "StartDate__c"), "2027-07-09");
      await flush();
      expect(tags(element)).toEqual([
        null,
        "Overlaps another session",
        "Overlaps another session",
        null
      ]);
      allValid(element);
      leave(element, 2);
      expect(sent.length).toBe(1);
    });

    it("stays off unless asked for", async () => {
      const element = render({ columns: WEEK_COLUMNS, rows: weeks });
      await flush();
      expect(tags(element)).toEqual([null, null, null, null]);
    });
  });

  describe("step 3b's columns (ADR 0015 choice 12)", () => {
    const OFTEN = {
      fieldName: nsName("TimesPerWeekMin__c"),
      type: "often",
      label: "Times per week",
      unit: "a week",
      minLabel: "Times per week: at least",
      maxLabel: "Times per week: at most",
      maxField: nsName("TimesPerWeekMax__c"),
      noMaxField: nsName("NoWeeklyMax__c"),
      min: 0,
      required: true,
      scale: 7
    };
    const ACTS = [
      {
        Id: "a1",
        Name: "Archery",
        TimesPerWeekMin__c: 2,
        TimesPerWeekMax__c: 3,
        SortOrder__c: 1
      },
      {
        Id: "a2",
        Name: "Swim",
        TimesPerWeekMin__c: 5,
        TimesPerWeekMax__c: 5,
        SortOrder__c: 2
      },
      {
        Id: "a3",
        Name: "Gaga",
        TimesPerWeekMin__c: 1,
        NoWeeklyMax__c: true,
        SortOrder__c: 3
      }
    ];
    const renderOften = () => {
      const element = createElement("c-editable-table", {
        is: EditableTable
      });
      Object.assign(element, {
        title: "Activities",
        objectApiName: nsName("Activity__c"),
        addLabel: "Add Activity",
        columns: [
          {
            fieldName: "Name",
            label: "Activity",
            type: "text",
            required: true
          },
          OFTEN
        ],
        rows: nsRecord(ACTS)
      });
      document.body.appendChild(element);
      return element;
    };
    // At least "#", up to at most "+", an empty slot ".".
    const barMark = (className) => {
      if (className.includes("bar_min")) {
        return "#";
      }
      return className.includes("bar_max") ? "+" : ".";
    };
    const bars = (element) =>
      [...element.shadowRoot.querySelectorAll('[data-id="often-bars"]')].map(
        (b) =>
          [...b.querySelectorAll("i")].map((i) => barMark(i.className)).join("")
      );

    it("how often: bars on the camp's scale, never capped at five; at least filled, up to at most tinted", async () => {
      const element = renderOften();
      await flush();
      expect(bars(element)).toEqual(["##+....", "#####..", "#++++++"]);
      expect(
        [...element.shadowRoot.querySelectorAll('[data-id="often-bars"]')].map(
          (b) => b.getAttribute("aria-label")
        )
        // A count carries its unit (word walk W1).
      ).toEqual([
        "Times per week: 2–3 a week",
        "Times per week: 5 a week",
        "Times per week: 1 or more a week"
      ]);
      // A count past the scale stretches it rather than being cut off.
      element.rows = nsRecord([
        { ...ACTS[0], TimesPerWeekMin__c: 9, TimesPerWeekMax__c: 9 }
      ]);
      await flush();
      expect(bars(element)).toEqual(["#########"]);
    });

    it("how often: the two numbers are the row's own fields, typed and saved with the row", async () => {
      const element = renderOften();
      const sent = listen(element);
      await flush();
      // Each row has its two numbers in place of the bars (shown on hover or edit), named.
      const most = field(element, 0, "TimesPerWeekMax__c");
      expect(most.label).toBe("Times per week: at most");
      expect(field(element, 0, "TimesPerWeekMin__c").label).toBe(
        "Times per week: at least"
      );
      // The blank row is typed in: its numbers show, no bars.
      expect(bars(element).length).toBe(3);
      expect(field(element, 3, "TimesPerWeekMin__c").label).toBe(
        "Add Activity: Times per week: at least"
      );
      change(most, "4");
      await flush();
      allValid(element);
      leave(element, 0);
      expect(sent.length).toBe(1);
      // A number, as Salesforce wants it.
      expect(sent[0].record).toEqual({
        sobjectType: "Activity__c",
        Id: "a1",
        TimesPerWeekMax__c: 4
      });
      expect(sent[0].seen).toEqual({
        sobjectType: "Activity__c",
        TimesPerWeekMax__c: 3
      });
    });

    it("how often: someone else's change to at most is asked about in the director's words", async () => {
      const element = renderOften();
      const sent = listen(element);
      await flush();
      change(field(element, 0, "TimesPerWeekMax__c"), "4");
      await flush();
      allValid(element);
      leave(element, 0);
      const detail = sent[0];
      detail.onSaved({
        changed: [nsName("TimesPerWeekMax__c")],
        theirs: nsRecord({ TimesPerWeekMax__c: 6 })
      });
      await flush();
      const where = element.shadowRoot.querySelector(".conflict-where");
      expect(where.textContent).toBe("Archery · Times per week: at most");
      expect(
        element.shadowRoot.querySelector('[data-id="theirs"]').textContent
      ).toBe("6");
    });

    const DAYS = {
      fieldName: "days",
      label: "Days",
      type: "days",
      every: "Every day",
      none: "No days",
      days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map(
        (day) => ({ fieldName: nsName(`${day}__c`), label: day })
      )
    };
    const week = (on) =>
      Object.fromEntries(
        ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((d) => [
          `${d}__c`,
          on.includes(d.slice(0, 3))
        ])
      );
    const renderDays = () => {
      const element = createElement("c-editable-table", {
        is: EditableTable
      });
      Object.assign(element, {
        title: "Recurring activities",
        objectApiName: nsName("RecurringActivity__c"),
        addLabel: "Add Recurring activity",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          DAYS
        ],
        rows: nsRecord([
          {
            Id: "r1",
            Name: "Breakfast",
            ...week(["Mon", "Tue", "Wed", "Thu", "Fri"])
          },
          {
            Id: "r2",
            Name: "Rest hour",
            ...week(["Mon", "Tue", "Wed", "Thu"])
          },
          { Id: "r3", Name: "Swim", ...week(["Mon", "Wed", "Fri"]) },
          { Id: "r4", Name: "Trip", ...week([]) }
        ])
      });
      document.body.appendChild(element);
      return element;
    };

    it("days: every day is quiet; the days it runs, or the one it skips, stand out", async () => {
      const element = renderDays();
      await flush();
      const texts = [
        ...element.shadowRoot.querySelectorAll('[data-id="days-text"]')
      ];
      expect(texts.map((t) => t.textContent)).toEqual([
        "Every day",
        "Off Fri",
        "Mon Wed Fri",
        "No days",
        "No days"
      ]);
      // The blank row's days are still to choose: quiet.
      expect(texts.map((t) => t.className.includes("exception"))).toEqual([
        false,
        true,
        true,
        true,
        false
      ]);
    });

    it("days: a tick per day in their place, named as before, saved with the row", async () => {
      const element = renderDays();
      const sent = listen(element);
      await flush();
      const strip = element.shadowRoot.querySelectorAll(
        '[data-id="day-strip"]'
      )[2];
      expect(strip.getAttribute("aria-label")).toBe("Swim: Days");
      const ticks = [...strip.querySelectorAll("input")];
      expect(ticks.map((t) => t.getAttribute("aria-label"))).toEqual([
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday"
      ]);
      expect(ticks.map((t) => t.checked)).toEqual([
        true,
        false,
        true,
        false,
        true
      ]);
      ticks[1].checked = true;
      ticks[1].dispatchEvent(new CustomEvent("change"));
      await flush();
      // Not at once: with the row, as the old day columns were.
      expect(sent.length).toBe(0);
      expect(
        element.shadowRoot.querySelectorAll('[data-id="days-text"]')[2]
          .textContent
      ).toBe("Off Thu");
      allValid(element);
      leave(element, 2);
      expect(sent.length).toBe(1);
      expect(sent[0].record).toEqual({
        sobjectType: "RecurringActivity__c",
        Id: "r3",
        Tuesday__c: true
      });
      // The blank row's ticks say what they add.
      const blank = element.shadowRoot.querySelectorAll(
        '[data-id="day-strip"]'
      )[4];
      expect(blank.querySelector("input").getAttribute("aria-label")).toBe(
        "Add Recurring activity: Monday"
      );
    });

    // Word walk W4: Add waits for a day, never "Tick at least one day."
    it("days that need one: the blank row's Add waits until a day is ticked", async () => {
      const element = renderDays();
      element.columns = [
        { fieldName: "Name", label: "Name", type: "text", required: true },
        { ...DAYS, needsADay: true }
      ];
      await flush();
      change(field(element, 4, "Name"), "Flag");
      await flush();
      expect(addButton(element).disabled).toBe(true);
      const tick = element.shadowRoot
        .querySelectorAll('[data-id="day-strip"]')[4]
        .querySelector("input");
      tick.checked = true;
      tick.dispatchEvent(new CustomEvent("change"));
      await flush();
      expect(addButton(element).disabled).toBe(false);
    });

    it("a choice not made reads as its None, or quietly as the column's name, never Select an Option", async () => {
      const element = render({
        objectApiName: "Activity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            fieldName: "Location__c",
            label: "Location",
            type: "picklist",
            options: [
              { label: "None", value: "" },
              { label: "Pool", value: "l1" }
            ]
          },
          {
            fieldName: "Priority__c",
            label: "Priority",
            type: "picklist",
            options: [{ label: "High", value: "High" }]
          }
        ],
        rows: [{ Id: "a1", Name: "Swim", Location__c: null, Priority__c: null }]
      });
      await flush();
      expect(field(element, 0, "Location__c").value).toBe("");
      expect(field(element, 0, "Priority__c").value).toBeNull();
      expect(field(element, 0, "Priority__c").placeholder).toBe("Priority");
      expect(field(element, 1, "Location__c").placeholder).toBe("Location");
    });

    it("a worked-out column reads quietly unless its row is an exception", async () => {
      const element = render({
        objectApiName: "Activity__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            fieldName: "whoCanDoIt",
            label: "Who",
            type: "readonly",
            textFor: (saved) => (saved.Id === "a2" ? "Seniors" : "Everyone"),
            exceptionFor: (saved) => saved.Id === "a2"
          }
        ],
        rows: [
          { Id: "a1", Name: "Swim" },
          { Id: "a2", Name: "Canoe" }
        ]
      });
      await flush();
      const cells = [
        ...element.shadowRoot.querySelectorAll('[data-id="readonly"]')
      ];
      expect(cells.map((c) => [c.textContent, c.className])).toEqual([
        ["Everyone", "fixed"],
        ["Seniors", "fixed exception"],
        // The blank row: worked out from nothing saved yet.
        ["Everyone", "fixed"]
      ]);
    });

    it("days as a strip: the ticks in every row, no words (Programs)", async () => {
      const element = renderDays();
      element.columns = [
        { fieldName: "Name", label: "Name", type: "text", required: true },
        { ...DAYS, strip: true }
      ];
      await flush();
      const cells = [...element.shadowRoot.querySelectorAll("td.cell_days")];
      expect(cells.length).toBe(5);
      expect(cells.every((c) => c.classList.contains("days_strip"))).toBe(true);
      // Without strip the words stay (Recurring activities).
      element.columns = [
        { fieldName: "Name", label: "Name", type: "text", required: true },
        DAYS
      ];
      await flush();
      expect(element.shadowRoot.querySelector("td.days_strip")).toBeNull();
    });

    it("a worked-out column's problem carries the bronze needs-a-look dot, with its words", async () => {
      const element = render({
        objectApiName: "Program__c",
        columns: [
          { fieldName: "Name", label: "Name", type: "text", required: true },
          {
            fieldName: "timeBlockCount",
            label: "Time blocks",
            type: "readonly",
            textFor: (saved) => (saved.Id === "p2" ? "0" : "8"),
            exceptionFor: (saved) => saved.Id === "p2",
            problemFor: (saved) => {
              return saved.Id === "p2" ? "No time blocks yet" : null;
            }
          }
        ],
        rows: [
          { Id: "p1", Name: "Main" },
          { Id: "p2", Name: "Teen Travel" }
        ]
      });
      await flush();
      const marks = [
        ...element.shadowRoot.querySelectorAll('[data-id="problem"]')
      ];
      // Only the saved row with the problem: never the blank row.
      expect(marks.length).toBe(1);
      // The needs-a-look dot, not Guessed's corner (word walk W3: one mark, one meaning).
      expect(marks[0].shape).toBe("dot");
      expect(marks[0].label).toBe("No time blocks yet");
      expect(marks[0].focusable).toBe(true);
      expect(marks[0].closest("td").classList.contains("has-guess")).toBe(true);
      expect(marks[0].closest("tr").dataset.row).toBe("row-p2");
    });

    describe("sections a field can't name (rowFilter, whoRule, newRowWho)", () => {
      const WHO = {
        fieldName: "Coverages__r",
        label: "Who",
        type: "who",
        everyone: "Everyone in Main",
        options: [
          { label: "Unit: Juniors", value: "d1" },
          { label: "Bunk 1 (Juniors)", value: "g1" }
        ]
      };
      const ITEMS = [
        { Id: "r1", Name: "Swim", Coverages__r: [{ Division__c: "d1" }] },
        { Id: "r2", Name: "Canoe", Coverages__r: [{ Group__c: "g1" }] },
        { Id: "r3", Name: "Flag", Coverages__r: [] }
      ];
      const juniors = (props = {}) =>
        render({
          objectApiName: "RecurringActivity__c",
          addLabel: "Add Recurring activity",
          columns: [
            { fieldName: "Name", label: "Name", type: "text", required: true },
            WHO
          ],
          rows: ITEMS,
          rowFilter: (record, who) => who.length > 0,
          whoRule: { ids: ["d1"], words: "Every Bunk" },
          newRowWho: ["d1"],
          ...props
        });

      it("shows only its rows, though it is handed every row", async () => {
        const element = juniors();
        await flush();
        expect(rows(element).map((tr) => tr.dataset.row)).toEqual([
          "row-r1",
          "row-r2",
          "add"
        ]);
        expect(element.showsRow("r3")).toBe(false);
      });

      it("a section with none of its own shows only its blank row; the first says when nothing is set up", async () => {
        const element = juniors({ rowFilter: () => false });
        await flush();
        expect(
          element.shadowRoot.querySelector('[data-id="empty"]')
        ).toBeNull();
        expect(rows(element).map((tr) => tr.dataset.row)).toEqual(["add"]);
        const first = juniors({ rows: [], showColumns: true });
        await flush();
        expect(
          first.shadowRoot.querySelector('[data-id="none-shown"]')
        ).not.toBeNull();
      });

      it("covering the whole section reads quietly in its words; fewer is a value", async () => {
        const element = juniors();
        await flush();
        const who = [...element.shadowRoot.querySelectorAll('[data-id="who"]')];
        expect(
          who.map((w) => [
            w.textContent.trim(),
            w.className.includes("exception")
          ])
        ).toEqual([
          ["Every Bunk", false],
          ["Bunk 1 (Juniors)", true],
          ["Every Bunk", false]
        ]);
      });

      // "Every Bunk but Bunk 1" (Greg's pick on the word walk, 2026-11-12): never "Every Bunk"
      // beside a note that one is left out.
      it("covering the section names who isn't there then, after but", async () => {
        const element = juniors({ whoMissing: { r1: ["Bunk 1"] } });
        await flush();
        const who = [...element.shadowRoot.querySelectorAll('[data-id="who"]')];
        expect(who.map((w) => w.textContent.trim())).toEqual([
          "Every Bunk but Bunk 1",
          "Bunk 1 (Juniors)",
          "Every Bunk"
        ]);
      });

      it("the blank row starts covering the section, and is added covering it", async () => {
        const element = juniors();
        const sent = listen(element);
        await flush();
        const name = field(element, 2, "Name");
        change(name, "Archery");
        await flush();
        allValid(element);
        press(name, "Enter");
        expect(sent.length).toBe(1);
        expect(sent[0].extras.who).toEqual([{ row: 0, targets: ["d1"] }]);
        // Shown at once in its section, as saved, until the reload says so.
        sent[0].onSaved({ id: "r9" });
        await flush();
        expect(element.showsRow("r9")).toBe(true);
      });

      it("another section's change to who, read back, is taken, not kept as typing", async () => {
        const element = juniors({ rowFilter: undefined });
        await flush();
        element.rows = nsRecord([
          { ...ITEMS[0], Coverages__r: [{ Group__c: "g1" }] },
          ITEMS[1],
          ITEMS[2]
        ]);
        await flush();
        expect(
          element.shadowRoot.querySelector('[data-id="who"]').textContent.trim()
        ).toBe("Bunk 1 (Juniors)");
      });
    });
  });

  describe("what an import guessed (ADR 0006 §21)", () => {
    const guessesFor = () => ({
      a1: {
        [nsName("StartTime__c")]: {
          field: "often",
          words: "Guessed from your file",
          name: "Start for Period 1: guessed from your file"
        }
      }
    });
    const marks = (element) =>
      element.shadowRoot.querySelectorAll('[data-id="guess"]');

    it("marks only the guessed cell of the saved row, in its corner", async () => {
      const element = render({
        columns: COLUMNS,
        rows: ROWS,
        guesses: guessesFor()
      });
      await flush();
      const all = marks(element);
      expect(all).toHaveLength(1);
      const mark = all[0];
      expect(mark.dataset.guessRow).toBe("row-a1");
      expect(mark.dataset.guessColumn).toBe(nsName("StartTime__c"));
      expect(mark.label).toBe("Guessed from your file");
      expect(mark.name).toBe("Start for Period 1: guessed from your file");
      expect(mark.closest("td").className).toContain("has-guess");
      await expect(element).toBeAccessible();
    });

    it("no guesses, no marks", async () => {
      const element = render({ columns: COLUMNS, rows: ROWS });
      await flush();
      expect(marks(element)).toHaveLength(0);
    });

    it("Looks right asks the screen, then says so and keeps the cursor in that cell", async () => {
      const element = render({
        columns: COLUMNS,
        rows: ROWS,
        guesses: guessesFor()
      });
      await flush();
      const handler = jest.fn();
      element.addEventListener("confirmguess", handler);
      // The cursor moves to the cell's field at once, while the row still holds it.
      const first = jest.spyOn(HTMLElement.prototype, "focus");
      marks(element)[0].dispatchEvent(new CustomEvent("confirm"));
      await flush();
      const cursorFirst = first.mock.contexts.map(
        (el) => `${el.dataset.rowKey}:${el.dataset.field}`
      );
      first.mockRestore();
      expect(handler).toHaveBeenCalledTimes(1);
      const detail = handler.mock.calls[0][0].detail;
      expect([detail.recordId, detail.field]).toEqual(["a1", "often"]);
      // The screen forgot it and read the season again: no mark now.
      const focus = jest.spyOn(HTMLElement.prototype, "focus");
      element.guesses = {};
      await flush();
      detail.onDone();
      await flush();
      const focused = focus.mock.contexts.map(
        (el) => `${el.dataset.rowKey}:${el.dataset.field}`
      );
      focus.mockRestore();
      expect(marks(element)).toHaveLength(0);
      expect(focused).toEqual([`row-a1:${nsName("StartTime__c")}`]);
      expect(cursorFirst).toEqual([`row-a1:${nsName("StartTime__c")}`]);
      expect(
        element.shadowRoot.querySelector('[data-id="announce"]').saying
      ).toBe("Period 1: looks right");
    });

    it("Looks right on a Who mark keeps the cursor on that cell's Change button", async () => {
      const WHO = {
        fieldName: "whoCanDoIt",
        label: "Who",
        type: "who",
        everyone: "Everyone in Main",
        options: [{ label: "Unit: Juniors", value: "d1" }]
      };
      const element = render({
        columns: [COLUMNS[0], WHO],
        rows: [{ Id: "a1", Name: "Swim", Coverages__r: [] }],
        guesses: {
          a1: {
            whoCanDoIt: {
              field: "who",
              words: "Guessed from your file",
              name: "Who for Swim: guessed from your file"
            }
          }
        }
      });
      await flush();
      const where = (spy) =>
        spy.mock.contexts.map(
          (el) => `${el.dataset.rowKey}:${el.dataset.id || el.dataset.field}`
        );
      const handler = jest.fn();
      element.addEventListener("confirmguess", handler);
      const first = jest.spyOn(HTMLElement.prototype, "focus");
      marks(element)[0].dispatchEvent(new CustomEvent("confirm"));
      await flush();
      const cursorFirst = where(first);
      first.mockRestore();
      const focus = jest.spyOn(HTMLElement.prototype, "focus");
      element.guesses = {};
      await flush();
      handler.mock.calls[0][0].detail.onDone();
      await flush();
      const focused = where(focus);
      focus.mockRestore();
      expect(cursorFirst).toEqual(["row-a1:who-toggle"]);
      expect(focused).toEqual(["row-a1:who-toggle"]);
    });
  });
});

/** Equal as the server compares: blanks alike, numbers by value. */
function sameOnServer(a, b) {
  const blank = (v) => v === undefined || v === null || v === "";
  return (blank(a) && blank(b)) || a === b;
}

/** A repeatable stream of numbers in [0, 1) (mulberry32), so a failure can be replayed. */
function seeded(seed) {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// WEEK-1.10 (ADR 0029): an archived season's tables are read, not changed, and look it.
describe("read only (an archived season)", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  const DAYS = {
    fieldName: "Days__c",
    label: "Days",
    type: "days",
    every: "Every day",
    none: "No days",
    days: ["Monday", "Tuesday"].map((day) => ({
      fieldName: nsName(`${day}__c`),
      label: day
    }))
  };

  it("WEEK-1.10: shows every value as words, with no blank row, boxes, ticks, Delete or guesses", async () => {
    const element = render({
      readOnly: true,
      columns: [...COLUMNS, DAYS],
      rows: ROWS.map((row) => ({
        ...row,
        Monday__c: true,
        Tuesday__c: false
      })),
      weeks: [{ Id: "w1", Name: "Week 1" }],
      weeksHeading: "Runs in",
      guesses: { a1: { Name: "Guessed from your file" } },
      rowActions: { a1: [{ key: "fix", label: "Fix", changes: {} }] },
      notesHeading: "Notes"
    });
    await flush();
    const root = element.shadowRoot;
    expect(rows(element)).toHaveLength(2);
    expect(root.querySelector('[data-id="add"]')).toBeNull();
    expect(
      root.querySelectorAll(
        "lightning-input, lightning-combobox, c-name-pick, input, c-guess-mark"
      )
    ).toHaveLength(0);
    expect(root.querySelector('[data-id="delete"]')).toBeNull();
    expect(root.querySelector('[data-id="row-action"]')).toBeNull();
    expect(root.querySelector('[data-id="week-strip"]')).toBeNull();
    const first = [
      ...rows(element)[0].querySelectorAll('[data-id="readonly"]')
    ].map((cell) => cell.textContent.trim());
    expect(first).toEqual(["Period 1", "9:00 AM", "No", "Morning", "Mon"]);
    expect(
      rows(element)[1].querySelector('[data-id="weeks-text"]').textContent
    ).toBeTruthy();
    await expect(element).toBeAccessible();
  });

  it("WEEK-1.10: the same table not read only still takes changes", async () => {
    const element = render({ columns: COLUMNS, rows: ROWS });
    await flush();
    expect(rows(element)).toHaveLength(3);
    expect(element.shadowRoot.querySelector('[data-id="add"]')).not.toBeNull();
    expect(
      element.shadowRoot.querySelectorAll('[data-id="delete"]')
    ).toHaveLength(2);
  });
});
