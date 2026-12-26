// Inputs that take no typing: Ctrl+Z on them is the screen's Undo.
const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "radio",
  "submit",
  "reset",
  "range",
  "color",
  "file",
  "image"
]);

/**
 * A box the person types in, whose own Undo Ctrl+Z belongs to: a text box (Salesforce's own
 * lightning-input and lightning-textarea included, as seen from outside them) or editable text.
 */
export function takesTyping(node) {
  const tag = node && node.tagName;
  if (!tag) {
    return false;
  }
  if (tag === "INPUT") {
    return !NOT_TYPED.has(String(node.type || "text").toLowerCase());
  }
  return (
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "LIGHTNING-INPUT" ||
    tag === "LIGHTNING-TEXTAREA" ||
    tag === "LIGHTNING-INPUT-RICH-TEXT" ||
    node.isContentEditable === true
  );
}

/** Whether a key was pressed with nothing on the page focused (after a click on its background). */
export function nothingFocused({ target }) {
  return (
    !target ||
    target === window ||
    target === document ||
    target.tagName === "BODY" ||
    target.tagName === "HTML"
  );
}

export function onMac() {
  const nav = typeof navigator === "undefined" ? null : navigator;
  return !!nav && /Mac|iPhone|iPad/.test(nav.platform || nav.userAgent || "");
}

const KEYS = {
  undo: { mac: "⌘Z", other: "Ctrl+Z", shortcuts: "Control+Z Meta+Z" },
  redo: {
    mac: "⇧⌘Z",
    other: "Ctrl+Shift+Z",
    shortcuts: "Control+Shift+Z Meta+Shift+Z Control+Y"
  }
};

/** A menu row's keys: as this computer writes them, and for aria-keyshortcuts. */
export function keysOf(which) {
  const { mac, other, shortcuts } = KEYS[which];
  return { hint: onMac() ? mac : other, shortcuts };
}

/** Ctrl or Cmd with Z undoes, with Shift (or Y) redoes (desktop useUndoRedo.js). */
export function isUndoKey(event, which) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return false;
  }
  const key = String(event.key).toLowerCase();
  const redoes = key === "y" || (key === "z" && event.shiftKey);
  return which === "redo" ? redoes : key === "z" && !event.shiftKey;
}
