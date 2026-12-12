// Jest draws the screens on the LWC that camps run: the release line of Salesforce's current
// release, which is the LWC sfdx-lwc-jest pins for it (sfdx-lwc-jest is published per Salesforce
// release, its npm dist-tags naming them; 8.0.2 pins LWC 9.3.11, the 9.3 line of Winter '27;
// docs/ci-setup.md). Never the connector's newer engine (the project's `lwc` package, which only
// its views bundle). package.json's `overrides` give the Jest packages that engine; when
// sfdx-lwc-jest moves and they don't, this fails (Salesforce research 2026-11-29, gap 10).
const fs = require("node:fs");
const path = require("node:path");
const { packageDir, VIEW_ENGINE } = require("../../scripts/build-connect");

const ROOT = path.resolve(__dirname, "../..");
const versionAt = (dir) =>
  JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).version;
const SFDX_LWC_JEST = packageDir("@salesforce/sfdx-lwc-jest", ROOT);
const RELEASE_LINE = JSON.parse(
  fs.readFileSync(path.join(SFDX_LWC_JEST, "package.json"), "utf8")
).dependencies["@lwc/engine-dom"];
/** The version of a package as one of the Jest packages finds it (Node's lookup). */
const versionFrom = (user, name) =>
  versionAt(packageDir(name, packageDir(user, SFDX_LWC_JEST)));

it("draws components with the engine and compiler of Salesforce's release", () => {
  expect({
    "engine (lwc)": versionAt(
      path.join(
        require("@salesforce/sfdx-lwc-jest/src/resolver")("lwc", {}),
        "../.."
      )
    ),
    "the transformer's compiler": versionFrom(
      "@lwc/jest-transformer",
      "@lwc/compiler"
    ),
    "the preset's engine": versionFrom("@lwc/jest-preset", "@lwc/engine-dom"),
    "the preset's synthetic shadow": versionFrom(
      "@lwc/jest-preset",
      "@lwc/synthetic-shadow"
    ),
    "the wire adapters' engine": versionFrom(
      "@salesforce/wire-service-jest-util",
      "@lwc/engine-dom"
    )
  }).toEqual({
    "engine (lwc)": RELEASE_LINE,
    "the transformer's compiler": RELEASE_LINE,
    "the preset's engine": RELEASE_LINE,
    "the preset's synthetic shadow": RELEASE_LINE,
    "the wire adapters' engine": RELEASE_LINE
  });
});

it("is not the connector's engine: its views bundle the project's own `lwc`", () => {
  expect(versionAt(path.join(VIEW_ENGINE, "../.."))).toBe(
    versionAt(packageDir("lwc", ROOT))
  );
});
