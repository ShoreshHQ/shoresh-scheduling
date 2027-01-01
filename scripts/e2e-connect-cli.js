/**
 * One command of the shipped connector for scripts/e2e-connect.js, with the files it makes put in a
 * folder of the check's own: the command line itself saves into the person's Downloads.
 *
 * Started by itself (node e2e-connect-cli.js <shipped> <folder> <command...>), it is that command.
 */
const path = require("path");
const { spawnSync } = require("child_process");

/** Runs one command of the connector in `shipped`; what it makes lands in `folder`. */
function command(
  shipped,
  folder,
  args,
  { env = process.env, timeout = 10 * 60 * 1000 } = {}
) {
  const run = spawnSync(
    process.execPath,
    [__filename, shipped, folder, ...args],
    {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env,
      timeout
    }
  );
  return { code: run.status, out: run.stdout, err: run.stderr };
}

module.exports = { command };

if (require.main === module) {
  const [shipped, folder, ...args] = process.argv.slice(2);
  const { main } = require(path.join(shipped, "cli.js"));
  const { call } = require(path.join(shipped, "client.js"));
  main(
    args,
    process.env,
    process.stdout,
    process.stderr,
    (name, input, options) => call(name, input, { ...options, folder })
  ).then((code) => {
    process.exitCode = code;
  });
}
