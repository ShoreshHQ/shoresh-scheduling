/**
 * The design system's values (ADR 0015): Greg's three colours exactly, the tonal surfaces, the
 * spacing steps, and that every pair of words and surface the system allows is readable.
 */
const fs = require("fs");
const path = require("path");

const css = fs
  .readFileSync(path.join(__dirname, "../tokens.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = Object.fromEntries(
  [...css.matchAll(/(--[a-zA-Z0-9-]+):\s*([^;]+);/g)].map((m) => [
    m[1],
    m[2].trim().replace(/\s+/g, " ")
  ])
);

/** A token's colour, following var(--name) to the value it names. */
function colour(name, seen = []) {
  if (seen.includes(name)) throw new Error(`${name} names itself`);
  const value = tokens[name];
  const ref = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(value || "");
  return ref ? colour(ref[1], [...seen, name]) : value;
}

/** WCAG relative luminance contrast of two #rrggbb colours. */
function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("c/tokens", () => {
  it("has three colours, exactly: one primary family, one highlight, text (wiki decision 40)", () => {
    const colours = Object.keys(tokens).filter(
      (name) =>
        name.startsWith("--scheduler-color-") && !name.includes("-press")
    );
    expect(
      colours.filter((name) => !/^--scheduler-color-primary-\d+$/.test(name))
    ).toEqual(["--scheduler-color-highlight", "--scheduler-color-text"]);
    // The primary family runs from the lightest step to Greg's primary (decision 35).
    expect(tokens["--scheduler-color-primary-50"]).toBe("#f6f8f5");
    expect(tokens["--scheduler-color-primary-500"]).toBe("#aeb6a7");
    expect(tokens["--scheduler-color-highlight"]).toBe("#1f6651");
    expect(tokens["--scheduler-color-text"]).toBe("#26231b");
    // Its hover and pressed state is a deeper tint of the highlight.
    expect(tokens["--scheduler-color-highlight-press"]).toBe("#18503f");
    // Every colour and role resolves to a written-out value.
    Object.keys(tokens)
      .filter((name) =>
        /^--scheduler-(color|surface)-|^--scheduler-(edge|rule|shade|text-[12])$/.test(
          name
        )
      )
      .forEach((name) => expect(colour(name)).toMatch(/^#[0-9a-f]{6}$/));
    // No separate accent colour.
    expect(
      Object.keys(tokens).some(
        (name) =>
          name.includes("color-accent") && name.startsWith("--scheduler")
      )
    ).toBe(false);
  });

  it("the primary family's steps get darker as they go up", () => {
    const steps = Object.keys(tokens)
      .filter((name) => /^--scheduler-color-primary-\d+$/.test(name))
      .sort(
        (a, b) =>
          parseInt(a.split("-").pop(), 10) - parseInt(b.split("-").pop(), 10)
      );
    const white = "#ffffff";
    const contrasts = steps.map((name) => contrast(tokens[name], white));
    expect(contrasts).toEqual([...contrasts].sort((a, b) => a - b));
  });

  it("has the tonal surfaces, page to drawer, as steps of the primary", () => {
    expect(
      ["page", "shelf", "grid", "drawer"].map((name) =>
        colour(`--scheduler-surface-${name}`)
      )
    ).toEqual(["#f3f5f2", "#eff1ee", "#ebede9", "#e6e9e4"]);
    ["page", "shelf", "grid", "drawer", "hover"].forEach((name) =>
      expect(tokens[`--scheduler-surface-${name}`]).toMatch(
        /^var\(--scheduler-color-primary-\d+\)$/
      )
    );
  });

  it("has one unit and six steps: 1, 2, 3, 4, 6 and 8 units", () => {
    expect(tokens["--scheduler-u"]).toBe("clamp(3px, calc(100vw / 360), 5px)");
    expect([1, 2, 3, 4, 5, 6].map((n) => tokens[`--scheduler-s${n}`])).toEqual(
      [1, 2, 3, 4, 6, 8].map((u) => `calc(var(--scheduler-u) * ${u})`)
    );
    // Every item is one height: 8 units.
    expect(tokens["--scheduler-control-h"]).toBe("var(--scheduler-s6)");
  });

  it("every pair of words and surface it allows reads at 4.5:1 or better", () => {
    const words = ["--scheduler-text-1", "--scheduler-text-2"];
    const surfaces = [
      "--scheduler-surface-page",
      "--scheduler-surface-shelf",
      "--scheduler-surface-grid",
      "--scheduler-surface-drawer",
      "--scheduler-surface-hover",
      "--scheduler-color-primary-50"
    ];
    words.forEach((word) =>
      surfaces.forEach((surface) =>
        expect(contrast(colour(word), colour(surface))).toBeGreaterThanOrEqual(
          4.5
        )
      )
    );
    // Highlight words on the light surfaces, and light words on the highlight (Publish).
    surfaces.forEach((surface) =>
      expect(
        contrast(colour("--scheduler-color-highlight"), colour(surface))
      ).toBeGreaterThanOrEqual(4.5)
    );
    expect(
      contrast(
        colour("--scheduler-color-primary-50"),
        colour("--scheduler-color-highlight")
      )
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("Salesforce's field errors read at 4.5:1 on every surface, in SLDS 1 and SLDS 2", () => {
    const surfaces = [
      "--scheduler-surface-page",
      "--scheduler-surface-shelf",
      "--scheduler-surface-grid",
      "--scheduler-surface-drawer",
      "--scheduler-surface-hover",
      "--scheduler-color-primary-50"
    ];
    ["--slds-g-color-error-base-40", "--slds-g-color-error-1"].forEach((hook) =>
      surfaces.forEach((surface) =>
        expect(contrast(colour(hook), colour(surface))).toBeGreaterThanOrEqual(
          4.5
        )
      )
    );
  });

  it("CORE-6.14: the chosen row of a menu is marked with the left menu's check, never a dot (Greg, 2026-12-26)", () => {
    const [, rule] =
      /\n\.scheduler-pop-row\[aria-checked="true"\]::after\s*\{([^}]*)\}/.exec(
        css
      );
    expect(rule).toContain("var(--scheduler-check)");
    expect(rule).not.toContain("border-radius");
    expect(rule).toContain("var(--scheduler-fit-12)");
    expect(tokens["--scheduler-check"]).toContain("M3 8.5 6.5 12 13 4.5");
  });

  // Greg 2026-11-12: no pink buttons. The one red is the design guide's --danger, kept rare.
  it("CORE-6.14: the marks (needs-a-look dot, changed-since ring) read at 3:1 on every surface (WCAG 1.4.11)", () => {
    const surfaces = [
      "--scheduler-surface-page",
      "--scheduler-surface-shelf",
      "--scheduler-surface-grid",
      "--scheduler-surface-drawer",
      "--scheduler-surface-hover",
      "--scheduler-color-primary-50",
      "--scheduler-caution-tint"
    ];
    const mark = colour("--scheduler-caution-mark");
    expect(mark).toMatch(/^#[0-9a-f]{6}$/);
    surfaces.forEach((surface) =>
      expect(contrast(mark, colour(surface))).toBeGreaterThanOrEqual(3)
    );
    expect(contrast(mark, "#ffffff")).toBeGreaterThanOrEqual(3);
    // The mark is drawn in it, not in the lighter bronze kept for borders.
    const rule = (name) =>
      new RegExp(`\\${name}\\s*\\{([^}]*)\\}`).exec(css)[1];
    expect(rule(".scheduler-look-mark")).toContain(
      "background: var(--scheduler-caution-mark)"
    );
  });

  it("has one red, the guide's muted brick, and Salesforce's error hooks take it", () => {
    expect(tokens["--scheduler-danger"]).toBe("#b44e48");
    [
      "--slds-g-color-error-base-40",
      "--slds-g-color-error-1",
      "--slds-g-color-error-base-50",
      "--slds-g-color-error-base-30",
      "--slds-g-color-on-error-1",
      "--slds-g-color-on-error-2",
      "--slds-g-color-border-error-1",
      "--slds-g-color-border-error-2"
    ].forEach((hook) => expect(colour(hook)).toMatch(/^#(b44e48|a3443e)$/));
    // An empty required field's fill is the faint brick, its edge the brick: no pink (W4).
    [
      "--slds-g-color-error-base-90",
      "--slds-g-color-error-base-80",
      "--slds-g-color-error-base-95"
    ].forEach((hook) => expect(colour(hook)).toBe("#faf0ef"));
    ["--slds-g-color-error-base-70", "--slds-g-color-error-base-60"].forEach(
      (hook) => expect(colour(hook)).toBe("#b44e48")
    );
    // An error banner's words read on its faint brick.
    expect(
      contrast(
        colour("--slds-g-color-on-error-1"),
        colour("--slds-g-color-error-container-1")
      )
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("no screen shows Salesforce's pink, or a red button for what isn't destructive", () => {
    const lwc = path.join(__dirname, "../..");
    const pink = [];
    fs.readdirSync(lwc).forEach((bundle) => {
      const dir = path.join(lwc, bundle);
      if (!fs.statSync(dir).isDirectory()) return;
      fs.readdirSync(dir)
        .filter((file) => /\.(css|html|js)$/.test(file))
        .forEach((file) => {
          const text = fs.readFileSync(path.join(dir, file), "utf8");
          if (/#b60554|slds-button_(text-)?destructive\b/i.test(text)) {
            pink.push(`${bundle}/${file}`);
          }
          // A red button only for what deletes (Delete season), never for anything else.
          (text.match(/variant="destructive[^"]*"[^>]*/g) || []).forEach(
            (tag) => {
              if (!/deleteSeason|handleDelete/.test(tag)) {
                pink.push(`${bundle}/${file}: ${tag.slice(0, 60)}`);
              }
            }
          );
        });
    });
    expect(pink).toEqual([]);
  });

  it("Salesforce's buttons take the highlight (SLDS styling hooks)", () => {
    expect(tokens["--slds-c-button-brand-color-background"]).toBe(
      "var(--scheduler-color-highlight)"
    );
    expect(tokens["--slds-c-button-neutral-color-background"]).toBe(
      "var(--scheduler-color-primary-50)"
    );
  });
});
