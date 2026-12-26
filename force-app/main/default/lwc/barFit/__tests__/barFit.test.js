/** The bar's folding: it measures, folds a step at a time, and unfolds. Jest draws no layout, so
 * the widths are given. */
import { BarFit } from "c/barFit";

/** A bar this wide, whose parts take so much at each fold. */
function barOf(wide, needs) {
  const bar = document.createElement("div");
  bar.style.paddingRight = "12px";
  const last = document.createElement("div");
  bar.append(document.createElement("div"), last);
  bar.wide = wide;
  bar.getBoundingClientRect = () => ({ right: bar.wide });
  last.getBoundingClientRect = () => ({
    right: needs[Number(bar.dataset.fold)] + 12
  });
  return bar;
}
const NEEDS = [700, 560, 460, 300];

describe("c/barFit", () => {
  it.each([
    [900, "0"],
    [724, "0"],
    [700, "1"],
    [500, "2"],
    [390, "3"],
    // Nothing is left to fold: it stays at the last step.
    [200, "3"]
  ])("%s wide folds to step %s", (wide, fold) => {
    const bar = barOf(wide, NEEDS);
    new BarFit().watch(bar, "same");
    expect(bar.dataset.fold).toBe(fold);
  });

  it("unfolds when there is room again", () => {
    const bar = barOf(390, NEEDS);
    const fit = new BarFit();
    fit.watch(bar, "same");
    bar.wide = 1440;
    fit.fit();
    expect(bar.dataset.fold).toBe("0");
  });

  it("measures again only when what is on the bar changes", () => {
    const bar = barOf(900, NEEDS);
    const fit = new BarFit();
    fit.watch(bar, "five days");
    bar.wide = 390;
    fit.watch(bar, "five days");
    expect(bar.dataset.fold).toBe("0");
    fit.watch(bar, "seven days");
    expect(bar.dataset.fold).toBe("3");
  });

  it("measures again as a font comes late, until it is stopped", () => {
    document.fonts = new EventTarget();
    const bar = barOf(900, NEEDS);
    const fit = new BarFit();
    fit.watch(bar, "five days");
    bar.wide = 390;
    document.fonts.dispatchEvent(new CustomEvent("loadingdone"));
    expect(bar.dataset.fold).toBe("3");
    fit.stop();
    bar.dataset.fold = "0";
    document.fonts.dispatchEvent(new CustomEvent("loadingdone"));
    expect(bar.dataset.fold).toBe("0");
    delete document.fonts;
  });

  it("does nothing once stopped", () => {
    const bar = barOf(900, NEEDS);
    const fit = new BarFit();
    fit.watch(bar, "five days");
    fit.stop();
    bar.wide = 390;
    fit.fit();
    expect(bar.dataset.fold).toBe("0");
  });

  // A narrower window folds the days or views away while one has the keys (WCAG 2.4.3).
  it.each([
    [900, 390, "day", "menu"],
    [390, 900, "menu", "day"]
  ])(
    "from %s to %s wide, focus on the %s goes to the %s",
    (from, to, had, gets) => {
      const bar = barOf(from, NEEDS);
      const [part] = bar.children;
      part.className = "bar-part";
      const button = (into, given) => {
        const one = Object.assign(document.createElement("button"), given);
        into.append(one);
        return one;
      };
      const days = document.createElement("div");
      days.className = "bar-group";
      part.append(days);
      button(days, {});
      const day = button(days, {});
      day.setAttribute("aria-pressed", "true");
      const menu = button(part, { className: "bar-folded" });
      const drawnAt = (element, folded) => {
        element.getClientRects = () => {
          const is = bar.dataset.fold !== "0";
          return is === folded ? [{}] : [];
        };
      };
      drawnAt(day, false);
      drawnAt(menu, true);
      document.body.append(bar);
      const fit = new BarFit();
      fit.watch(bar, "same");
      const parts = { day, menu };
      parts[had].focus();
      bar.wide = to;
      fit.fit();
      expect(document.activeElement).toBe(parts[gets]);
      bar.remove();
    }
  );

  // What gives way, beside parts that leave so much: the long name, then the week.
  it.each([
    ["a name with room is whole", [60], 90, ["90px", ""]],
    ["a longer one has what is left", [200], 90, ["90px", ""]],
    ["no room for its start: its arrow alone", [200], 20, ["0px", ""]],
    ["a short name fits even there", [18], 20, ["20px", ""]],
    ["the week is whole beside it", [200, 42], 100, ["58px", "76px"]],
    ["a long week goes before it", [200, 90], 120, ["30px", "96px"]],
    ["a longer one leaves it its start", [200, 190], 120, ["24px", "96px"]],
    ["the week alone has what there is", [200, 42], 30, ["0px", "30px"]],
    ["two weeks share", [0, 90, 90], 120, ["0px", "60px"]]
  ])("%s", (_, [name, ...weeks], left, [gives, week]) => {
    const bar = barOf(200, NEEDS);
    const last = bar.lastElementChild;
    const max = (names, unset) =>
      parseFloat(bar.style.getPropertyValue(names) || unset);
    // Too wide at every step before a phone's; there, the others leave this much.
    last.getBoundingClientRect = () => {
      const shown =
        Math.min(name, max("--scheduler-bar-gives", 1024)) +
        weeks.reduce(
          (sum, one) =>
            sum + Math.min(one, max("--scheduler-bar-label-two", 1024)),
          0
        );
      return { right: bar.dataset.fold === "3" ? 188 - left + shown : 999 };
    };
    new BarFit().watch(bar, "same");
    expect(bar.style.getPropertyValue("--scheduler-bar-gives")).toBe(gives);
    expect(bar.style.getPropertyValue("--scheduler-bar-label-two")).toBe(week);
    expect(bar.dataset.measured).toBeUndefined();
  });

  // On the narrowest phones the bar still says which week: the view's word gives way before it.
  it.each([
    [
      "the week and the program's start show: the view is whole",
      [200, 42],
      70,
      ""
    ],
    [
      "no start of the program's name: the view's room is less",
      [200, 42],
      45,
      "under short"
    ],
    ["the week wouldn't be: the same", [200, 42], 30, "under short"],
    [
      "the week alone would be its arrow only: the same",
      [60],
      30,
      "under short"
    ],
    ["the arrows' width is enough: only they give way", [60], 48, "under"],
    ["the week alone shows a few letters: nothing more gives", [60], 57, ""]
  ])("%s", (_, [name, ...weeks], left, tighter) => {
    const bar = barOf(200, NEEDS);
    const max = (names) =>
      parseFloat(bar.style.getPropertyValue(names) || "1024");
    bar.lastElementChild.getBoundingClientRect = () => {
      // The arrows give 10 when they go under the words, the view's word 15 when it is short.
      const others =
        188 -
        left -
        ("under" in bar.dataset ? 10 : 0) -
        ("short" in bar.dataset ? 15 : 0);
      const shown =
        Math.min(name, max("--scheduler-bar-gives")) +
        weeks.reduce(
          (sum, one) => sum + Math.min(one, max("--scheduler-bar-label-two")),
          0
        );
      return { right: bar.dataset.fold === "3" ? others + shown : 999 };
    };
    const fit = new BarFit();
    fit.watch(bar, "same");
    const gave = () =>
      ["under", "short"].filter((step) => step in bar.dataset).join(" ");
    expect(gave()).toBe(tighter);
    bar.wide = 1440;
    fit.fit();
    expect(gave()).toBe("");
  });

  it("two names that share a width never go past the edge by what their arrows took", () => {
    const bar = barOf(200, NEEDS);
    const max = (names) =>
      parseFloat(bar.style.getPropertyValue(names) || "1024");
    // A name of 60 and one of 44 go by the week's width; cut to nothing, each arrow takes 20.
    bar.lastElementChild.getBoundingClientRect = () => {
      const room = max("--scheduler-bar-label-two");
      const shown = [60, 44].map((one) => Math.max(20, Math.min(one, room)));
      return {
        right: bar.dataset.fold === "3" ? 100 + shown[0] + shown[1] : 999
      };
    };
    new BarFit().watch(bar, "same");
    expect(bar.lastElementChild.getBoundingClientRect().right).toBe(188);
    expect(bar.style.getPropertyValue("--scheduler-bar-label-two")).toBe(
      "44px"
    );
  });

  // An endless loop can't be timed out from outside: the bar itself refuses to be measured for ever.
  it.each([
    ["one name", [60]],
    ["two names that share a width", [60, 44]]
  ])("%s, at its arrow alone and still too wide: it ends there", (_, names) => {
    const bar = barOf(200, NEEDS);
    const until = Date.now() + 2000;
    bar.lastElementChild.getBoundingClientRect = () => {
      if (Date.now() > until) {
        throw new Error("Still measuring after 2 seconds");
      }
      const room = Math.min(
        ...["--scheduler-bar-gives", "--scheduler-bar-label-two"].map((one) =>
          parseFloat(bar.style.getPropertyValue(one) || "1024")
        )
      );
      const shown = names.reduce(
        (sum, one) => sum + Math.max(20, Math.min(one, room)),
        0
      );
      // The others alone are past the edge.
      return { right: bar.dataset.fold === "3" ? 220 + shown : 999 };
    };
    new BarFit().watch(bar, "same");
    expect(bar.dataset.fold).toBe("3");
    expect(bar.style.getPropertyValue("--scheduler-bar-gives")).toBe("0px");
  });

  it("gives every name its width back on a wide window", () => {
    const bar = barOf(200, NEEDS);
    const fit = new BarFit();
    fit.watch(bar, "same");
    expect(bar.style.getPropertyValue("--scheduler-bar-gives")).not.toBe("");
    bar.wide = 1440;
    fit.fit();
    expect(bar.style.getPropertyValue("--scheduler-bar-gives")).toBe("");
  });
});
