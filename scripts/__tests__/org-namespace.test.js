const {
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
} = require("../org-namespace");

const answering =
  (stdout, stderr = "") =>
  () => ({ stdout, stderr });

describe("org-namespace", () => {
  it("reads the org's namespace from Salesforce, or none", () => {
    expect(
      orgNamespace(
        "the-org",
        answering(
          JSON.stringify({
            result: { records: [{ NamespacePrefix: "HereComesThe" }] }
          })
        )
      )
    ).toBe("HereComesThe");
    expect(
      orgNamespace(
        "the-org",
        answering(
          JSON.stringify({ result: { records: [{ NamespacePrefix: null }] } })
        )
      )
    ).toBe("");
  });

  it("asks the named org, and stops rather than guess when it can't be asked", () => {
    let asked;
    const run = (cmd, args) => {
      asked = args;
      return { stdout: JSON.stringify({ message: "expired" }), stderr: "" };
    };
    expect(() => orgNamespace("the-org", run)).toThrow(/namespace: expired/);
    expect(asked).toEqual(expect.arrayContaining(["--target-org", "the-org"]));
    expect(() =>
      orgNamespace("the-org", answering("not json", "no login"))
    ).toThrow(/no login/);
  });

  it("gives every custom name in a query the namespace, paths and shares included", () => {
    expect(
      withNamespace(
        "SELECT Id, Status__c FROM Schedule__c WHERE Program__r.Season__r.Name = 'Summer' AND Week__r.Name = 'Week 1'",
        "HereComesThe"
      )
    ).toBe(
      "SELECT Id, HereComesThe__Status__c FROM HereComesThe__Schedule__c WHERE HereComesThe__Program__r.HereComesThe__Season__r.Name = 'Summer' AND HereComesThe__Week__r.Name = 'Week 1'"
    );
    expect(withNamespace("SELECT Id FROM Season__Share", "HereComesThe")).toBe(
      "SELECT Id FROM HereComesThe__Season__Share"
    );
  });

  it("leaves quoted text, standard names and names already namespaced alone", () => {
    const soql =
      "SELECT Name, HereComesThe__Notes__c FROM Account WHERE Name = 'Bunk__c \\'x\\' Week__c' AND NamespacePrefix = null";
    expect(withNamespace(soql, "HereComesThe")).toBe(soql);
  });

  it("changes nothing in an org without a namespace", () => {
    const soql = "SELECT Id FROM Camp__c WHERE Season__r.Name = 'x'";
    expect(withNamespace(soql, "")).toBe(soql);
  });

  it("hands records back by their bare names, parents included", () => {
    const read = [
      {
        attributes: { type: "HereComesThe__Week__c" },
        Name: "Week 1",
        HereComesThe__StartDate__c: "2027-06-28",
        HereComesThe__Season__r: {
          Name: "Summer",
          HereComesThe__Archived__c: false
        },
        other__Notes__c: "theirs"
      }
    ];
    expect(withoutNamespace(read, "HereComesThe")).toEqual([
      {
        attributes: { type: "HereComesThe__Week__c" },
        Name: "Week 1",
        StartDate__c: "2027-06-28",
        Season__r: { Name: "Summer", Archived__c: false },
        other__Notes__c: "theirs"
      }
    ]);
    expect(withoutNamespace(read, "")).toBe(read);
  });

  it("takes the namespace off one name, and only the org's own", () => {
    expect(bareName("HereComesThe__Notes__c", "HereComesThe")).toBe("Notes__c");
    expect(bareName("Notes__c", "HereComesThe")).toBe("Notes__c");
    expect(bareName("other__Notes__c", "HereComesThe")).toBe("other__Notes__c");
    expect(bareName("HereComesThe__Notes__c", "")).toBe(
      "HereComesThe__Notes__c"
    );
    expect(bareName(null, "HereComesThe")).toBeNull();
  });

  it("builds the tab's address both ways", () => {
    expect(tabPath("", { camp: "a01", preview: "electives" })).toBe(
      "/lightning/n/Camp_Setup?c__camp=a01&c__preview=electives"
    );
    expect(tabPath("HereComesThe", { camp: "a01" })).toBe(
      "/lightning/n/HereComesThe__Camp_Setup?HereComesThe__camp=a01"
    );
    expect(tabPath("")).toBe("/lightning/n/Camp_Setup");
  });

  it("builds an action's address both ways", () => {
    expect(restPath("", "camper")).toBe("/services/apexrest/v1/camper");
    expect(restPath("HereComesThe", "camper")).toBe(
      "/services/apexrest/HereComesThe/v1/camper"
    );
  });

  it("matches our components' tags whether the org draws them c- or namespaced, leaving quoted text alone", () => {
    expect(tagPrefix("")).toBe("c");
    expect(tagPrefix("HereComesThe")).toBe("herecomesthe");
    const selector =
      'c-roots [data-card="c-weeks"] c-roots-glimpse, c-app >> visible=true';
    expect(ownTags(selector, "")).toBe(selector);
    expect(ownTags(selector, "HereComesThe")).toBe(
      ':is(c-roots, herecomesthe-roots) [data-card="c-weeks"] :is(c-roots-glimpse, herecomesthe-roots-glimpse), :is(c-app, herecomesthe-app) >> visible=true'
    );
    expect(ownTags("lightning-input, .slds-c-x", "HereComesThe")).toBe(
      "lightning-input, .slds-c-x"
    );
    expect(ownTags('c-editable-table[data-id="c-x"]', "HereComesThe")).toBe(
      ':is(c-editable-table, herecomesthe-editable-table)[data-id="c-x"]'
    );
  });

  it("tests a tag name either way, in any case", () => {
    expect(isOwnTag("C-EDITABLE-TABLE", "editable-table", "herecomesthe")).toBe(
      true
    );
    expect(
      isOwnTag("herecomesthe-editable-table", "editable-table", "herecomesthe")
    ).toBe(true);
    expect(isOwnTag("c-editable-table", "editable-table", "c")).toBe(true);
    expect(isOwnTag("c-editable-tables", "editable-table", "c")).toBe(false);
    expect(isOwnTag("herecomesthe-editable-table", "editable-table", "")).toBe(
      false
    );
    expect(isOwnTag("slds-c-lock", "lock", "herecomesthe")).toBe(false);
  });

  it("ownTagsFor works sent into a page as source text", () => {
    const sent = new Function(`return (${ownTagsFor.toString()});`)();
    expect(sent("c-lock", "herecomesthe")).toBe(
      ":is(c-lock, herecomesthe-lock)"
    );
    expect(sent("c-lock", "c")).toBe("c-lock");
  });
});
