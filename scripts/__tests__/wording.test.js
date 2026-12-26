const {
  wordingProblems,
  wordingSuggestion,
  isEachWordCapitalized
} = require("../wording-rule");
const {
  namesInTemplate,
  namesInScript,
  judge,
  isSentence
} = require("../wording");

const KEYS = new Set(["label", "closeLabel", "heading"]);
const broken = (html) =>
  namesInTemplate(html)
    .filter((n) => wordingProblems(n.text).length)
    .map((n) => n.text);

describe("the wording rule", () => {
  it("capitalizes each word but the small ones in the middle", () => {
    for (const ok of [
      "Generate a Schedule",
      "Back to Roots",
      "Let Shoresh Propose a Schedule",
      "Copy Day To…",
      "Time Blocks →",
      "Add 14",
      "Needs a Look {count}",
      "Save",
      "AI Sign-in"
    ]) {
      expect(wordingProblems(ok)).toEqual([]);
      expect(isEachWordCapitalized(ok)).toBe(true);
    }
  });

  it("names each word that breaks it", () => {
    expect(wordingProblems("Generate a schedule")).toEqual(["schedule"]);
    expect(wordingProblems("Back To Roots")).toEqual(["To"]);
    expect(wordingProblems("the Roots")).toEqual(["the"]);
    expect(wordingProblems("Copy Day to…")).toEqual(["to…"]);
    expect(wordingProblems("import choices")).toEqual(["import", "choices"]);
  });

  it("says how it should be written", () => {
    expect(wordingSuggestion("Generate a schedule")).toBe(
      "Generate a Schedule"
    );
    expect(wordingSuggestion("Back To Roots")).toBe("Back to Roots");
    expect(wordingSuggestion("Runs on")).toBe("Runs On");
  });
});

describe("reading a template", () => {
  it("reads headings, buttons, tabs and menu items", () => {
    expect(
      broken(`<h2>Needs a look</h2><button class="x">Try again</button>
        <div role="tab">Saved versions</div><li role="menuitem">Clear day</li>`)
    ).toEqual(["Needs a look", "Try again", "Saved versions", "Clear day"]);
  });

  it("reads the label of a Lightning button and a button's aria-label", () => {
    expect(
      broken(`<lightning-button label="Import choices"></lightning-button>
        <button aria-label="Next card">Go</button>
        <lightning-button-icon alternative-text="close it"></lightning-button-icon>`)
    ).toEqual(["Import choices", "Next card", "close it"]);
  });

  it("leaves sentences, notes, a field's label and text outside those elements alone", () => {
    expect(
      broken(`<p>Choose a file to read.</p><lightning-input label="First day"></lightning-input>
        <button><span>(removed)</span></button>
        <h3>Nothing here yet. Add the first one.</h3><span>Needs a look</span>`)
    ).toEqual([]);
  });

  it("reads each branch of a condition on its own, and an element nested in a button", () => {
    expect(
      broken(`<button><template lwc:if={a}>Publish</template>
        <template lwc:else>Published again</template></button>`)
    ).toEqual(["Published again"]);
    expect(
      broken(`<button><span>Save</span> <b>and close</b></button>`)
    ).toEqual(["Save and close"]);
  });

  it("skips words filled in later and reads the rest", () => {
    expect(broken("<h3>{count} Items</h3><h3>{name}</h3>")).toEqual([]);
    expect(broken("<h3>Not set up yet {count}</h3>")).toEqual([
      "Not set up yet {count}"
    ]);
  });

  it("reports the line", () => {
    expect(
      namesInTemplate("<div>\n\n<h2>\n  Try again\n</h2></div>")[0].line
    ).toBe(4);
  });
});

describe("reading a script", () => {
  const read = (source) =>
    namesInScript(source, KEYS)
      .filter((n) => wordingProblems(n.text).length)
      .map((n) => n.text);

  it("reads a label, a table of labels, a getter and a class field", () => {
    expect(
      read(`const A = { label: "Rainy day…" };
        class C { closeLabel = "close"; get heading() { return "Not used"; } }
        const m = { heading: ok ? "Runs on" : "Runs" };`)
    ).toEqual(["Rainy day…", "close", "Not used", "Runs on"]);
    expect(read(`const ACTION_LABEL = { go: "Generate a schedule" };`)).toEqual(
      ["Generate a schedule"]
    );
  });

  it("reads a menu row made by item(), a constant for one button and the screens' own table", () => {
    expect(
      read(
        `const rows = [item("FillOpen", "Fill The Open Cells"), item("Go", "Go Now")];`
      )
    ).toEqual(["Fill The Open Cells"]);
    expect(read(`export const FINALIZE_LABEL = "finalize";`)).toEqual([
      "finalize"
    ]);
    expect(
      read(
        `export function screenLabels(t) { return { roots: "Roots", saved: "Saved versions" }; }`
      )
    ).toEqual(["Saved versions"]);
  });

  it("reads a property a label attribute is bound to, whatever it is called", () => {
    const bound = new Set();
    const attributeBound = new Set();
    namesInTemplate(
      "<c-rail-pop label={menuWord}></c-rail-pop><button aria-label={name}></button>",
      bound,
      attributeBound
    );
    expect([...attributeBound].sort()).toEqual(["menuWord", "name"]);
  });

  it("leaves a combobox option and a column alone, and what is built from pieces", () => {
    expect(
      read(`const o = { value: "x", label: "Leave it out" }; const c = { fieldName: "A", label: "start date" };
        const p = { label: \`Assign \${x}\` };`)
    ).toEqual([]);
  });
});

describe("the judging", () => {
  const one = {
    file: "a.html",
    line: 1,
    kind: "text",
    text: "Try again",
    problems: ["again"]
  };

  it("fails on a word that breaks the rule, with how to write it", () => {
    const [problem] = judge([one], []);
    expect(problem).toContain('a.html:1 text "Try again"');
    expect(problem).toContain('"Try Again"');
  });

  it("lets off only a named exception with its reason, and fails one that covers nothing", () => {
    const why = "a hint";
    expect(judge([one], [{ file: "a.html", text: "Try again", why }])).toEqual(
      []
    );
    expect(judge([one], [{ file: "a.html", text: "Try again" }])).toHaveLength(
      1
    );
    expect(
      judge([], [{ file: "a.html", text: "Try again", why }])
    ).toHaveLength(1);
  });

  it("tells a sentence from a name", () => {
    expect(isSentence("Choose a file to read.")).toBe(true);
    expect(isSentence("Copy Day To…")).toBe(false);
    expect(isSentence("(removed)")).toBe(true);
    expect(isSentence("one two three four five six seven eight nine")).toBe(
      true
    );
  });
});
