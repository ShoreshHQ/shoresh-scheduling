/**
 * The one small client the MCP server and the command line share. Each action is made by the
 * Salesforce command line itself (`sf api request rest`), signed in as the person through its own
 * sign-in store (`sf org login web` once), so it has exactly that person's access (API-1.7). This
 * code never sees, keeps or shows the sign-in (API-1.8).
 */
const { byName } = require("./capabilities");
const { NO_TIME, TOO_MUCH, runSf } = require("./sfProcess");
const {
  FAMILIES,
  loadFamily,
  loadViews,
  importModules,
  exportModules
} = require("./families");
const undoHeld = require("./undo");
const { namesTwins, namedAsShown } = require("./scheduleViewsNamed");
const { forAi } = require("./screenWords");
const {
  campOf,
  salesforceOf,
  notCampsOwn,
  read,
  send,
  requestFor
} = require("./camp");
const {
  supportSaid,
  scriptError,
  scriptDetail,
  NOTHING_HAPPENED
} = require("./support");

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
 * Do one action as the person. Answers { ok, status, text }: text is Shoresh's own answer, so a
 * conflict or a refusal reaches the agent as the same plain sentence a person sees (API-1.9).
 * A read's answer also has about (what the answer is and is not, API-1.27), and a schedule
 * read's has weekView: what Shoresh's own view of the week draws (API-1.26), when it could be read,
 * and specialDays: the special days it names over a day (API-1.149), null when it couldn't be read;
 * and notPlaced: what its joined cells had no room for (INGEST-4.20), null likewise.
 */
async function call(name, input, options = {}) {
  const untaken = notTaken(byName(name), input);
  if (untaken) return { ok: false, status: 400, text: untaken, resend: true };
  // Which season Shoresh used (API-1.108): the last one any of the call's requests said.
  let season;
  const run = options.run ?? runSf;
  const done = await callOnce(name, input, {
    ...options,
    run: async (...args) => {
      const out = await run(...args);
      const said = seasonIn(readResponse(out)?.body);
      if (said) season = said;
      return out;
    }
  });
  const said = withSeasonNamed(
    season && done && !done.season ? { ...done, season } : done,
    input
  );
  // Shoresh asked first and did nothing yet (API-1.106): never mistaken for done (API-1.115).
  return said?.ok && said.asks ? { ...said, asksFirst: true } : said;
}

// An input that narrows what an action covers, told by its name: left out, the action covers more.
const NARROWS =
  /^(only_|to_|through_|for_|from_)?(date|day|weekday|group|division|program|week|time|period|camper|bunk|cell|column|activity|activities|elective|location)s?(_.*|name)?$/i;

/**
 * An input the action doesn't take, said before anything is read or sent, or null (API-1.185): a
 * request is built from the listed inputs only, so one more would be dropped without a word and a
 * narrower ask ("this group only") done whole. The one refusal that is the AI's own call to
 * correct (API-1.105), so it says when sending it again without that input is safe. confirm is
 * Shoresh's own, sent back after the person's yes (yes.js, cli.js), on an action that may not
 * list it. Wrong or missing values are Shoresh's to refuse.
 */
function notTaken(capability, input) {
  if (!capability) return null;
  const found = unlisted(capability.inputSchema, input, "");
  if (!found) return null;
  const { name, within, listed } = found;
  const takes = Object.keys(listed).filter((each) => each !== "confirm");
  const list = takes.length
    ? `It takes: ${takes.join(", ")}.`
    : "It takes no inputs.";
  const [given, at] = [name, within].map((each) => `"${each.slice(0, 60)}"`);
  const what = within ? `${given} in ${at}` : given;
  const reads = capability.method === "GET";
  const more = reads ? "the answer covers" : "this changes";
  const without = NARROWS.test(name)
    ? `It can't be narrowed by ${given}: without it, ${more} more than that.`
    : `Without ${given} ${reads ? "the answer may cover" : "this may change"} more than was asked.`;
  const then = reads
    ? `Send it again without ${given} only if that still answers what was asked; otherwise tell the person.`
    : `Send it again without ${given} only if that still does exactly what was asked; otherwise tell the person, and don't change anything else to get around it.`;
  return `${capability.name} doesn't take ${what}. ${list} Nothing was changed. ${without} ${then}`;
}

/** The first input a schema doesn't list, looked for in every entry whose names it does, or null. */
function unlisted(field, value, within) {
  const listed =
    field.properties ??
    field.items?.properties ??
    field.items?.anyOf?.find((each) => each.properties)?.properties;
  if (!listed) return null;
  for (const item of [value].flat()) {
    if (!item || typeof item !== "object") continue;
    for (const [name, inner] of Object.entries(item)) {
      if (inner === undefined || (!within && name === "confirm")) continue;
      if (!Object.hasOwn(listed, name)) return { name, within, listed };
      const deeper = unlisted(listed[name], inner, name);
      if (deeper) return deeper;
    }
  }
  return null;
}

/**
 * A season named and found: Shoresh refuses one it doesn't have (API-1.25), so a done answer that
 * doesn't name its season (one the connector made itself: checks, versions, files, CSV) used the
 * one named (API-1.108, API-1.110).
 */
function withSeasonNamed(answer, input) {
  return answer?.ok && !answer.season && typeof input?.season === "string"
    ? { ...answer, season: input.season }
    : answer;
}

/** The season an answer says it used, if it says one. */
function seasonIn(body) {
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.season === "string" ? parsed.season : undefined;
  } catch {
    return undefined;
  }
}

async function callOnce(
  name,
  input,
  {
    org,
    run = runSf,
    camp = campFor,
    folder,
    mayRead,
    namesSalesforce = false,
    ...loaders
  } = {}
) {
  const capability = byName(name);
  if (!capability) throw new Error(`Shoresh has no action called "${name}".`);
  // What a change's answer leaves for its Undo is held here, while the connector runs (undo.js);
  // a hand edit's is held with its runs back by editCells, which knows them.
  // Whether a change Shoresh did in this call answered done (its support code aside), so a script
  // error after it never says nothing happened (API-1.126, API-1.166).
  let changed = false;
  const asked = async (request) => {
    let got;
    try {
      got = await ask(request, org, run);
    } catch (e) {
      // A read before any change was done: nothing was changed, so it says so (API-1.126).
      throw request.method === "GET" && !changed ? asARead(e) : e;
    }
    const { response, undo } = undoHeld.takeUndo(got);
    if (
      request.method !== "GET" &&
      response.status === 200 &&
      !askedIn(response.body) &&
      !/\/v1\/keep_support_code$/.test(request.path)
    ) {
      changed = true;
    }
    if (undo && undo.kind !== "edit" && undo.kind !== "lock") {
      undoHeld.hold(org, undo);
    }
    return undo ? { ...response, undo } : response;
  };
  // Where a support code is kept: through the camp's Shoresh once it is known (API-1.166).
  let keep = (api, body) => keepThrough(org, run, api, body);
  try {
    // The camp read sends nothing: Salesforce not answering it, or answering with a page of its
    // own, is said as nothing changed (API-1.155), not as can't tell.
    const said = await camp(org, async (request) => {
      try {
        return await asked(request);
      } catch (e) {
        if (e.noAnswer) return e.response ?? { status: 0, body: "" };
        throw e;
      }
    });
    // Not read: where Shoresh is (its namespace) isn't known, so nothing is sent (API-1.155).
    if (said.read === false) return campUnread(said.response);
    const old = notCampsOwn(said);
    if (old) return { ok: false, status: 400, text: old };
    const { namespace } = said;
    const at = {
      read: (api, fields) => asked(read(namespace, api, fields)),
      send: (api, body) => asked(send(namespace, api, body)),
      answer
    };
    keep = at.send;
    const done = await actAs(capability, input, {
      at,
      asked,
      namespace,
      org,
      folder,
      mayRead,
      loaders
    });
    // Shoresh asks first, and the person is asked on their screen (namesSalesforce, over MCP):
    // which Salesforce, read fresh each time, so their Yes names the one this sign-in reaches now
    // (API-1.171).
    if (namesSalesforce && done?.ok && done.asks) {
      let where = null;
      try {
        where = await salesforceOf(asked);
      } catch {
        where = null;
      }
      if (where) return { ...done, salesforce: where };
    }
    return done;
  } catch (e) {
    // The connector's own script failing (a bug), which Salesforce never saw: said as the screens
    // say it, with a support code when it could be kept (support.js, CORE-6.15, API-1.166). Only
    // after a change Shoresh answered done can't it tell; before, nothing was changed.
    if (!scriptError(e)) throw e;
    return {
      ok: false,
      status: 500,
      text: await supportSaid(
        changed ? CANT_TELL : NOTHING_HAPPENED,
        scriptDetail(name, e),
        { send: keep }
      )
    };
  }
}

/** A support code kept through the camp's Shoresh, read as campFor reads it (API-1.166). */
async function keepThrough(org, run, api, body) {
  const said = await campFor(org, (request) => ask(request, org, run));
  if (said.read === false) return null;
  return ask(send(said.namespace, api, body), org, run);
}

/** One action done as the person, once where Shoresh is (its namespace) is known. */
async function actAs(
  capability,
  input,
  { at, asked, namespace, org, folder, mayRead, loaders }
) {
  const request = requestFor(capability, input, namespace);
  if (capability.family) {
    // A family's modules, its own unless another is named; a test hands in its own by family.
    const load = (family = capability.family) =>
      loaders[family]
        ? loaders[family](namespace)
        : loadFamily(family, namespace);
    return FAMILIES[capability.family].handle(capability, input, {
      at,
      asked,
      request,
      org,
      folder,
      mayRead,
      load
    });
  }
  const done = answer(await asked(request), capability.noAccess);
  if (!done.ok || !capability.about) return done;
  // Said of a CSV file too: it holds no checks either (API-1.27).
  done.about = capability.about;
  const named = namesTwins(capability.api);
  if (input.as_csv && !named) return done;
  let weekView;
  if (capability.showsWeek) {
    // The view is extra: the read stands without it.
    try {
      const view = await asked(
        requestFor(WEEK_VIEW, { ...input, as_csv: undefined }, namespace)
      );
      if (view.status === 200) weekView = JSON.parse(view.body);
    } catch {
      // no view this time
    }
  }
  if (named) {
    // DIV-1.4: two groups of one name named with their divisions (scheduleViewsNamed.js).
    done.text = await namedAsShown(capability.api, done.text, weekView, {
      asCsv: input.as_csv,
      loadViews: () => (loaders.views ?? loadViews)(namespace)
    });
  }
  if (capability.showsWeek) done.notPlaced = notPlacedOf(weekView);
  if (input.as_csv) return done;
  if (capability.showsWeek) {
    if (weekView) done.weekView = weekView;
    done.specialDays = specialDaysOf(weekView);
  }
  return done;
}

/**
 * The days a special day replaced in the published week, as the Schedules screen names them over
 * the day (API-1.149): {date, day, special_day} by date, or null when the view couldn't be read.
 * Each program publishes on its own and carries the special days it had then, so with several
 * programs each day also names its program.
 */
function specialDaysOf(view) {
  if (!view || !Array.isArray(view.programs)) return null;
  const several = view.programs.length > 1;
  const days = new Map();
  for (const program of view.programs) {
    const replaced = program?.view?.specials?.days;
    for (const d of Array.isArray(replaced) ? replaced : []) {
      const key = `${d.dateValue}|${d.name}|${several ? program.program : ""}`;
      if (!days.has(key)) {
        days.set(key, {
          date: d.dateValue,
          day: d.day,
          special_day: d.name,
          ...(several ? { program: program.program } : {})
        });
      }
    }
  }
  return [...days.values()].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );
}

/**
 * What the published week had no room for, as the Schedules screen lists it (INGEST-4.20): its days'
 * and its special days' and events' lines, each naming its program when there are several; null
 * when the view couldn't be read.
 */
function notPlacedOf(view) {
  if (!view || !Array.isArray(view.programs)) return null;
  const several = view.programs.length > 1;
  return view.programs.flatMap((program) =>
    [
      ...(program?.view?.notPlaced || []),
      ...(program?.view?.specials?.notPlaced || [])
    ].map((line) => (several ? `${line} (${program.program})` : line))
  );
}

/** What Shoresh's own view of a week draws: the Schedules screen's published week (API-1.26). */
const WEEK_VIEW = { api: "week_view", method: "GET" };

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

/**
 * An error a tool call met outside its own work (a bug, or the computer refusing something), not
 * one of Shoresh's sentences (API-1.166): said as the screens say it, with a support code only
 * when the camp's org kept it, its detail in the connector's log. Only after a change Shoresh
 * answered done (`changed`) can't it tell whether it was done (API-1.126); otherwise it didn't
 * work, and nothing was changed.
 */
async function supportFor(name, e, { org, run = runSf, changed = false } = {}) {
  return supportSaid(
    changed ? CANT_TELL : NOTHING_HAPPENED,
    scriptDetail(String(name), e),
    { send: (api, body) => keepThrough(org, run, api, body) }
  );
}

/**
 * Why nothing was sent when the camp couldn't be read (API-1.155): Salesforce's own refusal (a
 * sign-in or access it refused) as any answer says it; otherwise it didn't answer.
 */
function campUnread(response) {
  const status = response ? response.status : 0;
  if (status === 401 || status === 403) return answer(response);
  return { ok: false, status: 503, text: CAMP_UNREAD };
}

/**
 * One request as the person; Salesforce's status and Shoresh's answer. Each has REQUEST_TIME to be
 * answered (API-1.168). Salesforce answering for itself with a 5xx (a 502, 503 or 504, its own
 * SERVER_UNAVAILABLE, or a page that isn't Shoresh's) is Salesforce not answering: whether a
 * change was done can't be told (API-1.126). Thrown with that response, so the camp read, which
 * sends nothing, can say nothing was changed (API-1.155).
 */
async function ask(request, org, run) {
  const out = await run(sfArgs(request, org), request.body, REQUEST_TIME);
  const response = readResponse(out);
  if (!response) {
    // The camp's Salesforce lets only admins sign in with the command line until it is installed.
    if (APP_NOT_INSTALLED_SAID.test(out)) throw new Error(APP_NOT_INSTALLED);
    // Told to sign in only when sf says the sign-in isn't there (or sf itself isn't, ENOENT).
    if (SIGNED_OUT.test(out)) {
      const e = new Error(
        `Couldn't reach Salesforce${org ? ` as "${org}"` : ""}. Sign in once with: sf org login web${org ? ` --alias ${org}` : ""}`
      );
      e.kind = "signed-out";
      throw e;
    }
    // The answer came but was too big to read: said as it is, never as no answer.
    if (out === TOO_MUCH) {
      const e = new Error(ANSWER_TOO_BIG);
      e.tooBig = true;
      throw e;
    }
    throw noAnswer();
  }
  if (stoppedByLimit(response)) {
    return {
      status: response.status,
      body: JSON.stringify({ message: TOO_BIG })
    };
  }
  if (notOurAnswer(response)) throw noAnswer(response);
  return response;
}

/**
 * A read's own words for Salesforce not answering it, or answering too much (API-1.126,
 * API-1.168): nothing was changed, so it never says it can't tell. Other errors as they are.
 */
function asARead(e) {
  if (!e?.noAnswer && !e?.tooBig) return e;
  const read = new Error(e.tooBig ? READ_TOO_BIG : READ_NO_ANSWER);
  Object.assign(read, { noAnswer: e.noAnswer, tooBig: e.tooBig });
  if (e.response) read.response = e.response;
  return read;
}

/**
 * Salesforce didn't answer (API-1.126), marked so a request that sent nothing (the camp read) can
 * say nothing was changed (API-1.155); with Salesforce's own response when it gave one.
 */
function noAnswer(response) {
  const e = new Error(NO_ANSWER);
  e.noAnswer = true;
  if (response) e.response = response;
  return e;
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

// A change was done in this call, then the connector's own script failed: whether all of it was
// done can't be told (API-1.126, API-1.166).
const CANT_TELL =
  "Shoresh can't tell whether this was done. Read first to see whether it went through before trying again.";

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
    /^System\.LimitException:/.test(answerText(response.body))
  );
}

/**
 * Shoresh's answer as { ok, status, text }; noAccess: the tool's own words for Salesforce refusing
 * its class (a tool only Shoresh Scheduler opens, API-1.167), instead of NO_PERMISSION_SET.
 */
function answer(response, noAccess) {
  const ok = response.status >= 200 && response.status < 300;
  const asks = askedIn(response.body);
  return asks
    ? { ok, status: response.status, text: withConfirm(asks, ok), asks }
    : {
        ok,
        status: response.status,
        text: answerText(response.body, noAccess)
      };
}

/**
 * Shoresh asking first (API-1.106), from the parts of its answer: what it said (that nothing was
 * done), its preview and its confirm; null when it didn't ask.
 */
function askedIn(body) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const { message, preview, confirm } = parsed ?? {};
  return typeof preview === "string" && typeof confirm === "string"
    ? { said: String(message ?? ""), preview, confirm }
    : null;
}

/**
 * What the command line and code mode answer when Shoresh asks first: its words and the confirm
 * to send after the person's yes (API-1.112). Over MCP the confirm never reaches the AI (yes.js).
 * first: Shoresh asked; otherwise an old confirm was refused, so the person is asked again.
 */
function withConfirm({ said, confirm }, first) {
  return first
    ? `${said} Show the person exactly this and ask. Only if they say yes, send the same request again with confirm: "${confirm}".`
    : `${said} Show the person this and ask again; only if they say yes, send it with confirm: "${confirm}".`;
}

/**
 * Said to an AI after every refusal and conflict (API-1.105): what is wrong is the person's to
 * decide, so the AI tells them instead of changing something else to get around it.
 */
const PERSON_DECIDES =
  "Nothing else was changed. This is for the person to decide: tell them, and don't change anything to work around it.";
// After a refusal that already says nothing was changed, "Nothing else" would say it twice.
const PERSON_DECIDES_ONLY = PERSON_DECIDES.replace(
  /^Nothing else was changed\. /,
  ""
);

// A record ID (every ID of an org has zeros after its three-character kind), and a custom
// field's or object's name. Shoresh's own refusals hold neither; Salesforce's own can.
const RECORD_ID =
  /\b[a0][0-9A-Za-z]{2}[0-9A-Za-z]{2}0{3}(?:[0-9A-Za-z]{10}|[0-9A-Za-z]{7})\b/g;
const FIELD_NAME = /\b\w+__(?:c|r|e|mdt)\b/g;

/**
 * An answer as an AI hears it, in the screens' words (screenWords.js); a refusal or conflict
 * ends with PERSON_DECIDES.
 */
function toAgent(answer) {
  const said = forAi(answer.text);
  const text = answer.ok
    ? said
    : said.replace(RECORD_ID, "(a record)").replace(FIELD_NAME, "(a field)");
  // notTaken's refusal says for itself what to do.
  if (answer.ok || answer.resend) return { ...answer, text };
  // A sentence with no full stop of its own ("Locked: …") gets one before the next.
  const whole = /[.?!:…]["'”’)]*\s*$/.test(text) ? text : `${text}.`;
  return {
    ...answer,
    text: `${whole} ${/nothing was changed\.\s*$|can't tell whether this was done/i.test(whole) ? PERSON_DECIDES_ONLY : PERSON_DECIDES}`
  };
}

const NO_PERMISSION_SET =
  "Your Salesforce account doesn't have the Shoresh permission set for this, so nothing was done. A Salesforce admin can give it to you: Shoresh Scheduler for a person, or the one Send or Read permission set for a connection.";

/** Shoresh's answer as text; a refusal's sentence on its own. */
function answerText(text, noAccess = NO_PERMISSION_SET) {
  try {
    const parsed = JSON.parse(text);
    // Salesforce's own refusal names Shoresh's insides: said in words a person can act on (API-1.105).
    if (
      Array.isArray(parsed) &&
      /access to the Apex class/.test(String(parsed[0]?.message))
    ) {
      return noAccess;
    }
    if (
      parsed &&
      !Array.isArray(parsed) &&
      Object.keys(parsed)
        .filter((key) => key !== "season")
        .join() === "message"
    ) {
      return parsed.message;
    }
    if (Array.isArray(parsed) && parsed[0] && parsed[0].errorCode) {
      return parsed.map((p) => p.message).join("\n");
    }
  } catch {
    // not JSON (a CSV file): as it came
  }
  return text.trim();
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

/**
 * The test read the setup ends with (API-1.15): one read as the person, answered as one plain
 * sentence. Reading with no season reaches Shoresh's own checks (signed in, Shoresh there, the
 * person's permission) without needing a season's name.
 */
async function check({ org, run = runSf } = {}) {
  const asked = async (request) =>
    readResponse(
      await run(sfArgs(request, org), request.body, REQUEST_TIME)
    ) ?? {
      status: 0,
      body: ""
    };
  const said = await campOf(asked);
  // Salesforce answered, but not with where Shoresh is: the test can't say Shoresh isn't there.
  if (said.read === false && said.response && said.response.status >= 500) {
    return {
      ok: false,
      text: "Salesforce didn't answer just now. Try the test again in a moment."
    };
  }
  const old = notCampsOwn(said);
  if (old) return { ok: false, text: old };
  const request = requestFor(byName("read_group_schedule"), {}, said.namespace);
  const out = await run(sfArgs(request, org), undefined, REQUEST_TIME);
  const response = readResponse(out);
  if (!response) {
    if (APP_NOT_INSTALLED_SAID.test(out)) {
      return { ok: false, text: APP_NOT_INSTALLED };
    }
    return {
      ok: false,
      text: SIGNED_OUT.test(out)
        ? "Not signed in to Salesforce yet, or the Salesforce command line isn't installed."
        : "Salesforce didn't answer just now. Try the test again in a moment."
    };
  }
  if (response.status === 403) {
    return { ok: false, text: `Not ready yet: ${answerText(response.body)}` };
  }
  if (response.status === 404) {
    return {
      ok: false,
      text: "Shoresh isn't in this Salesforce, or your account can't see it. Ask your Salesforce admin."
    };
  }
  if (response.status === 400 || response.status === 200) {
    return {
      ok: true,
      text: "Connected: your AI can now see and change your camp's schedules, with the same access you have in Salesforce."
    };
  }
  return { ok: false, text: answerText(response.body) };
}

module.exports = {
  TOO_BIG,
  NO_ANSWER,
  APP_NOT_INSTALLED,
  REQUEST_TIME,
  SIGN_IN_FAILED,
  SIGN_IN_SLOW,
  SIGN_IN_PORT,
  ANSWER_TOO_BIG,
  READ_NO_ANSWER,
  READ_TOO_BIG,
  supportFor,
  PERSON_DECIDES,
  toAgent,
  notTaken,
  answer,
  importModules,
  exportModules,
  requestFor,
  sfArgs,
  readResponse,
  call,
  check,
  sfInstalled,
  signIn
};
