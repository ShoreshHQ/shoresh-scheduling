/**
 * The place seam (docs/conversion/connector-shape.md §3): what a place answers is a kind, never
 * only a sentence, and everything that reaches Salesforce is behind it. A stand-in sf.
 */
const { call } = require("../client");
const { handle } = require("../mcp");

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
