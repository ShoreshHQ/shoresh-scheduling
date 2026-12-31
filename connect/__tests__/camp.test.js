/**
 * The camp's Salesforce address (connect/camp.js): the namespace as Salesforce says it, every
 * action at its address with and without one (ADR 0024), and a connector older or newer than the camp's saying so.
 * No Salesforce here: the sf command line is a stand-in.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { notCampsOwn, ownVersion } = require("../camp");
const { QUERY, campOf, address } = require("../place-salesforce");
const { CAPABILITIES } = require("../capabilities");
const { call, check, requestFor } = require("../client");

/**
 * A stand-in for `sf api request rest --include` in a camp whose Shoresh has the given namespace
 * and ships the given connector version: the query camp.js asks is answered as Salesforce answers
 * it, any other address 200 with {"message":"Done"}. Records each address asked.
 */
const campAnswering =
  (namespace, version, seen = []) =>
  async (args) => {
    const asked = args[3];
    seen.push(asked);
    const body = asked.startsWith("/services/data/")
      ? JSON.stringify({
          totalSize: 1,
          done: true,
          records: [
            {
              NamespacePrefix: namespace,
              Description: `Shoresh's connector for AI apps and the command line. Version ${version}.`
            }
          ]
        })
      : '{"message":"Done"}';
    return `HTTP/1.1 200\ncontent-type: application/json\n\n${body}`;
  };

describe("The camp's Salesforce address", () => {
  it("namespaceFromSalesforce: the namespace is the one Salesforce gives the package's own static resource, none where it has none", async () => {
    const asked = (namespace) => async () => ({
      status: 200,
      body: JSON.stringify({
        records: [
          { NamespacePrefix: namespace, Description: "Version 1.0.50." }
        ]
      })
    });
    expect(await campOf(asked("HereComesThe"))).toEqual({
      namespace: "HereComesThe",
      version: "1.0.50"
    });
    expect(await campOf(asked(null))).toEqual({
      namespace: "",
      version: "1.0.50"
    });
    // Nothing Salesforce can say (no Shoresh, or no answer): no namespace, no version.
    expect(
      await campOf(async () => ({ status: 200, body: '{"records":[]}' }))
    ).toEqual({ namespace: "", version: null });
    // Not read (refused, or no answer): asked again next time.
    expect(await campOf(async () => ({ status: 400, body: "[]" }))).toEqual({
      namespace: "",
      version: null,
      read: false,
      response: { status: 400, body: "[]" }
    });
  });

  it("everyActionAtItsAddress: each action's address carries the namespace when there is one", () => {
    for (const c of CAPABILITIES) {
      expect(address("", c.api)).toBe(`/services/apexrest/v1/${c.api}`);
      expect(address("HereComesThe", c.api)).toBe(
        `/services/apexrest/HereComesThe/v1/${c.api}`
      );
    }
    expect(
      address("HereComesThe", "week_checks", { season: "Summer 2026" })
    ).toBe("/services/apexrest/HereComesThe/v1/week_checks?season=Summer+2026");
  });

  it("everyChangeSendsWhatItDeclares: an action that changes something sends the inputs it declares, as given, and nothing else", () => {
    const changes = CAPABILITIES.filter((c) => c.method !== "GET");
    expect(changes.length).toBeGreaterThan(30);
    for (const c of changes) {
      const declared = Object.keys(c.inputSchema.properties);
      const input = Object.fromEntries(declared.map((f) => [f, `said ${f}`]));
      const { method, body } = requestFor(c, { ...input, records: [{}] });
      expect([c.name, method, JSON.parse(body)]).toEqual([
        c.name,
        "POST",
        input
      ]);
    }
  });

  it("actionsAskTheNamespacedAddress: an action in a packaged camp asks Shoresh at its namespaced address, and one without at the plain one", async () => {
    for (const [namespace, at] of [
      ["HereComesThe", "/services/apexrest/HereComesThe/v1/"],
      [null, "/services/apexrest/v1/"]
    ]) {
      const seen = [];
      const done = await call(
        "publish_week",
        { season: "Summer 2026", week: "Week 1" },
        {
          camp: (org, asked) => campOf(asked),
          run: campAnswering(namespace, "1.0.1", seen)
        }
      );
      expect(done).toEqual({
        ok: true,
        status: 200,
        season: "Summer 2026",
        text: "Done"
      });
      expect(seen[1]).toBe(`${at}publish_week`);
    }
    // The setup's test read too.
    const seen = [];
    await check({ run: campAnswering("HereComesThe", "1.0.1", seen) });
    expect(seen[1]).toBe("/services/apexrest/HereComesThe/v1/group_schedule");
  });

  // API-1.155
  it("campNotReadSendsNothing: when Salesforce doesn't say where Shoresh is, no action is sent and that is said", async () => {
    const seen = [];
    const done = await call(
      "publish_week",
      { season: "Summer 2026", week: "Week 1" },
      {
        camp: (org, asked) => campOf(asked),
        run: async (args) => {
          seen.push(args[3]);
          return "HTTP/1.1 503\ncontent-type: text/plain\n\nService Unavailable";
        }
      }
    );
    expect(done).toEqual({
      ok: false,
      status: 503,
      text: "Salesforce didn't answer just now. Try again in a moment; nothing was changed."
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^\/services\/data\//);
  });

  // API-1.155
  it("API-1.155: a camp read with no answer at all (no status, or past the time limit) sent nothing, so it says nothing was changed", async () => {
    for (const out of ["", "Shoresh stopped waiting for Salesforce."]) {
      const seen = [];
      const done = await call(
        "publish_week",
        { season: "Summer 2026", week: "Week 1" },
        {
          camp: (org, asked) => campOf(asked),
          run: async (args) => {
            seen.push(args[3]);
            return out;
          }
        }
      );
      expect(done).toEqual({
        ok: false,
        status: 503,
        text: "Salesforce didn't answer just now. Try again in a moment; nothing was changed."
      });
      expect(seen).toHaveLength(1);
    }
  });

  // API-1.170
  it("API-1.170: the namespace the connector pins is the project's own (sfdx-project.json)", () => {
    const { namespace } = require("../../sfdx-project.json");
    expect(namespace).toMatch(/^\w+$/);
    expect(QUERY).toContain(`NamespacePrefix = '${namespace}'`);
  });

  // API-1.155
  it("campRefusedSaysWhy: a sign-in or access Salesforce refuses on the camp read is said as Salesforce's refusal, never as no answer, and nothing else is sent", async () => {
    const seen = [];
    const done = await call(
      "publish_week",
      { season: "Summer 2026", week: "Week 1" },
      {
        camp: (org, asked) => campOf(asked),
        run: async (args) => {
          seen.push(args[3]);
          return 'HTTP/1.1 403\ncontent-type: application/json\n\n[{"message":"API is not enabled for this user.","errorCode":"API_DISABLED_FOR_ORG"}]';
        }
      }
    );
    expect(done.ok).toBe(false);
    expect(done.status).toBe(403);
    expect(done.text).not.toMatch(/didn't answer/);
    expect(seen).toHaveLength(1);
  });

  // API-1.126
  it("API-1.126: Salesforce answering a change for itself with a 5xx (a page, SERVER_UNAVAILABLE, a gateway) after the camp was read says it can't tell whether it was done, never that nothing changed", async () => {
    const { handle } = require("../mcp");
    const NO_ANSWER =
      "Salesforce didn't answer just now, so Shoresh can't tell whether this was done. Try again in a moment; if it was a change, read first to see whether it went through.";
    const outages = [
      [503, "text/html", "<html><body>Service Unavailable</body></html>"],
      [
        503,
        "application/json",
        '[{"message":"Server temporarily unavailable","errorCode":"SERVER_UNAVAILABLE"}]'
      ],
      [502, "text/plain", "Bad Gateway"],
      [504, "text/plain", "Gateway Timeout"],
      // Salesforce's own 500, not Shoresh's { message }: an error Shoresh didn't answer.
      [
        500,
        "application/json",
        '[{"errorCode":"UNKNOWN_EXCEPTION","message":"An unexpected error occurred."}]'
      ],
      // Shoresh's own words, but with a gateway's status: still not Shoresh answering.
      [503, "application/json", '{"message":"Done"}']
    ];
    for (const [i, [status, type, page]] of outages.entries()) {
      // A sign-in of its own, so the camp read is kept (client.js campFor) before the change.
      const org = `outage-${i}`;
      const seen = [];
      let down = false;
      const run = async (args) => {
        seen.push(args[3]);
        if (args[3].startsWith("/services/data/")) {
          return campAnswering(null, "1.0.1")(args);
        }
        return down
          ? `HTTP/1.1 ${status}\ncontent-type: ${type}\n\n${page}`
          : 'HTTP/1.1 200\ncontent-type: application/json\n\n{"message":"Seasons"}';
      };
      await call("list_seasons", {}, { org, run });
      down = true;
      await expect(
        call(
          "publish_week",
          { season: "Summer 2026", week: "Week 1" },
          {
            org,
            run
          }
        )
      ).rejects.toThrow(NO_ANSWER);
      // The camp read was kept: the change was the one request sent.
      expect(seen.filter((p) => p.startsWith("/services/data/"))).toHaveLength(
        1
      );
      // As the AI hears it, over MCP: no "Nothing else was changed".
      const said = await handle(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "publish_week",
            arguments: { season: "Summer 2026", week: "Week 1" }
          }
        },
        { org, callFn: (n, input, o) => call(n, input, { ...o, run }) }
      );
      expect(said.result.content.map((c) => c.text)).toEqual([NO_ANSWER]);
      expect(said.result.isError).toBe(true);
    }
    // A read changed nothing: said as that, never "can't tell".
    await expect(
      call(
        "list_seasons",
        {},
        {
          org: "outage-read",
          run: async (args) =>
            args[3].startsWith("/services/data/")
              ? campAnswering(null, "1.0.1")(args)
              : "HTTP/1.1 503\ncontent-type: text/html\n\n<html>Service Unavailable</html>"
        }
      )
    ).rejects.toThrow(
      "Salesforce didn't answer just now. Nothing was changed. Try again in a moment."
    );
    // Shoresh's own 500 ({ message }, AgentRequest) is its refusal, said as it is.
    const org = "outage-org";
    const refusal = await call(
      "publish_week",
      { season: "Summer 2026", week: "Week 1" },
      {
        org,
        run: async (args) =>
          args[3].startsWith("/services/data/")
            ? campAnswering(null, "1.0.1")(args)
            : 'HTTP/1.1 500\ncontent-type: application/json\n\n{"message":"Shoresh couldn\'t publish Week 1.","season":"Summer 2026"}'
      }
    );
    expect(refusal).toMatchObject({
      ok: false,
      status: 500,
      text: "Shoresh couldn't publish Week 1."
    });
  });

  // API-1.170
  it("API-1.170: the connector works only with Shoresh's own copy: the package's (namespace HereComesThe), else the org's unpackaged build, never another package's of that name", async () => {
    const seen = [];
    await campOf(async (request) => {
      seen.push(request.path);
      return { status: 200, body: '{"records":[]}' };
    });
    const q = new URLSearchParams(seen[0].split("?")[1]).get("q");
    expect(q).toBe(QUERY);
    expect(q).toBe(
      "SELECT NamespacePrefix, Description FROM StaticResource WHERE Name = 'Connector' AND (NamespacePrefix = 'HereComesThe' OR NamespacePrefix = null) ORDER BY NamespacePrefix NULLS LAST LIMIT 1"
    );
    // Deployed without a namespace, the unpackaged copy is Shoresh's, at the plain address.
    const plain = [];
    const done = await call(
      "publish_week",
      { season: "Summer 2026", week: "Week 1" },
      {
        camp: (org, asked) => campOf(asked),
        run: campAnswering(null, "1.0.1", plain)
      }
    );
    expect(done.ok).toBe(true);
    expect(plain[1]).toBe("/services/apexrest/v1/publish_week");
  });

  // API-1.156
  it("olderConnectorSaysSo: a downloaded copy older than the camp's does nothing and says to download it again", async () => {
    expect(notCampsOwn({ version: "1.0.50" }, "1.0.48")).toBe(
      "This copy of Shoresh's connector (1.0.48) is older than your camp's Shoresh (1.0.50), so nothing was done. Download it again from Settings in Shoresh."
    );
    expect(notCampsOwn({ version: "1.0.50" }, "1.0.50")).toBeNull();
    expect(notCampsOwn({ version: "2.0.0" }, "1.9.9")).not.toBeNull();
    // Run from the repo (no manifest), or a camp that doesn't say: nothing to compare.
    expect(notCampsOwn({ version: "1.0.50" }, null)).toBeNull();
    expect(notCampsOwn({ version: null }, "1.0.48")).toBeNull();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "connector-"));
    fs.writeFileSync(
      path.join(dir, "manifest.json"),
      JSON.stringify({ version: "1.0.48" })
    );
    expect(ownVersion(dir)).toBe("1.0.48");
    expect(ownVersion(path.join(dir, "none"))).toBeNull();
  });

  // API-1.156
  it("newerConnectorSaysSo: a copy newer than the camp's does nothing and says so", async () => {
    expect(notCampsOwn({ version: "1.0.50" }, "1.0.52")).toBe(
      "This copy of Shoresh's connector (1.0.52) is newer than your camp's Shoresh (1.0.50) and works differently from its screens, so nothing was done. Download it again from Settings in Shoresh."
    );
    // Compared as numbers, not text: 1.0.10 is newer than 1.0.9.
    expect(notCampsOwn({ version: "1.0.9" }, "1.0.10")).toMatch(/is newer/);

    // The built copy, with its manifest beside it, as a camp downloads it: nothing is sent.
    const shipped = require("../../force-app/main/default/staticresources/Connector/client.js");
    const sent = [];
    const run = async (args) => {
      sent.push(args);
      return "HTTP/1.1 200\ncontent-type: application/json\n\n{}";
    };
    const done = await shipped.call(
      "build_week",
      { season: "Summer 2026", week: "Week 1" },
      { camp: async () => ({ namespace: "", version: "1.0.0" }), run }
    );
    expect(done.ok).toBe(false);
    expect(done.text).toMatch(/is newer than your camp's Shoresh \(1\.0\.0\)/);
    expect(sent).toHaveLength(0);
  });

  it("shipsItsVersion: the camp's static resource names the version its manifest has", () => {
    const resource = path.resolve(
      __dirname,
      "../../force-app/main/default/staticresources"
    );
    const manifest = JSON.parse(
      fs.readFileSync(path.join(resource, "Connector/manifest.json"), "utf8")
    );
    expect(manifest.version).toBe(require("../extension/version.json").version);
    expect(
      fs.readFileSync(
        path.join(resource, "Connector.resource-meta.xml"),
        "utf8"
      )
    ).toContain(`Version ${manifest.version}.`);
  });
});
