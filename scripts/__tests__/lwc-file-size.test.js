const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, LIMIT } = require("../lwc-file-size");

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lwc-size-"));
  for (const [file, bytes] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, "x".repeat(bytes));
  }
  return root;
}

const LWC = "force-app/main/default/lwc";

describe("Component file size check", () => {
  it("stops well short of Salesforce's 128 KB limit", () => {
    expect(LIMIT).toBe(120000);
    expect(LIMIT).toBeLessThan(128 * 1024);
  });

  it("passes a file at the limit", () => {
    const root = repo({
      [`${LWC}/shoreshCampSetup/shoreshCampSetup.js`]: LIMIT
    });
    expect(check(root)).toEqual([]);
  });

  it("names a component file over the limit, and its size", () => {
    const root = repo({
      [`${LWC}/shoreshCampSetup/shoreshCampSetup.js`]: 129995,
      [`${LWC}/shoreshCampSetup/listFit.js`]: 2748
    });
    expect(check(root)).toEqual([
      { file: `${LWC}/shoreshCampSetup/shoreshCampSetup.js`, bytes: 129995 }
    ]);
  });

  it("counts a component's own modules too", () => {
    const root = repo({ [`${LWC}/shoreshLists/proposal.js`]: LIMIT + 1 });
    expect(check(root)).toEqual([
      { file: `${LWC}/shoreshLists/proposal.js`, bytes: LIMIT + 1 }
    ]);
  });

  it("leaves out tests, other files and anything outside a component", () => {
    const root = repo({
      [`${LWC}/shoreshCampSetup/__tests__/shoreshCampSetup.test.js`]: 238000,
      [`${LWC}/shoreshCampSetup/shoreshCampSetup.html`]: 140000,
      "force-app/main/default/staticresources/SheetJS.js": 900000
    });
    expect(check(root)).toEqual([]);
  });

  it("passes on this repository", () => {
    expect(check()).toEqual([]);
  });
});
