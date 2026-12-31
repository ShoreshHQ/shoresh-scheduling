/**
 * The camp's Salesforce as a place: everything that knows how to reach it. The connector asks a
 * place three things: where() (the camp), ask({ api, method, fields }) (one request as the person,
 * answered as a kind) and its words. open() takes the place's settings (signInSettings); the person
 * is signed back in inside ask, for the one request refused. place.js chooses the place; another
 * one is another file like this.
 *
 * Each request is made by the Salesforce command line itself (`sf api request rest`, sfProcess.js),
 * signed in as the person through its own sign-in store (`sf org login web` once), so it has exactly
 * that person's access (API-1.7). This code never sees, keeps or shows the sign-in (API-1.8).
 *
 * A packaged Shoresh's actions are at /services/apexrest/<namespace>/v1/<api> (ADR 0024). The
 * namespace isn't guessed: Salesforce says it, as the prefix of the package's own Connector
 * static resource (none where Shoresh isn't packaged, as in the test org). The same record's
 * description names the connector version the camp ships (scripts/build-connect.js writes it).
 */
const { NO_TIME, TOO_MUCH, runSf } = require("./sfProcess");
const { versionIn, scriptError } = require("./common");

// Only Shoresh's own copy (API-1.170): the package's (namespace HereComesThe), or, where Shoresh isn't
// packaged (the unpackaged build the test org deploys), the org's own unpackaged one. Another
// package's resource of that name is never picked, and the package's wins over a look-alike.
const QUERY =
  "SELECT NamespacePrefix, Description FROM StaticResource WHERE Name = 'Connector' AND (NamespacePrefix = 'HereComesThe' OR NamespacePrefix = null) ORDER BY NamespacePrefix NULLS LAST LIMIT 1";
// Which Salesforce this is, for the person's Yes (API-1.171): its name, and whether it is a sandbox.
const SALESFORCE_QUERY = "SELECT Name, IsSandbox FROM Organization LIMIT 1";
const API_VERSION = "v67.0";

/**
 * What Salesforce says of the camp's Shoresh: { namespace, version }. ask(request) answers
 * Salesforce's { status, body }. Where it can't be read, no namespace and no version, read: false
 * so it is asked again next time, and Salesforce's response, so why can be said (API-1.155).
 */
async function campOf(ask) {
  const read = await ask({
    path: `/services/data/${API_VERSION}/query?${new URLSearchParams({ q: QUERY })}`,
    method: "GET"
  });
  let records;
  try {
    records = read.status === 200 && JSON.parse(read.body).records;
  } catch {
    records = null;
  }
  if (!Array.isArray(records))
    return { namespace: "", version: null, read: false, response: read };
  const [record] = records;
  if (!record) return { namespace: "", version: null };
  return {
    namespace: record.NamespacePrefix || "",
    version: versionIn(record.Description)
  };
}

/**
 * Which Salesforce ask(request) reaches: { name, sandbox }, or null when Salesforce didn't say.
 */
async function salesforceOf(ask) {
  const read = await ask({
    path: `/services/data/${API_VERSION}/query?${new URLSearchParams({ q: SALESFORCE_QUERY })}`,
    method: "GET"
  });
  let record;
  try {
    record = read.status === 200 && JSON.parse(read.body).records[0];
  } catch {
    record = null;
  }
  const name = record && String(record.Name ?? "").trim();
  return name ? { name, sandbox: record.IsSandbox === true } : null;
}

/** The Salesforce a Yes acts in, as the person reads it: "Maple Grove Day Camp (a sandbox)". */
function salesforceSaid(where) {
  return `${where.name}${where.sandbox ? " (a sandbox)" : ""}`;
}

/**
 * What Salesforce says of the camp's Shoresh (camp.js), kept once read for each sign-in while the
 * connector runs: its namespace doesn't change under a running connector.
 */
const camps = new Map();
async function campFor(org, asked) {
  if (!camps.has(org)) {
    const camp = await campOf(asked);
    if (camp.read === false) return camp;
    camps.set(org, camp);
  }
  return camps.get(org);
}

/** One action's web address: /services/apexrest/[<namespace>/]v1/<api>[?<fields>]. */
function address(namespace, api, fields = {}) {
  const query = new URLSearchParams(fields).toString();
  const base = `/services/apexrest/${namespace ? `${namespace}/` : ""}v1/${api}`;
  return query ? `${base}?${query}` : base;
}

/** A read of an action's address: GET with the fields as its query. */
function read(namespace, api, fields) {
  return { path: address(namespace, api, fields), method: "GET" };
}

/** A save to an action's address: POST with the body as JSON. */
function send(namespace, api, body) {
  return {
    path: address(namespace, api),
    method: "POST",
    body: JSON.stringify(body)
  };
}

/** The web request for one of Shoresh's addresses: a read's fields as its query, a save's as JSON. */
function webRequest({ api, method, fields }, namespace = "") {
  return method === "GET"
    ? read(namespace, api, fields)
    : send(namespace, api, fields);
}

/** The sf command line's words for one request; the body goes in on standard input. */
function sfArgs(request, org) {
  if (org && (!/^[\w.@-]+$/.test(org) || org.startsWith("-"))) {
    throw new Error("That isn't a Salesforce sign-in name.");
  }
  const args = [
    "api",
    "request",
    "rest",
    request.path,
    "--method",
    request.method,
    "--include"
  ];
  if (request.body !== undefined) args.push("--body", "-");
  if (org) args.push("--target-org", org);
  return args;
}

/**
 * sf's `--include` output: "HTTP/1.1 <status>", its headers ("name: value", one a line), maybe a
 * blank line, then Shoresh's answer. Only the status and the answer are kept; a line sf prints
 * before the status (a warning) is passed over.
 */
function readResponse(stdout) {
  const at = stdout.search(/^HTTP\/[\d.]+ \d{3}/m);
  if (at < 0) return null;
  const from = stdout.slice(at);
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(from);
  const lines = from.split(/\r?\n/).slice(1);
  let start = 0;
  while (start < lines.length && /^[A-Za-z0-9-]+:( |$)/.test(lines[start]))
    start++;
  if (lines[start] === "") start++;
  return { status: Number(status[1]), body: lines.slice(start).join("\n") };
}

/**
 * One request as the person, answered as a kind (the sentence is this place's, what it means is the
 * connector's): { kind: "answered", status, body }; "signed-out"; "not-allowed" (the camp hasn't
 * allowed it yet); "too-big"; or "no-answer", with Salesforce's own response when it gave one.
 * said: the sentence; readSaid: the one for a read, which changed nothing (API-1.126). Each has
 * REQUEST_TIME to be answered (API-1.168). Salesforce answering for itself with a 5xx (a 502, 503
 * or 504, its own SERVER_UNAVAILABLE, or a page that isn't Shoresh's) is Salesforce not
 * answering: whether a change was done can't be told (API-1.126).
 */
async function ask(request, org, run) {
  const out = await run(sfArgs(request, org), request.body, REQUEST_TIME);
  const response = readResponse(out);
  if (!response) {
    // The camp's Salesforce lets only admins sign in with the command line until it is installed.
    if (APP_NOT_INSTALLED_SAID.test(out)) {
      return { kind: "not-allowed", said: APP_NOT_INSTALLED };
    }
    // Told to sign in only when sf says the sign-in isn't there (or sf itself isn't, ENOENT).
    if (SIGNED_OUT.test(out)) {
      return {
        kind: "signed-out",
        said: `Couldn't reach Salesforce${org ? ` as "${org}"` : ""}. Sign in once with: sf org login web${org ? ` --alias ${org}` : ""}`
      };
    }
    // The answer came but was too big to read: said as it is, never as no answer.
    if (out === TOO_MUCH) {
      return { kind: "too-big", said: ANSWER_TOO_BIG, readSaid: READ_TOO_BIG };
    }
    return noAnswer();
  }
  if (stoppedByLimit(response)) {
    return {
      kind: "answered",
      status: response.status,
      body: JSON.stringify({ message: TOO_BIG }),
      // As Salesforce sent it, for the connection test.
      raw: response
    };
  }
  if (notOurAnswer(response)) return noAnswer(response);
  return { kind: "answered", ...response };
}

/** Salesforce didn't answer (API-1.126), with its own response when it gave one. */
function noAnswer(response) {
  return {
    kind: "no-answer",
    said: NO_ANSWER,
    readSaid: READ_NO_ANSWER,
    ...(response ? { response } : {})
  };
}

/**
 * A 5xx Shoresh didn't answer itself (API-1.126): any 502, 503 or 504 (a gateway or Salesforce
 * down), and any other 5xx whose body isn't Shoresh's own { message } (AgentRequest's 500 is).
 */
function notOurAnswer(response) {
  if (response.status < 500) return false;
  if ([502, 503, 504].includes(response.status)) return true;
  try {
    const parsed = JSON.parse(response.body);
    return !(
      parsed &&
      !Array.isArray(parsed) &&
      typeof parsed.message === "string" &&
      Object.keys(parsed)
        .filter((key) => key !== "season")
        .join() === "message"
    );
  } catch {
    return true;
  }
}

// How long one request may take before sf is stopped and the person is told Salesforce didn't
// answer (API-1.168): generous, so a big import's save still fits.
const REQUEST_TIME = 3 * 60 * 1000;
// A read Salesforce didn't answer, or answered with more than Shoresh reads: nothing was changed.
const READ_NO_ANSWER =
  "Salesforce didn't answer just now. Nothing was changed. Try again in a moment.";
const READ_TOO_BIG =
  "Salesforce's answer was too big for Shoresh to read at once, so trying again won't help. Nothing was changed. Open Help in Settings, or write to imshoresh@gmail.com.";
// Said for it (API-1.168): the answer came, so a change may have been done; it would be as big again.
const ANSWER_TOO_BIG =
  "Salesforce's answer was too big for Shoresh to read, so trying again won't help, and Shoresh can't tell whether this was done. If it was a change, read first to see whether it went through. Open Help in Settings, or write to imshoresh@gmail.com.";

// Salesforce refusing a person who isn't an admin until the camp installs the command line's own
// app (Salesforce Help 005132365): "OAUTH_APPROVAL_ERROR_GENERIC", "app must be installed into org".
const APP_NOT_INSTALLED_SAID =
  /OAUTH_APPROVAL_ERROR_GENERIC|app must be installed into org/i;
// Said in the camp's words, with the admin's clicks (API-1.169, API-1.162).
const APP_NOT_INSTALLED =
  "Your Salesforce lets only its admins connect an AI until an admin allows it. Ask your Salesforce admin to connect their own AI to Shoresh once, then click Setup, Connected Apps OAuth Usage, Salesforce CLI, Install, Install. Then ask again.";

// What sf says when its sign-in is missing, expired or refused (API-1.126): a refresh that failed
// for the network ("due to: connect ETIMEDOUT") is not one. A sign-in whose org is gone is one:
// Salesforce answers that org's address with a web page and status 420 (sf says it either way,
// as html content or as ERROR_HTTP_420); any other page (a 503 while Salesforce is down) is
// Salesforce not answering.
const SIGNED_OUT =
  /ENOENT|NamedOrgNotFound|NoOrgFound|NoDefaultEnv|No authorization information|No default (target|environment)|expired access\/refresh token|invalid_grant|inactive user|authentication failure|INVALID_SESSION_ID|Session expired|HTTP status code: 420\b|ERROR_HTTP_420\b/i;

// Signed in, but Salesforce didn't answer (API-1.126): never a sign-in, and never "nothing changed".
const NO_ANSWER =
  "Salesforce didn't answer just now, so Shoresh can't tell whether this was done. Try again in a moment; if it was a change, read first to see whether it went through.";

// Salesforce didn't say where Shoresh is, so the action was never sent (API-1.155).
const CAMP_UNREAD =
  "Salesforce didn't answer just now. Try again in a moment; nothing was changed.";

// The screens' own sentence for it (errors TOO_BIG; connect.test.js keeps the two the same).
const TOO_BIG =
  "This camp is bigger than Salesforce lets Shoresh handle in one go, so trying again won't help. Open Help in Settings, or write to imshoresh@gmail.com.";

/**
 * A Salesforce limit stopped the request (a big import, undo or copy): Apex can't catch that, so
 * Salesforce answers it itself. Said as the screens say it (errors).
 */
function stoppedByLimit(response) {
  return (
    response.status === 500 &&
    /^System\.LimitException:/.test(saidBy(response.body))
  );
}

// What Salesforce's own answer says: its refusal, a {message}, or the text as it came.
function saidBy(body) {
  const own = ownRefusal(body);
  if (own !== null) return own;
  try {
    return String(JSON.parse(body).message);
  } catch {
    return body.trim();
  }
}

const NO_PERMISSION_SET =
  "Your Salesforce account doesn't have the Shoresh permission set for this, so nothing was done. A Salesforce admin can give it to you: Shoresh Scheduler for a person, or the one Send or Read permission set for a connection.";

// A record ID (every ID of an org has zeros after its three-character kind), and a custom
// field's or object's name. Shoresh's own refusals hold neither; Salesforce's own can.
const RECORD_ID =
  /\b[a0][0-9A-Za-z]{2}[0-9A-Za-z]{2}0{3}(?:[0-9A-Za-z]{10}|[0-9A-Za-z]{7})\b/g;
const FIELD_NAME = /\b\w+__(?:c|r|e|mdt)\b/g;

// The class refusal a support code can't be kept past.
const NO_CLASS_ACCESS = /access to the Apex class/;

/**
 * A refusal in Salesforce's own shape, as words a person can act on, or null when the answer isn't
 * one. noAccess: the action's own words for Salesforce refusing its class (API-1.167).
 */
function ownRefusal(body, noAccess = NO_PERMISSION_SET) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  // Salesforce's own refusal names Shoresh's insides: said in words a person can act on (API-1.105).
  if (/access to the Apex class/.test(String(parsed[0]?.message))) {
    return noAccess;
  }
  return parsed[0] && parsed[0].errorCode
    ? parsed.map((p) => p.message).join("\n")
    : null;
}

/** Why a support code wasn't kept, for the connector's own log. */
function notKept(response) {
  const why = NO_CLASS_ACCESS.test(String(response?.body ?? ""))
    ? " (keeping support codes needs the Shoresh Scheduler permission set)"
    : "";
  return `not kept in the camp's Salesforce${why}, so it wasn't given`;
}

/** An answer's text without Salesforce's record IDs and field names. */
function withoutInsides(text) {
  return text.replace(RECORD_ID, "(a record)").replace(FIELD_NAME, "(a field)");
}

/** Whether sf answers at all (installed and found). */
async function sfInstalled(run = runSf) {
  return /@salesforce\/cli/.test(await run(["--version"]));
}

/**
 * Opens the person's browser at Salesforce's own sign-in page and waits (up to five minutes)
 * while they sign in; sf keeps the sign-in under `org`. Nothing it prints is kept (API-1.8): it is
 * only looked at for whether the sign-in was made (sf says "Successfully authorized"), and if not,
 * why, which rejects with that sentence (API-1.17): Salesforce refusing a person until the camp
 * installs the command line's app (API-1.169), sign-in's own port in use, five minutes gone, or
 * anything else. An address that isn't Salesforce's rejects before the browser opens.
 * host: the camp's My Domain host; without one, Salesforce's usual sign-in page.
 */
async function signIn(org, host, run = runSf) {
  const args = ["org", "login", "web", "--alias", org];
  if (host) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.salesforce\.com$/i.test(host)) {
      throw new Error(
        "That isn't a Salesforce address, like camp.my.salesforce.com."
      );
    }
    args.push("--instance-url", `https://${host}`);
  }
  const out = String((await run(args, "", SIGN_IN_TIME)) ?? "");
  if (/Successfully authorized/i.test(out)) return;
  if (APP_NOT_INSTALLED_SAID.test(out)) throw new Error(APP_NOT_INSTALLED);
  if (/EADDRINUSE|Cannot start the OAuth redirect server on port/i.test(out)) {
    throw new Error(SIGN_IN_PORT);
  }
  if (out === NO_TIME) throw new Error(SIGN_IN_SLOW);
  throw new Error(SIGN_IN_FAILED);
}

// How long a browser sign-in may take (API-1.17).
const SIGN_IN_TIME = 5 * 60 * 1000;
// Why a browser sign-in didn't finish, as the person hears it on the next call (API-1.17).
const SIGN_IN_FAILED =
  "Salesforce's sign-in didn't finish, so Shoresh isn't connected yet. Check that the Salesforce address in Shoresh's settings in Claude is your camp's (or leave it empty), then ask me again.";
const SIGN_IN_SLOW =
  "Salesforce's sign-in page waited five minutes without a sign-in, so Shoresh isn't connected yet. Ask me again to open it once more.";
const SIGN_IN_PORT =
  "Salesforce's sign-in couldn't start, because another sign-in to Salesforce is already open on this computer. Finish or close it (or the program using it), then ask me again.";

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
 * What a signed-out answer becomes where the person can be asked to sign in (API-1.17): their
 * browser opens at the sign-in page and the answer says to ask again ("signing-in"), or it says
 * why not; without browserSignIn it stays as it was. sf stands in for the Salesforce command line
 * in tests.
 */
async function signBackIn(signedOut, { org, browserSignIn, host, sf, log }) {
  if (!(await sf.installed())) return { ...signedOut, said: NO_SF };
  if (!browserSignIn) return signedOut;
  if (!signingIn && signInFailed) {
    const said = signInFailed;
    signInFailed = null;
    return { ...signedOut, said };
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
  return { kind: "signing-in", said: SIGNING_IN };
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
 * How this place signs in, from the connector's environment: CONNECTOR_SIGN_IN=browser (the Claude
 * Desktop extension) signs in through the browser when needed, at CONNECTOR_SALESFORCE (a My Domain
 * host) if given.
 */
function signInSettings(env) {
  return {
    browserSignIn: env.CONNECTOR_SIGN_IN === "browser",
    host: hostFrom(env.CONNECTOR_SALESFORCE)
  };
}

/** The Yes's first line: which Salesforce it acts in (API-1.171), on one line so a camp's name can't push the question down. */
function whereSaid(where) {
  return `In Salesforce: ${salesforceSaid(where).replace(/[\r\n\u0085\u2028\u2029]+/g, " ")}`;
}

// What this place says in its own words; the connector decides when.
const words = {
  campUnread: CAMP_UNREAD,
  noOrgNamed: "Say which Salesforce sign-in after --org, like: --org shoresh",
  ownScreen: "on Shoresh's own screen in Salesforce",
  whereSaid,
  ownRefusal,
  notKept,
  withoutInsides,
  check: {
    connected:
      "Connected: your AI can now see and change your camp's schedules, with the same access you have in Salesforce.",
    noAnswer:
      "Salesforce didn't answer just now. Try the test again in a moment.",
    signedOut:
      "Not signed in to Salesforce yet, or the Salesforce command line isn't installed.",
    notThere:
      "Shoresh isn't in this Salesforce, or your account can't see it. Ask your Salesforce admin."
  }
};

// Thrown to leave the camp read with the kind that stopped it.
const STOPPED = Symbol("stopped");

/**
 * The person's Salesforce, opened for one action. where() answers the camp: { kind: "answered",
 * version, prefix (its field names' and addresses' namespace), camp() (which Salesforce, read
 * fresh each time, or null) }, or { kind: "unread", response }, or the kind that stopped the read.
 * fresh: read now, not from what is kept. ask({ api, method, fields }) answers as ask above.
 * browserSignIn and host: signInSettings'; inChat: someone is there to be asked to sign in (the AI
 * connection; the command line, code mode and the connection test only say so). run, camp and sf
 * stand in for the Salesforce command line and the kept camp in tests.
 */
function open({
  org,
  run = runSf,
  camp = campFor,
  browserSignIn = false,
  host,
  inChat = false,
  sf = { installed: () => sfInstalled(), signIn },
  log = () => {}
} = {}) {
  let namespace = "";
  // Every request goes here, so only the one refused waits on a sign-in; none is sent twice.
  const sent = async (request, signsIn = inChat) => {
    const got = await ask(request, org, run);
    // Signed in after all: an earlier sign-in's failure is no longer news.
    if (got.kind === "answered") signInFailed = null;
    if (got.kind !== "signed-out" || !signsIn) return got;
    return signBackIn(got, { org, browserSignIn, host, sf, log });
  };
  return {
    async where({ fresh = false } = {}) {
      let stopped = null;
      const read = async (request) => {
        const got = await sent(request);
        if (got.kind === "answered") return got;
        if (got.kind === "no-answer") {
          return got.response ?? { status: 0, body: "" };
        }
        stopped = got;
        throw STOPPED;
      };
      let said;
      try {
        said = await (fresh ? campOf(read) : camp(org, read));
      } catch (e) {
        if (e !== STOPPED) throw e;
        return stopped;
      }
      if (said.read === false) {
        return { kind: "unread", response: said.response };
      }
      namespace = said.namespace;
      return {
        kind: "answered",
        version: said.version,
        prefix: namespace,
        camp: () =>
          salesforceOf(async (request) => {
            const got = await sent(request);
            return got.kind === "answered" ? got : { status: 0, body: "" };
          })
      };
    },
    // Keeping a support code never opens a sign-in page: it goes with an error already said.
    ask: (wanted) =>
      sent(
        webRequest(wanted, namespace),
        inChat && wanted.api !== "keep_support_code"
      )
  };
}

module.exports = {
  open,
  words,
  signInSettings,
  hostFrom,
  // This place's own, for those that reach Salesforce directly (the tests, scripts/).
  QUERY,
  campOf,
  salesforceOf,
  salesforceSaid,
  address,
  webRequest,
  sfArgs,
  readResponse,
  sfInstalled,
  signIn,
  TOO_BIG,
  NO_ANSWER,
  APP_NOT_INSTALLED,
  REQUEST_TIME,
  SIGN_IN_FAILED,
  SIGN_IN_SLOW,
  SIGN_IN_PORT,
  ANSWER_TOO_BIG,
  READ_NO_ANSWER,
  READ_TOO_BIG
};
