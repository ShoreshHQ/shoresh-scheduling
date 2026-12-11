/**
 * Jest resolver for every run: sfdx-lwc-jest's own, except that `lwc` is the CommonJS build of the
 * engine sfdx-lwc-jest ships (the Salesforce release's LWC; docs/ci-setup.md).
 *
 * sfdx-lwc-jest 8.0.0 answers `lwc` with `require.resolve("@lwc/engine-dom")`, which from LWC 9 on
 * is the ES module build (`dist/index.js`, `"type": "module"`); Jest can't load it, so every
 * component's test fails to start ("Unexpected token 'export'"). @lwc/jest-resolver, which the
 * same preset uses for everything else, already answers `lwc` with `dist/index.cjs`; this does the
 * same, from sfdx-lwc-jest's own folder, so it is never the connector's newer engine (the
 * project's `lwc` package). Reported upstream (salesforce/sfdx-lwc-jest #528, fix in #529): remove
 * this file once a release resolves `lwc` itself.
 */
const path = require("node:path");
const sfdxLwcResolver = require("@salesforce/sfdx-lwc-jest/src/resolver");

const SFDX_LWC_JEST = path.dirname(
  require.resolve("@salesforce/sfdx-lwc-jest/package.json")
);
const ENGINE = require.resolve("@lwc/engine-dom/dist/index.cjs", {
  paths: [SFDX_LWC_JEST]
});

module.exports = function resolve(request, options) {
  if (request === "lwc") {
    return ENGINE;
  }
  return sfdxLwcResolver(request, options);
};
