// The accessibility matcher's setup (jest/sa11y-setup.js): a check left running by one test
// doesn't fail the next, and keeping each element's style rules during a check hides nothing.
const axe = require("axe-core");

function buttons(count, named = true) {
  const root = document.createElement("div");
  for (let i = 0; i < count; i++) {
    const button = document.createElement("button");
    if (named) button.textContent = `Bunk ${i}`;
    root.appendChild(button);
  }
  document.body.appendChild(root);
  return root;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("a check left running", () => {
  let abandoned;

  it("starts a check and doesn't wait for it, as a test that times out leaves one", () => {
    abandoned = expect(buttons(300)).toBeAccessible();
    expect(axe._running).toBe(true);
  });

  it("is finished before the next test starts, so its check runs", async () => {
    expect(axe._running).toBeFalsy();
    await expect(buttons(3)).toBeAccessible();
    await abandoned;
  });
});

describe("during a check", () => {
  it("still finds a problem: a button with no name", async () => {
    await expect(expect(buttons(3, false)).toBeAccessible()).rejects.toThrow(
      /button-name/
    );
  });

  it("sees a style changed since the last check", async () => {
    const [button] = buttons(1).children;
    const shown = () => getComputedStyle(button).visibility;
    await expect(button).toBeAccessible();
    expect(shown()).toBe("visible");
    const style = document.createElement("style");
    style.textContent = "button { visibility: hidden }";
    document.body.appendChild(style);
    expect(shown()).toBe("hidden");
  });

  it("looks for an element's style rules once, however deep the page", async () => {
    const style = document.createElement("style");
    style.textContent = ".counted { color: red }";
    let inside = document.body.appendChild(document.createElement("div"));
    inside.appendChild(style);
    for (let i = 0; i < 30; i++) {
      inside = inside.appendChild(document.createElement("div"));
    }
    inside.appendChild(buttons(3));
    const [rule] = style.sheet.cssRules;
    const { selectorText } = rule;
    let looked = 0;
    Object.defineProperty(rule, "selectorText", {
      get: () => {
        looked += 1;
        return selectorText;
      }
    });
    await expect(document.body).toBeAccessible();
    // Two checks: sa11y's, then the structure rules.
    const elements = document.querySelectorAll("*").length;
    expect(looked).toBeGreaterThan(30);
    expect(looked).toBeLessThanOrEqual(2 * elements);
  });
});

// The structure rules sa11y leaves out of Jest checks run here too (gap 9 of the 2026-11-29
// Salesforce research): a broken menu or list fails the screen's own toBeAccessible().
describe("menu and list structure", () => {
  function html(markup) {
    const root = document.createElement("div");
    root.innerHTML = markup;
    document.body.appendChild(root);
    return root;
  }

  it("fails a menu item outside a menu", async () => {
    await expect(
      expect(
        html('<div><div role="menuitem" tabindex="0">Bunk 1</div></div>')
      ).toBeAccessible()
    ).rejects.toThrow(/aria-required-parent/);
  });

  it("fails a menu holding something other than items", async () => {
    await expect(
      expect(
        html(
          '<div role="menu" aria-label="Bunks"><button>Bunk 1</button></div>'
        )
      ).toBeAccessible()
    ).rejects.toThrow(/aria-required-children/);
  });

  it("fails a list item outside a list, and a list holding something else", async () => {
    await expect(
      expect(html("<div><li>Bunk 1</li></div>")).toBeAccessible()
    ).rejects.toThrow(/listitem/);
    await expect(
      expect(html("<ul><div>Bunk 1</div></ul>")).toBeAccessible()
    ).rejects.toThrow(/\blist\b/);
  });

  // What these rules can't see: a menu with nothing in it passes, so a screen's test counts the
  // items of a menu it checks open.
  it("passes an empty menu (axe's own limit)", async () => {
    await expect(
      html('<div role="menu" aria-label="Bunks"></div>')
    ).toBeAccessible();
  });

  it("passes a menu of items and a list of items", async () => {
    await expect(
      html(
        '<div role="menu" aria-label="Bunks"><div role="menuitem" tabindex="0">Bunk 1</div></div><ul><li>Bunk 2</li></ul>'
      )
    ).toBeAccessible();
  });
});

describe("toHaveAccessibleStructure: the structure rules alone", () => {
  function html(markup) {
    const root = document.createElement("div");
    root.innerHTML = markup;
    document.body.appendChild(root);
    return root;
  }

  it("fails a menu item outside a menu, and passes a menu of items", async () => {
    await expect(
      expect(
        html('<div><div role="menuitem" tabindex="0">Bunk 1</div></div>')
      ).toHaveAccessibleStructure()
    ).rejects.toThrow(/aria-required-parent/);
    await expect(
      html(
        '<div role="menu" aria-label="Bunks"><div role="menuitem" tabindex="0">Bunk 1</div></div>'
      )
    ).toHaveAccessibleStructure();
  });
});
