/**
 * The camp as the connector knows it whatever place it is in: whether this copy of the connector is
 * the camp's own, and what one action asks for ({ api, method, fields }). How that reaches the camp
 * is the place's (place.js).
 */
const fs = require("fs");
const path = require("path");
const { versionIn } = require("./common");
// Also handed on from here: the Salesforce address of an action, and the camp read.
const {
  QUERY,
  campOf,
  salesforceOf,
  salesforceSaid,
  address,
  webRequest
} = require("./place-salesforce");

/** "This copy of Shoresh's connector <can't do what>. Download it again from Settings in Shoresh." */
function downloadAgain(what) {
  return `This copy of Shoresh's connector ${what}. Download it again from Settings in Shoresh.`;
}

/** This copy's own version: its manifest.json, beside it in the download (none in the repo). */
function ownVersion(dir = __dirname) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"))
      .version;
  } catch {
    return null;
  }
}

/**
 * Why this copy can't be used with the camp, or null: it is older or newer than the camp's, so its
 * modules (the build engine among them) aren't the camp's screens' (API-1.156). Only the camp's own
 * copy works.
 */
function notCampsOwn(camp, own = ownVersion()) {
  const ours = versionIn(own);
  if (!camp.version || !ours) return null;
  const theirs = camp.version.split(".").map(Number);
  const mine = ours.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (mine[i] > theirs[i]) {
      return downloadAgain(
        `(${own}) is newer than your camp's Shoresh (${camp.version}) and works differently from its screens, so nothing was done`
      );
    }
    if (mine[i] < theirs[i]) {
      return downloadAgain(
        `(${own}) is older than your camp's Shoresh (${camp.version}), so nothing was done`
      );
    }
  }
  return null;
}

/** What a read sends: every input it declares, but what is used only on this computer. */
function queryFields(capability) {
  const declared = capability.inputSchema?.properties ?? {
    season: {},
    week: {}
  };
  const local = ["as_csv", ...(capability.localFields ?? [])];
  return Object.keys(declared).filter((field) => !local.includes(field));
}

/** What one action asks its place for, from the person's input: { api, method, fields }. */
function wanted(capability, input = {}) {
  const fields = {};
  if (capability.method === "GET") {
    for (const field of queryFields(capability)) {
      if (input[field]) fields[field] = input[field];
    }
    if (input.as_csv) fields.format = "csv";
  } else {
    for (const field of Object.keys(capability.inputSchema.properties)) {
      if (input[field] !== undefined) fields[field] = input[field];
    }
  }
  return { api: capability.api, method: capability.method, fields };
}

/** The web request for one action at its Salesforce address. */
function requestFor(capability, input, namespace = "") {
  return webRequest(wanted(capability, input), namespace);
}

module.exports = {
  QUERY,
  queryFields,
  campOf,
  salesforceOf,
  salesforceSaid,
  notCampsOwn,
  ownVersion,
  downloadAgain,
  address,
  wanted,
  requestFor
};
