import { flush } from "test-support/flush";

// Tests of Manual Build look through it into the week editor it draws (c-week-editor):
// the grid, Undo and Redo, the typing box and the "keep theirs or use yours" question sit in
// the editor's shadow, the pickers, Versions and Start in Manual Build's own.

/** The editor's shadow root inside a Manual Build element, or null before it is drawn. */
export function editorRoot(element) {
  const editor = element.shadowRoot.querySelector("c-week-editor");
  return editor ? editor.shadowRoot : null;
}

/** The green Publish menu's shadow root (c-publish-menu), or null when it isn't drawn. */
function publishRoot(element) {
  const menu = element.shadowRoot.querySelector("c-publish-menu");
  return menu ? menu.shadowRoot : null;
}

/** Where a control of the screen can be: its own shadow, the editor's, then the Publish menu's. */
const roots = (element) =>
  [element.shadowRoot, editorRoot(element), publishRoot(element)].filter(
    Boolean
  );

/** The first match in the screen's shadow, else in the editor's, else in the Publish menu's. */
export function find(element, selector) {
  for (const root of roots(element)) {
    const found = root.querySelector(selector);
    if (found) {
      return found;
    }
  }
  return null;
}

/** Every match in the screen's shadow, then the editor's, then the Publish menu's. */
export function findAll(element, selector) {
  return roots(element).flatMap((root) => [...root.querySelectorAll(selector)]);
}

/**
 * The week's Versions list (c-versions), opened the way a person does: the Publish menu's Versions
 * row. Before a week is built the screen shows the list itself.
 */
export async function openVersions(element) {
  const own = element.shadowRoot.querySelector("c-versions");
  if (own) {
    own.shadowRoot.querySelector('[data-id="versions-button"]').click();
    await flush();
    return own;
  }
  const root = publishRoot(element);
  const row = root.querySelector('[data-id="versions-row"]');
  if (!row.shadowRoot.querySelector('[aria-expanded="true"]')) {
    root
      .querySelector('[data-id="menu"]')
      .shadowRoot.querySelector('[data-id="button"]')
      .click();
    await flush();
    row.open();
    await flush();
  }
  return root.querySelector("c-versions");
}

/**
 * What the screen gives its Versions list, and what the list asks of the screen, whether or not the
 * list is open (the Publish menu hands both on: c-publish-menu's own tests).
 */
export function versionsOf(element) {
  const own = element.shadowRoot.querySelector("c-versions");
  if (own) {
    return own;
  }
  const menu = element.shadowRoot.querySelector("c-publish-menu");
  return (
    menu && {
      ...menu.versions,
      dispatchEvent: (event) => menu.dispatchEvent(event)
    }
  );
}

/** The grid cell keyboard focus is on (its key), or null when focus isn't in the editor's grid. */
export function focusedCellKey(element) {
  const editor = element.shadowRoot.querySelector("c-week-editor");
  if (!editor || element.shadowRoot.activeElement !== editor) {
    return null;
  }
  const grid = editor.shadowRoot.activeElement;
  if (!grid || !grid.dataset || grid.dataset.id !== "edit-grid") {
    return null;
  }
  const cell = grid.shadowRoot.activeElement;
  return cell && cell.dataset ? cell.dataset.cell || null : null;
}

/** Keyboard focus is on a cell of the editor's grid (not the page, not a toolbar button). */
export function expectFocusInGrid(element) {
  expect(focusedCellKey(element)).not.toBeNull();
}

// The rail (ADR 0008 part 7): Edit is the editor's menu; the screens' own rows join it there
// (Generated's Lock choices), and what there is to look at is Build's Why row (c-week-checks).

/** The Lock choices in the editor's Edit menu (Generated Schedule), as rows. */
export function lockRows(element) {
  const root = editorRoot(element);
  return root ? [...root.querySelectorAll('[data-value^="lock:"]')] : [];
}

/** The Lock choices' words, in order ("Lock Monday"). */
export function lockLabels(element) {
  return lockRows(element).map((row) => row.textContent.trim());
}

/** Chooses a Lock choice by its words, as a click in the Edit menu does. */
export function chooseLock(element, label) {
  const row = lockRows(element).find((r) => r.textContent.trim() === label);
  if (!row) {
    throw new Error(`No Lock choice "${label}": ${lockLabels(element)}`);
  }
  row.click();
}

/** How much is placed, as the Why list says it ("2of 9 placed"), or null when it isn't drawn. */
export function placedText(element) {
  const checks = find(element, "c-week-checks");
  const placed =
    checks && checks.shadowRoot.querySelector('[data-id="placed"]');
  return placed ? placed.textContent.replace(/\s+/g, " ").trim() : null;
}

/** Build's Why row (c-rail-sub): its own button, which opens the list beside it. */
export function whyButton(element) {
  return find(element, '[data-id="why"]').shadowRoot.querySelector(
    '[data-id="button"]'
  );
}

/** What there is to look at, as Build's Why row says it ("3 Open"), or null with nothing to say. */
export function whyWords(element) {
  const why = find(element, '[data-id="why"]');
  return why && !why.hidden ? why.label : null;
}

// The Why list (wiki engine care plan Q18): nothing from the engine or the checks is on the grid;
// every line is in Build's Why row (c-week-checks), from its measure.

/** Every line of the Why list, in order: Open, to look at, then notes. */
export function whyLines(element) {
  const checks = find(element, "c-week-checks");
  const m = checks && checks.measure;
  if (!m) {
    return [];
  }
  return [...(m.open || []), ...m.look, ...(m.notes || [])].map((l) => l.text);
}

/**
 * What the Why list says about one cell, named as its lines name it ("Bunk 1 · Monday ·
 * Period 2"): the words of each line about it, joined with " · ", or null for none.
 */
export function whyAt(element, where) {
  const words = whyLines(element)
    .map((text) => [
      text.slice(0, text.indexOf(": ")),
      text.slice(text.indexOf(": ") + 2)
    ])
    .filter(([at]) => at === where || at.startsWith(`${where} · `))
    .map(([, said]) => said);
  return words.length ? words.join(" · ") : null;
}

/** No cell of the editor's grid carries anything from the checks (no dot, no pulse). */
export function expectCleanGrid(element) {
  const root = editorRoot(element);
  const grid = root && root.querySelector('[data-id="edit-grid"]');
  expect(grid.shadowRoot.querySelectorAll("c-dot")).toHaveLength(0);
}

/**
 * Every dot a screen draws, through all the shadows under it: the bronze dot, c-dot, the changed
 * ring and the guessed corner. { here: how many, outsidePublish: where each one that isn't
 * Publish's is }. The schedule screens draw none but Publish's "changed since published" (Greg,
 * 2026-12-26).
 */
export function drawnDots(element) {
  const MARKS =
    "c-dot, .scheduler-look-mark, .scheduler-changed-mark, .scheduler-guess-mark";
  const outsidePublish = [];
  let inPublish = 0;
  const look = (root, publish, path) => {
    root.querySelectorAll(MARKS).forEach((mark) => {
      if (publish) {
        inPublish += 1;
      } else {
        outsidePublish.push(`${path} > ${mark.tagName.toLowerCase()}`);
      }
    });
    root.querySelectorAll("*").forEach((child) => {
      if (child.shadowRoot) {
        const tag = child.tagName.toLowerCase();
        look(
          child.shadowRoot,
          publish || tag === "c-publish-menu",
          `${path} > ${tag}`
        );
      }
    });
  };
  look(element.shadowRoot, false, element.tagName.toLowerCase());
  return { inPublish, outsidePublish };
}
