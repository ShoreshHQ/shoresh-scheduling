/**
 * Wrangler runs this before each build of the Worker, and says which command asked
 * (WRANGLER_COMMAND). Only the build local/server.ts asks for goes on: it runs the Worker on this
 * computer, and says so in STARTED_BY. Every other build stops here, `wrangler dev` typed by hand
 * included, since wrangler doesn't tell this whether `--remote` (which uploads) came with it. The
 * sign-in piece takes this out (README.md, "It can't go online by accident").
 */
const command = process.env["WRANGLER_COMMAND"];
if (command !== "dev" || process.env["STARTED_BY"] !== "local/server.ts") {
  console.error(
    `Stopped: "wrangler ${command ?? "(unknown)"}" is not allowed. This Worker has no sign-in yet, so it runs on this computer only: use npm run dev.`
  );
  process.exit(1);
}
