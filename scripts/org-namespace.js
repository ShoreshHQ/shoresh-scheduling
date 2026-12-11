/**
 * The test org's namespace, and the names and addresses our by-hand tools build from it, so they
 * work whether the org was made with the package's namespace (`HereComesThe`) or without it.
 *
 * In an org with the namespace, Salesforce names our things with it: the API reads
 * `HereComesThe__Camp__c` (Apex code in the org still resolves `Camp__c` itself), the tab is
 * `/lightning/n/HereComesThe__Camp_Setup`, the actions answer at
 * `/services/apexrest/HereComesThe/v1/...`, a page address's fields are `HereComesThe__camp`
 * (`c__camp` without it), and our components may be drawn as `<herecomesthe-week-editor>` (a managed install) or
 * `<c-week-editor>` (an unpackaged deploy: only the tab's own component carries the namespace).
 * The namespace is read from the org itself, never guessed from sfdx-project.json.
 */
const { spawnSync } = require("child_process");

const SUFFIX = /__(c|r|mdt|e|Share|History|x|b)$/;

/**
 * The org's namespace ("HereComesThe"), or "" for an org made without one. Throws when the org
 * can't be asked: a tool must not guess and then read or write the wrong names.
 */
function orgNamespace(org, run = spawnSync) {
  const out = run(
    "sf",
    [
      "data",
      "query",
      "--query",
      "SELECT NamespacePrefix FROM Organization",
      "--target-org",
      org,
      "--json"
    ],
    { encoding: "utf8", env: { ...process.env, SF_DISABLE_AUTOUPDATE: "true" } }
  );
  let said;
  try {
    said = JSON.parse(out.stdout || "");
  } catch {
    said = null;
  }
  const records = said && said.result && said.result.records;
  if (!Array.isArray(records) || records.length !== 1) {
    throw new Error(
      `Could not read the test org's namespace: ${(said && said.message) || out.stderr || "no answer"}`
    );
  }
  return records[0].NamespacePrefix || "";
}

/** A custom name without a namespace yet (`Season__c`, `Program__r`, `Season__Share`). */
function isBareCustomName(word) {
  if (!SUFFIX.test(word)) return false;
  const local = word.replace(SUFFIX, "");
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(local) && !local.includes("__");
}

/**
 * A SOQL query as the API needs it in this org: every custom object, field and relationship
 * name given the namespace (`Program__r.Season__r.Name` -> `HereComesThe__Program__r.
 * HereComesThe__Season__r.Name`). Text inside quotes and names that already carry a namespace
 * are left alone. Without a namespace the query is returned as it is.
 */
function withNamespace(soql, namespace) {
  if (!namespace) return soql;
  return soql
    .split(/('(?:\\.|[^'\\])*')/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/[A-Za-z][A-Za-z0-9_]*/g, (word) =>
            isBareCustomName(word) ? `${namespace}__${word}` : word
          )
    )
    .join("");
}

/** A name with the org's namespace taken off (`HereComesThe__Notes__c` -> `Notes__c`). */
function bareName(name, namespace) {
  const own = `${namespace}__`;
  return namespace &&
    typeof name === "string" &&
    name.startsWith(own) &&
    isBareCustomName(name.slice(own.length))
    ? name.slice(own.length)
    : name;
}

/**
 * Query records with the namespace taken off their names (`HereComesThe__StartDate__c` ->
 * `StartDate__c`, in parent records too), so a tool reads them by the same bare names either way.
 */
function withoutNamespace(records, namespace) {
  if (!namespace) return records;
  const strip = (value) => {
    if (Array.isArray(value)) return value.map(strip);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        bareName(key, namespace),
        strip(v)
      ])
    );
  };
  return strip(records);
}

/**
 * The Shoresh Scheduling tab's address, with page-address fields named as Salesforce asks (the namespace's,
 * or `c__` without one; the screens read either, ADR 0009): tabPath("", { camp: "a01" }) is
 * `/lightning/n/Camp_Setup?c__camp=a01`.
 */
function tabPath(namespace, fields = {}) {
  const field = namespace ? `${namespace}__` : "c__";
  const query = Object.entries(fields)
    .map(([k, v]) => `${field}${k}=${encodeURIComponent(v)}`)
    .join("&");
  return `/lightning/n/${namespace ? `${namespace}__` : ""}Camp_Setup${query ? `?${query}` : ""}`;
}

/** An action's address: `/services/apexrest/[<namespace>/]v1/<api>` (ADR 0024). */
function restPath(namespace, api) {
  return `/services/apexrest/${namespace ? `${namespace}/` : ""}v1/${api}`;
}

/** What our components' tags start with in this org: "c", or the namespace in lower case. */
function tagPrefix(namespace) {
  return namespace ? namespace.toLowerCase() : "c";
}

/**
 * A CSS selector with each of our components' tags matching however the org draws it
 * (`c-list-import input` -> `:is(c-list-import, herecomesthe-list-import) input`). An org made
 * with the namespace draws the tab's own component under it, but (seen 2026-12-08 in the test org,
 * an unpackaged source deploy) every component inside it as `c-...`; a managed install may draw
 * them all as `<herecomesthe-...>` (Salesforce's "Use Components From a Managed Package"). So
 * both are matched, and a screen check never needs to know which one it is looking at. Quoted text
 * (an attribute's value) is left alone; without a namespace the selector is returned as it is.
 *
 * Self-contained (no outside names), so it can also be sent into a page as source text
 * (`ownTagsFor.toString()`).
 * @param {string} selector
 * @param {string} prefix what a namespaced tag starts with ("herecomesthe"), or "c" / "" for none
 */
function ownTagsFor(selector, prefix) {
  if (!prefix || prefix === "c") return selector;
  return selector
    .split(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(
            /(^|[^\w-])c-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?![\w-])/g,
            (all, before, name) => `${before}:is(c-${name}, ${prefix}-${name})`
          )
    )
    .join("");
}

function ownTags(selector, namespace) {
  return ownTagsFor(selector, namespace ? tagPrefix(namespace) : "");
}

/**
 * Is this tag (any case, as `tagName` says it) our component `name` ("editable-table"), drawn
 * `c-editable-table` or `herecomesthe-editable-table`? Self-contained, like ownTagsFor.
 */
function isOwnTag(tagName, name, prefix) {
  const tag = String(tagName).toLowerCase();
  return tag === `c-${name}` || (!!prefix && tag === `${prefix}-${name}`);
}

module.exports = {
  orgNamespace,
  withNamespace,
  withoutNamespace,
  bareName,
  tabPath,
  restPath,
  tagPrefix,
  ownTags,
  ownTagsFor,
  isOwnTag
};
