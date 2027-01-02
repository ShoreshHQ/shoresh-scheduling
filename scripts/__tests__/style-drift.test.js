const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  findDrift,
  findInTemplate,
  findSvgColours,
  findInScript,
  judge,
  scanAll,
  main
} = require("../style-drift");

// One screen, one look (Greg, 2026-12-25: "why did it drift, how can we stop that?"). Only
// tokens.css holds raw sizes, colours, gaps, corners and shadows; every other style says
// var(--scheduler-...). Each test plants one mistake and names what must catch it.
const css = (body) => findDrift(`.a { ${body} }`, "x.css");
const kinds = (body) => css(body).map((f) => f.kind);

describe("style-drift: what is refused", () => {
  it(":has() asked of the whole page, and not of one thing on it", () => {
    const has = (sel) =>
      findDrift(`${sel} { display: none }`, "x.css").map((f) => f.kind);
    for (const sel of [
      "body:has(#bar)",
      "html:not(.x):has(#bar) p",
      "body[data-x]:has(.y)",
      ":is(body):has(#bar)",
      ":root:has(#bar)",
      ":has(#bar)",
      "*:has(#bar)",
      "html body:has(#bar)",
      "html > body:has(#bar)",
      ".js body:has(#bar)",
      "body :has(#bar)",
      "body *:has(#bar)",
      "[data-terms]:has(#bar)",
      "body.open:has(#bar) .x"
    ]) {
      expect([sel, has(sel)]).toEqual([sel, ["page-has"]]);
    }
    expect(has("c-app:has(.y)")).toEqual([]);
    expect(has(".body:has(.y)")).toEqual([]);
    expect(has("body c-app:has(.y)")).toEqual([]);
    expect(has("body > .x:has(.y)")).toEqual([]);
    expect(has("[data-x].x:has(body)")).toEqual([]);
  });

  it("a raw text size", () => {
    expect(kinds("font-size: 12px;")).toEqual(["raw-size"]);
    expect(kinds("font-size: 1.1rem;")).toEqual(["raw-size"]);
    expect(kinds("font-size: small;")).toEqual(["raw-size"]);
    expect(kinds("font: 600 12px/1.2 sans-serif;")).toEqual(["raw-size"]);
  });

  it("a hex colour, a named colour, rgb() and hsl()", () => {
    expect(kinds("color: #1f6651;")).toEqual(["raw-colour"]);
    expect(kinds("color: #abc;")).toEqual(["raw-colour"]);
    expect(kinds("background: white;")).toEqual(["raw-colour"]);
    expect(kinds("border: 1px solid Red;")).toEqual(["raw-colour"]);
    expect(kinds("background: rgb(1 2 3);")).toEqual(["raw-colour"]);
    expect(kinds("background: rgba(0, 0, 0, 0.3);")).toEqual(["raw-colour"]);
    expect(kinds("color: hsl(10, 20%, 30%);")).toEqual(["raw-colour"]);
  });

  it("a colour from the old palette, with or without a fallback", () => {
    expect(kinds("color: var(--scheduler-primary);")).toEqual(["old-palette"]);
    expect(kinds("color: var(--scheduler-text-secondary);")).toEqual([
      "old-palette"
    ]);
    expect(kinds("color: var(--scheduler-anchor);")).toEqual(["old-palette"]);
    // The fallback is a raw colour too: two findings, on the one line.
    expect(kinds("color: var(--scheduler-success, #4c8a63);")).toEqual([
      "old-palette",
      "raw-colour"
    ]);
  });

  it("a raw shadow, a raw gap, a raw corner", () => {
    expect(kinds("box-shadow: 0 8px 24px var(--scheduler-shade);")).toEqual([
      "raw-shadow"
    ]);
    expect(kinds("text-shadow: 0 1px 3px var(--scheduler-shade);")).toEqual([
      "raw-shadow"
    ]);
    expect(kinds("padding: 6px 16px;")).toEqual(["raw-spacing"]);
    expect(kinds("margin-top: 0.5em;")).toEqual(["raw-spacing"]);
    expect(kinds("gap: 8px;")).toEqual(["raw-spacing"]);
    expect(kinds("border-radius: 6px;")).toEqual(["raw-corner"]);
    expect(kinds("border-top-left-radius: 2px;")).toEqual(["raw-corner"]);
  });

  it("a raw value inside calc() and inside a var() fallback", () => {
    expect(kinds("padding: calc(var(--scheduler-s2) + 3px);")).toEqual([
      "raw-spacing"
    ]);
    expect(kinds("gap: var(--scheduler-s2, 8px);")).toEqual(["raw-spacing"]);
    expect(kinds("font-size: var(--nfs, 13px);")).toEqual(["raw-size"]);
    expect(kinds("color: var(--scheduler-text-1, #333);")).toEqual([
      "raw-colour"
    ]);
    expect(kinds("border-radius: max(var(--scheduler-radius), 4px);")).toEqual([
      "raw-corner"
    ]);
  });

  it("Salesforce's own colours read as ours", () => {
    expect(kinds("color: var(--slds-g-color-neutral-base-50);")).toEqual([
      "salesforce-read"
    ]);
    expect(kinds("color: var(--lwc-colorTextDefault, red);")).toEqual([
      "salesforce-read",
      "raw-colour"
    ]);
  });

  it("a raw value in a custom property, where it would be passed along", () => {
    expect(kinds("--scheduler-gap-x: 12px;")).toEqual(["raw-spacing"]);
    expect(kinds("--panel-ink: #123456;")).toEqual(["raw-colour"]);
    expect(kinds("--slds-c-button-radius-border: 4px;")).toEqual([
      "raw-spacing"
    ]);
  });

  it("a custom property's size is a box size only by its whole name", () => {
    expect(kinds("--min-gap: 9px;")).toEqual(["raw-spacing"]);
    expect(kinds("--max-gap: 9px;")).toEqual(["raw-spacing"]);
    expect(kinds("--pop-max: 32em;")).toEqual([]);
    expect(kinds("--row-h: 32px;")).toEqual([]);
  });

  it("a raw place, a raw outline offset and a raw letter spacing", () => {
    expect(kinds("top: 6px;")).toEqual(["raw-offset"]);
    expect(kinds("inset: 0 4px;")).toEqual(["raw-offset"]);
    expect(kinds("inset-inline-start: 2px;")).toEqual(["raw-offset"]);
    expect(kinds("outline-offset: 2px;")).toEqual(["raw-offset"]);
    expect(kinds("letter-spacing: 0.06em;")).toEqual(["raw-size"]);
    expect(kinds("top: calc(100% + var(--scheduler-s1));")).toEqual([]);
    expect(kinds("letter-spacing: var(--scheduler-tracking-caps);")).toEqual(
      []
    );
  });

  it("a focus ring drawn by a box-shadow alone, which high contrast paints away", () => {
    const ring = (rules) =>
      findDrift(rules, "x.css").filter((f) => f.kind === "focus-shadow-only");
    expect(
      ring(
        ".a:focus-visible { outline: none; box-shadow: var(--scheduler-focus-ring); }"
      ).map((f) => f.value)
    ).toEqual([".a:focus-visible"]);
    // A transparent outline stays in high contrast: that is the cure.
    expect(
      ring(
        ".a:focus-visible { outline: 2px solid transparent; box-shadow: var(--scheduler-focus-ring); }"
      )
    ).toEqual([]);
    // Or one given there, for the same selector.
    expect(
      ring(
        ".a:focus-visible { outline: none; box-shadow: var(--scheduler-focus-ring); } @media (forced-colors: active) { .a:focus-visible { outline: 2px solid Highlight; } }"
      )
    ).toEqual([]);
    // Not a focus rule, or no shadow: left alone.
    expect(
      ring(".a:hover { outline: none; box-shadow: var(--scheduler-raise); }")
    ).toEqual([]);
  });

  it("a focus rule that takes its outline away and gives none back", () => {
    const gone = (rules) =>
      findDrift(rules, "x.css").filter((f) => f.kind === "focus-outline-none");
    // The ring is a shadow set elsewhere (by a class a script sets): in high contrast it is nothing.
    expect(
      gone(".a:focus-visible { outline: none; }").map((f) => f.value)
    ).toEqual([".a:focus-visible"]);
    expect(gone(".a:focus { outline: 0; }")).toHaveLength(1);
    // A transparent outline, or one given in forced colours for the same selector, is the cure.
    expect(
      gone(".a:focus-visible { outline: 2px solid transparent; }")
    ).toEqual([]);
    expect(
      gone(
        ".a:focus-visible { outline: none; } @media (forced-colors: active) { .a:focus-visible { outline: 2px solid Highlight; } }"
      )
    ).toEqual([]);
    // Not a focus rule: left alone. A shadow ring is the other kind's.
    expect(gone(".a { outline: none; }")).toEqual([]);
    expect(
      gone(
        ".a:focus-visible { outline: none; box-shadow: var(--scheduler-focus-ring); }"
      )
    ).toEqual([]);
  });

  it("an SVG's own raw colours in a template", () => {
    const html =
      '<svg>\n<path fill="#123456" stroke="red" />\n<path fill="none" stroke="currentColor" /></svg>';
    const found = findSvgColours(html, "x.html");
    expect(found.map((f) => f.kind)).toEqual(["raw-colour", "raw-colour"]);
    expect(found[0].line).toBe(2);
  });

  it("a style written as a string in a script", () => {
    const js = [
      'el.style.top = "6px";',
      'el.style.backgroundColor = "#abc";',
      "el.style.setProperty('--x', '12px');",
      'el.style.cssText = "color: red";',
      'const html = `<i style="margin: 4px"></i>`;',
      "el.style.top = `${n}px`;",
      'el.style.width = "var(--scheduler-w)";'
    ].join("\n");
    expect(findInScript(js, "x.js").map((f) => f.text)).toEqual([
      "top: 6px",
      "background-color: #abc",
      "--x: 12px",
      "color: red",
      "margin: 4px"
    ]);
  });

  it("a raw value in a template's style attribute, on its own line", () => {
    const html =
      '<template>\n  <div\n    style="color: #fff; padding: 5px">x</div>\n</template>';
    const found = findInTemplate(html, "x.html");
    expect(found.map((f) => [f.kind, f.line])).toEqual([
      ["raw-colour", 3],
      ["raw-spacing", 3]
    ]);
    expect(
      findInTemplate("<div style='font-size:13px'></div>", "x.html")
    ).toHaveLength(1);
  });

  it("reports the line of the value, in the file as written", () => {
    const found = findDrift("\n\n.a {\n  color: red;\n}\n", "x.css");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      line: 4,
      kind: "raw-colour",
      property: "color"
    });
  });
});

describe("style-drift: what is left alone", () => {
  it("zero, per cent, plain numbers, keywords and tokens", () => {
    const ok = [
      "margin: 0;",
      "padding: 0 var(--scheduler-s2);",
      "width: 100%; height: 14px; min-width: 6.5rem;",
      "padding: calc(var(--scheduler-s2) * 2) 0;",
      "margin: calc(-1 * var(--scheduler-s1));",
      "margin: 0 auto;",
      "font-size: var(--scheduler-font-size);",
      "font-size: inherit;",
      "font-size: 100%;",
      "font: inherit;",
      "line-height: 1.25;",
      "border-radius: 50%;",
      "border-radius: var(--scheduler-radius) 0 0 var(--scheduler-radius);",
      "border: 1px solid var(--scheduler-edge);",
      "color: var(--scheduler-text-1); background: transparent;",
      "fill: currentColor; color: CanvasText;",
      "background: linear-gradient(var(--scheduler-color-primary-50), var(--scheduler-color-primary-100));",
      "box-shadow: none;",
      "box-shadow: var(--scheduler-raise);",
      "box-shadow: var(--scheduler-raise), var(--scheduler-focus-ring);",
      "box-shadow: var(--scheduler-note-shadow, none);",
      "box-shadow: 0 0 0 1.5px var(--scheduler-color-primary-50);",
      "background: color-mix(in srgb, var(--scheduler-color-highlight) 14%, transparent);",
      "color: var(--slds-c-input-text-color, var(--scheduler-text-1));",
      "--slds-c-button-radius-border: var(--scheduler-radius);",
      "--scheduler-pop-left: 0;",
      "--scheduler-note-inset: var(--scheduler-s2) var(--scheduler-s3);",
      "color: var(--scheduler-caution-mark);",
      "outline: 2px solid var(--scheduler-color-highlight);",
      "transition: opacity 140ms var(--scheduler-flow);"
    ];
    for (const body of ok) expect(css(body)).toEqual([]);
  });

  it("a hairline made of a token colour: the line, not a drop shadow", () => {
    expect(kinds("box-shadow: inset 0 0 0 1px var(--scheduler-edge);")).toEqual(
      []
    );
    expect(
      kinds("box-shadow: 0 0 0 2px var(--scheduler-color-highlight);")
    ).toEqual([]);
    expect(
      kinds("box-shadow: inset 0 1px 0 var(--scheduler-color-highlight);")
    ).toEqual([]);
    // a bar made of token lengths is a token's, a raw one is not
    expect(
      kinds(
        "box-shadow: inset var(--scheduler-s1) 0 0 var(--scheduler-color-text);"
      )
    ).toEqual([]);
    // but a soft one, a thick bar and a raw colour in a hairline are drift
    expect(kinds("box-shadow: 0 1px 2px var(--scheduler-shade);")).toEqual([
      "raw-shadow"
    ]);
    expect(
      kinds("box-shadow: inset 3px 0 0 var(--scheduler-color-text);")
    ).toEqual(["raw-shadow"]);
    expect(kinds("box-shadow: 0 0 0 1px #d8dcd4;")).toEqual(["raw-colour"]);
    expect(
      kinds("box-shadow: var(--scheduler-note-shadow, 0 2px 4px #000);")
    ).toEqual(["raw-colour", "raw-shadow"]);
    expect(
      kinds(
        "color-mix(in srgb, #1f6651 14%, transparent)".replace(
          /^/,
          "background: "
        )
      )
    ).toEqual(["raw-colour"]);
  });

  it("numbers in comments, strings, urls, selectors and media queries", () => {
    const text = `
      /* font-size: 12px; color: #fff; */
      @media (max-width: 40em) { .a { content: "12px #fff red"; } }
      @media print { @page { margin: 0; } }
      .b[data-x="#fff"] { background: url("a/b#fff.svg"); }
      .c:nth-child(2n + 1) { order: 3; }
    `;
    expect(findDrift(text, "x.css")).toEqual([]);
  });

  it("a template without a style attribute, or with a dynamic one", () => {
    expect(
      findInTemplate('<div class="a" style={s}>12px #fff</div>', "x.html")
    ).toEqual([]);
  });
});

const finding = (
  file,
  kind = "raw-size",
  property = "font-size",
  value = "12px"
) => ({
  file,
  line: 1,
  kind,
  property,
  value,
  text: `${property}: ${value}`
});

describe("style-drift: the two lists", () => {
  const files = ["a.css", "b.css"];
  const lists = (over = {}) => ({
    exceptions: [],
    stillToRestyle: {},
    ...over
  });
  const problems = (found, over, scanned = files) =>
    judge(found, lists(over), scanned).problems;

  it("a file with drift that is on neither list fails", () => {
    expect(problems([finding("a.css")])).toHaveLength(1);
    expect(problems([finding("a.css")])[0]).toMatch(/a\.css/);
  });

  const raw = (file, value) => finding(file, "raw-size", "font-size", value);

  it("a listed file passes when every value is the one on its list", () => {
    expect(
      problems([raw("a.css", "12px"), raw("a.css", "12px")], {
        stillToRestyle: {
          "a.css": ["raw-size font-size: 12px", "raw-size font-size: 12px"]
        }
      })
    ).toEqual([]);
  });

  it("fails when one more value arrives", () => {
    const p = problems(
      [raw("a.css", "12px"), raw("a.css", "12px"), raw("a.css", "12px")],
      {
        stillToRestyle: {
          "a.css": ["raw-size font-size: 12px", "raw-size font-size: 12px"]
        }
      }
    );
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/new, or changed/);
  });

  it("fails when one raw value is swapped for another, the count unchanged", () => {
    const p = problems([raw("a.css", "14px")], {
      stillToRestyle: { "a.css": ["raw-size font-size: 12px"] }
    });
    expect(p).toHaveLength(2);
    expect(p.join("\n")).toMatch(/14px/);
    expect(p.join("\n")).toMatch(/12px/);
  });

  it("fails when a value is gone and the list was not lowered", () => {
    const p = problems([raw("a.css", "12px")], {
      stillToRestyle: {
        "a.css": ["raw-size font-size: 12px", "raw-size font-size: 13px"]
      }
    });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/take it off/i);
  });

  it("fails for a listed file that is clean now, or gone", () => {
    expect(
      problems([], {
        stillToRestyle: { "a.css": ["raw-size font-size: 12px"] }
      })
    ).toHaveLength(1);
    expect(
      problems([], {
        stillToRestyle: { "gone.css": ["raw-size font-size: 12px"] }
      })
    ).toHaveLength(1);
  });

  it("an exception covers exactly its file, kind, property, value and number of uses", () => {
    const ex = {
      file: "a.css",
      kind: "raw-size",
      property: "font-size",
      value: "12pt",
      count: 2,
      reason: "print"
    };
    const two = [
      finding("a.css", "raw-size", "font-size", "12pt"),
      finding("a.css", "raw-size", "font-size", "12pt")
    ];
    expect(problems(two, { exceptions: [ex] })).toEqual([]);
    // a third use is drift, not covered
    expect(problems([...two, two[0]], { exceptions: [ex] })).toHaveLength(1);
    // another value, another file, another kind: not covered
    expect(
      problems([finding("a.css", "raw-size", "font-size", "13pt")], {
        exceptions: [ex]
      })
    ).not.toEqual([]);
    expect(
      problems([finding("b.css", "raw-size", "font-size", "12pt")], {
        exceptions: [ex]
      })
    ).not.toEqual([]);
    expect(
      problems([finding("a.css", "raw-spacing", "font-size", "12pt")], {
        exceptions: [ex]
      })
    ).not.toEqual([]);
  });

  it("an exception that covers nothing, or has no reason, fails", () => {
    const ex = {
      file: "a.css",
      kind: "raw-size",
      property: "font-size",
      value: "12pt",
      count: 1,
      reason: "print"
    };
    expect(problems([], { exceptions: [ex] })).toHaveLength(1);
    expect(
      problems([finding("a.css", "raw-size", "font-size", "12pt")], {
        exceptions: [{ ...ex, reason: "" }]
      }).length
    ).toBeGreaterThan(0);
  });

  it("the file that holds the tokens is never on a list", () => {
    expect(
      problems([], {
        stillToRestyle: {
          "force-app/main/default/lwc/tokens/tokens.css": [
            "raw-size font-size: 12px"
          ]
        }
      })
    ).not.toEqual([]);
  });
});

describe("style-drift: which files are read", () => {
  let root;
  const write = (rel, text) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "style-drift-"));
    execFileSync("git", ["init", "-q"], { cwd: root });
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const LWC = "force-app/main/default/lwc";

  it("a new style file nobody has added to git yet, a template, a static resource and the web page", () => {
    write(`${LWC}/zz/zz.css`, ".a { color: red; }\n");
    write(
      `${LWC}/zz/zz.html`,
      '<template><p style="font-size: 9px">x</p></template>\n'
    );
    write(
      "force-app/main/default/staticresources/Zz.css",
      ".a { margin: 3px; }\n"
    );
    write("cloudflare/app/page/zz.css", ".a { border-radius: 5px; }\n");
    const { found, scanned } = scanAll(root);
    expect(scanned.sort()).toEqual([
      "cloudflare/app/page/zz.css",
      `${LWC}/zz/zz.css`,
      `${LWC}/zz/zz.html`,
      "force-app/main/default/staticresources/Zz.css"
    ]);
    expect(found.map((f) => f.kind).sort()).toEqual([
      "raw-colour",
      "raw-corner",
      "raw-size",
      "raw-spacing"
    ]);
  });

  it("a style file in a folder nobody has named, and the online app's own scripts", () => {
    write("cloudflare/app/new/zz.css", ".a { color: red; }\n");
    write("cloudflare/app/seats/zz.ts", 'el.style.top = "6px";\n');
    write("cloudflare/app/seats/paper.css", ".a { color: red; }\n");
    expect(scanAll(root).found.map((f) => f.file)).toEqual([
      "cloudflare/app/new/zz.css",
      "cloudflare/app/seats/zz.ts"
    ]);
  });

  it("a component's script is read, a test's is not", () => {
    write(`${LWC}/zz/zz.js`, 'el.style.top = "6px";\n');
    write(`${LWC}/zz/__tests__/zz.test.js`, 'el.style.top = "6px";\n');
    execFileSync("git", ["add", "-A"], { cwd: root });
    expect(scanAll(root).found.map((f) => f.file)).toEqual([`${LWC}/zz/zz.js`]);
  });

  it("not the tokens file, a test's file, a vendor sheet or a file git ignores", () => {
    write(`${LWC}/tokens/tokens.css`, ":host { --a: #fff; }\n");
    write(`${LWC}/zz/__tests__/zz.css`, ".a { color: red; }\n");
    write(
      "force-app/main/default/staticresources/Fonts/fonts.css",
      ".a { color: red; }\n"
    );
    write(".gitignore", `${LWC}/ignored/\n`);
    write(`${LWC}/ignored/ignored.css`, ".a { color: red; }\n");
    expect(scanAll(root)).toEqual({ found: [], scanned: [] });
  });
});

describe("style-drift: this repository", () => {
  it("passes as it stands", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const err = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const code = main([]);
      const said = err.mock.calls.map((c) => c.join(" ")).join("\n");
      expect({ code, said }).toEqual({ code: 0, said: "" });
    } finally {
      log.mockRestore();
      err.mockRestore();
    }
  });
});

describe("style-drift: a failure names the tokens for its kind", () => {
  const said = (body) =>
    judge(findDrift(`.a { ${body} }`, "x.css"), {}, ["x.css"]).problems.join(
      "\n"
    );

  it.each([
    ["gap: 8px", "--scheduler-space-in-group"],
    ["font-size: 12px", "--scheduler-font-size-label"],
    ["color: #333", "--scheduler-text-1"],
    ["border-radius: 6px", "--scheduler-radius-piece"],
    ["box-shadow: 0 2px 8px #000", "--scheduler-pop-shadow"],
    ["top: 6px", "--scheduler-s1"],
    ["color: var(--slds-g-color-neutral-base-50)", "never read"]
  ])("%s", (body, token) => {
    expect(said(`${body};`)).toContain(token);
  });

  it("only for the kinds it found", () => {
    expect(said("gap: 8px;")).not.toContain("--scheduler-radius");
  });
});
