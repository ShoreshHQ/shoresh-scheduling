/**
 * What wrangler said about an upload or a delete, fit to show (lib.sh, `change`): an agent reads it
 * and may pass it on. Account ids, email addresses and sign-in tags are left out, and every line is
 * marked as wrangler's, so that none reads as a line of the script's own.
 */
import { readFileSync } from "node:fs";

const said = readFileSync(0, "utf8")
  // Colours first, then every other control character but the new line.
  .replace(/\u001b\[[0-9;]*m/g, "")
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ")
  .replace(/[^\s<>"'=:/]+@[^\s<>"']+/g, "(an email address)")
  .replace(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/gi, "(a sign-in tag)")
  .replace(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi, "(an id)");
for (const line of said.split("\n")) {
  if (line.trim() !== "") {
    console.log(`  wrangler: ${line}`);
  }
}
