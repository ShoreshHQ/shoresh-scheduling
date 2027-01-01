/**
 * The connector's front door for tests: each call goes in as MCP `tools/call` (mcp.js `handle`), so
 * what comes back is what the AI is told, and what `sf` was asked to send is kept.
 *
 * `door.shows(action, ...)` asserts both, and data/front-door.json names, for each action, the test
 * that does (frontDoor.test.js holds the two together).
 */
const path = require("path");
const { handle } = require("../../mcp");
const { call: callAs, supportFor } = require("../../client");
const { byName } = require("../../capabilities");
const script = require("../../script");
const PROOFS = require("./front-door.json");

// Which Salesforce a Yes acts in (API-1.171), answered here and left out of what a test counts.
const SALESFORCE =
  'HTTP/1.1 200\n\n{"records":[{"Name":"Pine Hollow (made up)","IsSandbox":false}]}';

/** One `sf api request rest` as [method, address] or [method, address, body]. */
function requestSent(args, stdin) {
  const sent = [args[args.indexOf("--method") + 1], args[3]];
  if (args.includes("--body")) sent.push(JSON.parse(stdin));
  return sent;
}

// What an AI hears after every refusal (API-1.105), written out: the second form follows a refusal
// that already says nothing was changed.
const DECIDES_ONLY =
  "This is for the person to decide: tell them, and don't change anything to work around it.";
const DECIDES = `Nothing else was changed. ${DECIDES_ONLY}`;

let calls = [];
let proven = new Set();
const titles = new Set();
const ran = new Map();

/** One tools/call: the answer as MCP gives it, and everything that went to the camp. */
async function through(name, input, { answer, ...options } = {}) {
  const made = { name, answer, sent: [], answered: [], asked: [] };
  calls.push(made);
  let client;
  const run = options.run
    ? async (args, stdin, ...rest) => {
        if (/IsSandbox/.test(decodeURIComponent(String(args[3])))) {
          return SALESFORCE;
        }
        if (args[0] !== "api") return options.run(args, stdin, ...rest);
        const at = made.sent.push(requestSent(args, stdin)) - 1;
        const out = await options.run(args, stdin, ...rest);
        // Each request's status, beside what was sent: a refused one proves nothing.
        made.answered[at] = Number(/^HTTP\/[\d.]+ (\d{3})/m.exec(out)?.[1]);
        return out;
      }
    : undefined;
  const said = await handle(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: input }
    },
    {
      org: options.org,
      log: () => {},
      sf: { installed: async () => true, signIn: async () => {} },
      support: (action, e, { changed } = {}) =>
        supportFor(action, e, { org: options.org, run, changed }),
      ask: async (words) => {
        made.asked.push(words);
        return answer ?? "unanswered";
      },
      callFn: async (action, asked, fromDoor) => {
        try {
          client = await callAs(action, asked, {
            ...fromDoor,
            ...options,
            ...(run ? { run } : {})
          });
          return client;
        } catch (e) {
          client = e;
          throw e;
        }
      }
    }
  );
  made.result = said.result;
  made.told = said.result.content.map((c) => c.text);
  if (made.asked.length && answer === undefined) {
    throw new Error(`${name} asked the person: say answer "yes" or "no".`);
  }
  return { made, client };
}

/**
 * A test's `call` through the front door. It answers as client.call does, but `ok`, `text`,
 * `about`, `season` and `weekView` are what the AI was told; an error Shoresh threw is thrown with
 * the words the AI got. An ask-first action needs `answer`: "yes" or "no", the person's click.
 */
const frontDoor =
  (defaults) =>
  async (name, input, options = {}) => {
    const { made, client } = await through(name, input, {
      ...defaults,
      ...options
    });
    if (client instanceof Error) throw new Error(made.told[0]);
    const content = [...made.told];
    const about = client?.about ? content.shift() : undefined;
    const [text, ...more] = content;
    const season = more
      .map((line) => /^Season used: (.*)\.$/.exec(line)?.[1])
      .find(Boolean);
    return {
      ...client,
      ok: !made.result.isError,
      text,
      ...(about ? { about } : {}),
      ...(season ? { season } : {}),
      ...(made.result.structuredContent
        ? { weekView: made.result.structuredContent.week_view }
        : {})
    };
  };

/** The last click of this kind on an action in this test. */
function lastClick(name, answer) {
  const found = calls.filter(
    // A click: a call that reached the person's screen.
    (c) => c.name === name && c.answer === answer && c.asked.length > 0
  );
  expect([name, answer, found.length > 0]).toEqual([name, answer, true]);
  return found[found.length - 1];
}

function matches(made, { sent, told, asked }) {
  expect(made.sent).toEqual(sent);
  expect(made.told).toEqual(told);
  if (asked !== undefined) expect(made.asked).toEqual([asked]);
}

/** As toEqual compares them, so an expected part may be a matcher (expect.stringContaining). */
function equalTo({ sent, told }, shown) {
  try {
    expect({ sent, told }).toEqual(shown);
    return true;
  } catch {
    return false;
  }
}

/**
 * A proof is of the action working: the answer is no error, and Shoresh took what was sent. An
 * action that writes needs a request that writes: not a read, and for an import not its review
 * (the save carries the plan, or save: true); run_script needs one of its calls taken.
 */
function succeeded(name, made) {
  const action = byName(name);
  const writes = action?.method === "POST";
  const saves = Boolean(action?.inputSchema.properties.save);
  const taken = made.sent.filter(
    ([method, , body], i) =>
      made.answered[i] >= 200 &&
      made.answered[i] < 300 &&
      (!writes ||
        (method !== "GET" &&
          (!saves || body?.save === true || body?.plan !== undefined)))
  );
  expect([name, taken.length > 0, Boolean(made.result.isError)]).toEqual([
    name,
    true,
    false
  ]);
}

const door = {
  through,
  /**
   * What this test's call of `name` sent to the camp (every request, in order) and what the AI was
   * told (every part of the answer). An ask-first action shows both clicks: `no` and `yes`, each
   * with `asked`, the words on the person's screen. Only a success proves an action: the call shown
   * (on Yes, for ask-first) sent something and was not answered as an error.
   */
  shows(name, expected) {
    if (byName(name)?.asksFirst) {
      const no = lastClick(name, "no");
      const yes = lastClick(name, "yes");
      expect([name, typeof expected.no.asked]).toEqual([name, "string"]);
      expect([name, typeof expected.yes.asked]).toEqual([name, "string"]);
      matches(no, expected.no);
      matches(yes, expected.yes);
      succeeded(name, yes);
      // Nothing confirmed on No; on Yes, one confirm, sent once.
      const confirmed = (made) =>
        made.sent.filter(([, , body]) => body?.confirm !== undefined).length;
      expect([name, confirmed(no), confirmed(yes)]).toEqual([name, 0, 1]);
      expect([no.asked.length, yes.asked.length]).toEqual([1, 1]);
    } else {
      const made = calls.filter((c) => c.name === name);
      expect(made.map(({ sent, told }) => ({ sent, told }))).toContainEqual({
        sent: expected.sent,
        told: expected.told
      });
      const shown = { sent: expected.sent, told: expected.told };
      const matching = made.filter((c) => equalTo(c, shown));
      succeeded(name, matching.find((c) => !c.result.isError) ?? matching[0]);
    }
    proven.add(name);
  },
  /** run_script's: what the script's calls sent and what the AI was told of them. */
  showsScript(expected) {
    const made = calls.filter((c) => c.name === script.NAME).at(-1);
    matches(made, expected);
    succeeded(script.NAME, made);
    proven.add(script.NAME);
  },
  calls: () => calls
};

/** What would make a proof fail on another system only, found in the test's own text, or null. */
function onlyHere(source) {
  const lastShown = source.lastIndexOf("door.shows");
  const leaves = source.search(
    /(process\.platform|\bWINDOWS\b)[^;{]*\{?\s*(\/\/[^\n]*\n\s*)*return\b/
  );
  if (lastShown >= 0 && leaves >= 0 && leaves < lastShown) {
    return "call door.shows before the part one system leaves out: there, nothing would be shown.";
  }
  if (/"path": .*\\w\+\\\//.test(source)) {
    return "a saved file's path is written differently on Windows: use savedAs (files.test.js).";
  }
  return null;
}

// The titles a file defines and, of those, what each that ran showed.
const define = global.it;
global.it = Object.assign((title, ...rest) => {
  const wrong = onlyHere(String(rest[0]));
  if (wrong) throw new Error(`"${title}": ${wrong}`);
  titles.add(title);
  return define(title, ...rest);
}, define);

beforeEach(() => {
  calls = [];
  proven = new Set();
});
afterEach(() => {
  const title = expect.getState().currentTestName;
  if (process.env.FRONT_DUMP) {
    const file = path.basename(expect.getState().testPath);
    const made = calls.map(({ name, answer, sent, told, asked }) => ({
      name,
      answer,
      sent,
      told,
      asked
    }));
    require("fs").appendFileSync(
      process.env.FRONT_DUMP,
      `${JSON.stringify({ file, title, made })}\n`
    );
  }
  ran.set(title, proven);
});
afterAll(() => {
  const file = path.basename(expect.getState().testPath);
  const missing = Object.entries(PROOFS)
    .filter(([, [where]]) => where === file)
    .filter(([action, [, title]]) => {
      if (!titles.has(title)) return true;
      const found = [...ran].find(([full]) => full.endsWith(title));
      return found !== undefined && !found[1].has(action);
    })
    .map(([action, [, title]]) => `${action}: "${title}"`);
  expect(missing).toEqual([]);
});

module.exports = { frontDoor, door, onlyHere, DECIDES, DECIDES_ONLY };
