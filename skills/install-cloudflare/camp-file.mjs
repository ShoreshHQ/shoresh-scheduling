/**
 * Looks at a camp file before an update (deploy-camp.sh): whole and unchanged, saved today or not,
 * and how much it holds. With two, says whether every record in them is the same (update.md). It
 * prints counts only, never a name from the camp: an agent reads this.
 *
 *   node camp-file.mjs <file>
 *   node camp-file.mjs <before> <after>   ends 0 the same, 1 not, or one isn't a sound camp file
 *
 * Prints three lines and ends 0: the file's print, "today" or "older", and what it holds. Ends 1 with
 * the reason when it isn't a sound camp file. The print is the one Shoresh puts in the file
 * (cloudflare/app/door/camp-file.ts); that file's tests run this on a real one.
 */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const no = (why) => {
  throw new Error(why);
};
const day = (date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
const counted = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/**
 * Of the file at `file`: its print, whether it was saved today, and what it holds in counts. Throws
 * the reason when it isn't a sound camp file.
 */
export function lookAt(file) {
  let text, changed;
  try {
    text = readFileSync(file, "utf8");
    changed = statSync(file).mtime;
  } catch {
    no("there is no file there that can be read.");
  }
  let kept;
  try {
    kept = JSON.parse(text);
  } catch {
    no("that file is cut off, or isn't a camp file.");
  }
  const { format, form, print, camp, rows } = kept ?? {};
  if (format !== "camp-file") {
    no("that isn't a camp file Shoresh saved.");
  }
  const printed = createHash("sha256")
    .update(JSON.stringify([form, camp, rows]))
    .digest("hex");
  if (print !== printed || !Array.isArray(rows)) {
    no("that camp file is cut off or has been changed.");
  }
  // Anyone can make a file with a print that fits: only counts of lists are printed, so that nothing
  // written in it reaches whoever reads this.
  if (
    camp !== null &&
    !(Array.isArray(camp?.seasons) && Array.isArray(camp.schedules))
  ) {
    no("that isn't a camp file Shoresh saved.");
  }
  // Both: a copy made today of an older file keeps the older day in its name.
  const today = day(new Date());
  const isToday = path.basename(file).includes(today) && day(changed) === today;
  const holds =
    camp === null
      ? "a camp nothing has been saved in yet"
      : [
          counted(camp.seasons.length, "season"),
          counted(camp.schedules.length, "week") + " of schedules",
          counted(
            rows.filter((row) => row?.kind === "campers").length,
            "camper"
          )
        ].join(", ");
  return { print, when: isToday ? "today" : "older", holds, form, kept };
}

/** Whether two sound camp files hold the same, and the counts of what differs. */
export function compare(before, after) {
  const [one, two] = [before, after].map((file) => lookAt(file));
  const records = ({ kept }) =>
    new Map(
      kept.rows.map((row) => [
        JSON.stringify([row?.kind, row?.id]),
        JSON.stringify(row)
      ])
    );
  if (one.print === two.print) {
    return {
      same: true,
      said: `SAME: both hold ${one.holds}, and all ${counted(one.kept.rows.length, "record")} are the same.`
    };
  }
  const camp =
    JSON.stringify(one.kept.camp) === JSON.stringify(two.kept.camp)
      ? "the same"
      : "different";
  // Every record may be written another way, so counting changed ones would read as damage.
  if (one.form !== two.form) {
    return {
      same: false,
      said: `NOT THE SAME: they were saved by two forms of Shoresh, so they can't be compared record by record. The first holds ${one.holds}; the second ${two.holds}.`
    };
  }
  const [first, second] = [records(one), records(two)];
  const twice = [one, two].reduce(
    (n, file, at) => n + file.kept.rows.length - [first, second][at].size,
    0
  );
  const shared = [...first.keys()].filter((key) => second.has(key));
  const changed = shared.filter((key) => first.get(key) !== second.get(key));
  const counts = [
    changed.length,
    first.size - shared.length,
    second.size - shared.length
  ];
  const isOrder = counts.every((n) => n === 0) && camp === "the same";
  const doubled = twice
    ? ` ${counted(twice, "record is", "records are")} held twice.`
    : isOrder
      ? " Only their order differs."
      : "";
  return {
    same: false,
    said: `NOT THE SAME: ${counted(counts[0], "record")} changed, ${counts[1]} only in the first, ${counts[2]} only in the second; seasons and schedules are ${camp}.${doubled}`
  };
}

// Real paths: through a linked folder the two are spelled differently, and it would end 0 unlooked.
const ran = process.argv[1];
if (ran && realpathSync(ran) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const [file = "", second] = process.argv.slice(2);
    if (second === undefined) {
      const { print, when, holds } = lookAt(file);
      console.log([print, when, holds].join("\n"));
    } else {
      const { same, said } = compare(file, second);
      console.log(said);
      process.exitCode = same ? 0 : 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
