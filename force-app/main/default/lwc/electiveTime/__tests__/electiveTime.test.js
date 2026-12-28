import { createElement } from "lwc";
import ElectiveTime from "c/electiveTime";
import { nameHoldsWhatIsSeen } from "test-support/label-in-name";

// ELECT-6.8: one elective at one time, to work in (Greg, 2026-12-25).
const person = (camperId, name, at, more) => ({
  camperId,
  name,
  apart: "",
  isPlaced: !!at,
  at,
  choseIt: false,
  locked: false,
  ...more
});
const tile = (id, name, words, over = false) => ({ id, name, words, over });
const DRAMA = tile("o2", "Drama", "5 of 4", true);
const ART = tile("o3", "Art", "0 of 9");
const CHESS = tile("o4", "Chess", "3");
const at = (more) => ({
  offeringId: "o1",
  name: "Archery",
  when: "Mon 12:30",
  own: tile("o1", "Archery", "2 of 12"),
  people: [
    person("c1", "Ada Pinecone", "o1"),
    person("c2", "Ben Acorn", "o1", { locked: true }),
    person("c3", "Cal Birch", "o2", { choseIt: true }),
    person("c4", "Dee Maple", "o2"),
    person("c5", "Eve Willow", null, { choseIt: true })
  ],
  tiles: [DRAMA, ART, CHESS],
  ...more
});
const ASKED = { bunk: "Aspen", none: true, unreadable: false, lists: [] };

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const text = (node) => node.textContent.trim().replace(/\s+/g, " ");

/** The screen, with everything it asked of its page; an ask is answered as the page does. */
async function open(props = {}) {
  const screen = createElement("c-elective-time", { is: ElectiveTime });
  Object.assign(screen, { at: at(), canChange: true, isDraft: true, ...props });
  const sent = [];
  for (const type of ["move", "lock", "ask", "open", "close"]) {
    screen.addEventListener(type, ({ detail }) => sent.push([type, detail]));
  }
  screen.addEventListener("ask", ({ detail }) => {
    screen.askedId = detail.camperId;
    screen.asked = detail.camperId ? ASKED : null;
  });
  document.body.appendChild(screen);
  await flush();
  const all = (selector) => [...screen.shadowRoot.querySelectorAll(selector)];
  const one = (id, value, key = "camper") =>
    all(`[data-id="${id}"][data-${key}="${value}"]`)[0];
  return {
    screen,
    sent,
    all,
    name: (id) => one("name", id),
    lock: (id) => one("lock", id),
    tile: (id) => one("tile", id, "to"),
    tiles: () => all('[data-id="tile"]').map(({ dataset }) => dataset.to),
    lists: () =>
      all("[data-group]").map((group) => [
        text(group.querySelector("h3")),
        [...group.querySelectorAll('[data-id="name"]')].map(text)
      ]),
    row: (id) => all(`.person[data-camper="${id}"]`)[0],
    // Asked, not compared: a failure would print the whole page, and never end.
    isOn: (element) => !!element && screen.shadowRoot.activeElement === element
  };
}
const press = async (on, key, more) => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...more
  });
  on.dispatchEvent(event);
  await flush();
  return event;
};
const drag = async (on, type, relatedTarget = null, point = {}) => {
  const event = new CustomEvent(type, { bubbles: true, cancelable: true });
  event.relatedTarget = relatedTarget;
  Object.assign(event, point);
  event.dataTransfer = { setData: jest.fn() };
  on.dispatchEvent(event);
  await flush();
  return event;
};
const search = async ({ all }, typed) => {
  const [box] = all('[data-id="search"]');
  box.value = typed;
  box.dispatchEvent(new CustomEvent("input"));
  await flush();
};
/** Picked up from the panel: a phone's way, and the keyboard's. */
const pick = async (view, id) => {
  view.name(id).click();
  await flush();
  view
    .all("c-asked-for")[0]
    .shadowRoot.querySelector('[data-id="move"]')
    .click();
  await flush();
};

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
});

describe("its lists", () => {
  it("Not Placed with a lock that no longer applies: its padlock, as on a seat; none without one", async () => {
    const people = [
      person("c5", "Eve Willow", null, { locked: true }),
      person("c6", "Fay Alder", null)
    ];
    const page = await open({ at: at({ people }) });
    expect(page.lock("c5").getAttribute("aria-label")).toBe(
      "Unlock Eve Willow"
    );
    expect(page.lock("c5").classList).toContain("lock_on");
    expect(page.row("c5").getAttribute("draggable")).toBe("false");
    expect(page.lock("c6")).toBeUndefined();
    page.lock("c5").click();
    expect(page.sent).toEqual([["lock", { camperId: "c5", locked: false }]]);
  });

  it("are Not Placed on the left, Placed Here, then who chose it and is elsewhere", async () => {
    const view = await open();
    expect(view.lists()).toEqual([
      ["Not Placed, 1", ["Eve Willow"]],
      ["Placed Here, 2 of 12", ["Ada Pinecone", "Ben Acorn"]],
      ["Chose It, Placed Elsewhere", ["Cal Birch"]]
    ]);
    await expect(view.screen).toBeAccessible();
  });

  it("CORE-6.1: say so in the third one's place when the choices couldn't be read; a search still finds everyone", async () => {
    const unread = "Choices couldn't be read";
    const people = at().people.map((one) => ({ ...one, choseIt: false }));
    const view = await open({ at: at({ people, unread }) });
    const said = () =>
      view.all("[data-group]").map((group) => {
        const line = group.querySelector('[data-id="unread"]');
        return line && text(line);
      });
    expect(said()).toEqual([null, null, unread]);
    await expect(view.screen).toBeAccessible();
    await search(view, "maple d");
    expect(said()).toEqual([null, null, null]);
    expect(view.lists()[2]).toEqual(["Placed Elsewhere", ["Dee Maple"]]);
    view.screen.at = at();
    await search(view, "");
    expect(said()).toEqual([null, null, null]);
  });

  it("a row holds the padlock and the name, and nothing else", async () => {
    const view = await open();
    expect(text(view.row("c1"))).toBe("Ada Pinecone");
    expect([...view.row("c1").children].map((n) => n.className)).toEqual([
      "lock-place",
      "name"
    ]);
    // No seat, no padlock, and no room kept for one.
    expect([...view.row("c5").children].map((n) => n.className)).toEqual([
      "name"
    ]);
  });

  it("a search leaves the three where they are, and finds someone placed elsewhere", async () => {
    const view = await open();
    await search(view, "maple d");
    expect(view.lists()).toEqual([
      ["Not Placed, 1", []],
      ["Placed Here, 2 of 12", []],
      ["Placed Elsewhere", ["Dee Maple"]]
    ]);
    await search(view, "  ");
    expect(view.lists()[2]).toEqual([
      "Chose It, Placed Elsewhere",
      ["Cal Birch"]
    ]);
  });

  it("a search starts from the first list, however far down the names were", async () => {
    const view = await open();
    const [groups] = view.all(".groups");
    groups.scrollTop = 300;
    await search(view, "b");
    expect(groups.scrollTop).toBe(0);
  });

  it("two campers of one name are told apart, on the row and its padlock", async () => {
    const view = await open({
      at: at({
        people: [
          person("c1", "Ada Pinecone", "o1", { apart: "Aspen" }),
          person("c2", "Ada Pinecone", "o1", { apart: "Birch" })
        ]
      })
    });
    expect(view.lists()[1][1]).toEqual([
      "Ada Pinecone, Aspen",
      "Ada Pinecone, Birch"
    ]);
    expect(view.lock("c2").getAttribute("aria-label")).toBe(
      "Lock Ada Pinecone, Birch"
    );
  });

  it("marks the elective when it holds more than it has seats", async () => {
    const marks = ({ all }) =>
      all("[data-group] .scheduler-look-mark").map(
        (mark) => mark.closest("[data-group]").dataset.group
      );
    expect(marks(await open())).toEqual([]);
    const own = tile("o1", "Archery", "13 of 12", true);
    expect(marks(await open({ at: at({ own }) }))).toEqual(["here"]);
  });
});

describe("a camper's name", () => {
  it("opens their panel, and closes it", async () => {
    const view = await open();
    view.name("c3").click();
    await flush();
    expect(view.sent).toEqual([["ask", { camperId: "c3" }]]);
    expect(view.name("c3").getAttribute("aria-expanded")).toBe("true");
    const [panel, ...more] = view.all("c-asked-for");
    expect([panel.name, panel.asked, more]).toEqual(["Cal Birch", ASKED, []]);
    view.name("c3").click();
    await flush();
    expect(view.all("c-asked-for")).toEqual([]);
  });

  it("one press goes from one camper's panel to another's", async () => {
    const view = await open();
    view.name("c3").click();
    await flush();
    view.name("c1").click();
    await flush();
    expect(view.all("c-asked-for").map(({ name }) => name)).toEqual([
      "Ada Pinecone"
    ]);
  });

  it("offers Move only for a seat that can be moved now", async () => {
    const offers = async (props, id) => {
      const view = await open(props);
      view.name(id).click();
      await flush();
      return view.all("c-asked-for")[0].canMove;
    };
    expect(await offers({}, "c1")).toBe(true);
    expect(await offers({}, "c2")).toBe(false);
    expect(await offers({ canChange: false }, "c1")).toBe(false);
    expect(await offers({ canChange: false, isDraft: false }, "c1")).toBe(
      false
    );
  });
});

describe("moving a camper", () => {
  it("from the panel: the cursor goes to the electives, and a press moves them", async () => {
    const view = await open();
    await pick(view, "c1");
    expect(view.isOn(view.tile("o2"))).toBe(true);
    expect(view.tile("o2").getAttribute("aria-label")).toBe(
      "Drama 5 of 4, move Ada Pinecone to it"
    );
    view.tile("o2").click();
    await flush();
    expect(view.sent.slice(-1)).toEqual([
      ["move", { camperId: "c1", offeringId: "o2" }]
    ]);
    expect(view.sent.some(([type]) => type === "open")).toBe(false);
    view.screen.focus();
    expect(view.isOn(view.name("c1"))).toBe(true);
  });

  it("from the panel to this elective: it is offered last along the bottom, only meanwhile", async () => {
    const view = await open();
    expect(view.tiles()).toEqual(["o2", "o3", "o4"]);
    await pick(view, "c5");
    expect(view.tiles()).toEqual(["o2", "o3", "o4", "o1"]);
    view.tile("o1").click();
    await flush();
    expect(view.sent.slice(-1)).toEqual([
      ["move", { camperId: "c5", offeringId: "o1" }]
    ]);
    expect(view.tiles()).toEqual(["o2", "o3", "o4"]);
  });

  it("into the only elective then: its row comes for them, and goes once they are put", async () => {
    const view = await open({ at: at({ tiles: [] }) });
    expect(view.all('[data-id="tiles"]')).toEqual([]);
    await pick(view, "c5");
    expect(view.isOn(view.tile("o1"))).toBe(true);
    view.tile("o1").click();
    await flush();
    expect(view.sent.slice(-1)).toEqual([
      ["move", { camperId: "c5", offeringId: "o1" }]
    ]);
    expect(view.all('[data-id="tiles"]')).toEqual([]);
    // Someone already in it has nowhere to go.
    view.name("c1").click();
    await flush();
    expect(view.all("c-asked-for")[0].canMove).toBe(false);
  });

  it("dragged onto an elective, over its seats or not, or onto Placed Here", async () => {
    const view = await open();
    await drag(view.row("c5"), "dragstart");
    expect(view.tiles()).toEqual(["o2", "o3", "o4"]);
    expect((await drag(view.tile("o2"), "dragover")).defaultPrevented).toBe(
      true
    );
    await drag(view.tile("o2"), "drop");
    await drag(view.row("c5"), "dragstart");
    const here = view.all('[data-group="here"]')[0];
    await drag(here, "dragover");
    await drag(here, "drop");
    expect(view.sent).toEqual([
      ["move", { camperId: "c5", offeringId: "o2" }],
      ["move", { camperId: "c5", offeringId: "o1" }]
    ]);
  });

  // CORE-6.41
  it("answers as a camper comes onto a place that takes them, before it moves there", async () => {
    const view = await open();
    await drag(view.row("c5"), "dragstart");
    const [none, here, elsewhere] = view.all("[data-group]");
    const answered = async (on) =>
      (await drag(on, "dragenter")).defaultPrevented;
    expect(await answered(view.tile("o2"))).toBe(true);
    expect(await answered(view.tile("o2").querySelector(".tile-name"))).toBe(
      true
    );
    expect(await answered(here)).toBe(true);
    expect(await answered(none)).toBe(false);
    expect(await answered(elsewhere)).toBe(false);
  });

  // CORE-6.41
  it("let go between two electives, the nearer takes them", async () => {
    const view = await open();
    const [tiles] = view.all('[data-id="tiles"]');
    tiles.style.columnGap = "8px";
    ["o2", "o3", "o4"].forEach((id, n) => {
      const [left, right] = [n * 108, n * 108 + 100];
      view.tile(id).getBoundingClientRect = () => ({
        left,
        right,
        top: 0,
        bottom: 40
      });
    });
    // What is drawn at a point; jsdom draws nothing.
    let shown = ["o2", "o3", "o4"];
    tiles.getRootNode().elementFromPoint = (x) => {
      const id = ["o2", "o3", "o4"][Math.floor(x / 108)];
      return shown.includes(id) ? view.tile(id) : tiles;
    };
    await drag(view.row("c5"), "dragstart");
    const lit = () => view.all(".tile_target").map(({ dataset }) => dataset.to);
    const between = (type, clientX) =>
      drag(tiles, type, null, { clientX, clientY: 20 });
    expect((await between("dragenter", 102)).defaultPrevented).toBe(true);
    expect(lit()).toEqual(["o2"]);
    expect((await between("dragover", 106)).defaultPrevented).toBe(true);
    expect(lit()).toEqual(["o3"]);
    await drag(tiles, "dragleave", view.row("c1"));
    expect(lit()).toEqual([]);
    expect((await between("dragover", 400)).defaultPrevented).toBe(false);
    // Scrolled out of the list, the nearer one takes nothing.
    shown = ["o4"];
    expect((await between("dragover", 102)).defaultPrevented).toBe(false);
    await between("drop", 102);
    expect(lit()).toEqual([]);
    expect(view.sent).toEqual([]);
    shown = ["o2", "o3"];
    await between("drop", 106);
    expect(view.sent).toEqual([["move", { camperId: "c5", offeringId: "o3" }]]);
  });

  // CORE-6.41
  it("let go on an elective that refuses, nothing moves: the one beside it doesn't take them", async () => {
    const view = await open();
    const [tiles] = view.all('[data-id="tiles"]');
    tiles.style.columnGap = "8px";
    // c3 is in o2, and let go on its edge; o3 is within the gap.
    ["o2", "o3"].forEach((id, n) => {
      const [left, right] = [n * 108, n * 108 + 100];
      view.tile(id).getBoundingClientRect = () => ({
        left,
        right,
        top: 0,
        bottom: 40
      });
    });
    tiles.getRootNode().elementFromPoint = () => view.tile("o3");
    await drag(view.row("c3"), "dragstart");
    const edge = { clientX: 102, clientY: 20 };
    const on = view.tile("o2");
    expect((await drag(on, "dragover", null, edge)).defaultPrevented).toBe(
      false
    );
    await drag(on, "drop", null, edge);
    expect(view.sent).toEqual([]);
  });

  // CORE-6.41
  it("someone picked from the panel isn't moved by something else dragged in and let go", async () => {
    const view = await open();
    await pick(view, "c5");
    const to = view.tile("o3");
    expect((await drag(to, "dragenter")).defaultPrevented).toBe(false);
    expect((await drag(to, "dragover")).defaultPrevented).toBe(false);
    await drag(to, "drop");
    expect(view.sent.filter(([name]) => name === "move")).toEqual([]);
    to.click();
    expect(view.sent.slice(-1)).toEqual([
      ["move", { camperId: "c5", offeringId: "o3" }]
    ]);
  });

  it("shows which elective it is over, until it leaves it", async () => {
    const view = await open();
    await drag(view.row("c5"), "dragstart");
    const lit = () =>
      view.all(".tile_target, .group_over").map(({ dataset }) => dataset.to);
    const to = view.tile("o3");
    await drag(to, "dragover");
    expect(lit()).toEqual(["o3"]);
    // Over the words inside it, still there.
    await drag(to, "dragleave", to.querySelector(".tile-name"));
    expect(lit()).toEqual(["o3"]);
    await drag(to, "dragleave", view.tile("o4"));
    expect(lit()).toEqual([]);
  });

  it("not onto where they are, nor onto the other lists", async () => {
    const view = await open();
    await drag(view.row("c3"), "dragstart");
    const [none, , elsewhere] = view.all("[data-group]");
    const refuses = async (to) => {
      expect((await drag(to, "dragover")).defaultPrevented).toBe(false);
      await drag(to, "drop");
    };
    await refuses(view.tile("o2"));
    await refuses(none);
    await refuses(elsewhere);
    expect(view.sent).toEqual([]);
  });

  it("a drag closes an open panel, and one let go of nowhere changes nothing", async () => {
    const view = await open();
    view.name("c1").click();
    await flush();
    await drag(view.row("c1"), "dragstart");
    expect(view.all("c-asked-for")).toEqual([]);
    await drag(view.row("c1"), "dragend");
    view.tile("o3").click();
    await flush();
    expect(view.sent.slice(-1)).toEqual([["open", { offeringId: "o3" }]]);
  });

  it("a locked camper can't be dragged until unlocked (ELECT-5.2)", async () => {
    const view = await open();
    expect(view.row("c1").getAttribute("draggable")).toBe("true");
    expect(view.row("c2").getAttribute("draggable")).toBe("false");
    expect(view.lock("c2").getAttribute("aria-label")).toBe("Unlock Ben Acorn");
    view.lock("c2").click();
    view.lock("c1").click();
    expect(view.sent).toEqual([
      ["lock", { camperId: "c2", locked: false }],
      ["lock", { camperId: "c1", locked: true }]
    ]);
  });

  it("final seats are read, not changed", async () => {
    const view = await open({ canChange: false, isDraft: false });
    expect(view.all('[data-id="lock"], [draggable="true"]')).toEqual([]);
    view.tile("o2").click();
    expect(view.sent).toEqual([["open", { offeringId: "o2" }]]);
  });
});

// WCAG 2.5.3: what a tile is called begins with the words on it, in their order.
describe("a tile's spoken name", () => {
  // The name and the seats are two boxes side by side: each one's words, in order.
  const seen = (one) =>
    [...one.querySelectorAll(".tile-name, .tile-words")]
      .map((box) => box.textContent.trim())
      .join(" ");
  it("begins with what is seen, alone and with a camper picked", async () => {
    const view = await open();
    for (const id of ["o2", "o3", "o4"]) {
      expect(view.tile(id).getAttribute("aria-label")).toBe(
        seen(view.tile(id))
      );
    }
    await pick(view, "c1");
    for (const id of ["o2", "o3", "o4"]) {
      expect(
        view
          .tile(id)
          .getAttribute("aria-label")
          .startsWith(seen(view.tile(id)))
      ).toBe(true);
    }
  });
});

// A name leaves room for the mark in its tile's corner, only where there is a mark.
describe("a tile's name beside its mark", () => {
  it("is set short of the mark on an elective over its seats, and only there", async () => {
    const view = await open();
    const marked = ["o2", "o3", "o4"].filter((id) =>
      view.tile(id).querySelector(".tile-name_marked")
    );
    expect(marked).toEqual(["o2"]);
    expect(view.tile("o2").querySelector(".tile-mark")).not.toBeNull();
  });
});

describe("an elective along the bottom", () => {
  // As the page answers "open": the same time, the other elective.
  const answer = (view, own, tiles) => {
    view.screen.at = at({
      offeringId: own.id,
      name: own.name,
      own,
      tiles
    });
    return flush();
  };
  const ARCHERY = tile("o1", "Archery", "2 of 12");

  it("opens here, and the one that was open takes its place, moving no other", async () => {
    const view = await open();
    expect(view.tile("o3").getAttribute("aria-label")).toBe("Art 0 of 9");
    view.tile("o3").click();
    // In the board's order: the places are this screen's to keep.
    await answer(view, ART, [ARCHERY, DRAMA, CHESS]);
    expect(view.sent).toEqual([["open", { offeringId: "o3" }]]);
    expect(view.tiles()).toEqual(["o2", "o1", "o4"]);
    expect(text(view.all('[data-id="heading"]')[0])).toBe("Art · Mon 12:30");
    view.screen.focus();
    expect(view.isOn(view.all('[data-id="heading"]')[0])).toBe(true);
    view.tile("o4").click();
    await answer(view, CHESS, [ARCHERY, DRAMA, ART]);
    expect(view.tiles()).toEqual(["o2", "o1", "o3"]);
  });

  it("takes the cursor to its heading, also after someone was moved", async () => {
    const view = await open();
    await pick(view, "c5");
    view.tile("o3").click();
    await flush();
    view.screen.focus();
    expect(view.isOn(view.name("c5"))).toBe(true);
    view.tile("o2").click();
    await answer(view, DRAMA, [ARCHERY, ART, CHESS]);
    view.screen.focus();
    expect(view.isOn(view.all('[data-id="heading"]')[0])).toBe(true);
  });

  it("keeps a search", async () => {
    const view = await open();
    await search(view, "ben");
    view.tile("o2").click();
    await answer(view, DRAMA, [ARCHERY, ART, CHESS]);
    expect(view.all('[data-id="search"]')[0].value).toBe("ben");
    expect(view.lists().map(([, names]) => names)).toEqual([
      [],
      [],
      ["Ben Acorn"]
    ]);
  });
});

describe("the keyboard", () => {
  it("Escape empties a search first, the cursor still in it, and then closes", async () => {
    const view = await open();
    const [box] = view.all('[data-id="search"]');
    box.focus();
    await search(view, "maple");
    await press(box, "Escape");
    expect(box.value).toBe("");
    expect(view.lists()[1][1]).toHaveLength(2);
    expect(view.isOn(box)).toBe(true);
    expect(view.sent).toEqual([]);
    await press(box, "Escape");
    expect(view.sent.map(([type]) => type)).toEqual(["close"]);
  });

  it("goes back to the padlock after a lock, and to the name after a move", async () => {
    const view = await open();
    view.lock("c1").click();
    view.screen.focus();
    expect(view.isOn(view.lock("c1"))).toBe(true);
    await pick(view, "c1");
    view.tile("o2").click();
    await flush();
    view.screen.focus();
    expect(view.isOn(view.name("c1"))).toBe(true);
  });

  it("goes to the heading once whom it was on is withdrawn from the camp, or had been when it opened", async () => {
    const isOnHeading = (view) => view.isOn(view.all('[data-id="heading"]')[0]);
    const withdrawn = at({
      people: at().people.filter(({ camperId }) => camperId !== "c1")
    });
    const view = await open();
    view.lock("c1").click();
    view.screen.at = withdrawn;
    await flush();
    view.screen.focus();
    expect(isOnHeading(view)).toBe(true);
    const forAda = await open({ at: withdrawn, startAt: "c1" });
    forAda.screen.focus();
    expect(isOnHeading(forAda)).toBe(true);
  });

  it("Escape puts down who was picked, the cursor back on them, and then closes", async () => {
    const view = await open();
    await pick(view, "c1");
    const [screen] = view.all('[data-id="screen"]');
    await press(screen, "Escape");
    expect(view.isOn(view.name("c1"))).toBe(true);
    expect(view.sent.some(([type]) => type === "close")).toBe(false);
    await press(screen, "Escape");
    expect(view.sent.slice(-1)[0][0]).toBe("close");
  });

  it("the search keeps its own Undo: from outside, the key would not look typed", async () => {
    const view = await open();
    const heard = [];
    const hear = (event) => heard.push(event.key);
    document.body.addEventListener("keydown", hear);
    const [box] = view.all('[data-id="search"]');
    const undo = await press(box, "z", { metaKey: true });
    await press(box, "z", { metaKey: true, shiftKey: true });
    expect(undo.defaultPrevented).toBe(false);
    expect(heard).toEqual([]);
    await press(box, "a", { metaKey: true });
    await press(view.name("c1"), "z", { metaKey: true });
    document.body.removeEventListener("keydown", hear);
    expect(heard).toEqual(["a", "z"]);
  });

  it("Tab goes round this screen, both ways", async () => {
    const view = await open();
    const [box] = view.all('[data-id="search"]');
    const end = view.tile("o4");
    end.focus();
    expect((await press(end, "Tab")).defaultPrevented).toBe(true);
    expect(view.isOn(box)).toBe(true);
    await press(box, "Tab", { shiftKey: true });
    expect(view.isOn(end)).toBe(true);
  });

  it("starts on the camper it was opened for, else on the heading", async () => {
    const forEve = await open({ startAt: "c5" });
    forEve.screen.focus();
    expect(forEve.isOn(forEve.name("c5"))).toBe(true);
    const view = await open();
    view.screen.focus();
    expect(view.isOn(view.all('[data-id="heading"]')[0])).toBe(true);
  });

  // WCAG 2.5.3, axe label-content-name-mismatch in the org (2026-12-26): "Check seats drama" beside
  // "1 of 1" was read "Check seats drama1 of 1", which the tile's name "... drama 1 of 1" does not hold.
  it("every tile's spoken name holds what is seen on it, its name and its numbers apart by a space", async () => {
    const view = await open();
    const buttons = view.all('[data-id="tile"]');
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(nameHoldsWhatIsSeen(button)).toBe(true);
    }
  });
});
