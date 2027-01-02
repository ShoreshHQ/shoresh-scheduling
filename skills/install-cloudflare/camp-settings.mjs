/**
 * Reads wrangler's answer about the live version (on stdin) and says, for each setting Shoresh needs
 * to let anyone in, whether it is there and has the right shape (cloudflare/src/settings.ts, whose
 * test runs this). It never prints a value: one is the owner's email.
 *
 * Ends 0: all three are good and GO_BACK is not on. 2: the person has something to do.
 */
import { readFileSync } from "node:fs";

const all = readFileSync(0, "utf8");
const live = JSON.parse(all.slice(all.indexOf("{"), all.lastIndexOf("}") + 1));
const bound = (name) =>
  live.resources.bindings.find((one) => one.name === name);

const SHAPES = {
  ACCESS_TEAM_DOMAIN: /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/,
  ACCESS_AUD: /^[0-9a-f]{64}$/,
  OWNER_EMAIL: /^[^\s@,;*?<>]+@[^\s@,;*?<>]+\.[^\s@,;*?<>]+$/
};

let isLeft = false;
for (const [name, shape] of Object.entries(SHAPES)) {
  const one = bound(name);
  let said = "ok    " + name;
  if (one === undefined) {
    said = "MISSING  " + name;
  } else if (one.type !== "plain_text") {
    said =
      "HIDDEN   " + name + ": added as a secret, so its shape can't be read";
  } else if (!shape.test(one.text)) {
    said = "WRONG    " + name + ": not the shape Shoresh takes";
  }
  isLeft ||= !said.startsWith("ok");
  console.log(said);
}
const goBack = bound("GO_BACK");
if (
  goBack !== undefined &&
  (goBack.type !== "plain_text" || goBack.text === "on")
) {
  isLeft = true;
  console.log(
    "ON       GO_BACK: the camp can be put back. Delete it once that is done."
  );
}
process.exit(isLeft ? 2 : 0);
