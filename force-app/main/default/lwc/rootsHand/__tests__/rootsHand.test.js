import { createElement } from "lwc";
import RootsHand from "c/rootsHand";
import RootsHandFace from "c/rootsHandFace";
import { flush } from "test-support/flush";

// Made-up cards, as c/rootsLooks makes them (no real campers or staff).
const card = (id, meld = "activities") => ({
  key: `hand:${id}`,
  screen: "activities",
  meld,
  name: id,
  small: null,
  off: "no place",
  label: `${id} has no place.`,
  nav: {},
  glimpse: { w: 170, h: 62, align: "xMidYMax", fade: null, shapes: [] }
});

const realMatchMedia = window.matchMedia;
let media;
let frames;
let nextFrame;
let time;

beforeEach(() => {
  media = { reduce: false };
  frames = new Map();
  nextFrame = 1;
  time = 1000;
  window.matchMedia = jest.fn(() => ({
    get matches() {
      return media.reduce;
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  }));
  window.requestAnimationFrame = jest.fn((fn) => {
    const id = nextFrame++;
    frames.set(id, fn);
    return id;
  });
  window.cancelAnimationFrame = jest.fn((id) => frames.delete(id));
  jest.spyOn(performance, "now").mockImplementation(() => time);
  // jsdom lays nothing out: the hand is 1200 wide, its box from 500 to 700 down the window.
  jest
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockImplementation(() => 1200);
  jest
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => ({
      left: 0,
      top: 500,
      right: 1200,
      bottom: 700,
      width: 1200,
      height: 200
    }));
});

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
  window.matchMedia = realMatchMedia;
  delete window.requestAnimationFrame;
  delete window.cancelAnimationFrame;
  jest.restoreAllMocks();
});

/** Runs the frames asked for, 16 ms apart, for ms. */
function run(ms) {
  for (let t = 0; t < ms; t += 16) {
    time += 16;
    const due = [...frames.entries()];
    frames.clear();
    const now = time;
    due.forEach(([, fn]) => fn(now));
  }
}

async function render(cards, playTo) {
  const element = createElement("c-roots-hand", {
    is: RootsHand
  });
  element.playTo = playTo || (() => ({ x: 600, y: 100, w: 120, r: 1 }));
  element.cards = cards;
  document.body.appendChild(element);
  await flush();
  return element;
}

const buttons = (element) => [
  ...element.shadowRoot.querySelectorAll("[data-hand]")
];
const live = (element) =>
  buttons(element).filter((b) => !b.hasAttribute("data-gone"));
const button = (element, id) =>
  element.shadowRoot.querySelector(`[data-hand="hand:${id}"]`);
const xOf = (b) => {
  const m = /calc\(-50% \+ (-?[\d.]+)px\)/.exec(b.style.transform);
  return m ? Number(m[1]) : null;
};

describe("c-roots-hand", () => {
  it("holds each card as a button named by what is off", async () => {
    const element = await render([card("Canoe"), card("Pottery")]);
    expect(live(element).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Canoe has no place.",
      "Pottery has no place."
    ]);
    expect(
      element.shadowRoot.querySelector('[data-id="calm"]').textContent
    ).toBe("");
  });

  it("deals new cards in from the right, one after another, into a fan", async () => {
    const element = await render([card("A"), card("B"), card("C")]);
    const [a, b, c] = live(element);
    // Waiting off to the right, unseen.
    expect(xOf(a)).toBeGreaterThan(500);
    expect(a.style.opacity).toBe("0");
    run(3000);
    expect(a.style.opacity).toBe("");
    // Fanned: left, middle, right; the middle one upright.
    expect(xOf(a)).toBeLessThan(0);
    expect(Math.abs(xOf(b))).toBeLessThan(1);
    expect(xOf(c)).toBeGreaterThan(0);
    expect(a.style.transform).toContain("rotate(-");
  });

  it("fits any number: past what fits side by side, the cards close up and overlap", async () => {
    const many = [...Array(30)].map((_, i) => card(`C${i}`));
    const element = await render(many);
    run(9000);
    const xs = live(element).map(xOf);
    const step = xs[1] - xs[0];
    // Overlapping (closer than a card is wide), all inside the hand's margins.
    expect(step).toBeLessThan(196);
    expect(step).toBeGreaterThan(0);
    expect(Math.min(...xs) - 232 / 2).toBeGreaterThan(-600);
    expect(Math.max(...xs) + 232 / 2).toBeLessThan(600);
  });

  it("opens a card on click, and the arrows move between cards", async () => {
    const element = await render([card("A"), card("B")]);
    run(3000);
    const handler = jest.fn();
    element.addEventListener("open", handler);
    const [a, b] = live(element);
    a.click();
    expect(handler.mock.calls[0][0].detail).toEqual({ key: "hand:A" });
    a.focus();
    a.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(b);
    b.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(a);
  });

  it("plays a card no longer held onto its meld: it travels there, the meld hears it land, and it goes", async () => {
    const playTo = jest.fn(() => ({ x: 600, y: 100, w: 120, r: 1 }));
    const element = await render([card("A"), card("B")], playTo);
    run(3000);
    const landed = jest.fn();
    element.addEventListener("landed", landed);
    const a = button(element, "A");
    const before = xOf(a);
    element.cards = [card("B")];
    await flush();
    expect(playTo).toHaveBeenCalledWith("activities");
    // Still drawn while it travels, but out of reach.
    expect(a.hasAttribute("data-gone")).toBe(true);
    expect(a.getAttribute("tabindex")).toBe("-1");
    run(150);
    expect(xOf(a)).not.toBe(before);
    run(3000);
    await flush();
    expect(landed).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { meld: "activities" } })
    );
    expect(button(element, "A")).toBeNull();
    expect(live(element)).toHaveLength(1);
  });

  it("keeps its room while the last card flies to its meld, then closes up", async () => {
    const element = await render([card("A")]);
    run(3000);
    const hand = element.shadowRoot.querySelector('[data-id="hand"]');
    const full = parseFloat(hand.style.height);
    expect(full).toBeGreaterThan(150);
    element.cards = [];
    await flush();
    run(300);
    expect(parseFloat(hand.style.height)).toBeCloseTo(full, 0);
    run(3000);
    await flush();
    run(3000);
    expect(parseFloat(hand.style.height)).toBeLessThan(20);
  });

  it("however narrow, each card keeps a strip a pointer can hit", async () => {
    jest
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(() => 320);
    const element = await render([card("A"), card("B"), card("C")]);
    run(3000);
    const xs = live(element).map(xOf);
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(24);
  });

  it("sizes its cards as the mock-up: a fifth of the frame, 196 to 232 wide, 0.68 as tall", async () => {
    const element = await render([card("A")]);
    run(3000);
    // 1200 wide: the widest card, the hand its height and 46 more.
    expect(element.cardSize()).toEqual({ w: 232, h: 158 });
    const hand = element.shadowRoot.querySelector('[data-id="hand"]');
    expect(parseFloat(hand.style.height)).toBeCloseTo(158 + 46, 0);
    jest
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(() => 1060);
    element.cards = [card("A"), card("B")];
    await flush();
    expect(element.cardSize()).toEqual({ w: 212, h: 144 });
    jest
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(() => 760);
    element.cards = [card("A")];
    await flush();
    expect(element.cardSize()).toEqual({ w: 196, h: 133 });
  });

  it("gives way to the height the window leaves it, never under 196 wide, and grows back", async () => {
    const element = await render([card("A"), card("B")]);
    run(3000);
    const hand = element.shadowRoot.querySelector('[data-id="hand"]');
    // 195 px left below the table (1440 by 900 with a last import shown): the cards take it.
    element.fitHeight(195);
    run(3000);
    expect(element.cardSize()).toEqual({ w: 218, h: 148 });
    expect(parseFloat(hand.style.height)).toBeLessThanOrEqual(195);
    // Far too little: the least card, whose words still read at 11 px; Roots grows past.
    element.fitHeight(120);
    run(3000);
    expect(element.cardSize()).toEqual({ w: 196, h: 133 });
    // No room at all (a short window: the table's least height already runs past it): the same.
    element.fitHeight(-340);
    run(3000);
    expect(element.cardSize()).toEqual({ w: 196, h: 133 });
    // Room again (or no limit): the mock-up's size.
    element.fitHeight(null);
    run(3000);
    expect(element.cardSize()).toEqual({ w: 232, h: 158 });
    expect(parseFloat(hand.style.height)).toBeCloseTo(158 + 46, 0);
  });

  it("says the least height it takes: its narrowest cards' room with cards, its calm space without", async () => {
    const element = await render([card("A"), card("B")]);
    run(3000);
    // The narrowest card (196 by 133) and the 46 px above and below it, however roomy now.
    expect(element.leastHeight()).toBe(133 + 46);
    element.fitHeight(-340);
    run(3000);
    const hand = element.shadowRoot.querySelector('[data-id="hand"]');
    expect(parseFloat(hand.style.height)).toBeCloseTo(element.leastHeight(), 0);
    // A card still being played away keeps the hand's room until it lands.
    element.cards = [];
    await flush();
    expect(element.leastHeight()).toBe(133 + 46);
    run(5000);
    await flush();
    run(3000);
    expect(element.leastHeight()).toBe(16);
  });

  // How far a card lies below where its bottom edge rests: its drop, and its lowest corner as it
  // tilts about the point a fifth of its height under its middle (the CSS's 50% 120%).
  const below = (b, { w, h }) => {
    const m =
      /translate\(calc\(-50% \+ -?[\d.]+px\), (-?[\d.]+)px\) rotate\((-?[\d.]+)deg\)/.exec(
        b.style.transform
      );
    const a = (Number(m[2]) * Math.PI) / 180;
    const lowest = Math.max(
      ...[-w / 2, w / 2].map(
        (dx) => 1.2 * h + dx * Math.sin(a) - 0.2 * h * Math.cos(a)
      )
    );
    return { drop: Number(m[1]), deepest: Number(m[1]) + lowest - h };
  };
  const fan = async (frame, n) => {
    jest
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(() => frame);
    const element = await render([...Array(n)].map((_, i) => card(`C${i}`)));
    run(12000);
    const size = element.cardSize();
    return live(element).map((b) => below(b, size));
  };

  it.each([
    [1200, 3],
    [1200, 9],
    [1200, 10],
    [1200, 12],
    [1200, 20],
    [760, 12],
    [760, 15],
    [760, 20],
    [760, 30]
  ])(
    "keeps every card whole above the hand's bottom (%i wide, %i cards)",
    async (frame, n) => {
      const cards = await fan(frame, n);
      // The hand leaves 24 px below its cards (BELOW, .hcard's bottom) and shows nothing past.
      expect(Math.max(...cards.map((c) => c.deepest))).toBeLessThanOrEqual(
        24.01
      );
    }
  );

  it.each([3, 6, 9])(
    "keeps the mock-up's curve while it fits (%i cards)",
    async (n) => {
      const cards = await fan(1200, n);
      // The end card 9 / n px lower per step from the middle, squared (3 px for three or fewer).
      const k = (n - 1) / 2;
      expect(cards[n - 1].drop).toBeCloseTo(k * k * (n > 3 ? 9 / n : 3), 1);
    }
  );

  it("moves the cursor to the next card when the card it was on is played", async () => {
    const element = await render([card("A"), card("B"), card("C")]);
    run(3000);
    button(element, "B").focus();
    element.cards = [card("A"), card("C")];
    await flush();
    expect(element.shadowRoot.activeElement).toBe(button(element, "C"));
  });

  it("when the last card with the cursor is played, asks Roots to take the cursor to its meld", async () => {
    const element = await render([card("A", "schedules")]);
    run(3000);
    const left = jest.fn();
    element.addEventListener("leftfocus", left);
    button(element, "A").focus();
    element.cards = [];
    await flush();
    expect(left).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { meld: "schedules" } })
    );
    run(3000);
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="calm"]').textContent
    ).toBe("Nothing needs a look");
  });

  it("a card taken back mid-play comes back to the hand from where it is", async () => {
    const element = await render([card("A"), card("B")]);
    run(3000);
    element.cards = [card("B")];
    await flush();
    run(200);
    const midway = xOf(button(element, "A"));
    element.cards = [card("A"), card("B")];
    await flush();
    run(16);
    const a = button(element, "A");
    expect(a.hasAttribute("data-gone")).toBe(false);
    expect(Math.abs(xOf(a) - midway)).toBeLessThan(40);
  });

  it("with reduced motion nothing moves: cards are dealt and played at once", async () => {
    media.reduce = true;
    const element = await render([card("A"), card("B")]);
    frames.clear();
    expect(live(element)[0].style.opacity).toBe("");
    element.cards = [card("B")];
    await flush();
    expect(button(element, "A")).toBeNull();
    expect(frames.size).toBe(0);
    expect(
      element.shadowRoot
        .querySelector('[data-id="hand"]')
        .hasAttribute("data-alive")
    ).toBe(false);
  });

  it("tells Roots where a card is and lends its face to the sheet", async () => {
    const element = await render([card("A")]);
    run(3000);
    expect(element.hasCard("hand:A")).toBe(true);
    expect(element.hasCard("hand:Z")).toBe(false);
    const pose = element.cardPose("hand:A");
    expect(pose.w).toBe(232);
    expect(pose.x).toBeCloseTo(600, 0);
    element.showFace("hand:A", false);
    const face = button(element, "A").querySelector("[data-face]");
    expect(face.style.opacity).toBe("0");
    element.showFace("hand:A", true);
    expect(face.style.opacity).toBe("");
    expect(element.focusCard("hand:A")).toBe(true);
    expect(element.shadowRoot.activeElement).toBe(button(element, "A"));
  });

  it("is accessible", async () => {
    const element = await render([card("A"), card("B")]);
    run(3000);
    await expect(element).toBeAccessible();
  });
});

// On a hand card the week's label ("WEEK 3") ended 6 px from the needs-a-look corner, measured in
// Chrome at 1440, 1024 and 768 (UI pass, 2026-11-10): the name row keeps 16 px clear of it.
describe("c-roots-hand-face: the corner's room", () => {
  it("the name row stays clear of the needs-a-look corner", () => {
    const css = require("fs").readFileSync(
      require("path").join(__dirname, "../../rootsHandFace/rootsHandFace.css"),
      "utf8"
    );
    expect(css.match(/\.name\s*{[^}]*}/)[0]).toMatch(
      /padding-right: max\(var\(--scheduler-s4\), var\(--scheduler-fit-16\)\);/
    );
  });
});

// WCAG 2.5.3 in the real browser (the org check, 2026-12-27): axe joins the texts of a face's
// elements as written, with nothing between them, and compares that with the button's spoken name.
// "Field daySPECIAL DAYnot set up yet" is no part of "Field day, SPECIAL DAY, not set up yet."
describe("c-roots-hand-face: the shown words stay apart", () => {
  const shownText = (face) => {
    const words = [];
    const visit = (node) => {
      if (node.nodeType === 3) {
        words.push(node.textContent);
      } else if (!node.classList || !node.classList.contains("glimpse")) {
        node.childNodes.forEach(visit);
      }
    };
    face.shadowRoot.childNodes.forEach(visit);
    return words.join("");
  };

  const faceOf = (props) => {
    const face = createElement("c-roots-hand-face", { is: RootsHandFace });
    face.card = {
      name: "Field day",
      small: "SPECIAL DAY",
      off: "not set up yet",
      glimpse: null,
      ...props
    };
    document.body.appendChild(face);
    return face;
  };

  it("the name, the small tag and what is off are joined by spaces, as a checker reads them", () => {
    expect(shownText(faceOf())).toBe("Field day SPECIAL DAY not set up yet");
  });

  it("a card with no small tag has its name and what is off apart too", () => {
    expect(shownText(faceOf({ small: null }))).toBe("Field day not set up yet");
  });
});
