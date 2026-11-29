/**
 * The API's access pieces (repo ADR 0024 choice 8; docs/protocol/api.md API-4.4), checked from
 * the permission sets themselves: one per capability and direction, plain-English names, each
 * reaching only what its capability needs, and none able to delete.
 */
const fs = require("fs");
const path = require("path");

const DIR = path.resolve(
  __dirname,
  "../../force-app/main/default/permissionsets"
);

// The one web address each piece opens (API-4.8).
const WEB_CLASS = {
  Send_Divisions: "IncomingDivision",
  Send_Groups: "IncomingGroup",
  Send_Activities: "IncomingActivity",
  Send_Campers: "IncomingCamper",
  Send_Camper_Groups: "IncomingCamperGroup",
  Send_Elective_Choices: "IncomingCamperElectiveChoice",
  Send_Staff: "IncomingStaff",
  Read_Group_Schedules: "OutgoingGroupSchedule",
  Read_Activity_Schedules: "OutgoingActivitySchedule",
  Read_Electives_Offered: "OutgoingElectivesOffered",
  Read_Elective_Seats: "OutgoingElectiveSeats"
};

const PIECES = {
  Send_Divisions: ["Send divisions", "Division__c"],
  Send_Groups: ["Send groups", "Group__c"],
  Send_Activities: ["Send activities", "Activity__c"],
  Send_Campers: ["Send campers", "Camper__c"],
  Send_Camper_Groups: ["Send camper groups", "Preference__c"],
  Send_Elective_Choices: ["Send elective choices", "Preference__c"],
  Send_Staff: ["Send staff", "StaffMember__c"],
  Read_Group_Schedules: ["Read group schedules", null],
  Read_Activity_Schedules: ["Read activity schedules", null],
  Read_Electives_Offered: ["Read electives offered", null],
  Read_Elective_Seats: ["Read elective seats", null]
};

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`));
  return m ? m[1].trim() : null;
}

function read(name) {
  const xml = fs.readFileSync(
    path.join(DIR, `${name}.permissionset-meta.xml`),
    "utf8"
  );
  const blocks = (kind) =>
    [...xml.matchAll(new RegExp(`<${kind}>([\\s\\S]*?)</${kind}>`, "g"))].map(
      (m) => m[1]
    );
  return {
    xml,
    label: tag(xml, "label"),
    objects: blocks("objectPermissions").map((b) => ({
      object: tag(b, "object"),
      create: tag(b, "allowCreate") === "true",
      edit: tag(b, "allowEdit") === "true",
      del: tag(b, "allowDelete") === "true",
      all:
        tag(b, "viewAllRecords") === "true" ||
        tag(b, "modifyAllRecords") === "true"
    })),
    fields: blocks("fieldPermissions").map((b) => ({
      field: tag(b, "field"),
      editable: tag(b, "editable") === "true"
    }))
  };
}

describe("the API's access pieces", () => {
  // API-4.4
  it("has one permission set per capability and direction, named in plain English", () => {
    const onDisk = fs
      .readdirSync(DIR)
      .filter((f) => /^(Send|Read)_/.test(f))
      .map((f) => f.replace(".permissionset-meta.xml", ""))
      .sort();
    expect(onDisk).toEqual(Object.keys(PIECES).sort());
    for (const [name, [label]] of Object.entries(PIECES)) {
      expect([name, read(name).label]).toEqual([name, label]);
    }
  });

  // API-4.4
  it("lets a read piece change nothing and a send piece change only its one kind of record", () => {
    for (const [name, [, writes]] of Object.entries(PIECES)) {
      const set = read(name);
      const changed = set.objects
        .filter((o) => o.create || o.edit)
        .map((o) => o.object);
      expect([name, changed]).toEqual([name, writes ? [writes] : []]);
      const editableFields = set.fields
        .filter((f) => f.editable)
        .map((f) => f.field.split(".")[0]);
      expect([name, [...new Set(editableFields)]]).toEqual([
        name,
        writes ? [writes] : []
      ]);
    }
  });

  // API-4.4: nothing is deleted from outside, and no piece sees past sharing.
  it("lets no piece delete, or view or change all records", () => {
    for (const name of Object.keys(PIECES)) {
      const loose = read(name)
        .objects.filter((o) => o.del || o.all)
        .map((o) => o.object);
      expect([name, loose]).toEqual([name, []]);
    }
  });

  // API-4.4: no licence, so a camp can give it to an integration user.
  it("ties no piece to a licence", () => {
    for (const name of Object.keys(PIECES)) {
      expect([name, tag(read(name).xml, "license")]).toEqual([name, null]);
    }
  });

  it("keeps parent comments and hidden keys out of every piece", () => {
    for (const name of Object.keys(PIECES)) {
      const inside = read(name)
        .fields.map((f) => f.field)
        .filter((f) => /ParentComments__c|\.Key__c$/.test(f));
      expect([name, inside]).toEqual([name, []]);
    }
  });
  // API-4.8
  it("pieceOpensOnlyItsOneWebAddress: each piece opens its own class and no other", () => {
    for (const name of Object.keys(PIECES)) {
      const opened = [
        ...read(name).xml.matchAll(/<apexClass>\s*(\w+)\s*<\/apexClass>/g)
      ].map((m) => m[1]);
      expect([name, opened]).toEqual([name, [WEB_CLASS[name]]]);
    }
  });

  // API-4.7
  it("schedulerHoldsWhatEveryCapabilitySetGives: Shoresh Scheduler has every object and field access the capability sets give", () => {
    const scheduler = read("Shoresh_Scheduler");
    const objects = new Map(scheduler.objects.map((o) => [o.object, o]));
    const fields = new Map(scheduler.fields.map((f) => [f.field, f]));
    let checked = 0;
    for (const name of Object.keys(PIECES)) {
      const piece = read(name);
      checked += piece.objects.length + piece.fields.length;
      for (const o of piece.objects) {
        const has = objects.get(o.object);
        expect([name, o.object, !!has]).toEqual([name, o.object, true]);
        expect([name, o.object, has.create || !o.create]).toEqual([
          name,
          o.object,
          true
        ]);
        expect([name, o.object, has.edit || !o.edit]).toEqual([
          name,
          o.object,
          true
        ]);
      }
      for (const f of piece.fields) {
        const has = fields.get(f.field);
        expect([name, f.field, !!has && (has.editable || !f.editable)]).toEqual(
          [name, f.field, true]
        );
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  // API-4.10
  it("schedulerSeesEverySeason: Shoresh Scheduler sees and changes every season, and no piece does", () => {
    const all = (name) =>
      read(name)
        .objects.filter((o) => o.all)
        .map((o) => o.object);
    expect(all("Shoresh_Scheduler")).toEqual(["Season__c"]);
    const season = fs
      .readFileSync(
        path.join(DIR, "Shoresh_Scheduler.permissionset-meta.xml"),
        "utf8"
      )
      .match(
        /<objectPermissions>((?:(?!<\/objectPermissions>)[\s\S])*<object>Season__c<\/object>[\s\S]*?)<\/objectPermissions>/
      )[1];
    expect([
      tag(season, "viewAllRecords"),
      tag(season, "modifyAllRecords")
    ]).toEqual(["true", "true"]);
  });
});

// CI-5 (docs/ci-setup.md): no permission set Shoresh ships grants an org-wide power. User
// permissions (Modify All Data, View Setup, API Enabled...), custom settings, custom metadata,
// external credentials and data sources, flows, pages, email routing, presence statuses, agents
// and custom permissions reach past Shoresh's own records, as do View All Fields and View All or
// Modify All on an object; a reviewer reads any of them as a grant to justify. The one exception:
// Shoresh Scheduler's View All and Modify All on Season__c (a camp is the organization, so
// everyone with Shoresh sees every season; reviewer-notes.md, "Permission choices"). Each set is
// read from the folder, so a new or removed set is covered as it is.
describe("CI-5: no org-wide powers in a permission set", () => {
  const ORG_WIDE = [
    "userPermissions",
    "customSettingAccesses",
    "customMetadataTypeAccesses",
    "externalCredentialPrincipalAccesses",
    "externalDataSourceAccesses",
    "customPermissions",
    "flowAccesses",
    "pageAccesses",
    "emailRoutingAddressAccesses",
    "servicePresenceStatusAccesses",
    "agentAccesses"
  ];
  // Flags inside an object's access that reach every record or field of it.
  const ALL_OF_AN_OBJECT = [
    "viewAllRecords",
    "modifyAllRecords",
    "viewAllFields"
  ];
  // A future need goes here, by set and element (or set/flag/object), with its reason.
  const ALLOWED = {
    "Shoresh_Scheduler/viewAllRecords/Season__c":
      "a camp is the organization: everyone with Shoresh sees every season (product decision)",
    "Shoresh_Scheduler/modifyAllRecords/Season__c":
      "a camp is the organization: everyone with Shoresh changes every season (product decision)"
  };

  const grants = (sets) =>
    sets.flatMap(([name, xml]) => {
      const found = ORG_WIDE.filter((t) => new RegExp(`<${t}>`).test(xml)).map(
        (t) => `${name}/${t}`
      );
      for (const block of xml.match(
        /<objectPermissions>[\s\S]*?<\/objectPermissions>/g
      ) || []) {
        const object = tag(block, "object");
        for (const flag of ALL_OF_AN_OBJECT) {
          if (tag(block, flag) === "true")
            found.push(`${name}/${flag}/${object}`);
        }
      }
      return found.filter((key) => !(key in ALLOWED));
    });

  it("fails a set that grants one, unless it is allowed with a reason", () => {
    expect(
      grants([
        [
          "Example",
          "<PermissionSet><userPermissions><enabled>true</enabled><name>ViewSetup</name></userPermissions><customPermissions><enabled>true</enabled><name>X</name></customPermissions><flowAccesses><enabled>true</enabled><flow>F</flow></flowAccesses></PermissionSet>"
        ],
        ["Plain", "<PermissionSet><objectPermissions/></PermissionSet>"]
      ])
    ).toEqual([
      "Example/userPermissions",
      "Example/customPermissions",
      "Example/flowAccesses"
    ]);
    for (const reason of Object.values(ALLOWED)) {
      expect(reason).toMatch(/\S{3,}/);
    }
  });

  it("fails View All, Modify All or View All Fields on any object but Shoresh Scheduler's Season__c", () => {
    const objects = (name, object, flags) => [
      name,
      `<PermissionSet><objectPermissions><allowRead>true</allowRead>${flags}<object>${object}</object></objectPermissions></PermissionSet>`
    ];
    expect(
      grants([
        objects(
          "Shoresh_Scheduler",
          "Season__c",
          "<modifyAllRecords>true</modifyAllRecords><viewAllRecords>true</viewAllRecords>"
        ),
        objects(
          "Shoresh_Scheduler",
          "Week__c",
          "<viewAllRecords>true</viewAllRecords>"
        ),
        objects(
          "Send_Campers",
          "Season__c",
          "<modifyAllRecords>true</modifyAllRecords>"
        ),
        objects(
          "Send_Staff",
          "StaffMember__c",
          "<viewAllFields>true</viewAllFields>"
        ),
        objects(
          "Read_Group_Schedules",
          "Season__c",
          "<viewAllRecords>false</viewAllRecords>"
        )
      ])
    ).toEqual([
      "Shoresh_Scheduler/viewAllRecords/Week__c",
      "Send_Campers/modifyAllRecords/Season__c",
      "Send_Staff/viewAllFields/StaffMember__c"
    ]);
  });

  it("no permission set in this repository grants one", () => {
    const sets = fs
      .readdirSync(DIR)
      .filter((f) => f.endsWith(".permissionset-meta.xml"))
      .map((f) => [
        f.replace(".permissionset-meta.xml", ""),
        fs.readFileSync(path.join(DIR, f), "utf8")
      ]);
    expect(sets.length).toBeGreaterThan(0);
    expect(grants(sets)).toEqual([]);
  });
});
