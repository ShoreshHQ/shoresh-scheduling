/**
 * A week as the rulebook compares it, byte for byte (rulebook/README.md, "What is compared"):
 * the engine's whole answer except ruleChecks (a count of the work done, not something a camp
 * sees), with every object's keys in sorted order, as JSON with no spaces.
 */
export const NOT_COMPARED = ["ruleChecks"];

function sorted(value) {
  if (Array.isArray(value)) {
    return value.map(sorted);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) {
      out[key] = sorted(value[key]);
    }
  }
  return out;
}

/** The compared part of a result, keys sorted (what a case's `week` holds). */
export function comparedWeek(result) {
  const copy = { ...result };
  for (const key of NOT_COMPARED) {
    delete copy[key];
  }
  return sorted(JSON.parse(JSON.stringify(copy)));
}

/** The bytes compared. */
export function canonical(week) {
  return JSON.stringify(sorted(week));
}
