/**
 * The place seam (docs/conversion/connector-shape.md §3): what a place answers is a kind, never
 * only a sentence, and everything that reaches Salesforce is behind it. A stand-in sf.
 */
const fs = require("fs");
const path = require("path");
const { call, check, READ_TOO_BIG } = require("../client");
const { main } = require("../cli");
const { handle } = require("../mcp");
const places = require("../place");
const { TO } = require("../../scripts/build-connect");

const SIGNED_OUT = "Error (NoDefaultEnv): No default environment found.";
const http = (body, status = 200) =>
  `HTTP/1.1 ${status}\ncontent-type: application/json\n\n${JSON.stringify(body)}`;
const camp = async () => ({ namespace: "", version: null });

/** Jest's stand-in for the Salesforce command line, as mcp.js hands a place's settings on. */
const signInStandIn = (opened) => ({
  installed: async () => true,
  signIn: async (org, host) => opened.push([org, host])
});

describe("a place's kinds", () => {
  it("signsInInsideAsk: the refused request opens the browser and says so; a surface with no chat gets the sentence", async () => {
    const opened = [];
    const settings = {
      browserSignIn: true,
      host: "maple.my.salesforce.com",
      sf: signInStandIn(opened)
    };
    const options = { org: "kinds", camp, run: async () => SIGNED_OUT };
    await expect(
      call("list_seasons", {}, { ...options, settings })
    ).rejects.toMatchObject({
      kind: "signed-out",
      message: expect.stringMatching(/^Couldn't reach Salesforce/)
    });
    expect(opened).toEqual([]);
    await expect(
      call(
        "list_seasons",
        {},
        { ...options, settings: { ...settings, inChat: true } }
      )
    ).rejects.toMatchObject({
      kind: "signing-in",
      message: expect.stringMatching(/^Your browser has opened/)
    });
    await Promise.resolve();
    expect(opened).toEqual([["kinds", "maple.my.salesforce.com"]]);
  });

  it("theSentenceAloneIsNoKind: the old words without the kind open no browser", async () => {
    const opened = [];
    const said = await handle(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_seasons", arguments: {} }
      },
      {
        org: "kinds",
        browserSignIn: true,
        log: () => {},
        sf: {
          installed: async () => true,
          signIn: async (org) => opened.push(org)
        },
        callFn: async () => {
          throw new Error('Couldn\'t reach Salesforce as "kinds".');
        }
      }
    );
    await Promise.resolve();
    expect(said.result.content[0].text).toBe(
      'Couldn\'t reach Salesforce as "kinds".'
    );
    expect(opened).toEqual([]);
  });
});

/** A place that is not Salesforce: a camp with one saved version, answering by address. */
function madeUpPlace() {
  const asked = [];
  const answered = (body) => ({
    kind: "answered",
    status: 200,
    body: JSON.stringify(body)
  });
  return {
    asked,
    where: async () => ({
      kind: "answered",
      version: null,
      prefix: "",
      camp: async () => ({ name: "Made Up Camp", sandbox: false })
    }),
    ask: async ({ api, method, fields }) => {
      asked.push([method, api, fields]);
      if (api === "delete_version" && !fields.confirm) {
        const words = 'Delete "Option 2" from Week 1?';
        return answered({ message: "x", preview: words, confirm: "c1" });
      }
      return answered({ message: "Done." });
    }
  };
}

const tool = async (name, args, options) =>
  (
    await handle(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args }
      },
      { log: () => {}, ...options }
    )
  ).result;

describe("another place", () => {
  it("aMadeUpPlaceAnswersAReadAndAChangeThatAsksFirst: by address, with no sf", async () => {
    const place = madeUpPlace();
    const shown = [];
    const options = {
      callFn: (name, input, opts) => call(name, input, { ...opts, place }),
      ask: async (words) => {
        shown.push(words);
        return "yes";
      }
    };
    const read = await tool("list_seasons", {}, options);
    expect(read.isError).toBe(false);
    const done = await tool(
      "delete_version",
      { week: "Week 1", version: "Option 2" },
      options
    );
    expect(done.content[0].text).toBe("Done.");
    expect(shown).toEqual([
      'In Salesforce: Made Up Camp\n\nDelete "Option 2" from Week 1?'
    ]);
    expect(place.asked).toEqual([
      ["GET", "seasons", {}],
      ["POST", "delete_version", { week: "Week 1", version: "Option 2" }],
      [
        "POST",
        "delete_version",
        { week: "Week 1", version: "Option 2", confirm: "c1" }
      ]
    ]);
  });

  it("theConnectionTestAsksThePlaceForAnAddress: not for an action's name", async () => {
    const place = madeUpPlace();
    expect((await check({ place })).ok).toBe(true);
    expect(place.asked).toEqual([["GET", "group_schedule", {}]]);
  });

  const READ_BACKS = [
    ["signed out", { kind: "signed-out", said: "Sign in first." }],
    ["no answer", { kind: "no-answer", said: "No answer." }],
    ["an error", { kind: "answered", status: 500, body: "{}" }]
  ];
  it.each(READ_BACKS)(
    "aSaveIsNeverAskedTwice: %s on the read after a save, the saved words are said and nothing is sent again",
    async (what, readBack) => {
      const sent = [];
      let saved = false;
      const place = {
        ...madeUpPlace(),
        ask: async ({ method, fields, extra }) => {
          sent.push([method, fields.confirm, extra === true]);
          if (method === "GET") {
            if (saved) return readBack;
            return {
              kind: "answered",
              status: 200,
              body: JSON.stringify({
                view: { run: { id: "r" }, revision: 1 },
                labels: []
              })
            };
          }
          saved = Boolean(fields.confirm);
          return {
            kind: "answered",
            status: 200,
            body: JSON.stringify(
              fields.confirm
                ? { message: "Saved." }
                : { message: "x", preview: "Assign?", confirm: "c1" }
            )
          };
        }
      };
      const seats = async () => ({
        buildTerms: () => ({ pIn: () => "seats" }),
        setDayNaming: () => {},
        planSeats: () => ({ seats: [], dropped: [], closedOfferingIds: [] })
      });
      const shown = [];
      const done = await tool(
        "assign_elective_seats",
        { week: "Week 1", elective_set: "Chugim", seen: "r:1" },
        {
          callFn: (name, input, opts) =>
            call(name, input, { ...opts, place, electives: seats }),
          ask: async (words) => {
            shown.push(words);
            return "yes";
          }
        }
      );
      expect(done.content[0].text).toMatch(/^Saved\. /);
      expect(done.content[0].text).toContain("read_elective_seats_now");
      expect(shown).toHaveLength(1);
      expect(sent.filter(([, confirm]) => confirm)).toEqual([
        ["POST", "c1", false]
      ]);
      // Read and ask, then read, save and read again: nothing after the read back.
      expect(sent).toHaveLength(5);
      expect(sent[4]).toEqual(["GET", undefined, true]);
    }
  );

  it("aPlaceNeedsOnlyItsOwnMembers: open, words and signInSettings finish a change", async () => {
    const rest = Object.entries(places).filter(
      ([name]) => !["open", "words", "signInSettings"].includes(name)
    );
    for (const [name] of rest) delete places[name];
    try {
      const done = await tool(
        "publish_week",
        { week: "Week 1" },
        { callFn: async () => ({ ok: true, status: 200, text: "Published." }) }
      );
      expect(done.content[0].text).toBe("Published.");
    } finally {
      Object.assign(places, Object.fromEntries(rest));
    }
  });

  it("everyWayInOpensThePlaceWithTheComputersSettings: code mode, the command line and the connection test", async () => {
    const before = {
      CONNECTOR_SIGN_IN: process.env.CONNECTOR_SIGN_IN,
      CONNECTOR_SALESFORCE: process.env.CONNECTOR_SALESFORCE
    };
    process.env.CONNECTOR_SIGN_IN = "browser";
    process.env.CONNECTOR_SALESFORCE =
      "https://Maple.lightning.force.com/lightning/n/x";
    const opened = jest.spyOn(require("../place-salesforce"), "open");
    try {
      const run = async () => http({ records: [] });
      await require("../code").list_seasons({}, { run });
      await check({ run });
      const quiet = { write: () => {} };
      await main(["list_seasons"], process.env, quiet, quiet, (n, i, o) =>
        call(n, i, { ...o, run })
      );
      expect(opened.mock.calls.length).toBeGreaterThanOrEqual(3);
      for (const [given] of opened.mock.calls) {
        expect(given).toMatchObject({
          browserSignIn: true,
          host: "maple.my.salesforce.com"
        });
      }
    } finally {
      opened.mockRestore();
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it("theConnectionTestSaysThePlacesOwnReason: a kind the connector doesn't know is said in the place's words", async () => {
    const place = {
      ...madeUpPlace(),
      ask: async () => ({ kind: "locked", said: "Unlock the password store." })
    };
    expect(await check({ place })).toEqual({
      ok: false,
      text: "Unlock the password store."
    });
  });

  it("theConnectionTestSaysSalesforcesOwnLimit: as Salesforce sent it", async () => {
    const limit = "System.LimitException: Apex CPU time limit exceeded";
    const run = async (args) =>
      args[3].startsWith("/services/data/")
        ? http({ records: [] })
        : http([{ errorCode: "APEX_ERROR", message: limit }], 500);
    expect(await check({ run })).toEqual({ ok: false, text: limit });
  });

  it("signedOutAtTheActionKeepsItsKind: with the camp already read", async () => {
    await expect(
      call(
        "list_seasons",
        {},
        { org: "kinds", camp, run: async () => SIGNED_OUT }
      )
    ).rejects.toMatchObject({ kind: "signed-out" });
  });

  it("aTooBigCampReadSaysSoAndSendsNothingElse: never as no answer", async () => {
    const { TOO_MUCH } = require("../sfProcess");
    const sent = [];
    await expect(
      call(
        "publish_week",
        { week: "Week 1" },
        {
          org: "too-big",
          run: async (args) => {
            sent.push(args[3]);
            return TOO_MUCH;
          }
        }
      )
    ).rejects.toMatchObject({ kind: "too-big", message: READ_TOO_BIG });
    expect(sent).toHaveLength(1);
  });

  it("noDialogSaysWhereToSayYes: on Shoresh's own screen in Salesforce", async () => {
    const done = await tool(
      "delete_version",
      { week: "Week 1", version: "Option 2" },
      {
        callFn: (n, i, o) => call(n, i, { ...o, place: madeUpPlace() }),
        ask: async () => "unasked"
      }
    );
    expect(done.content[0].text).toContain(
      "so they can do it on Shoresh's own screen in Salesforce. It was:"
    );
  });

  it("aLaterAnswerWithNoSeasonKeepsTheSeason: an empty one doesn't wipe it", async () => {
    const place = {
      ...madeUpPlace(),
      ask: async ({ api }) => ({
        kind: "answered",
        status: 200,
        body: JSON.stringify(
          api === "week_view"
            ? { season: "", programs: [] }
            : { message: "Rows", season: "Summer 2026" }
        )
      })
    };
    const read = await call(
      "read_group_schedule",
      { week: "Week 1" },
      { place }
    );
    expect(read.season).toBe("Summer 2026");
  });

  it("theBuiltCopyHoldsThePlace: place.js and place-salesforce.js ship beside the connector", () => {
    for (const file of ["place.js", "place-salesforce.js"]) {
      expect(fs.readFileSync(path.join(TO, file), "utf8")).toBe(
        fs.readFileSync(path.join(__dirname, "..", file), "utf8")
      );
    }
  });
});

describe("an extra: the action carries on without it", () => {
  // One action through Salesforce's place, in a chat where the browser can open. sf is signed out
  // for the addresses that match, and answers the rest with the body given for them.
  let sign = 0;
  async function inChat(name, input, { out, body, ...options }) {
    const opened = [];
    const sent = [];
    const org = `extra-${(sign += 1)}`;
    const run = async (args) => {
      sent.push(args[3]);
      return out.test(args[3]) ? SIGNED_OUT : http(body(args[3]));
    };
    const settings = {
      browserSignIn: true,
      inChat: true,
      sf: signInStandIn(opened)
    };
    const given = { org, run, camp, settings, ...options };
    let done;
    let failed;
    try {
      done = await call(name, input, given);
    } catch (e) {
      failed = e;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { done, failed, opened, sent, org, given };
  }
  const saved = () => ({ message: "Saved." });
  const nothingSignedIn = (got) => {
    expect(got.opened).toEqual([]);
    expect(got.failed).toBeUndefined();
  };

  it("theWeekViewSignedOut: the read is whole and no browser opens", async () => {
    const got = await inChat(
      "read_group_schedule",
      { week: "Week 1" },
      { out: /week_view/, body: () => ({ message: "Rows" }) }
    );
    expect(got.sent.some((path) => /week_view/.test(path))).toBe(true);
    nothingSignedIn(got);
    expect(got.done.text).toBe("Rows");
  });

  it("theCampsNameForTheYesSignedOut: Shoresh still asks, and no browser opens", async () => {
    const got = await inChat(
      "delete_version",
      { week: "Week 1", version: "Option 2" },
      {
        namesPlace: true,
        out: /Organization/,
        body: () => ({ message: "x", preview: "Delete it?", confirm: "c1" })
      }
    );
    expect(got.sent.some((path) => /Organization/.test(path))).toBe(true);
    nothingSignedIn(got);
    expect(got.done.asks).toBeTruthy();
    expect(got.done.salesforce).toBeUndefined();
  });

  const AFTER_A_SAVE = [
    [
      "the checks after a build",
      "build_week",
      { week: "Week 1" },
      /week_checks/,
      {
        build: async () => ({
          buildForAgent: () => ({ ok: true, save: {} })
        }),
        checks: async () => ({})
      },
      /^Saved\. The week's checks couldn't be read this time/
    ],
    [
      "the marks on a linked choice",
      "make_linked_choice",
      { name: "A and B", activity: "Swim", times: [] },
      /linked_choices/,
      { linked: async () => ({}) },
      /^Saved\. What the editor marks on it couldn't be read/
    ],
    [
      "the marks on an elective",
      "change_elective",
      { activity: "Swim", fields: {}, seen: "s" },
      /electives_list/,
      { offerings: async () => ({}) },
      /^Saved\. What the list now marks on it couldn't be read/
    ],
    [
      "what needs a look in the setup",
      "read_from_setup",
      { kind: "activity", name: "Swim" },
      /import_list/,
      { setup: async () => ({}) },
      /couldn't be read this time/
    ]
  ];
  it.each(AFTER_A_SAVE)(
    "%s signed out: said as not read, and no browser opens",
    async (what, name, input, out, loaders, text) => {
      const got = await inChat(name, input, { out, body: saved, ...loaders });
      expect(got.sent.some((path) => out.test(path))).toBe(true);
      nothingSignedIn(got);
      expect(got.done.text).toMatch(text);
    }
  );

  // Something is held for Undo, so a lock first reads the week (week.js lockCells).
  const holding = async (out) => {
    const first = await inChat(
      "publish_week",
      { week: "Week 1" },
      {
        out: /nothing-matches/,
        body: () => ({
          message: "Published.",
          undo: { kind: "none", schedule: "s1", revision: 1 }
        })
      }
    );
    const opened = [];
    const sent = [];
    const run = async (args) => {
      sent.push(args[3]);
      return out.test(args[3]) ? SIGNED_OUT : http({ message: "Locked." });
    };
    const settings = { ...first.given.settings, sf: signInStandIn(opened) };
    let done;
    let failed;
    try {
      done = await call(
        "lock_cells",
        { week: "Week 1", day: "Monday", group: "Bunk 1", seen: "s" },
        { ...first.given, run, settings, edits: async () => ({}) }
      );
    } catch (e) {
      failed = e;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { done, failed, opened, sent };
  };

  it("theReadBeforeALockSignedOut: the lock is made and no browser opens", async () => {
    const got = await holding(/week_checks/);
    expect(got.sent.some((path) => /week_checks/.test(path))).toBe(true);
    nothingSignedIn(got);
    expect(got.done.text).toBe("Locked.");
  });

  it("theLockItselfSignedOut: the browser opens once and the lock says so", async () => {
    const got = await holding(/week_checks|lock_cells/);
    expect(got.opened).toHaveLength(1);
    expect(got.failed).toMatchObject({ kind: "signing-in" });
  });

  it("keepingASupportCodeSignedOut: the error is said without a code and no browser opens", async () => {
    const got = await inChat(
      "build_week",
      { week: "Week 1" },
      {
        out: /keep_support_code/,
        body: saved,
        build: async () => ({
          buildForAgent: () => {
            throw new TypeError("a bug");
          }
        }),
        checks: async () => ({})
      }
    );
    expect(got.sent.some((path) => /keep_support_code/.test(path))).toBe(true);
    nothingSignedIn(got);
    expect(got.done.ok).toBe(false);
    expect(got.done.text).not.toMatch(/For support/);
  });
});
