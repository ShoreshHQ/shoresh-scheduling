// Jest runs the screens on the project's own LWC engine: the version the connector's views are
// built with (@lwc/rollup-plugin), never sfdx-lwc-jest's older one (Salesforce research
// 2026-11-29, gap 10). package.json's `overrides` hold sfdx-lwc-jest's LWC packages there; when
// one moves without the other, this fails.
const version = (name) => require(`${name}/package.json`).version;

it("draws components with the engine and compiler the project builds with", () => {
  const project = version("@lwc/rollup-plugin");
  expect({
    "engine (lwc)": version("@lwc/engine-dom"),
    compiler: version("@lwc/compiler"),
    "synthetic shadow": version("@lwc/synthetic-shadow"),
    "wire service": version("@lwc/wire-service")
  }).toEqual({
    "engine (lwc)": project,
    compiler: project,
    "synthetic shadow": project,
    "wire service": project
  });
});

it("loads LWC's CommonJS build for `lwc` (jest/lwc-resolver.js)", () => {
  const resolve = require("../lwc-resolver");
  expect(resolve("lwc", { basedir: __dirname })).toBe(
    require.resolve("@lwc/engine-dom/dist/index.cjs")
  );
});
