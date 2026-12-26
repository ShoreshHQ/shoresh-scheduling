// WCAG 2.5.3 (Label in Name), the way axe reads it (rule label-content-name-mismatch): the words a
// person sees on a control must all be in its spoken name, in the order seen. axe joins the text of
// separate inline pieces (spans, small, b) with nothing between them, and puts a space only
// after a block element (div, p, li ...), so "Art" beside "6 short" is read "Art6 short" unless a
// space text divides them. axe's own rule can't run in jsdom (no canvas), so this reads the same way
// by hand, on a control a test has drawn.

const BLOCK = new Set([
  "DIV",
  "P",
  "LI",
  "UL",
  "OL",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "TABLE",
  "TR",
  "TD",
  "TH",
  "SECTION",
  "ARTICLE",
  "HEADER",
  "FOOTER",
  "BR"
]);

/**
 * The words seen on a control as axe joins them. Pieces under aria-hidden are left out unless
 * includeHidden (a person still sees them, so the strict reading counts them).
 */
function seenOn(control, { includeHidden = false } = {}) {
  const walk = (node) => {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1) return "";
    if (!includeHidden && node.getAttribute("aria-hidden") === "true")
      return "";
    if (["SVG", "IMG", "CANVAS"].includes(node.tagName.toUpperCase()))
      return "";
    const inner = [...node.childNodes].map(walk).join("");
    if (!inner) return "";
    return BLOCK.has(node.tagName) ? ` ${inner.trim()} ` : inner;
  };
  return [...control.childNodes].map(walk).join("");
}

/** axe's way of comparing: lower case, punctuation gone, white space squeezed. */
const curate = (text) =>
  String(text)
    .toLowerCase()
    .replace(
      /[\u2000-\u206F\u2E00-\u2E7F\\'!"#$%&()*+,\-./:;<=>?@[\]^_`{|}~]/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

/** Whether the control's spoken name holds every word seen on it, in order (axe's test). */
function nameHoldsWhatIsSeen(control, options) {
  const name = control.getAttribute("aria-label") || control.textContent;
  const seen = curate(seenOn(control, options));
  return !seen || curate(name).includes(seen);
}

module.exports = { seenOn, nameHoldsWhatIsSeen, curate };
