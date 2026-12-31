/**
 * The place seam (docs/conversion/connector-shape.md §3): what a place answers is a kind, never
 * only a sentence, and everything that reaches Salesforce is behind it. A stand-in sf.
 */
const fs = require("fs");
const path = require("path");
const { call, check } = require("../client");
const { handle } = require("../mcp");
const places = require("../place");
const { TO } = require("../../scripts/build-connect");

const SIGNED_OUT = "Error (NoDefaultEnv): No default environment found.";

describe("a place's kinds", () => {
  it("signedOutIsAKind: the browser opens however the sign-in sentence is worded", async () => {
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
        // The real client over an sf with no sign-in, its sentence reworded on the way up.
        callFn: async (name, input, options) => {
          try {
            return await call(name, input, {
              ...options,
              run: async () => SIGNED_OUT
            });
          } catch (e) {
            e.message = "Anything else at all.";
            throw e;
          }
        }
      }
    );
    expect(said.result.content[0].text).toMatch(/^Your browser has opened/);
    await Promise.resolve();
    expect(opened).toEqual(["kinds"]);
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

  it("signedBackInAsksOnceMore: a place that signs in on the spot is asked again, and still signed out goes to the person", async () => {
    const real = places.signBackIn;
    const signBackIn = jest.fn(async () => {});
    signBackIn.forget = jest.fn();
    places.signBackIn = signBackIn;
    try {
      let asked = 0;
      let signedInAt = 2;
      const callFn = async () => {
        asked += 1;
        if (asked >= signedInAt) return { ok: true, status: 200, text: "In." };
        throw Object.assign(new Error("Sign in first."), {
          kind: "signed-out"
        });
      };
      expect((await tool("list_seasons", {}, { callFn })).content[0].text).toBe(
        "In."
      );
      expect([asked, signBackIn.mock.calls.length]).toEqual([2, 1]);
      asked = 0;
      signedInAt = 9;
      const still = await tool("list_seasons", {}, { callFn });
      expect(still.content[0].text).toBe("Sign in first.");
      expect([asked, signBackIn.mock.calls.length]).toEqual([2, 2]);
    } finally {
      places.signBackIn = real;
    }
  });

  it("theBuiltCopyHoldsThePlace: place.js and place-salesforce.js ship beside the connector", () => {
    for (const file of ["place.js", "place-salesforce.js"]) {
      expect(fs.readFileSync(path.join(TO, file), "utf8")).toBe(
        fs.readFileSync(path.join(__dirname, "..", file), "utf8")
      );
    }
  });
});
