const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, readCss, readTemplate } = require("../template-classes");

const LWC = "force-app/main/default/lwc";
const RESOURCES = "force-app/main/default/staticresources";

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "template-classes-"));
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
}
/** A screen with this template and stylesheet, beside a shared sheet that imports another. */
const screen = (html, css, more = {}) =>
  repo({
    [`${LWC}/seats/seats.html`]: html,
    [`${LWC}/seats/seats.css`]: css,
    [`${LWC}/bar/bar.css`]: '@import "c/tokens";\n.bar { display: flex; }',
    [`${LWC}/tokens/tokens.css`]: ".scheduler-item { height: 32px; }",
    ...more
  });
const names = (root, listed = {}) =>
  check(root, listed).missing.map(({ line, name }) => [line, name]);

describe("Template class check", () => {
  it("names a class whose rule is gone, on its line, as Clear's .rail and .side were", () => {
    const root = screen(
      '<template>\n  <div class="rail">\n    <div class="side side_left"></div>\n  </div>\n</template>',
      ".side_left { flex: 1; }"
    );
    expect(names(root)).toEqual([
      [2, "rail"],
      [3, "side"]
    ]);
  });

  it("counts the sheets it imports, and what those import; not a sheet it doesn't", () => {
    const html = '<template><div class="bar scheduler-item"></div></template>';
    expect(names(screen(html, '@import "c/bar";'))).toEqual([]);
    expect(names(screen(html, '@import "c/tokens";'))).toEqual([[1, "bar"]]);
    expect(names(screen(html, '/* @import "c/bar"; */'))).toHaveLength(2);
  });

  it("counts a static stylesheet the component's script loads, and slds-", () => {
    const html = '<template><div class="row slds-grid"></div></template>';
    const sheet = { [`${RESOURCES}/Table.css`]: ".row { height: 1px; }" };
    const script = {
      [`${LWC}/seats/seats.js`]:
        'import TABLE from "@salesforce/resourceUrl/Table";'
    };
    expect(names(screen(html, "", { ...sheet, ...script }))).toEqual([]);
    expect(names(screen(html, "", sheet))).toEqual([[1, "row"]]);
  });

  it("a class listed with a reason passes; an entry not needed, or with no reason, doesn't", () => {
    const root = screen('<template><i class="hook"></i></template>', "");
    expect(check(root, { "seats .hook": "The test finds it." })).toEqual({
      missing: [],
      stale: [],
      unexplained: []
    });
    expect(
      check(root, { "seats .hook": " ", "seats .gone": "Once." })
    ).toMatchObject({
      stale: ["seats .gone"],
      unexplained: ["seats .hook"]
    });
  });

  it("leaves comments, numbers and quoted addresses out of what a sheet defines", () => {
    expect(
      readCss(
        '/* .old */ .a:not(.b) { margin: .5em; background: url("x.png"); }'
      ).classes
    ).toEqual(["a", "b"]);
    expect(
      readTemplate('<!-- class="old" -->\n<p class={made} class="a"></p>')
    ).toEqual([{ line: 2, name: "a" }]);
  });

  it("passes this repository", () => {
    expect(check()).toEqual({ missing: [], stale: [], unexplained: [] });
  });
});
