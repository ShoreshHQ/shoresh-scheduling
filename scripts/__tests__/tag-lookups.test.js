const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, scanJs, scanCss } = require("../tag-lookups");

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tag-lookups-"));
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
}

const LWC = "force-app/main/default/lwc";

describe("Tag lookup check", () => {
  it("names a child found by its c- tag, in any selector a component builds", () => {
    expect(
      scanJs(
        [
          'const a = this.template.querySelector("c-week-editor");',
          "const b = this.template.querySelectorAll('c-editable-table[data-id=\"x\"]');",
          'const c = `[data-screen="${s}"] c-list-import`;',
          'const d = event.target.closest("c-rail-pop");'
        ].join("\n")
      )
    ).toEqual([
      { line: 1, text: "c-week-editor" },
      { line: 2, text: "c-editable-table" },
      { line: 3, text: "c-list-import" },
      { line: 4, text: "c-rail-pop" }
    ]);
  });

  it("names a tag built from text, and one in a regular expression", () => {
    expect(
      scanJs(
        [
          'const a = "c-" + name;',
          "const b = `c-${name}[data-id]`;",
          "const c = /^c-week/.test(tag);"
        ].join("\n")
      )
    ).toEqual([
      { line: 1, text: "c-" },
      { line: 2, text: "c-" },
      { line: 3, text: "c-week" }
    ]);
  });

  it("names a tagName comparison, which is upper case", () => {
    expect(
      scanJs('const pick = ["LIGHTNING-INPUT", "C-NAME-PICK"].includes(from);')
    ).toEqual([{ line: 1, text: "C-NAME-PICK" }]);
  });

  it("leaves comments, data-ids and other names that hold c- alone", () => {
    expect(
      scanJs(
        [
          "// the shared week editor (c-week-editor)",
          "/* c-ask */",
          "const a = this.template.querySelector('[data-id=\"week-editor\"]');",
          'const b = "--slds-c-button-radius-border";',
          'const c = "abc-def";'
        ].join("\n")
      )
    ).toEqual([]);
  });

  it("names a stylesheet rule that styles a child by its tag, not one in a comment", () => {
    expect(
      scanCss(
        [
          "/* the padlock (c-lock) */",
          ".cell-lock c-lock {",
          "  color: inherit;",
          "}",
          ".list_narrow > c-program,",
          ".list_narrow > .list-part {",
          "  --slds-c-input-text-color: red;",
          "}"
        ].join("\n")
      )
    ).toEqual([
      { line: 2, text: "c-lock" },
      { line: 5, text: "c-program" }
    ]);
  });

  it("reads component JavaScript and every stylesheet, never tests or templates", () => {
    const root = repo({
      [`${LWC}/roots/roots.js`]: 'this.template.querySelector("c-roots-hand");',
      [`${LWC}/roots/roots.html`]:
        "<template><c-roots-hand></c-roots-hand></template>",
      [`${LWC}/roots/__tests__/roots.test.js`]:
        'element.shadowRoot.querySelector("c-roots-hand");',
      [`${LWC}/roots/roots.css`]: "c-roots-hand { display: block; }",
      "force-app/main/default/staticresources/Print.css":
        "c-schedule-print { margin: 0; }",
      "connect/view/lwc/weekView/weekView.js":
        'this.template.querySelectorAll("c-schedule-grid");'
    });
    expect(check(root)).toEqual([
      { file: `${LWC}/roots/roots.css`, line: 1, text: "c-roots-hand" },
      { file: `${LWC}/roots/roots.js`, line: 1, text: "c-roots-hand" },
      {
        file: "force-app/main/default/staticresources/Print.css",
        line: 1,
        text: "c-schedule-print"
      }
    ]);
  });

  it("passes this repository", () => {
    expect(check()).toEqual([]);
  });
});
