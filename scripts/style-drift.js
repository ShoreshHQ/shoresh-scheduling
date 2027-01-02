#!/usr/bin/env node
/**
 * One app, one look (Greg, 2026-12-25: a new screen had drifted from our type, colours and
 * spacing; "how can we stop that?"). Only the tokens file (lwc/tokens/tokens.css) may hold a raw
 * text size, colour, gap, corner or shadow. Every other style file, and every style="" in a
 * template, says var(--scheduler-...). This reads them and fails on:
 *
 * - raw-size: a font size in px, rem, em or pt, or a size word such as "small", or a raw
 *   letter-spacing or word-spacing;
 * - raw-colour: a hex colour, a named colour, or rgb(), hsl() and the like;
 * - raw-spacing: a length in margin, padding or gap (and in a custom property, where it would
 *   be passed along);
 * - raw-corner: a length in a border radius;
 * - focus-outline-none: a :focus rule that takes the outline away and gives none back (the ring is
 *   drawn elsewhere, and in high contrast nothing shows where focus is);
 * - focus-shadow-only: a :focus rule that draws its ring with a box-shadow alone, which high
 *   contrast paints away (give it `outline: 2px solid transparent`);
 * - raw-offset: a length in top, right, bottom, left, inset or outline-offset;
 * - raw-shadow: a shadow that is not a token and not a hairline (see HAIRLINE);
 * - old-palette: a colour from before the restyle (OLD_PALETTE);
 * - page-has: a :has() on the page itself (html, body, :root) or on anything at all (*, [x], nothing before it): the browser
 *   looks through the whole page again at every change, which more than doubled how long a big camp
 *   took to open (2027-01-01). Set a class or data- attribute on the page instead;
 * - salesforce-read: our style reading Salesforce's own colour (var(--slds-...) or --lwc-...).
 *   Setting a Salesforce styling hook to one of our tokens is the right way and is not read.
 *
 * Read in stylesheets, in a template's style="" and in an SVG's fill, stroke, stop-color and
 * flood-color, and in styles written as strings in a component's script (el.style.x = "...",
 * setProperty, cssText, style="..."). Found anywhere in a value, so inside calc(), min(), max()
 * and a var() fallback too. Not found (the blind spots): a transform's nudge (translateY(-2px):
 * every one is a hover or entrance movement, mostly false alarms), a style built from pieces in
 * a script (a template string with a dollar-brace part), a style set with
 * Object.assign(el.style, {...}), a size set through an element's attribute, a style a person's
 * data brings. Not found either:
 * 0, per cent, plain numbers, words (auto, inherit, transparent, currentColor, system colours),
 * widths and heights (also min and max), border widths, line heights, a transform's nudge,
 * comments, strings, url() and selectors and media queries. Not read at all, whole folders: the
 * connector's week view (connect/view), the older page (cloudflare/page), the trial
 * (cloudflare/trial), the app's stand-ins for Salesforce's own components
 * (cloudflare/app/lwc, cloudflare/app/test), the font maker's sheet, and pages that are no screen
 * (docs, .claude, jest). Nor the online app's printed rosters (cloudflare/app/seats/paper.css), which
 * a test of their own holds word for word to lwc/rosterPrint/rosterPrint.css, which is read. Things
 * nobody can restyle go in scripts/style-drift-lists.json:
 *
 * - "exceptions": one entry per real exception, pinned to its file, kind, property and exact
 *   value, how many times, and why. One that covers nothing fails, so the list only shrinks.
 * - "stillToRestyle": each file that fails today, with its raw values word for word ("raw-size
 *   font-size: 12px"). A value that is not on its list fails, so a new one and a swapped one are
 *   both caught, and a value that is gone fails until it is taken off: the list only shrinks.
 *   `node scripts/style-drift.js --list` prints it as it stands.
 *
 * Usage: node scripts/style-drift.js
 *        node scripts/style-drift.js --old-palette   (which old colours are still read, where)
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const postcss = require("postcss");
const valueParser = require("postcss-value-parser");

const ROOT = path.resolve(__dirname, "..");
const LISTS = "scripts/style-drift-lists.json";
const TOKENS = "force-app/main/default/lwc/tokens/tokens.css";

// The colours of the design before the restyle (the wiki's design guide §3; tokens.css,
// "earlier colours"). Bronze (caution, caution-mark, caution-tint) is not here: it stays as the
// needs-a-look dot (Greg, 2026-12-25).
const OLD_PALETTE = [
  "primary",
  "secondary",
  "success",
  "text",
  "text-secondary",
  "anchor"
];

const NAMED_COLOURS = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet " +
    "brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan " +
    "darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta " +
    "darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue " +
    "darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey " +
    "dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod " +
    "gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender " +
    "lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
    "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue " +
    "lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta " +
    "maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue " +
    "mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin " +
    "navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen " +
    "paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
    "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell " +
    "sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal " +
    "thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" ")
);
const COLOUR_FUNCTIONS = new Set([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color"
]);
// Where a named colour can stand: not font-family, animation names and the like.
const COLOUR_PROPERTY =
  /color|^background|^border|^outline|shadow|^fill$|^stroke$|^text-decoration|^column-rule|filter|^--/;
const SIZE_WORDS = new Set([
  "xx-small",
  "x-small",
  "small",
  "medium",
  "large",
  "x-large",
  "xx-large",
  "xxx-large",
  "smaller",
  "larger"
]);
const LENGTH_UNITS = new Set(
  "px rem em pt pc mm cm in q ch ex cap ic lh rlh vw vh vmin vmax vi vb svw svh lvw lvh dvw dvh cqw cqh".split(
    " "
  )
);
const SPACING_PROPERTY =
  /^(margin|padding|scroll-margin|scroll-padding)(-|$)|^(gap|row-gap|column-gap|grid-gap|grid-row-gap|grid-column-gap)$/;
const CORNER_PROPERTY = /radius$/;
// A custom property that holds a size of a box, not a gap: not a spacing to be tokened.
// Whole names only (the last word): --pop-max is a size, --min-gap is a gap.
const BOX_SIZE_NAME = /(^|-)(w|h|width|height|max|min)$/;
// Where a box stands or leans, and the space between letters: a raw length there is as much
// drift as a raw gap.
const OFFSET_PROPERTY =
  /^(top|right|bottom|left|inset(-(block|inline)(-(start|end))?)?|outline-offset)$/;
const LETTER_PROPERTY = /^(letter-spacing|word-spacing)$/;

// A shadow that is a line, not a shadow: no blur, a spread of at most 2px, offsets of at most
// 1px, in a token colour. The design's thin 1px borders, drawn inside or outside a piece.
const HAIRLINE_OFFSET = new Set(["0", "1px", "-1px"]);
const HAIRLINE_SPREAD = new Set(["0", "1px", "1.5px", "2px"]);

/** The length in a word such as 12px (not 0, not 50%, not 1.25): its unit, else null. */
function rawLength(node) {
  if (node.type !== "word") return null;
  const u = valueParser.unit(node.value);
  if (!u || !LENGTH_UNITS.has(u.unit.toLowerCase())) return null;
  return Number(u.number) === 0 ? null : u.unit;
}

/** Every node of a value, including inside functions (calc, min, var fallbacks), not url(). */
function allNodes(value) {
  const out = [];
  valueParser(value).walk((node) => {
    if (node.type === "function" && node.value.toLowerCase() === "url") {
      return false;
    }
    out.push(node);
    return undefined;
  });
  return out;
}

/** Whether a shadow layer (the nodes between commas) is a token's line. */
function hairline(layer) {
  const lengths = [];
  let colour = false;
  for (const n of layer) {
    if (n.type === "function") {
      const name = (n.nodes[0] && n.nodes[0].value) || "";
      if (n.value === "var") {
        // A token. Salesforce's colour, or a token with a fallback, is not one.
        if (/^--(slds|lwc|sds)/.test(name) || n.nodes.length > 1) return false;
      }
      // Any other colour is judged on its own (raw-colour); here only the shape counts.
      colour = true;
    } else if (n.type === "word") {
      if (n.value === "inset") continue;
      if (valueParser.unit(n.value)) lengths.push(n.value);
      else colour = true;
    }
  }
  if (!colour || lengths.length < 3 || lengths.length > 4) return false;
  const [x, y, blur, spread = "0"] = lengths;
  return (
    HAIRLINE_OFFSET.has(x) &&
    HAIRLINE_OFFSET.has(y) &&
    Number(blur.replace(/px$/, "")) === 0 &&
    HAIRLINE_SPREAD.has(spread)
  );
}

function shadowIsRaw(value) {
  const top = valueParser(value).nodes;
  const layers = [[]];
  for (const n of top) {
    if (n.type === "div" && n.value === ",") layers.push([]);
    else if (n.type !== "space" && n.type !== "comment")
      layers[layers.length - 1].push(n);
  }
  return layers.some((layer) => {
    if (layer.length === 0) return false;
    if (layer.length === 1) {
      const n = layer[0];
      // none, inherit, or one whole token
      if (n.type === "word")
        return !/^(none|inherit|initial|unset|revert)$/i.test(n.value);
      if (n.type === "function" && n.value === "var") {
        const name = (n.nodes[0] && n.nodes[0].value) || "";
        // A token, with nothing or "none" or another token to fall back on.
        const fallback = n.nodes
          .slice(1)
          .filter((x) => x.type !== "div" && x.type !== "space");
        const plain = fallback.every(
          (x) =>
            (x.type === "word" && x.value === "none") ||
            (x.type === "function" && x.value === "var")
        );
        return !name.startsWith("--scheduler-") || !plain;
      }
      return true;
    }
    // Lengths that are tokens (var(), calc() of them) or 0 make a shadow of tokens; a raw one is
    // allowed only as the hairline's own (a line, not a shadow).
    return (
      layer.some((n) =>
        allNodes(valueParser.stringify(n)).some((m) => rawLength(m))
      ) && !hairline(layer)
    );
  });
}

/** What is wrong with one declaration: a list of kinds, each once. */
function kindsOf(prop, value, inTokens) {
  if (inTokens) return [];
  const found = new Set();
  const nodes = allNodes(value);
  const custom = prop.startsWith("--");

  for (const n of nodes) {
    if (n.type === "function") {
      const fn = n.value.toLowerCase();
      if (COLOUR_FUNCTIONS.has(fn)) found.add("raw-colour");
      if (fn === "var") {
        const name = (n.nodes[0] && n.nodes[0].value) || "";
        const m = /^--scheduler-(.+)$/.exec(name);
        if (m && OLD_PALETTE.includes(m[1])) found.add("old-palette");
        // A hook of Salesforce's that we set ourselves, read with our own colour as the fallback
        // (--slds-c-input-text-color, ours), is how the hooks work; any other read is theirs.
        const ours = n.nodes
          .slice(1)
          .some((x) => /--scheduler-/.test(valueParser.stringify(x)));
        if (
          /^--(slds|lwc|sds)/.test(name) &&
          !(name.startsWith("--slds-c-") && ours)
        ) {
          found.add("salesforce-read");
        }
      }
    } else if (n.type === "word") {
      if (/^#[0-9a-f]{3,8}$/i.test(n.value)) found.add("raw-colour");
      else if (
        COLOUR_PROPERTY.test(prop) &&
        NAMED_COLOURS.has(n.value.toLowerCase())
      ) {
        found.add("raw-colour");
      }
    }
  }

  const raw = nodes.some((n) => rawLength(n));
  if (/^(box|text)-shadow$/.test(prop)) {
    if (shadowIsRaw(value)) found.add("raw-shadow");
  } else if (/filter$/.test(prop) && /drop-shadow\(/i.test(value)) {
    if (raw) found.add("raw-shadow");
  } else if (prop === "font-size") {
    if (
      raw ||
      nodes.some(
        (n) => n.type === "word" && SIZE_WORDS.has(n.value.toLowerCase())
      )
    ) {
      found.add("raw-size");
    }
  } else if (prop === "font") {
    if (
      raw ||
      nodes.some(
        (n) => n.type === "word" && SIZE_WORDS.has(n.value.toLowerCase())
      )
    ) {
      found.add("raw-size");
    }
  } else if (LETTER_PROPERTY.test(prop)) {
    if (raw) found.add("raw-size");
  } else if (OFFSET_PROPERTY.test(prop)) {
    if (raw) found.add("raw-offset");
  } else if (SPACING_PROPERTY.test(prop)) {
    if (raw) found.add("raw-spacing");
  } else if (CORNER_PROPERTY.test(prop)) {
    if (raw) found.add("raw-corner");
  } else if (
    custom &&
    raw &&
    !BOX_SIZE_NAME.test(prop.replace(/^--(scheduler-)?/, ""))
  ) {
    found.add("raw-spacing");
  }
  return [...found];
}

const NO_OUTLINE = /^(none|0|initial|unset|revert)\b/i;

/**
 * A focus ring made only of a box-shadow: high contrast (forced colours) paints shadows away, so
 * the ring vanishes. A rule for :focus, :focus-visible or :focus-within that sets a box-shadow
 * needs an outline of its own (a transparent one shows in forced colours and nowhere else), here
 * or in a forced-colors rule of the same file for the same selector.
 */
function focusShadowOnly(root, file, lineOffset) {
  const decls = (rule, re) =>
    rule.nodes.filter((d) => d.type === "decl" && re.test(d.prop));
  const OUTLINE = /^outline(-style)?$/i;
  const outlined = (rule) =>
    decls(rule, OUTLINE).some((d) => !NO_OUTLINE.test(d.value.trim()));
  const removed = (rule) =>
    decls(rule, /^outline$/i).some((d) => NO_OUTLINE.test(d.value.trim()));
  const forced = new Set();
  const taken = new Set(); // selectors whose outline a rule takes away
  const given = new Set(); // selectors that have one
  root.walkRules((rule) => {
    if (!rule.nodes) return;
    const inForced =
      rule.parent &&
      rule.parent.type === "atrule" &&
      /forced-colors/i.test(rule.parent.params);
    for (const sel of rule.selectors.map((x) => x.trim())) {
      if (outlined(rule)) {
        given.add(sel);
        if (inForced) forced.add(sel);
      } else if (removed(rule)) taken.add(sel);
    }
  });
  const out = [];
  root.walkRules((rule) => {
    if (!rule.nodes) return;
    const shadow = decls(rule, /^box-shadow$/i).find(
      (d) => !/^(none|inherit|initial|unset|revert)$/i.test(d.value.trim())
    );
    if (!shadow) {
      // The ring is drawn elsewhere (a class a script sets, a shadow on the box): this rule only
      // takes the outline away, and in high contrast nothing is left to show where focus is.
      const taking = decls(rule, /^outline$/i).find((d) =>
        NO_OUTLINE.test(d.value.trim())
      );
      if (!taking || outlined(rule)) return;
      for (const sel of rule.selectors.map((x) => x.trim())) {
        if (!/:focus(-visible|-within)?\b/.test(sel) || forced.has(sel))
          continue;
        out.push({
          file,
          line: taking.source.start.line + lineOffset,
          kind: "focus-outline-none",
          property: "outline",
          value: sel,
          text: `${sel} { outline: none }`
        });
      }
      return;
    }
    for (const sel of rule.selectors.map((x) => x.trim())) {
      // A ring of a shadow only: the same selector's outline is taken away, and none comes back.
      if (!/:focus(-visible|-within)?\b/.test(sel)) continue;
      if (!taken.has(sel) || given.has(sel) || forced.has(sel)) continue;
      out.push({
        file,
        line: shadow.source.start.line + lineOffset,
        kind: "focus-shadow-only",
        property: "box-shadow",
        value: sel,
        text: `${sel} { box-shadow }`
      });
    }
  });
  return out;
}

/** A selector's compounds: what stands between its spaces and combinators, outside brackets. */
function compounds(selector) {
  const out = [""];
  let depth = 0;
  for (const c of selector) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (depth === 0 && /[\s>+~]/.test(c)) out.push("");
    else out[out.length - 1] += c;
  }
  return out.filter(Boolean);
}

/** A compound without its [attributes], and without what its :has() and :not() hold. */
function ownNames(compound) {
  let out = "";
  let depth = 0;
  for (let i = 0; i < compound.length; i++) {
    const left = compound.slice(i);
    if (depth === 0 && /^(\[|:(has|not)\()/i.test(left)) {
      depth = 1;
      i += left.search(/[[(]/);
    } else if (depth > 0) {
      if (/[[(]/.test(compound[i])) depth++;
      else if (/[\])]/.test(compound[i])) depth--;
    } else out += compound[i];
  }
  return out.replace(/::?[\w-]+/g, " ");
}

/** Whether a compound asks :has() of the page, or of anything at all (it names nothing of its own). */
function asksThePage(compound) {
  if (!/:has\(/i.test(compound)) return false;
  const names = ownNames(compound).match(/[.#]?[a-z_][\w-]*/gi) || [];
  return (
    names.length === 0 || names.some((name) => /^(html|body)$/i.test(name))
  );
}

/** :has() asked of the whole page. */
function pageHas(root, file, lineOffset) {
  const out = [];
  root.walkRules((rule) => {
    for (const sel of rule.selectors.map((x) =>
      x.replace(/\s+/g, " ").trim()
    )) {
      if (!compounds(sel).some(asksThePage)) continue;
      out.push({
        file,
        line: rule.source.start.line + lineOffset,
        kind: "page-has",
        property: "selector",
        value: sel,
        text: sel
      });
    }
  });
  return out;
}

/** Findings of one stylesheet: { file, line, kind, property, value, text }. */
function findDrift(text, file, lineOffset = 0) {
  const inTokens = file === TOKENS;
  const out = [];
  const root = postcss.parse(text, { from: file });
  out.push(...focusShadowOnly(root, file, lineOffset));
  out.push(...pageHas(root, file, lineOffset));
  root.walkDecls((decl) => {
    const value = decl.value.replace(/\s+/g, " ").trim();
    for (const kind of kindsOf(decl.prop.toLowerCase(), value, inTokens)) {
      out.push({
        file,
        line: decl.source.start.line + lineOffset,
        kind,
        property: decl.prop.toLowerCase(),
        value,
        text: `${decl.prop}: ${value}`
      });
    }
  });
  return out;
}

/** Findings in the style="..." of a template. A dynamic style={...} is not text and is skipped. */
function findInTemplate(html, file) {
  const out = [];
  for (const m of html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const body = m[1] !== undefined ? m[1] : m[2];
    const bodyAt = m.index + m[0].indexOf(body, m[0].indexOf("="));
    const line = html.slice(0, bodyAt).split("\n").length;
    try {
      out.push(...findDrift(`.x{${body}}`, file, line - 1));
    } catch {
      // Not a plain list of declarations: nothing to read.
    }
  }
  return out;
}

/** An SVG's own colour attributes in a template (fill="#fff"): a colour like any other. */
function findSvgColours(html, file) {
  const out = [];
  for (const m of html.matchAll(
    /\s(fill|stroke|stop-color|flood-color)\s*=\s*(?:"([^"{]*)"|'([^'{]*)')/gi
  )) {
    const value = m[2] !== undefined ? m[2] : m[3];
    const line = html.slice(0, m.index + 1).split("\n").length;
    try {
      out.push(
        ...findDrift(`.x{${m[1].toLowerCase()}:${value}}`, file, line - 1)
      );
    } catch {
      // Not a value: nothing to read.
    }
  }
  return out;
}

const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * A style written in a script's strings: el.style.top = "4px", style.setProperty("--x", "4px"),
 * style.cssText = "...", or a style="..." inside a template string. A value that is built
 * (a template with a dollar-brace part) is not text and is skipped.
 */
function findInScript(js, file) {
  const out = [];
  const lineOf = (i) => js.slice(0, i).split("\n").length;
  const read = (decls, at) => {
    try {
      out.push(...findDrift(`.x{${decls}}`, file, lineOf(at) - 1));
    } catch {
      // Not a plain list of declarations.
    }
  };
  const str = "(?:\"([^\"\\n]*)\"|'([^'\\n]*)'|`([^`$]*)`)";
  const pick = (m, from) => m[from] ?? m[from + 1] ?? m[from + 2];
  for (const m of js.matchAll(
    new RegExp(`\\.style\\.([a-zA-Z]+)\\s*=\\s*${str}`, "g")
  )) {
    read(`${kebab(m[1])}:${pick(m, 2)}`, m.index);
  }
  for (const m of js.matchAll(
    new RegExp(`\\.setProperty\\(\\s*${str}\\s*,\\s*${str}`, "g")
  )) {
    read(`${pick(m, 1)}:${pick(m, 4)}`, m.index);
  }
  for (const m of js.matchAll(new RegExp(`\\.cssText\\s*=\\s*${str}`, "g"))) {
    read(pick(m, 1), m.index);
  }
  for (const m of js.matchAll(
    /\sstyle\s*=\s*\\?(?:"([^"\\]*)"|'([^'\\]*)')/g
  )) {
    read(m[1] ?? m[2], m.index);
  }
  return out;
}

/** What is left out, by name, so a style file in a new folder is read: the header says why each. */
const NOT_READ =
  /(^|\/)__tests__\/|^(\.claude|docs|jest|prototypes|connect\/view|force-app\/main\/default\/staticresources\/Fonts|cloudflare\/(page|trial|app\/(lwc|test)))\/|^cloudflare\/app\/seats\/paper\.css$/;

/** The files in scope: the stylesheets we wrote and the templates, never the tokens' own. */
function filesInScope(root = ROOT) {
  // Tracked and new (not yet added) files, so a file a person has just made is read before commit.
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8" }
  )
    .split("\0")
    .filter(Boolean);
  const tracked = [...new Set(listed)].filter((f) =>
    fs.existsSync(path.join(root, f))
  );
  const ours = tracked.filter((f) => f !== TOKENS && !NOT_READ.test(f));
  const styles = ours.filter((f) => f.endsWith(".css"));
  const templates = ours.filter((f) => f.endsWith(".html"));
  const scripts = ours.filter((f) =>
    /^(force-app\/main\/default\/lwc\/[^/]+\/[^/]+|cloudflare\/app\/page\/[^/]+)\.js$/.test(
      f
    )
  );
  const typed = ours.filter((f) =>
    /^(cloudflare\/app|screens)\/.*\.ts$/.test(f)
  );
  return { styles, templates, scripts, typed };
}

function scanAll(root = ROOT) {
  const { styles, templates, scripts, typed } = filesInScope(root);
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const found = [];
  for (const f of styles) found.push(...findDrift(read(f), f));
  // The tokens file may hold raw values, but its shared buttons' focus rings are read too.
  if (fs.existsSync(path.join(root, TOKENS))) {
    found.push(
      ...focusShadowOnly(
        postcss.parse(read(TOKENS), { from: TOKENS }),
        TOKENS,
        0
      )
    );
  }
  for (const f of templates) {
    found.push(...findInTemplate(read(f), f), ...findSvgColours(read(f), f));
  }
  for (const f of [...scripts, ...typed])
    found.push(...findInScript(read(f), f));
  return { found, scanned: [...styles, ...templates, ...scripts, ...typed] };
}

// The tokens for each kind of job, said with the failure. Choose by the job, as Generated Schedule
// does, not by the nearest number.
const COLOURS =
  "--scheduler-text-1 and -2 for words, --scheduler-color-highlight (never the old navy), --scheduler-edge and --scheduler-rule for lines, the --scheduler-surface-... tokens for backgrounds";
const SHADOWS =
  "--scheduler-raise, --scheduler-well-in, --scheduler-pop-shadow, --scheduler-focus-ring";
const HINTS = {
  "raw-spacing":
    "--scheduler-space-in-group (a gap inside a group), --scheduler-space-cell-gap (between cells or rows), --scheduler-space-pad (inside a zone), --scheduler-space-control-x (an item's sides), otherwise --scheduler-s1 to s6",
  "raw-offset": "--scheduler-s1 to s6",
  "raw-size":
    "--scheduler-font-size (words), --scheduler-font-size-title, --scheduler-font-size-label; the mono font is for times and section labels only; --scheduler-tracking-... for letter spacing",
  "raw-colour": COLOURS,
  "old-palette": COLOURS,
  "salesforce-read": `Salesforce's colours are never read (its --slds-* hooks may be set to our tokens in tokens.css): ${COLOURS}`,
  "raw-corner":
    "--scheduler-radius (an item), --scheduler-radius-piece (a piece)",
  "raw-shadow": SHADOWS,
  "focus-outline-none": "outline: 2px solid transparent",
  "focus-shadow-only": "outline: 2px solid transparent beside the shadow",
  "page-has": "a class or data- attribute set on the page"
};

/** The failing lines, then what to use for each kind among them. */
function explained(list) {
  const kinds = [...new Set(list.map((f) => f.kind))];
  return [
    ...list.map((f) => `    line ${f.line}: ${f.kind}: ${f.text}`),
    ...kinds.map((k) => `    for ${k} use ${HINTS[k]}`)
  ].join("\n");
}

/**
 * Judge findings against the two lists. Returns { problems, counts }, counts being each file's
 * findings that no exception covers.
 */
function judge(found, lists, scanned) {
  const problems = [];
  const exceptions = lists.exceptions || [];
  const still = lists.stillToRestyle || {};

  const covered = new Set();
  const used = exceptions.map(() => 0);
  exceptions.forEach((e) => {
    if (!e.reason || !String(e.reason).trim()) {
      problems.push(
        `Exception ${e.file} ${e.kind} ${e.property}: ${e.value} has no reason. Say why it stays.`
      );
    }
    if (!(e.count >= 1))
      problems.push(
        `Exception ${e.file} ${e.property}: ${e.value} has no count.`
      );
    if (e.file === TOKENS)
      problems.push(
        `${TOKENS} holds the raw values already; it needs no exception.`
      );
  });
  found.forEach((f, idx) => {
    const i = exceptions.findIndex(
      (e, k) =>
        e.file === f.file &&
        e.kind === f.kind &&
        e.property === f.property &&
        e.value === f.value &&
        used[k] < e.count
    );
    if (i >= 0) {
      used[i]++;
      covered.add(idx);
    }
  });
  exceptions.forEach((e, i) => {
    if (used[i] < e.count) {
      problems.push(
        `Exception covers ${used[i]} of ${e.count}: ${e.file} ${e.kind} ${e.property}: ${e.value}. Lower or take out the entry.`
      );
    }
  });

  // Each file's findings that no exception covers, as pinned lines: "kind property: value".
  const pinned = (f) => `${f.kind} ${f.text}`;
  const now = {};
  found.forEach((f, idx) => {
    if (covered.has(idx)) return;
    (now[f.file] ||= []).push(f);
  });
  const counts = Object.fromEntries(
    Object.entries(now).map(([file, list]) => [file, list.length])
  );

  for (const file of Object.keys(now).sort()) {
    const listed = still[file];
    if (listed === undefined) {
      problems.push(
        `${file}: ${now[file].length} raw or old style value(s), and the file is not on the still-to-restyle list. Use the tokens:\n` +
          explained(now[file])
      );
      continue;
    }
    // The values themselves, not how many: swapping one raw value for another is a change too.
    const left = [...listed];
    const fresh = [];
    for (const f of now[file]) {
      const at = left.indexOf(pinned(f));
      if (at >= 0) left.splice(at, 1);
      else fresh.push(f);
    }
    if (fresh.length) {
      problems.push(
        `${file}: a value that is not on the still-to-restyle list (new, or changed):\n` +
          explained(fresh)
      );
    }
    if (left.length) {
      problems.push(
        `${file}: on the still-to-restyle list and not there now. Take it off the list in ${LISTS}:\n` +
          left.map((l) => `    ${l}`).join("\n")
      );
    }
  }
  for (const file of Object.keys(still).sort()) {
    if (file === TOKENS) {
      problems.push(
        `${TOKENS} holds the raw values; it is never on the still-to-restyle list.`
      );
    } else if (!scanned.includes(file)) {
      problems.push(
        `${file} is on the still-to-restyle list and is not a style file in scope. Take it off.`
      );
    } else if (!now[file]) {
      problems.push(
        `${file} is clean now. Take it off the still-to-restyle list in ${LISTS}.`
      );
    }
  }
  return { problems, counts, now };
}

/** The still-to-restyle list as it would be written today: each file's values, sorted. */
function stillList(found, lists) {
  const { now } = judge(found, { ...lists, stillToRestyle: {} }, []);
  return Object.fromEntries(
    Object.keys(now)
      .sort()
      .map((file) => [file, now[file].map((f) => `${f.kind} ${f.text}`).sort()])
  );
}

function readLists(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, LISTS), "utf8"));
}

/** Which old colours are still read, and in which files. */
function oldPaletteUse() {
  const { found } = scanAll();
  const use = {};
  for (const f of found) {
    if (f.kind !== "old-palette") continue;
    for (const m of f.value.matchAll(/var\(\s*--scheduler-([a-z-]+)/g)) {
      if (OLD_PALETTE.includes(m[1])) (use[m[1]] ||= new Set()).add(f.file);
    }
  }
  return use;
}

function main(argv = process.argv.slice(2)) {
  if (argv.includes("--list")) {
    const { found } = scanAll();
    console.log(JSON.stringify(stillList(found, readLists()), null, 2));
    return 0;
  }
  if (argv.includes("--old-palette")) {
    const use = oldPaletteUse();
    for (const name of OLD_PALETTE) {
      const files = [...(use[name] || [])].sort();
      console.log(
        `--scheduler-${name}: ${files.length ? files.join(", ") : "nobody"}`
      );
    }
    return 0;
  }
  const { found, scanned } = scanAll();
  const { problems, counts } = judge(found, readLists(), scanned);
  if (problems.length) {
    console.error(
      `Style check failed (${problems.length}). Every style says var(--scheduler-...); see ${LISTS}:`
    );
    for (const p of problems) console.error(`  ${p}`);
    return 1;
  }
  const open = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(
    `Style check passed: ${scanned.length} files; ${open} value(s) in ${Object.keys(counts).length} file(s) still to restyle.`
  );
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = {
  filesInScope,
  findDrift,
  findInTemplate,
  findSvgColours,
  focusShadowOnly,
  findInScript,
  judge,
  stillList,
  scanAll,
  readLists,
  oldPaletteUse,
  main,
  OLD_PALETTE
};
