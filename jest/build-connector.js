// Jest's global setup: builds the connector's copy (the Connector static resource, not kept in git)
// once for the whole run, before any worker starts. Several suites read it: the connector's own
// tests, the screens' that run the engine copy in Node. `connect/__tests__/build.test.js` is where
// a version that is behind the build fails, so a test run can go on while a change is being made.
const { build } = require("../scripts/build-connect");

module.exports = async () => {
  require("../skills/helper-brief/in-turn"); // refused outside a turn
  await build();
};
