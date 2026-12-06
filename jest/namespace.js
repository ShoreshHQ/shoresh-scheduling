/**
 * Test helpers for namespace-safe fixtures. Write fixtures with bare names, as today, and pass
 * every record a mocked Apex method returns through nsRecord(). In the normal Jest run it changes
 * nothing; in the namespaced run (npm run test:unit:namespaced) it renames `StartDate__c` to
 * `HereComesThe__StartDate__c`, which is what Salesforce sends in the namespaced package.
 *
 *   import { nsRecord, nsName } from "test-support/namespace";
 *   getSeasonSetup.mockResolvedValue(nsRecord(SETUP));
 *   expect(saved).toEqual(nsRecord([{ sobjectType: nsName("Week__c"), StartDate__c: "2026-06-29" }]));
 *
 * The prefix comes from c/schema, so the two can never disagree.
 */
import { NAMESPACE_PREFIX } from "c/schema";

const CUSTOM = /__(c|r)$/;

/** A bare custom name as the package has it: "Week__c" -> "HereComesThe__Week__c" when namespaced. */
export function nsName(name) {
  return CUSTOM.test(name) && !name.startsWith(NAMESPACE_PREFIX)
    ? NAMESPACE_PREFIX + name
    : name;
}

/**
 * A copy of a fixture (record, list, or anything holding them) with every custom key renamed by
 * nsName(), including child lists (Coverages__r) and parents (Program__r). Values stay as they
 * are, except `sobjectType`, which names an object.
 */
export function nsRecord(value) {
  if (Array.isArray(value)) {
    return value.map(nsRecord);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  const copy = {};
  for (const [key, inner] of Object.entries(value)) {
    copy[nsName(key)] =
      key === "sobjectType" && typeof inner === "string"
        ? nsName(inner)
        : nsRecord(inner);
  }
  return copy;
}

/**
 * A name a component sent, with the package's prefix taken off ("HereComesThe__Week__c" ->
 * "Week__c"). In the namespaced run a custom name without the prefix fails the test.
 */
export function bareName(name) {
  if (typeof name !== "string" || !NAMESPACE_PREFIX) {
    return name;
  }
  if (name.startsWith(NAMESPACE_PREFIX)) {
    return name.slice(NAMESPACE_PREFIX.length);
  }
  if (CUSTOM.test(name)) {
    throw new Error(`Sent without the package's prefix: ${name}`);
  }
  return name;
}

/**
 * What a component or engine sends (a save, an event's detail), with bare names again so a
 * test's expectations read the same in both runs. In the namespaced run every custom key and
 * `sobjectType` must carry the prefix: a bare one, or a field that came out undefined, fails
 * the test here. Functions and other values pass through.
 */
export function bareRecord(value) {
  if (Array.isArray(value)) {
    return value.map(bareRecord);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  const copy = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key === "undefined") {
      throw new Error("A field that doesn't exist was sent (undefined)");
    }
    const named =
      CUSTOM.test(key) ||
      (key === "sobjectType" &&
        typeof inner === "string" &&
        CUSTOM.test(inner));
    const checked = key === "sobjectType" ? inner : key;
    if (named && NAMESPACE_PREFIX && !checked.startsWith(NAMESPACE_PREFIX)) {
      throw new Error(`Sent without the package's prefix: ${checked}`);
    }
    copy[bareName(key)] =
      key === "sobjectType" && typeof inner === "string"
        ? bareName(inner)
        : bareRecord(inner);
  }
  return copy;
}

/**
 * A page address's own fields ({ c__preview: "schedules" }) as a managed package's are written:
 * with its namespace (HereComesThe__preview) in the namespaced run, unchanged in the normal one.
 */
export function nsAddress(state) {
  const copy = {};
  for (const [key, value] of Object.entries(state)) {
    copy[
      NAMESPACE_PREFIX && key.startsWith("c__")
        ? NAMESPACE_PREFIX + key.slice(3)
        : key
    ] = value;
  }
  return copy;
}
