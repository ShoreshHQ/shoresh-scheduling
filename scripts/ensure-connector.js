/**
 * Builds the connector's copy (the Connector static resource, not kept in git) for a script that
 * runs it, and stops the script if it can't be built or its version is behind (node
 * scripts/build-connect.js says which command to run). Used at the top of by-hand scripts.
 */
const path = require("path");
const { spawnSync } = require("child_process");

module.exports = function ensureConnector() {
  const built = spawnSync(
    process.execPath,
    [path.join(__dirname, "build-connect.js")],
    { stdio: ["ignore", "ignore", "inherit"] }
  );
  if (built.status !== 0) {
    throw new Error(
      "The connector's copy couldn't be built, so nothing was run."
    );
  }
};
