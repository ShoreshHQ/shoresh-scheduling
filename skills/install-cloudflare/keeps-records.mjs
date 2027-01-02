/**
 * Refuses a cloudflare/wrangler.jsonc whose upload would delete, move or rename where the camp's
 * records are (lib.sh, check_settings). Cloudflare's `exports` and `migrations`:
 * https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/
 *
 *   node keeps-records.mjs <wrangler.jsonc>
 *
 * Ends 0 when they stay, 1 with the line that wouldn't keep them.
 */
import { readFileSync } from "node:fs";

const text = readFileSync(process.argv[2], "utf8");
// Comments and trailing commas out, strings left as they are, and every line kept where it was.
const bare = text
  .replace(
    /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (all, string) => string ?? all.replace(/[^\n]/g, " ")
  )
  .replace(
    /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g,
    (all, string) => string ?? " "
  );

/** Stops, naming the first line at or after `section` that holds `word`. */
const refuse = (section, word = section) => {
  const lines = bare.split("\n");
  const from = Math.max(
    lines.findIndex((line) => line.includes(`"${section}"`)),
    0
  );
  const found = lines.findIndex(
    (line, at) => at >= from && line.includes(`"${word}"`)
  );
  const at = found === -1 ? from : found;
  console.log(
    `cloudflare/wrangler.jsonc line ${at + 1} (${lines[at].trim()}) would not keep the camp's records.`
  );
  process.exit(1);
};

let config;
try {
  config = JSON.parse(bare);
} catch {
  console.log(
    "cloudflare/wrangler.jsonc line 1 on can't be read, so it can't be told that the camp's records stay."
  );
  process.exit(1);
}

const bindings = config.durable_objects?.bindings ?? [];
const camp = bindings.filter((one) => one.name === "CAMP");
if (
  camp.length !== 1 ||
  camp[0].class_name !== "Camp" ||
  "script_name" in camp[0]
) {
  refuse("durable_objects", "CAMP");
}

// None at all is as bad as an empty one: wrangler sends the same for both.
const exported = config.exports ?? {};
const { state = "created", type, storage } = exported.Camp ?? {};
if (state !== "created" || type !== "durable-object" || storage !== "sqlite") {
  refuse("exports", "Camp");
}
// Any other entry with a state is a class being deleted, renamed or moved.
for (const [name, one] of Object.entries(exported)) {
  if ((one?.state ?? "created") !== "created") {
    refuse("exports", name);
  }
}

for (const step of config.migrations ?? []) {
  for (const key of Object.keys(step)) {
    if (key !== "tag" && key !== "new_sqlite_classes") {
      refuse("migrations", key);
    }
  }
}
