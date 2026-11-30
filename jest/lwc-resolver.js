/**
 * Jest resolver for every run: sfdx-lwc-jest's own, except that `lwc` is LWC 9's CommonJS build.
 *
 * sfdx-lwc-jest 8.0.0 answers `lwc` with `require.resolve("@lwc/engine-dom")`, which from LWC 9 on
 * is the ES module build (`dist/index.js`, `"type": "module"`); Jest can't load it, so every
 * component's test fails to start ("Unexpected token 'export'"). @lwc/jest-resolver, which the
 * same preset uses for everything else, already answers `lwc` with `dist/index.cjs`; this does the
 * same. Reported upstream (salesforce/sfdx-lwc-jest #528, fix in #529): remove this file once a
 * release resolves `lwc` itself.
 */
const sfdxLwcResolver = require("@salesforce/sfdx-lwc-jest/src/resolver");

module.exports = function resolve(request, options) {
  if (request === "lwc") {
    return require.resolve("@lwc/engine-dom/dist/index.cjs");
  }
  return sfdxLwcResolver(request, options);
};
