// SCRATCH: counts, from the wrapper's log, which groups caught each mistake; lists the ones the
// old comparison caught that nothing kept or new did.
import fs from "node:fs";
const rows = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean).map((l) => {
  const [, groups, change] = l.split("\t");
  return { groups: Object.fromEntries(groups.trim().split(" ").map((g) => g.split("="))), change };
});
const caught = (r, g) => r.groups[g] === "FAIL";
const names = Object.keys(rows[0]?.groups || {});
console.log(`\n${rows.length} mistakes tried; caught by: ${names.map((n) => `${n} ${rows.filter((r) => caught(r, n)).length}`).join(", ")}`);
const gaps = rows.filter((r) => caught(r, "old") && !caught(r, "keep") && !caught(r, "new"));
console.log(`\n**Caught by old, by neither keep nor new: ${gaps.length}**\n`);
for (const r of gaps) console.log(`- ${r.change}`);
const both = rows.filter((r) => !caught(r, "old") && (caught(r, "new")));
console.log(`\n(caught by new but not old: ${both.length})`);
const none = rows.filter((r) => names.every((n) => !caught(r, n)));
console.log(`\n**Caught by none of the groups: ${none.length}**\n`);
for (const r of none) console.log(`- ${r.change}`);
