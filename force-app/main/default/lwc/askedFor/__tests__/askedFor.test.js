import { createElement } from "lwc";
import AskedFor from "c/askedFor";

const row = (more) => ({
  key: more.name,
  rank: "",
  got: false,
  when: "",
  spoken: "got it",
  ...more
});
const list = (rows, more) => ({ key: "week", heading: "", rows, ...more });
const some = (...lists) => ({ none: false, unreadable: false, lists });

/** The panel, with what it says when it closes. */
const open = (asked) => {
  const panel = createElement("c-asked-for", { is: AskedFor });
  Object.assign(panel, { name: "Ivy Snowberry", asked });
  const closed = [];
  panel.addEventListener("close", ({ detail }) => closed.push(detail.back));
  document.body.appendChild(panel);
  const all = (selector) => [...panel.shadowRoot.querySelectorAll(selector)];
  return { panel, closed, all, box: all('[data-id="panel"]')[0] };
};
const press = (on, key) => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true
  });
  on.dispatchEvent(event);
  return event;
};

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
});

describe("c-asked-for (ELECT-6.7)", () => {
  it("lists what was asked for, in order, ticked only where they got it", () => {
    const { all } = open(
      some(
        list([
          row({ name: "Archery", rank: "1st" }),
          row({ name: "Drama", rank: "2nd", got: true })
        ])
      )
    );
    const rows = all("li");
    expect(rows.map((li) => li.querySelector(".rank").textContent)).toEqual([
      "1st",
      "2nd"
    ]);
    expect(rows.map((li) => li.querySelector(".name").textContent)).toEqual([
      "Archery",
      "Drama"
    ]);
    expect(rows.map((li) => !!li.querySelector("svg"))).toEqual([false, true]);
    expect(all(".when")).toHaveLength(0);
  });

  it("says the tick and its time once to a screen reader", () => {
    const { all } = open(
      some(
        list([
          row({
            name: "Drama",
            got: true,
            when: "Tue 12:30",
            spoken: "got it, Tuesday 12:30"
          })
        ])
      )
    );
    expect(all(".slds-assistive-text")[0].textContent).toBe(
      ", got it, Tuesday 12:30"
    );
    expect(all(".when")[0].textContent).toBe("Tue 12:30");
    expect(all(".when")[0].getAttribute("aria-hidden")).toBe("true");
    expect(all("svg")[0].getAttribute("aria-hidden")).toBe("true");
  });

  it("puts a time's own choices under its name, and gives no number to unordered ones", () => {
    const { all } = open(
      some(
        list([row({ name: "Archery" })]),
        list([row({ name: "Drama" })], { key: "tue|b2", heading: "Tue 12:30" })
      )
    );
    expect(all(".scheduler-pop-head").map((h) => h.textContent)).toEqual([
      "Tue 12:30"
    ]);
    expect(all(".rank")).toHaveLength(0);
  });

  it("has one line for no choices, and another for choices that can't be read", () => {
    const line = (asked) => {
      const { all } = open({ lists: [], ...asked });
      return all('[data-id="line"]').map((p) => p.textContent);
    };
    expect(line({ none: true, unreadable: false })).toEqual(["No choices"]);
    expect(line({ none: false, unreadable: true })).toEqual([
      "Choices couldn't be read"
    ]);
    expect(line({ none: false, unreadable: false })).toEqual([]);
  });

  it("says the bunk, where they are when no tick does, and the sheet's comment", () => {
    const lines = (more) => {
      const { all } = open({ ...some(), ...more });
      return all(".line").map((p) => p.textContent.trim());
    };
    expect(
      lines({ bunk: "Aspen", now: "Now in Drama", comment: "With Bea" })
    ).toEqual(["Aspen", "Now in Drama", "From the sheet: With Bea"]);
    expect(lines({ bunk: "Aspen", now: "", comment: "" })).toEqual(["Aspen"]);
  });

  it("offers Move only when they can be moved, with the cursor on it", async () => {
    const { panel, all } = open(some());
    expect(all('[data-id="move"]')).toHaveLength(0);
    panel.canMove = true;
    await Promise.resolve();
    const moved = jest.fn();
    panel.addEventListener("move", moved);
    panel.focus();
    const [move] = all('[data-id="move"]');
    expect(panel.shadowRoot.activeElement === move).toBe(true);
    move.click();
    expect(moved).toHaveBeenCalledTimes(1);
  });

  it("is a dialog with the camper's name, and takes the cursor", () => {
    const { panel, box } = open(some(list([row({ name: "Archery" })])));
    expect(box.getAttribute("role")).toBe("dialog");
    expect(box.getAttribute("aria-label")).toBe("Ivy Snowberry");
    panel.focus();
    expect(panel.shadowRoot.activeElement === box).toBe(true);
  });

  it("closes with Escape and Tab, giving the cursor back, and with no other key", () => {
    const { closed, box } = open(some(list([row({ name: "Archery" })])));
    expect(press(box, "ArrowDown").defaultPrevented).toBe(false);
    expect(closed).toEqual([]);
    expect(press(box, "Escape").defaultPrevented).toBe(true);
    expect(press(box, "Tab").defaultPrevented).toBe(true);
    expect(closed).toEqual([true, true]);
  });

  it("closes on a press elsewhere, leaving the cursor there, and not on a press inside", () => {
    const { closed, box } = open(some(list([row({ name: "Archery" })])));
    box.click();
    expect(closed).toEqual([]);
    document.body.click();
    expect(closed).toEqual([false]);
  });

  it("isn't closed by the press that opened it, and hears nothing once gone", () => {
    const name = document.createElement("button");
    document.body.appendChild(name);
    let opened;
    name.addEventListener("click", () => {
      opened = open(some(list([row({ name: "Archery" })])));
    });
    name.click();
    expect(opened.closed).toEqual([]);
    document.body.removeChild(opened.panel);
    document.body.click();
    expect(opened.closed).toEqual([]);
  });
});
