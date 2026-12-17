/**
 * The harvest's stand-in for c/terms: buildTerms remembers the camp words it was built from, so a
 * harvested case can carry the words themselves instead of the built object.
 */
import * as real from "../../force-app/main/default/lwc/terms/terms";

export * from "../../force-app/main/default/lwc/terms/terms";

export function buildTerms(labels) {
  const terms = real.buildTerms(labels);
  Object.defineProperty(terms, "__words", {
    value: JSON.parse(JSON.stringify(labels || [])),
    enumerable: false
  });
  return terms;
}
