#!/usr/bin/env node
/**
 * The screen's advice stays the screen's (rule CI-9, docs/ci-setup.md; docs/protocol/api.md
 * API-1.105). A refusal an AI hears says what is wrong and never "Reload the page": an AI has no
 * page, and a smaller AI reads advice as an instruction and repairs things itself, unasked. One
 * class voices a refusal for whoever is listening (AgentRefusal: withFix, say, reload, reloadOr,
 * wasNotSaved), and the door that answers says who that is (AgentRefusal.forAgent, set for the
 * request by AgentRequest, IncomingDoors and OutgoingDoors). Two sweeps found refusals that said
 * the reload advice in raw words, to an AI too (73a3f746, 75790b3a); this stops the next one.
 *
 * Fails on, in any Apex class or trigger under force-app that is not a test (`@IsTest`):
 * - the word "reload" (any case, "Reloaded" too) or "refresh the page" in a string, outside
 *   AgentRefusal.cls: the word alone, so advice split across strings ('Reload ' + 'the page.') or
 *   reworded ('Reload to try again') is found too;
 * - `AgentRefusal.forAgent` written anywhere but AgentRefusal.cls and the doors.
 * Comments never count. Tests may say and set both: they prove the sentences.
 *
 * Usage: node scripts/refusal-advice.js   (exit 1, listing each one, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");
const { lexApex } = require("./namespace-safety");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = "force-app";
// The one class that says the reload advice, and the doors that say who is listening.
const VOICE = "AgentRefusal";
const DOORS = new Set([
  VOICE,
  "AgentRequest",
  "IncomingDoors",
  "OutgoingDoors"
]);
const ADVICE = /\breload|\brefresh the page/i;
const LISTENER = /\bAgentRefusal\s*\.\s*forAgent\b/gi;
// A test class: @IsTest (any case, with or without its options) before its first word "class".
const isTestClass = (code) => /@IsTest\b/i.test(code.split(/\bclass\b/i)[0]);

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  // In name order, so every machine lists them the same way.
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
}

/** Each hit as { line, why } in one Apex file (name: the class or trigger's name). */
function scanApex(source, name) {
  const { code, strings } = lexApex(source);
  if (isTestClass(code)) return [];
  const hits = [];
  if (name !== VOICE) {
    for (const s of strings) {
      if (ADVICE.test(s.text)) {
        hits.push({
          line: s.line,
          why: `says "${s.text.match(ADVICE)[0]}" itself: use AgentRefusal.reload`
        });
      }
    }
  }
  if (!DOORS.has(name)) {
    for (const m of code.matchAll(LISTENER)) {
      hits.push({
        line: code.slice(0, m.index).split("\n").length,
        why: "names who is listening, which only a door may: use AgentRefusal.withFix or say"
      });
    }
  }
  return hits.sort((a, b) => a.line - b.line);
}

/** [{ file, line, why }] for every hit under force-app. */
function check(root = ROOT) {
  return walk(path.join(root, SOURCE))
    .filter((full) => /\.(cls|trigger)$/.test(full))
    .flatMap((full) => {
      const file = path.relative(root, full).split(path.sep).join("/");
      const name = path.basename(full).replace(/\.(cls|trigger)$/, "");
      return scanApex(fs.readFileSync(full, "utf8"), name).map((hit) => ({
        file,
        ...hit
      }));
    });
}

function main() {
  const hits = check();
  if (hits.length) {
    console.error(
      'Refusal advice check failed (CI-9): an AI has no page, so only AgentRefusal says the screen\'s "Reload the page", and only a door says who is listening (API-1.105).'
    );
    for (const { file, line, why } of hits) {
      console.error(`  ${file}:${line}  ${why}`);
    }
    return 1;
  }
  console.log(
    "Refusal advice check passed: only AgentRefusal says the screen's reload advice, and only the doors say who is listening."
  );
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { check, scanApex, main };
