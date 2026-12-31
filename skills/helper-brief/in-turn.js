// Tests take turns on this Mac, one run at a time across all sessions (VENTURE-RULES.md). Loading
// this refuses a run that isn't inside a turn, and the lock script says how to get one. Jest loads
// it from jest/build-connector.js, Node's test runner from cloudflare/package.json and test/limit.ts.
const { execFileSync } = require("child_process");
const path = require("path");

// GitHub is never affected (and its Windows machines are not asked to find bash).
if (!process.env.CI) {
  try {
    execFileSync("bash", [path.join(__dirname, "heavy-lock.sh"), "mine"], {
      stdio: "inherit"
    });
  } catch {
    process.exit(1);
  }
}
