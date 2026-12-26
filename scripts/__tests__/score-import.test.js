// `npm run score:import` runs the engine in Node, outside Jest, with the module names Jest maps
// given by hand (scripts/import-corpus-score.mjs). It stopped at the first one it lacked
// (@salesforce/i18n, from c/campClock): this runs it, so the next one is caught here.
const { execFileSync } = require("child_process");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

it("npm run score:import scores the made-up camps", () => {
  // Sealed: an empty HOME, no sign-in variables, stand-ins for every program that reaches an account.
  const seal = createSeal();
  let out;
  try {
    out = execFileSync(
      process.execPath,
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        path.join(__dirname, "..", "import-corpus-score.mjs")
      ],
      { encoding: "utf8", timeout: 120000, env: seal.env() }
    );
  } finally {
    seal.finish();
  }
  expect(out).toContain("Greg's camp (plant-camp.xlsx):");
});
