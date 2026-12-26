/**
 * Puts the Jest parts' coverage back together and holds it to jest.config.js's own limits
 * (docs/ci-setup.md, "Engine branch coverage"). Each part measures only the files it ran and its
 * report would fail the limits alone, so the parts save their coverage (coverage-final.json) and
 * this runs once on all of it, with the limits read from jest.config.js, not copied.
 *
 *   node scripts/ci-coverage-merge.js <folder with each part's coverage-final.json, at any depth>
 *
 * Prints the same text table and summary the one-job run printed, then every limit that is not met
 * the way Jest words it, and exits 1 when there is one. A folder with no coverage at all fails.
 */
const fs = require("fs");
const path = require("path");
const libCoverage = require("istanbul-lib-coverage");
const libReport = require("istanbul-lib-report");
const reports = require("istanbul-reports");

const ROOT = path.resolve(__dirname, "..");

function findCoverageFiles(folder) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "coverage-final.json") found.push(full);
    }
  };
  walk(folder);
  return found.sort();
}

/** The parts' coverage as one map; the same file in two parts adds up. */
function merge(files) {
  const map = libCoverage.createCoverageMap({});
  for (const file of files)
    map.merge(JSON.parse(fs.readFileSync(file, "utf8")));
  return map;
}

/**
 * Jest's own rule for a threshold keyed by a folder: every file under it, together, must reach each
 * number. Anything but a folder is refused rather than quietly left unchecked.
 * @returns {string[]} one line per limit not met, in Jest's words
 */
function unmet(map, thresholds, root = ROOT) {
  const lines = [];
  for (const [key, limits] of Object.entries(thresholds)) {
    if (key === "global" || /[*?{]/.test(key)) {
      throw new Error(
        `ci-coverage-merge.js can hold folders only; "${key}" is not one.`
      );
    }
    // Where the folder is on the machine that measured it is not where it is here, so it is found by
    // its path from the repository root.
    const inFolder =
      "/" +
      path.relative(root, path.resolve(root, key)).split(path.sep).join("/") +
      "/";
    const inside = libCoverage.createCoverageMap({});
    for (const file of map.files()) {
      if (file.split(path.sep).join("/").includes(inFolder)) {
        inside.addFileCoverage(map.fileCoverageFor(file));
      }
    }
    if (inside.files().length === 0) {
      lines.push(`Jest: Coverage data for ${key} was not found.`);
      continue;
    }
    const summary = inside.getCoverageSummary();
    for (const [kind, limit] of Object.entries(limits)) {
      if (limit < 0) {
        // Jest's own meaning of a negative limit: at most that many uncovered.
        const uncovered = summary[kind].total - summary[kind].covered;
        if (uncovered > -limit) {
          lines.push(
            `Jest: "${key}" coverage threshold for ${kind} (${-limit} unmet) not met: ${uncovered} unmet`
          );
        }
        continue;
      }
      const actual = summary[kind].pct;
      if (actual < limit) {
        lines.push(
          `Jest: "${key}" coverage threshold for ${kind} (${limit}%) not met: ${actual}%`
        );
      }
    }
  }
  return lines;
}

function main(folder, out = console) {
  const files = findCoverageFiles(folder);
  if (files.length === 0) {
    out.log(
      `::error::No coverage-final.json under ${folder}: nothing was measured.`
    );
    return 1;
  }
  const map = merge(files);
  if (map.files().length === 0) {
    out.log(
      "::error::The parts' coverage holds no file: nothing was measured."
    );
    return 1;
  }
  out.log(`Coverage of ${files.length} parts, put together.`);
  const context = libReport.createContext({
    dir: path.join(folder, "merged"),
    coverageMap: map,
    defaultSummarizer: "pkg"
  });
  for (const name of ["text", "text-summary"])
    reports.create(name).execute(context);
  // jest.config.js's `coverageThreshold` is the one place the limits are written.
  const { coverageThreshold } = require(path.join(ROOT, "jest.config.js"));
  const lines = unmet(map, coverageThreshold || {});
  for (const line of lines) out.log(`::error::${line}`);
  if (lines.length === 0) {
    out.log(
      `Every coverage limit in jest.config.js is met (${Object.keys(coverageThreshold).length} folders).`
    );
  }
  return lines.length === 0 ? 0 : 1;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv[2]);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { findCoverageFiles, merge, unmet, main };
