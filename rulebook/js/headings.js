/**
 * Each list screen's column headings as templates of the camp's words (`c/lists` listScreen),
 * for the Rust core's table (core/engine/src/headings.rs, written by harvest/makeLearnedScreen.js,
 * checked by __tests__/learnedScreen.test.js). A heading is text with `{s:Term}`, `{p:Term}`,
 * `{sIn:Term}`, `{pIn:Term}` for the camp's word, and `{area}` for a location's area heading
 * (`areaHeading`, which reads the camp's Location and Location type words).
 */
import { listScreen, LIST_SCREENS } from "c/lists";

const token = (kind, term) => `\u27e6${kind}:${term}\u27e7`;
const spy = (area) => ({
  s: (term) => (area && term === "Location" ? "Area" : token("s", term)),
  p: (term) => token("p", term),
  // The server's own words for a heading (a list's column, a sheet), never the display form.
  sFirst: (term) => (area && term === "Location" ? "Area" : token("s", term)),
  pFirst: (term) => token("p", term),
  // Every term stands for the camp's own word here: the headings are templates of it.
  custom: () => true,
  sIn: (term) => token("sIn", term),
  pIn: (term) => token("pIn", term)
});

/** [[screen, column key, template]], in the screens' and their columns' order. */
export function headingTemplates() {
  const screens = [
    ...LIST_SCREENS,
    "locationTypes",
    "electives",
    "specialEvents"
  ];
  const out = [];
  for (const screen of screens) {
    const plain = listScreen(screen, spy(false)).columns;
    const area = listScreen(screen, spy(true)).columns;
    plain.forEach((column, i) => {
      const heading = column.heading;
      if (/[{}]/.test(heading)) {
        throw new Error(`${screen}.${column.key}: a brace in "${heading}"`);
      }
      const expected = heading.split(token("s", "Location")).join("Area");
      let template = heading.replace(
        /\u27e6(\w+):(\w+)\u27e7/g,
        (m, kind, term) => `{${kind}:${term}}`
      );
      if (area[i].heading !== expected) {
        if (heading === "Area" && area[i].heading === "Area of camp") {
          template = "{area}";
        } else {
          throw new Error(
            `${screen}.${column.key}: a heading read from other words`
          );
        }
      }
      out.push([screen, column.key, template]);
    });
  }
  return out;
}

/** The Rust table. */
export function headingsRust() {
  const rows = headingTemplates();
  return `//! Each list screen's column headings, as templates of the camp's words (\`c/lists\`
//! listScreen): written by \`npm run rulebook:learnedScreen\` (rulebook/js/headings.js), checked
//! by rulebook/__tests__/learnedScreen.test.js. \`{s:Term}\`, \`{p:Term}\`, \`{sIn:Term}\` and
//! \`{pIn:Term}\` are the camp's word for the term; \`{area}\` a location's area heading.

/// \`(screen, column key, heading)\`, in the screens' and their columns' order.
pub const HEADINGS: [(&str, &str, &str); ${rows.length}] = [
${rows.map((r) => `    (${r.map((x) => JSON.stringify(x)).join(", ")}),`).join("\n")}
];
`;
}
