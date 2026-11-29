/**
 * Who reads the Error Log (CORE-6.15, ADR 0030): everyone using Shoresh, through the Shoresh
 * Scheduler permission set, read only (Greg 2026-11-29: everyone using Shoresh). No other
 * permission set grants it, so a support code's detail never reaches an outside system's
 * connection, and nobody changes or deletes a log.
 */
const fs = require("fs");
const path = require("path");

const DIR = path.resolve(
  __dirname,
  "../../force-app/main/default/permissionsets"
);
const OBJECT = path.resolve(
  __dirname,
  "../../force-app/main/default/objects/ErrorLog__c/ErrorLog__c.object-meta.xml"
);

describe("the Error Log's readers", () => {
  // CORE-6.15
  it("only Shoresh Scheduler grants the Error Log (CORE-6.15), and only to read", () => {
    const granting = fs
      .readdirSync(DIR)
      .filter((f) =>
        fs.readFileSync(path.join(DIR, f), "utf8").includes("ErrorLog__c")
      );
    expect(granting).toEqual(["Shoresh_Scheduler.permissionset-meta.xml"]);
    const xml = fs.readFileSync(path.join(DIR, granting[0]), "utf8");
    const log = xml.match(
      /<objectPermissions>((?:(?!<\/objectPermissions>)[\s\S])*<object>ErrorLog__c<\/object>[\s\S]*?)<\/objectPermissions>/
    )[1];
    for (const allowed of [
      "allowCreate",
      "allowEdit",
      "allowDelete",
      "modifyAllRecords",
      "viewAllRecords"
    ]) {
      expect([allowed, log.includes(`<${allowed}>true`)]).toEqual([
        allowed,
        false
      ]);
    }
    expect(log).toContain("<allowRead>true</allowRead>");
    for (const field of ["Detail__c", "Person__c"]) {
      const grant = xml.match(
        new RegExp(
          `<fieldPermissions>\\s*<editable>(\\w+)</editable>\\s*<field>ErrorLog__c\\.${field}</field>\\s*<readable>(\\w+)</readable>`
        )
      );
      expect([field, grant && grant[1], grant && grant[2]]).toEqual([
        field,
        "false",
        "true"
      ]);
    }
    // The logs are written by Salesforce's Automated Process user: Public Read Only sharing lets
    // everyone the object is granted to see every one, with no View All.
    // Sending the event a log is written from takes Create on it (and Salesforce makes Create
    // need Read, which only lets one subscribe to what every scheduler can read in the log
    // anyway): Shoresh Scheduler grants those two only, so a person's code is kept.
    const event = xml.match(
      /<objectPermissions>((?:(?!<\/objectPermissions>)[\s\S])*<object>ErrorLogEvent__e<\/object>[\s\S]*?)<\/objectPermissions>/
    )[1];
    expect(event).toContain("<allowCreate>true</allowCreate>");
    expect(event).toContain("<allowRead>true</allowRead>");
    for (const allowed of [
      "allowEdit",
      "allowDelete",
      "modifyAllRecords",
      "viewAllRecords"
    ]) {
      expect([allowed, event.includes(`<${allowed}>true`)]).toEqual([
        allowed,
        false
      ]);
    }
    const object = fs.readFileSync(OBJECT, "utf8");
    expect(object).toContain("<sharingModel>Read</sharingModel>");
    // Nobody outside the camp's own Salesforce (a community or portal user) sees a log.
    expect(object).toContain(
      "<externalSharingModel>Private</externalSharingModel>"
    );
  });
});
