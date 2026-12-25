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

  it("does nothing once stopped", () => {
    const bar = barOf(900, NEEDS);
    const fit = new BarFit();
    fit.watch(bar, "five days");
    fit.stop();
    bar.wide = 390;
    fit.fit();
    expect(bar.dataset.fold).toBe("0");
  });
});
