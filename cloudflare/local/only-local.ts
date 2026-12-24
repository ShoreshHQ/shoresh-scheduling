/**
 * Wrangler runs this before it builds the Worker, and says which command asked (WRANGLER_COMMAND).
 * Anything but running it on this computer stops here: there is no sign-in yet, so nothing may be
 * uploaded. The sign-in piece takes this out (README.md, "It can't go online by accident").
 */
const command = process.env["WRANGLER_COMMAND"];
if (command !== "dev") {
  console.error(
    `Stopped: "wrangler ${command ?? "(unknown)"}" is not allowed. This Worker has no sign-in yet, so it runs on this computer only (npm run dev).`
  );
  process.exit(1);
}
