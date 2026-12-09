import { createElement } from "lwc";
import Ask from "c/ask";
import fs from "fs";
import path from "path";
import { flush } from "test-support/flush";

async function render() {
  const element = createElement("c-ask", { is: Ask });
  element.heading = 'Turn off "Bunk 3" for Week 2?';
  element.lines = [
    "Placed in 4 cells in Week 2.",
    "They stay until you change them."
  ];
  element.confirmLabel = "Turn off anyway";
  document.body.appendChild(element);
  await flush();
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);

describe("c-ask", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("is a modal question naming its buttons by what they do", async () => {
    const element = await render();
    const dialog = q(element, '[data-id="ask"]');
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    // Screen readers hear the lines too, not just the heading and Cancel.
    const lines = q(element, ".slds-modal__content");
    expect(dialog.getAttribute("aria-describedby")).toBe(lines.id);
    expect(q(element, "h2").textContent).toBe('Turn off "Bunk 3" for Week 2?');
    expect(
      [...element.shadowRoot.querySelectorAll("p")].map((p) => p.textContent)
    ).toEqual([
      "Placed in 4 cells in Week 2.",
      "They stay until you change them."
    ]);
    expect(q(element, '[data-id="yes"]').textContent.trim()).toBe(
      "Turn off anyway"
    );
    expect(element.shadowRoot.activeElement).toBe(q(element, '[data-id="no"]'));
  });

  // PUB-6.4
  it("a line that goes somewhere is a link under its count: choosing it answers no, saying where", async () => {
    const element = createElement("c-ask", { is: Ask });
    element.heading = "Publish Week 1?";
    element.lines = [
      "1 over",
      { text: "Art: 1 over · 1 Bunk", go: { activityId: "art" }, sub: true },
      { text: "…and 2 more.", sub: true }
    ];
    element.confirmLabel = "Publish";
    document.body.appendChild(element);
    await flush();
    const answers = [];
    element.addEventListener("answer", (e) => answers.push(e.detail));
    const rows = [...element.shadowRoot.querySelectorAll("p")];
    expect(rows.map((p) => p.className)).toEqual([
      "slds-m-bottom_x-small",
      "slds-m-bottom_x-small ask-sub",
      "slds-m-bottom_x-small ask-sub"
    ]);
    expect(rows[0].querySelector("button")).toBeNull();
    expect(rows[2].querySelector("button")).toBeNull();
    const link = rows[1].querySelector("button.ask-link");
    expect(link.textContent.trim()).toBe("Art: 1 over · 1 Bunk");
    link.click();
    expect(answers).toEqual([{ yes: false, go: { activityId: "art" } }]);
  });

  it("answers yes, no, or no on Escape; Tab stays on the lines and the two buttons", async () => {
    const element = await render();
    const answers = [];
    element.addEventListener("answer", (e) => answers.push(e.detail.yes));
    q(element, '[data-id="yes"]').click();
    q(element, '[data-id="no"]').click();
    const dialog = q(element, '[data-id="ask"]');
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    expect(answers).toEqual([true, false, false]);
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="yes"]')
    );
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="lines"]')
    );
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(q(element, '[data-id="no"]'));
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true
      })
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="lines"]')
    );
  });

  // Word walk W4 (commit ab2e9b0b): a delete with nothing else going asks with its heading alone.
  it("a question with no lines draws none: no blank band, no Tab stop on nothing", async () => {
    const element = createElement("c-ask", { is: Ask });
    element.heading = "Delete Assembly?";
    element.lines = [];
    element.confirmLabel = "Delete Assembly";
    document.body.appendChild(element);
    await flush();
    const dialog = q(element, '[data-id="ask"]');
    expect(q(element, '[data-id="lines"]')).toBeNull();
    expect(dialog.hasAttribute("aria-describedby")).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(q(element, '[data-id="no"]'));
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="yes"]')
    );
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
    );
    expect(element.shadowRoot.activeElement).toBe(q(element, '[data-id="no"]'));
    dialog.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true
      })
    );
    expect(element.shadowRoot.activeElement).toBe(
      q(element, '[data-id="yes"]')
    );
  });

  it("lets a long list of lines be scrolled with the keyboard", async () => {
    const element = await render();
    const lines = q(element, '[data-id="lines"]');
    // A named, focusable scroll region: arrow keys scroll it once it has focus.
    expect(lines.getAttribute("tabindex")).toBe("0");
    expect(lines.getAttribute("role")).toBe("region");
    expect(lines.getAttribute("aria-labelledby")).toBe(q(element, "h2").id);
    lines.focus();
    expect(element.shadowRoot.activeElement).toBe(lines);
  });

  it("Escape is used up by the question, so it doesn't also close what is behind it", async () => {
    const element = await render();
    const behind = jest.fn();
    element.addEventListener("keydown", behind);
    q(element, '[data-id="ask"]').dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        composed: true
      })
    );
    expect(behind).not.toHaveBeenCalled();
  });

  // W4 (Greg 2026-11-12): the one red, --danger, only for what deletes.
  it("a button that deletes is the one red; any other is the main button", async () => {
    const element = createElement("c-ask", { is: Ask });
    Object.assign(element, {
      heading: "Delete Shavua 1?",
      lines: [],
      confirmLabel: "Delete Shavua 1",
      tone: "danger"
    });
    document.body.appendChild(element);
    await Promise.resolve();
    const yes = element.shadowRoot.querySelector('[data-id="yes"]');
    expect(yes.className).toBe("slds-button ask-danger");
    element.tone = undefined;
    await Promise.resolve();
    expect(yes.className).toBe("slds-button slds-button_brand");
  });

  it("a caller that names no button still gets a verb, never OK", async () => {
    const element = createElement("c-ask", { is: Ask });
    element.heading = "Delete Summer 2026?";
    element.lines = ["4 Weeks"];
    document.body.appendChild(element);
    await flush();
    expect(q(element, '[data-id="yes"]').textContent.trim()).toBe("Go ahead");
  });

  // Word walk W4: every question is this one, its button naming the action; Salesforce's
  // LightningConfirm (an "OK" button on an amber header) is used nowhere.
  it("no screen asks with Salesforce's OK dialog", () => {
    const lwc = path.join(__dirname, "../..");
    const found = [];
    fs.readdirSync(lwc).forEach((bundle) => {
      const dir = path.join(lwc, bundle);
      if (!fs.statSync(dir).isDirectory()) return;
      fs.readdirSync(dir)
        .filter((file) => file.endsWith(".js"))
        .forEach((file) => {
          if (
            fs
              .readFileSync(path.join(dir, file), "utf8")
              .includes("lightning/confirm")
          ) {
            found.push(`${bundle}/${file}`);
          }
        });
    });
    expect(found).toEqual([]);
  });
});
