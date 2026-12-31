#!/usr/bin/env node
/**
 * Shoresh as an MCP server, for any AI tool that speaks MCP (API-1.10). Runs on the person's
 * computer over stdio and signs in as that person through the sf CLI (client.js).
 * Which Salesforce sign-in: --org <alias>, or CONNECTOR_ORG, or the sf CLI's default.
 */
const fs = require("fs");
const path = require("path");
const { CAPABILITIES, byName, annotationsOf } = require("./capabilities");
const {
  call,
  sfInstalled,
  signIn,
  supportFor,
  toAgent,
  notTaken,
  SIGN_IN_FAILED
} = require("./client");
const { ownVersion } = require("./camp");
const script = require("./script");
const skills = require("./skills");
const { scriptError } = require("./support");
const { askPerson, withPersonsYes, WAIT_SECONDS, SHORTEST } = require("./yes");

/**
 * Shoresh's own view of a week (API-1.26), as an MCP App (the MCP Apps extension,
 * io.modelcontextprotocol/ui): a page the chat app shows beside a schedule read. scripts/
 * build-connect.js makes it from the Schedules screen's own components.
 */
const WEEK_VIEW = {
  uri: "ui://connector/week-view.html",
  name: "Shoresh week",
  mimeType: "text/html;profile=mcp-app"
};

function weekViewPage() {
  return fs.readFileSync(path.join(__dirname, "week-view.html"), "utf8");
}

/**
 * The MCP revisions the connector answers (API-1.161). An AI app that starts with `initialize`
 * gets 2025-06-18 as before. One that names 2026-07-28 on each request, in `_meta`, gets
 * 2026-07-28: no handshake, `server/discover` says what the connector does. Claude Desktop asks
 * `server/discover` first and starts with `initialize` only when that fails.
 */
const LEGACY_VERSION = "2025-06-18";
const VERSIONS = ["2026-07-28"];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";

/** What the connector does under both revisions. */
const CAPABILITIES_DECLARED = {
  tools: {},
  resources: {},
  extensions: { "io.modelcontextprotocol/ui": {} }
};

/**
 * 2026-07-28 also declares Skills over MCP (io.modelcontextprotocol/skills, API-1.164): skills/list,
 * skills/get, and the skill's files through resources/read. No directory reads: skills/list already
 * names every file. 2025-06-18's answers stay as they were.
 */
const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";
const DISCOVERED = {
  ...CAPABILITIES_DECLARED,
  extensions: {
    ...CAPABILITIES_DECLARED.extensions,
    [SKILLS_EXTENSION]: { directoryRead: false }
  }
};

/**
 * The skill's golden rules as both startup answers' `instructions` (API-1.165), so every AI that
 * connects gets them, one that never reads the skill included. Left out if they can't be read:
 * the connector still starts.
 */
function startupInstructions() {
  try {
    const text = skills.goldenRules();
    return text ? { instructions: text } : {};
  } catch {
    return {};
  }
}

/** A value an AI app sent (a uri, a method), as it may go in the log or an answer: no line breaks or other controls. */
function printable(uri) {
  // eslint-disable-next-line no-control-regex
  return String(uri).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, "");
}

// 2026-07-28's cache hint on lists, reads and server/discover: never kept, so an AI app never
// works from a tool list an update has changed; and only this person's.
const NOT_KEPT = { ttlMs: 0, cacheScope: "private" };

/** An ask-first tool as the AI sees it: no confirm to send, the person's screen asks (API-1.153). */
function forTheAi(capability) {
  if (!capability.asksFirst) return capability;
  const { confirm, ...properties } = capability.inputSchema.properties;
  return {
    ...capability,
    description: capability.onScreen,
    inputSchema: { ...capability.inputSchema, properties }
  };
}

/**
 * The tool list an AI tool sees, each labelled as what it does (API-1.183); a schedule read names
 * Shoresh's view of the week. Last, code mode for the AI (API-1.118): one script making many of
 * these calls.
 */
function tools() {
  return [
    ...CAPABILITIES.map(forTheAi).map(
      ({ name, description, inputSchema, showsWeek, title, hints }) => ({
        name,
        description,
        inputSchema,
        annotations: annotationsOf({ title, hints }),
        ...(showsWeek ? { _meta: { ui: { resourceUri: WEEK_VIEW.uri } } } : {})
      })
    ),
    script.scriptTool(CAPABILITIES.map(forTheAi))
  ];
}

const NOT_PLACED_UNREAD =
  "Whether this week has anything not placed because its cell was taken couldn't be read this time: Shoresh's Schedules screen lists it.";

/**
 * The answer as MCP gives it: what it is first, then Shoresh's answer, then the link that opens
 * the week on the Schedules screen in the camp's own Salesforce (API-1.28), then the view's data.
 */
function toolResult(said) {
  const answer = toAgent(said);
  const content = [{ type: "text", text: answer.text }];
  if (answer.about) content.unshift({ type: "text", text: answer.about });
  // Which season Shoresh used, named or not (API-1.108): say it to the person.
  if (answer.season) {
    content.push({ type: "text", text: `Season used: ${answer.season}.` });
  }
  // The special days the published week has, named, so a day isn't read as its few rows (API-1.149).
  if (answer.specialDays === null) {
    content.push({
      type: "text",
      text: "Which days of this week a special day replaced couldn't be read this time: read_special_days says which days have one."
    });
  } else if (answer.specialDays?.length) {
    content.push({
      type: "text",
      text: `Special days this week, each replacing its whole day: ${answer.specialDays
        .map(
          (d) =>
            `${d.day} ${d.date}, ${d.special_day}${d.program ? ` (${d.program} only)` : ""}`
        )
        .join(
          "; "
        )}. On those days the rows are only what the special day's own schedule has: say the day is that special day.`
    });
  }
  // What the published week had no room for, as the Schedules screen lists it (INGEST-4.20).
  if (answer.notPlaced === null) {
    content.push({ type: "text", text: NOT_PLACED_UNREAD });
  } else if (answer.notPlaced?.length) {
    content.push({
      type: "text",
      text: `Not placed, the cell was taken: ${answer.notPlaced.join("; ")}. These are in no row: say so.`
    });
  }
  const opens = answer.weekView?.opens;
  if (typeof opens === "string" && /^https:\/\//.test(opens)) {
    content.push({
      type: "text",
      text: `Open this week on Shoresh's Schedules screen: ${opens}`
    });
  }
  return {
    content,
    ...(answer.weekView
      ? { structuredContent: { week_view: answer.weekView } }
      : {}),
    isError: !answer.ok
  };
}

const NO_SF =
  "The Salesforce command line isn't installed on this computer. Install it from https://developer.salesforce.com/tools/salesforcecli, then ask again.";

const SIGNING_IN =
  "Your browser has opened at Salesforce's sign-in page. Sign in and click Allow, then ask me again.";

/** The one sign-in under way, shared by every action asked meanwhile (one browser page, once). */
let signingIn = null;
/** Why the last sign-in failed, said on the next call that still isn't signed in (API-1.17). */
let signInFailed = null;

/** A sign-in's failure as the person hears it: its own sentence, or SIGN_IN_FAILED. */
function signInSaid(e, log) {
  if (e instanceof Error && !scriptError(e) && e.message) return e.message;
  log(`Shoresh: the sign-in failed (${e?.name ?? typeof e})`);
  return SIGN_IN_FAILED;
}

/**
 * One action; when the person isn't signed in and `browserSignIn` is on (the Claude Desktop
 * extension), their browser opens at Salesforce's sign-in page, once, and the answer says to ask
 * again after signing in: the sign-in can take longer than an AI app waits for one answer. A
 * sign-in that failed is said on the next call, once; the call after opens the page again.
 */
async function act(
  name,
  input,
  {
    org,
    browserSignIn,
    host,
    callFn,
    sf,
    mayRead,
    inScript = false,
    log = () => {}
  }
) {
  try {
    // The Yes names the Salesforce (API-1.171); nobody is asked in a script, so it isn't read.
    const done = await callFn(name, input, {
      org,
      mayRead,
      namesSalesforce: !inScript
    });
    // Signed in after all: an earlier failure is no longer news.
    signInFailed = null;
    return done;
  } catch (e) {
    if (!/^Couldn't reach Salesforce/.test(e.message)) throw e;
    if (!(await sf.installed())) throw new Error(NO_SF);
    if (!browserSignIn) throw e;
    if (!signingIn && signInFailed) {
      const said = signInFailed;
      signInFailed = null;
      throw new Error(said);
    }
    if (!signingIn) {
      signingIn = Promise.resolve()
        .then(() => sf.signIn(org, host))
        .catch((failed) => {
          signInFailed = signInSaid(failed, log);
        })
        .then(() => {
          signingIn = null;
        });
    }
    throw new Error(SIGNING_IN);
  }
}

/**
 * Files the person said yes to Shoresh reading, while this connector runs (API-1.160): each place
 * as written, with the file it was when read (pdf.js: real place, size, last change, which file),
 * so a review and its save don't ask twice, but a file changed or swapped since is asked about
 * again. The connector can't tell one chat from another, so a yes lasts while it runs.
 */
const approvals = new Map();

/**
 * Whether Shoresh may read a file the AI names by its place on this computer (API-1.160): only on
 * the person's own Yes, in the dialog ask-first changes use (API-1.153), naming the place. Nothing
 * on disk is looked at to ask. "yes", or why not: "no", "no answer", "unshown", "unasked", "late",
 * or "script" (nobody is asked in a script, and a script never reads one, a yes before or not).
 * The dialog closes in time, as ask-first's does. approved(place) and remember(place, file) keep
 * the file as it was at a yes (pdf.js compares it before reading).
 */
function readsOnYes({ ask, inScript, log, started, now = Date.now }) {
  const mayRead = async (place, what) => {
    if (inScript) return "script";
    const left = Math.floor(WAIT_SECONDS - (now() - started) / 1000);
    const answer =
      left < SHORTEST
        ? "late"
        : await ask(
            `Let Shoresh read this file from your computer, for ${what}?\n\n${place}`,
            left
          );
    log(`Shoresh: the person's answer to reading a file: ${answer}`);
    return answer;
  };
  mayRead.approved = (place) => (inScript ? undefined : approvals.get(place));
  mayRead.remember = (place, file) => {
    if (!inScript) approvals.set(place, file);
  };
  return mayRead;
}

/**
 * One tool call answered as MCP answers it, with what was said (`said`) as code mode has it. An
 * ask-first action is done only on the person's own Yes on their screen (API-1.153).
 */
async function answerTool(
  name,
  input,
  { log, ask, inScript, support, now = Date.now, ...options }
) {
  // Whether this tool changed something Shoresh answered done, so an error after it can't say
  // nothing was changed (API-1.166).
  let changed = false;
  const changes = byName(name)?.method !== "GET";
  const sent = {
    ...options,
    log,
    inScript,
    mayRead: readsOnYes({ ask, inScript, log, started: now(), now })
  };
  const acted = async (asked) => {
    const done = await act(name, asked, sent);
    if (changes && done?.ok && !done.asksFirst) changed = true;
    return done;
  };
  try {
    // Every action, not only those marked asksFirst: the AI's confirm is never sent, and if
    // Shoresh asks first, the person is asked and its confirm never reaches the AI (API-1.153).
    const answer = await withPersonsYes(name, input, {
      act: acted,
      ask,
      inScript,
      log
    });
    const result = toolResult(answer);
    if (result.structuredContent) {
      log(`Shoresh: answered ${name} with the week view attached`);
    }
    return { ...result, said: toAgent(answer) };
  } catch (e) {
    // Only Shoresh's own sentences pass as they are; anything else (a bug, or Node's own failure,
    // whose words name this computer) is the screens' sentence with a kept code (API-1.166).
    const text =
      scriptError(e) || !e?.message
        ? await support(String(name), e, { changed })
        : e.message;
    return {
      content: [{ type: "text", text }],
      isError: true,
      said: { ok: false, text }
    };
  }
}

/** What a script's call gets back: code mode's answer (API-1.114, 1.115), without the view's data. */
function forScript({ ok, status, text, about, season, asksFirst }) {
  return { ok, status, text, about, season, asksFirst };
}

/** One JSON-RPC message in, its answer out (null for a notification). */
async function handle(
  message,
  {
    org,
    browserSignIn = false,
    host,
    callFn = call,
    sf = { installed: () => sfInstalled(), signIn },
    ask = askPerson,
    // One line to standard error, which Claude Desktop keeps in mcp-server-Shoresh.log (API-1.29).
    log = (line) => process.stderr.write(`${line}\n`),
    // An error no Shoresh sentence explains, said with a support code it kept (API-1.166).
    support = (name, e, { changed } = {}) =>
      supportFor(name, e, { org, changed }),
    now = Date.now
  } = {}
) {
  const { id, method, params } = message;
  if (id === undefined || id === null) return null;
  const fail = (code, text, data) => ({
    jsonrpc: "2.0",
    id,
    error: { code, message: text, ...(data ? { data } : {}) }
  });
  // 2026-07-28 when the request names it; `initialize` and 2025-06-18 named are 2025-06-18's.
  const version = params?._meta?.[VERSION_KEY];
  const modern =
    method === "server/discover" ||
    (method !== "initialize" &&
      version !== undefined &&
      version !== LEGACY_VERSION);
  if (modern && version !== undefined && !VERSIONS.includes(version)) {
    // 2025-06-18 named too, so an AI app that can't use 2026-07-28 starts with `initialize`.
    return fail(-32022, "Unsupported protocol version", {
      supported: [...VERSIONS, LEGACY_VERSION],
      requested: version
    });
  }
  const reply = (result) => ({
    jsonrpc: "2.0",
    id,
    result: modern ? { resultType: "complete", ...result } : result
  });
  const kept = (result) => reply(modern ? { ...result, ...NOT_KEPT } : result);
  // This copy's own version (its manifest.json); none in the repo.
  const serverInfo = () => ({
    name: "shoresh",
    version: ownVersion() ?? "0.0.0"
  });
  const unknown = () => fail(-32601, `Unknown request: ${printable(method)}`);
  // A uri that isn't text is refused before anything reads it.
  const badUri = () =>
    params?.uri !== undefined && typeof params.uri !== "string";
  const notText = () => fail(-32602, "The uri must be text.");
  /**
   * A skills answer (2026-07-28 only): a skill or file that isn't served, or a file gone from
   * disk, is the extension's -32602; anything else that fails reading it is -32603.
   */
  const skillAnswer = (answer) => {
    try {
      const result = answer();
      if (result) return kept(result);
    } catch (e) {
      if (e.code !== "ENOENT") {
        // Fixed words: the error's own message can hold a file path and the person's username.
        log(
          `Shoresh: a skill file couldn't be read${e.code ? ` (${e.code})` : ""}`
        );
        return fail(-32603, "The skill couldn't be read.");
      }
    }
    log(`Shoresh: no skill file at ${printable(params?.uri)}`);
    return fail(-32602, `No skill is served at ${printable(params?.uri)}`);
  };
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: LEGACY_VERSION,
        capabilities: CAPABILITIES_DECLARED,
        serverInfo: serverInfo(),
        ...startupInstructions()
      });
    case "server/discover":
      return kept({
        supportedVersions: VERSIONS,
        capabilities: DISCOVERED,
        _meta: { "io.modelcontextprotocol/serverInfo": serverInfo() },
        ...startupInstructions()
      });
    case "ping":
      return reply({});
    case "tools/list":
      return kept({ tools: tools() });
    case "resources/list":
      return kept({ resources: [WEEK_VIEW] });
    case "resources/read":
      if (badUri()) return notText();
      if (modern && String(params?.uri).startsWith(skills.SCHEME)) {
        return skillAnswer(() => {
          const file = skills.readSkillFile(params.uri);
          return file && { contents: [file] };
        });
      }
      if (params?.uri !== WEEK_VIEW.uri) {
        // A page that isn't there: 2026-07-28 calls it invalid params.
        return fail(
          modern ? -32602 : -32002,
          `No such page: ${printable(params?.uri)}`
        );
      }
      log("Shoresh: the AI asked for the week view");
      return kept({
        contents: [{ ...WEEK_VIEW, text: weekViewPage() }]
      });
    case "tools/call": {
      const options = {
        org,
        browserSignIn,
        host,
        callFn,
        sf,
        log,
        ask,
        support,
        now
      };
      if (params?.name === script.NAME) {
        // Its own arguments are held as every action's are (API-1.185).
        const untaken = notTaken(
          { ...script.scriptTool([]), name: script.NAME },
          params.arguments
        );
        if (untaken) {
          return reply({
            content: [{ type: "text", text: untaken }],
            isError: true
          });
        }
        // Each call the script makes is answered as the same tool call would be (API-1.120).
        const ran = await script.runScript(params?.arguments?.script, {
          callAction: async (name, input) => {
            const result = await answerTool(name, input, {
              ...options,
              inScript: true
            });
            return {
              answer: forScript(result.said),
              lines: result.content.map((c) => c.text)
            };
          }
        });
        return reply({
          content: [{ type: "text", text: ran.text }],
          isError: !ran.ok
        });
      }
      const result = await answerTool(
        params?.name,
        params?.arguments ?? {},
        options
      );
      delete result.said;
      return reply(result);
    }
    case "skills/list":
      if (!modern) return unknown();
      return skillAnswer(() => ({ skills: skills.skills() }));
    case "skills/get":
      if (!modern) return unknown();
      if (badUri()) return notText();
      return skillAnswer(() => {
        const entry = skills.skill(params?.uri);
        return entry && { skill: entry };
      });
    default:
      return unknown();
  }
}

function orgFrom(argv, env) {
  const i = argv.indexOf("--org");
  return i >= 0 ? argv[i + 1] : env.CONNECTOR_ORG;
}

/** The My Domain host from what the person typed: a web address, or a Lightning page's. */
function hostFrom(typed) {
  const host = String(typed || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase()
    .replace(/\.lightning\.force\.com$/, ".my.salesforce.com");
  return host || undefined;
}

/**
 * Answers MCP messages on standard input, one a line, as the person signed in to `org`.
 * CONNECTOR_SIGN_IN=browser (the Claude Desktop extension) signs in through the browser when
 * needed, at CONNECTOR_SALESFORCE (a My Domain host) if given.
 */
function serve(org, env = process.env) {
  const options = {
    org,
    browserSignIn: env.CONNECTOR_SIGN_IN === "browser",
    host: hostFrom(env.CONNECTOR_SALESFORCE)
  };
  let buffered = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, end).trim();
      buffered = buffered.slice(end + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Unreadable JSON." } })}\n`
        );
        continue;
      }
      handle(message, options)
        .catch((e) => {
          // Anything thrown is answered, and the connector stays up for the next request.
          process.stderr.write(`Shoresh: a request failed (${e?.name})\n`);
          return {
            jsonrpc: "2.0",
            id: message?.id ?? null,
            error: { code: -32603, message: "Shoresh couldn't answer that." }
          };
        })
        .then((answer) => {
          if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
        });
    }
  });
}

if (require.main === module) serve(orgFrom(process.argv, process.env));

module.exports = {
  tools,
  forTheAi,
  handle,
  orgFrom,
  serve,
  hostFrom,
  toolResult,
  printable,
  WEEK_VIEW,
  VERSIONS
};
