/**
 * One camp through both engines, compared byte for byte: the JavaScript engine's whole answer
 * (ruleChecks included: a port must count work the same way, rulebook/README.md "The run's
 * work") against the Rust engine's, through its WebAssembly door. Both are given the same
 * neutral camp (rulebook/js/adapter.js), as the rulebook's week cases are.
 */
import { generateWeek } from "c/engine";
import { engineInput, inSeason, neutralCamp } from "../js/adapter";
import { canonical } from "../js/canonical";

/** The JavaScript engine's answer, written as the door writes it. */
export function jsAnswer(neutral) {
  try {
    const result = inSeason(neutral, () => generateWeek(engineInput(neutral)));
    return canonical({ answer: JSON.parse(JSON.stringify(result)) });
  } catch (e) {
    return `threw: ${e && e.message}`;
  }
}

/**
 * Whether an item is an elective set placed on the week. Today's JavaScript engine tells by the
 * id's Salesforce shape (checks.js PLACED_ELECTIVE); the Rust door is told by the platform, as
 * `placed: true`. As the Rust rulebook runner does (bin/rulebook.rs with_placed_in), the harness
 * stands in for the platform: it marks those items going in and takes its marks off coming out.
 * Same test as grid.rs identity: an elective set is named by its id, or by its name with none.
 */
function shaped(item) {
  const named = item && item.kind === "E" ? item.id || item.name : null;
  return /^E:[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(`E:${named}`);
}

function eachItem(days, f) {
  for (const day of Array.isArray(days) ? days : []) {
    for (const item of (day && day.items) || []) {
      f(item);
    }
  }
}

/** The camp as the platform hands it to the Rust door: placed elective sets marked. */
export function withPlaced(neutral) {
  const camp = JSON.parse(JSON.stringify(neutral));
  for (const key of ["days", "imported"]) {
    eachItem(camp[key], (item) => {
      if (shaped(item)) {
        item.placed = true;
      }
    });
  }
  return camp;
}

/** The elective sets marked going in, by name (id, or name with none, as shaped reads it). */
function marksIn(camp) {
  const out = new Set();
  for (const key of ["days", "imported"]) {
    eachItem(camp[key], (item) => {
      if (item.placed === true) {
        out.add(item.id || item.name);
      }
    });
  }
  return out;
}

/**
 * The Rust engine's answer, as its door writes it, less the harness's own marks: only on the
 * elective sets marked going in, and only when the answer is already canonical, so the strip
 * never smooths over how the door writes. (A day's items are listed afresh in the answer, so a
 * mark is matched by the set it was on, not by its place in the list.)
 */
export function rustAnswer(engine, neutral) {
  const camp = withPlaced(neutral);
  let text;
  try {
    text = engine.ask({ call: "generate", camp });
  } catch (e) {
    return `trapped: ${e && e.message}`;
  }
  if (!text.includes('"placed":true')) {
    return text;
  }
  const reply = JSON.parse(text);
  if (canonical(reply) !== text) {
    return text;
  }
  const marked = marksIn(camp);
  eachItem(reply.answer && reply.answer.days, (item) => {
    if (
      shaped(item) &&
      item.placed === true &&
      marked.has(item.id || item.name)
    ) {
      delete item.placed;
    }
  });
  return canonical(reply);
}

/** Where two answers first part, with a little on each side, for the report. */
export function firstDifference(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i++;
  }
  const from = Math.max(0, i - 80);
  return `at character ${i}:\n  js:   …${a.slice(from, i + 80)}…\n  rust: …${b.slice(from, i + 80)}…`;
}

/** The neutral camp a seeded engine input stands for. */
export function neutralOf(input) {
  return neutralCamp(input);
}
