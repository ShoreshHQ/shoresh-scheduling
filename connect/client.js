/**
 * The one small client the MCP server and the command line share. Each action is one or more
 * requests to the place the camp is in (place.js), made as the person, so it has exactly that
 * person's access (API-1.7).
 */
const { byName } = require("./capabilities");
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
const { notCampsOwn, wanted } = require("./camp");
const places = require("./place");

const { words: placeWords, open: placeFor } = places;
const {
  supportSaid,
  scriptError,
  scriptDetail,
  NOTHING_HAPPENED
} = require("./support");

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
  const done = await callOnce(name, input, {
    ...options,
    saw: (body) => {
      season = seasonIn(body) || season;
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
    run,
    camp,
    place: given,
    settings,
    folder,
    mayRead,
    namesPlace = false,
    saw = () => {},
    ...loaders
  } = {}
) {
  const capability = byName(name);
  if (!capability) throw new Error(`Shoresh has no action called "${name}".`);
  const place = given ?? placeFor({ org, run, camp, ...settings });
  // What a change's answer leaves for its Undo is held here, while the connector runs (undo.js);
  // a hand edit's is held with its runs back by editCells, which knows them.
  // Whether a change Shoresh did in this call answered done (its support code aside), so a script
  // error after it never says nothing happened (API-1.126, API-1.166).
  let changed = false;
  const asked = async (request) => {
    const got = await place.ask(request);
    // A read before any change was done: nothing was changed, so it says so (API-1.126).
    if (got.kind !== "answered") {
      throw stopped(got, request.method === "GET" && !changed);
    }
    saw(got.body);
    const { response, undo } = undoHeld.takeUndo(got);
    if (
      request.method !== "GET" &&
      response.status === 200 &&
      !askedIn(response.body) &&
      request.api !== "keep_support_code"
    ) {
      changed = true;
    }
    if (undo && undo.kind !== "edit" && undo.kind !== "lock") {
      undoHeld.hold(org, undo);
    }
    return undo ? { ...response, undo } : response;
  };
  // Where a support code is kept: through the camp's Shoresh once it is known (API-1.166).
  // Before then, by a place that reads the camp itself: the camp read may be what failed.
  let keep = (api, body) =>
    keepThrough(given ?? placeFor({ org, run }), api, body);
  try {
    // The camp read sends nothing: the place not answering it, or answering with a page of its
    // own, is said as nothing changed (API-1.155), not as can't tell.
    const where = await place.where();
    // Not read: where Shoresh is isn't known, so nothing is sent (API-1.155).
    if (where.kind === "unread") return campUnread(where.response);
    if (where.kind !== "answered") throw stopped(where, !changed);
    const old = notCampsOwn(where);
    if (old) return { ok: false, status: 400, text: old };
    const at = {
      read: (api, fields = {}) => asked({ api, method: "GET", fields }),
      send: (api, fields) => asked({ api, method: "POST", fields }),
      // As extra() above, with this action's own read and send.
      extra: (missing, use) =>
        extra(asked, missing, (ask) =>
          use({
            ask,
            read: (api, fields = {}) => ask({ api, method: "GET", fields }),
            send: (api, fields) => ask({ api, method: "POST", fields })
          })
        ),
      answer
    };
    keep = (api, body) => at.extra(null, ({ send }) => send(api, body));
    const done = await actAs(capability, input, {
      at,
      asked,
      prefix: where.prefix,
      org,
      folder,
      mayRead,
      loaders
    });
    // Shoresh asks first, and the person is asked on their screen (namesPlace, over MCP): which
    // camp system, read fresh each time, so their Yes names the one this sign-in reaches now
    // (API-1.171).
    if (namesPlace && done?.ok && done.asks) {
      const reached = await at.extra(null, () => where.camp());
      if (reached) return { ...done, salesforce: reached };
    }
    return done;
  } catch (e) {
    // The connector's own script failing (a bug), which the camp never saw: said as the screens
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

/**
 * An extra: a request the action carries on without. use(ask) sends through the `ask` it is
 * handed, which marks each request never to open a sign-in; whatever fails answers `missing`.
 * The one way to swallow a request's failure: caught any other way, a signed-out one opens the
 * person's browser and its explanation is dropped.
 */
async function extra(ask, missing, use) {
  try {
    return await use((request) => ask({ ...request, extra: true }));
  } catch {
    return missing;
  }
}

/** A support code kept through the camp's Shoresh (API-1.166), or null where it can't be. */
function keepThrough(place, api, body) {
  return extra(
    (request) => place.ask(request),
    null,
    async (ask) => {
      const where = await place.where();
      if (where.kind !== "answered") return null;
      const got = await ask({ api, method: "POST", fields: body });
      return got.kind === "answered" ? got : null;
    }
  );
}

/** One action done as the person, once where Shoresh is (its namespace) is known. */
async function actAs(
  capability,
  input,
  { at, asked, prefix, org, folder, mayRead, loaders }
) {
  const request = wanted(capability, input);
  if (capability.family) {
    // A family's modules, its own unless another is named; a test hands in its own by family.
    const load = (family = capability.family) =>
      loaders[family] ? loaders[family](prefix) : loadFamily(family, prefix);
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
    weekView = await at.extra(undefined, async ({ ask }) => {
      const view = await ask(
        wanted(WEEK_VIEW, { ...input, as_csv: undefined })
      );
      return view.status === 200 ? JSON.parse(view.body) : undefined;
    });
  }
  if (named) {
    // DIV-1.4: two groups of one name named with their divisions (scheduleViewsNamed.js).
    done.text = await namedAsShown(capability.api, done.text, weekView, {
      asCsv: input.as_csv,
      loadViews: () => (loaders.views ?? loadViews)(prefix)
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
 * An error a tool call met outside its own work (a bug, or the computer refusing something), not
 * one of Shoresh's sentences (API-1.166): said as the screens say it, with a support code only
 * when the camp's org kept it, its detail in the connector's log. Only after a change Shoresh
 * answered done (`changed`) can't it tell whether it was done (API-1.126); otherwise it didn't
 * work, and nothing was changed.
 */
async function supportFor(
  name,
  e,
  { org, run, place = placeFor({ org, run }), changed = false } = {}
) {
  return supportSaid(
    changed ? CANT_TELL : NOTHING_HAPPENED,
    scriptDetail(String(name), e),
    { send: (api, body) => keepThrough(place, api, body) }
  );
}

/**
 * Why nothing was sent when the camp couldn't be read (API-1.155): the place's own refusal (a
 * sign-in or access it refused) as any answer says it; otherwise it didn't answer.
 */
function campUnread(response) {
  const status = response ? response.status : 0;
  if (status === 401 || status === 403) return answer(response);
  return { ok: false, status: 503, text: placeWords.campUnread };
}

/**
 * The place's answer that isn't a status and body, as what the connector throws: its sentence (a
 * read's own, when nothing was changed) with its kind, never to be told by its words.
 */
function stopped(got, reading) {
  const e = new Error((reading && got.readSaid) || got.said);
  e.kind = got.kind;
  return e;
}

// A change was done in this call, then the connector's own script failed: whether all of it was
// done can't be told (API-1.126, API-1.166).
const CANT_TELL =
  "Shoresh can't tell whether this was done. Read first to see whether it went through before trying again.";

/**
 * Shoresh's answer as { ok, status, text }; noAccess: the tool's own words for the camp refusing
 * its class (a tool only Shoresh Scheduler opens, API-1.167), instead of the place's own.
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

/**
 * An answer as an AI hears it, in the screens' words (screenWords.js); a refusal or conflict
 * ends with PERSON_DECIDES.
 */
function toAgent(answer) {
  const said = forAi(answer.text);
  const text = answer.ok ? said : placeWords.withoutInsides(said);
  // notTaken's refusal says for itself what to do.
  if (answer.ok || answer.resend) return { ...answer, text };
  // A sentence with no full stop of its own ("Locked: …") gets one before the next.
  const whole = /[.?!:…]["'”’)]*\s*$/.test(text) ? text : `${text}.`;
  return {
    ...answer,
    text: `${whole} ${/nothing was changed\.\s*$|can't tell whether this was done/i.test(whole) ? PERSON_DECIDES_ONLY : PERSON_DECIDES}`
  };
}

/** Shoresh's answer as text; a refusal's sentence on its own. */
function answerText(text, noAccess) {
  const own = placeWords.ownRefusal(text, noAccess);
  if (own !== null) return own;
  try {
    const parsed = JSON.parse(text);
    if (
      parsed &&
      !Array.isArray(parsed) &&
      Object.keys(parsed)
        .filter((key) => key !== "season")
        .join() === "message"
    ) {
      return parsed.message;
    }
  } catch {
    // not JSON (a CSV file): as it came
  }
  return text.trim();
}

/**
 * The test read the setup ends with (API-1.15): one read as the person, answered as one plain
 * sentence. Reading with no season reaches Shoresh's own checks (signed in, Shoresh there, the
 * person's permission) without needing a season's name.
 */
async function check({
  org,
  run,
  settings,
  place = placeFor({ org, run, ...settings })
} = {}) {
  const said = placeWords.check;
  const no = (text) => ({ ok: false, text });
  const where = await place.where({ fresh: true });
  // Answered, but not with where Shoresh is: the test can't say Shoresh isn't there.
  if (where.kind === "unread" && where.response?.status >= 500) {
    return no(said.noAnswer);
  }
  const old = notCampsOwn(where);
  if (old) return no(old);
  const got = await place.ask({
    api: "group_schedule",
    method: "GET",
    fields: {}
  });
  if (got.kind === "signed-out") return no(said.signedOut);
  // Any other kind that is no answer: the place's own reason.
  if (!["answered", "no-answer", "too-big"].includes(got.kind)) {
    return no(got.said);
  }
  const response = got.kind === "answered" ? (got.raw ?? got) : got.response;
  if (!response) return no(said.noAnswer);
  if (response.status === 403) {
    return no(`Not ready yet: ${answerText(response.body)}`);
  }
  if (response.status === 404) return no(said.notThere);
  if (response.status === 400 || response.status === 200) {
    return { ok: true, text: said.connected };
  }
  return no(answerText(response.body));
}

/** The web request for one action at its address in the person's camp. */
function requestFor(capability, input, namespace) {
  return places.webRequest(wanted(capability, input), namespace);
}

module.exports = {
  TOO_BIG: places.TOO_BIG,
  NO_ANSWER: places.NO_ANSWER,
  APP_NOT_INSTALLED: places.APP_NOT_INSTALLED,
  REQUEST_TIME: places.REQUEST_TIME,
  SIGN_IN_FAILED: places.SIGN_IN_FAILED,
  SIGN_IN_SLOW: places.SIGN_IN_SLOW,
  SIGN_IN_PORT: places.SIGN_IN_PORT,
  ANSWER_TOO_BIG: places.ANSWER_TOO_BIG,
  READ_NO_ANSWER: places.READ_NO_ANSWER,
  READ_TOO_BIG: places.READ_TOO_BIG,
  supportFor,
  PERSON_DECIDES,
  toAgent,
  notTaken,
  answer,
  importModules,
  exportModules,
  requestFor,
  call,
  check,
  // The Salesforce place's own, still asked of this file by the tests, scripts/ and CI.
  sfArgs: places.sfArgs,
  readResponse: places.readResponse,
  sfInstalled: places.sfInstalled,
  signIn: places.signIn
};
