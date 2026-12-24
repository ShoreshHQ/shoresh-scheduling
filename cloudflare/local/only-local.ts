/**
 * Wrangler runs this before it builds the Worker, and says which command asked (WRANGLER_COMMAND).
 * Anything but running it on this computer stops here: going online is Greg's decision, so nothing
 * may be uploaded. The go-live step takes this out (README.md, "It can't go online by accident").
 */
const command = process.env["WRANGLER_COMMAND"];
if (command !== "dev") {
  console.error(
    `Stopped: "wrangler ${command ?? "(unknown)"}" is not allowed. This Worker isn't cleared to go online yet, so it runs on this computer only (npm run dev).`
  );
  process.exit(1);
}
