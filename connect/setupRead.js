/**
 * read_from_setup (API-1.49), with what needs a look in the season's setup (API-1.179): what one
 * thing holds, as Shoresh reads it, then the season's "Needs a Look" list as Camp Setup and Roots
 * show it, worked out here with their own module (c/setupRules setupProblems) on the season
 * as Camp Setup reads it (GET /v1/import_list's setup). So an AI never says setup is fine while
 * Roots shows a problem (CORE-6.1). A list that can't be read this time is said, never left out.
 */
const { asTheScreenReads } = require("./common");

/** The season an answer says it used, if it says one. */
function seasonOf(body) {
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.season === "string" ? parsed.season : undefined;
  } catch {
    return undefined;
  }
}

/** "Needs a look in this season's setup, as Camp Setup and Roots show it: …", or that nothing does. */
function needsLookWords(problems, t, m) {
  const season = t.sIn("Season");
  if (!problems.length) {
    return `Needs a look: nothing in this ${season}'s setup, as Camp Setup and Roots show it.`;
  }
  const screens = m.screenLabels(t);
  const lines = problems.map(
    (p) =>
      `${p.name}: ${p.why}${screens[p.screen] ? ` (${screens[p.screen]})` : ""}`
  );
  return `Needs a look in this ${season}'s setup, as Camp Setup and Roots show it (each with the screen that fixes it): ${lines.join("; ")}`;
}

/** The season's Needs a Look, in words; or that it couldn't be read this time. */
async function needsLook(season, { extra, load }) {
  const unread =
    "What needs a look in this season's setup couldn't be read this time: Roots shows it.";
  return extra(unread, async ({ read }) => {
    const got = await read("import_list", season ? { season } : {});
    if (got.status !== 200) throw new Error("not read");
    const setup = asTheScreenReads(JSON.parse(got.body)).setup;
    const m = await load();
    // The season's own day names, whatever was read before (WEEK-2.6).
    m.nameDaysFor(setup);
    const t = m.buildTerms(setup.labels || []);
    return needsLookWords(m.setupProblems(setup, t), t, m);
  });
}

async function readFromSetup(capability, input, { at, asked, request, load }) {
  const got = await asked(request);
  const done = at.answer(got);
  if (!done.ok || done.asks) return done;
  const season = seasonOf(got.body) ?? input.season;
  const look = await needsLook(season, { extra: at.extra, load });
  return {
    ...done,
    about: capability.about,
    text: `${done.text}\n\n${look}`
  };
}

module.exports = { readFromSetup, needsLookWords };
