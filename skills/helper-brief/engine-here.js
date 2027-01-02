// Called where a test opens the built engine: throws, with the command that builds it, when the file
// is missing or was built from other core sources (engine.sh check). GitHub is never affected.
const { spawnSync } = require("child_process");
const path = require("path");

module.exports = (file) => {
  if (process.env.CI) return;
  const out = spawnSync(
    "bash",
    [path.join(__dirname, "engine.sh"), "check", file],
    { encoding: "utf8" }
  );
  if (out.status === 1) throw new Error(out.stderr.trim());
};
