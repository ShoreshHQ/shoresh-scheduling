/**
 * The parts of scripts/a11y-browser-check.mjs that need no browser and no org, so Jest can
 * check them (scripts/__tests__/a11y-browser-check-lib.test.js):
 * - describeFocus: where the keyboard focus really is, through shadow roots. It runs inside
 *   the page (Playwright sends its source), so it uses nothing from outside itself.
 * - focusMatches: whether that place is the one a step expects.
 * - scrub: takes anything that looks like a sign-in link or session id out of a message, so no
 *   error text can carry the org's login into the terminal or the report.
 * - Results and renderReport: the plain report written to docs/.
 */

/**
 * Where focus is, following each shadow root's activeElement down to the element itself.
 * Returns null when nothing in the page has focus (focus fell to <body>).
 * @param {Document} doc
 * @param {string} ownTag what our components' tags start with: "c", or the namespace in lower
 *   case in an org made with it (herecomesthe-week-editor). Either form is found (an unpackaged
 *   deploy draws most as c-..., a managed install as herecomesthe-...); they are named c-... either way.
 */
function describeFocus(doc, ownTag = "c") {
  let el = doc.activeElement;
  const hosts = [];
  while (el && el.shadowRoot && el.shadowRoot.activeElement) {
    hosts.push(el.tagName.toLowerCase());
    el = el.shadowRoot.activeElement;
  }
  if (!el || el === doc.body || el === doc.documentElement) {
    return null;
  }
  // Ancestors across shadow boundaries: parent, or the host of the shadow root it sits in.
  const ancestors = [];
  for (let node = el; node;) {
    const parent =
      node.parentNode && node.parentNode.nodeType === 1
        ? node.parentNode
        : node.getRootNode && node.getRootNode() !== node
          ? node.getRootNode().host
          : null;
    if (!parent || parent === node) break;
    ancestors.push(parent);
    node = parent;
  }
  const classes = (n) =>
    typeof n.className === "string" ? n.className.split(/\s+/) : [];
  const words = (s) => (s || "").replace(/\s+/g, " ").trim();
  // Roughly the accessible name: aria-label, aria-labelledby, a <label>, placeholder, title,
  // then the element's own text (or a text box's value).
  const root = el.getRootNode();
  const labelledBy = (el.getAttribute("aria-labelledby") || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => {
      const target = root.querySelector
        ? root.querySelector(`[id="${id}"]`)
        : null;
      return target ? target.textContent : "";
    })
    .join(" ");
  const labels = el.labels
    ? Array.from(el.labels)
        .map((l) => l.textContent)
        .join(" ")
    : "";
  const isBox =
    el.tagName === "INPUT" && !["checkbox", "radio"].includes(el.type);
  const name =
    [
      el.getAttribute("aria-label"),
      labelledBy,
      labels,
      el.getAttribute("placeholder"),
      el.getAttribute("title"),
      el.innerText || el.textContent,
      isBox ? el.value : ""
    ]
      .map(words)
      .find(Boolean) || "";
  return {
    tag: el.tagName.toLowerCase(),
    type: el.getAttribute("type"),
    dataId: el.getAttribute("data-id"),
    role: el.getAttribute("role"),
    name: name.slice(0, 80),
    // Our own components on the way down (c-...), outermost first.
    components: hosts
      .concat(ancestors.map((a) => a.tagName.toLowerCase()).reverse())
      .filter(
        (t, i, all) =>
          (t.startsWith("c-") || t.startsWith(`${ownTag}-`)) &&
          all.indexOf(t) === i
      )
      .map((t) => (t.startsWith("c-") ? t : `c-${t.slice(ownTag.length + 1)}`)),
    inToolbar: ancestors.some((a) => classes(a).includes("toolbar")),
    inDialog: ancestors.some((a) =>
      ["dialog", "alertdialog"].includes(a.getAttribute("role"))
    ),
    inGrid: ancestors.some((a) => a.getAttribute("data-id") === "edit-grid"),
    // The nearest named group around it, as a screen reader says it on the way in: a rail
    // picker's button says only its choice ("Week 2"), its group what it chooses ("Week").
    group: words(
      (
        ancestors.find(
          (a) =>
            a.getAttribute("role") === "group" && a.getAttribute("aria-label")
        ) || { getAttribute: () => "" }
      ).getAttribute("aria-label")
    ),
    // Set by the toolbar check on each control it expects Tab to reach.
    checkMark: el.getAttribute("data-a11y-check")
  };
}

/** One line for the report: where focus is, in words a person can check on screen. */
function formatFocus(focus) {
  if (!focus) return "nowhere (the page itself)";
  const where = focus.inDialog
    ? " in a dialog"
    : focus.inGrid
      ? " in the grid"
      : focus.inToolbar
        ? " in the toolbar"
        : "";
  const name = focus.name ? ` "${focus.name}"` : "";
  return `${focus.tag}${name}${where}`;
}

/**
 * Whether focus is where a step expects. `expected` may give any of: dataId, name (exact, or a
 * RegExp), tag, group, inGrid, inDialog, inToolbar. Nothing focused never matches.
 */
function focusMatches(focus, expected) {
  if (!focus) return false;
  for (const [key, want] of Object.entries(expected)) {
    const got = focus[key];
    if (want instanceof RegExp) {
      if (typeof got !== "string" || !want.test(got)) return false;
    } else if (got !== want) {
      return false;
    }
  }
  return true;
}

/** Takes sign-in links, session ids and access tokens out of any text before it is shown. */
function scrub(text) {
  return String(text)
    .replace(
      /https?:\/\/[^\s"'<>]*(frontdoor|secur\/|sid=|otp=)[^\s"'<>]*/gi,
      "[link removed]"
    )
    .replace(/\b(sid|otp|access_token|token)=[^\s&"'<>]+/gi, "$1=[removed]")
    .replace(
      /\b00D[a-zA-Z0-9]{12,15}![A-Za-z0-9._-]{20,}/g,
      "[session removed]"
    );
}

/**
 * What axe found wrong, element by element: each one's own markup and axe's own reason (its size,
 * the roles it owns), so a failure says which elements and why, not only the first. Up to six.
 */
function failingElements(nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  const text = (v, n) =>
    String(v || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, n);
  const shown = list.slice(0, 6).map((n) => {
    const why = [...(n.any || []), ...(n.all || []), ...(n.none || [])]
      .map((c) => text(c.message, 160))
      .filter(Boolean)
      .join(" / ");
    return `\`${text(n.html, 200)}\`${why ? ` (${why})` : ""}`;
  });
  if (!shown.length) return "";
  return ` Elements: ${shown.join("; ")}${list.length > shown.length ? "; and more" : ""}.`;
}

/**
 * The one named exception to axe's 24 px target size (WCAG 2.5.8): the small calendar button
 * inside Salesforce's own date field (lightning-input type="date", drawn by lightning-datepicker).
 * It is 16 by 16 px, drawn in Salesforce's component, which gives an app no way to size it; the
 * date is also typed into the field beside it, the equivalent way WCAG 2.5.8 allows instead.
 * Only that button, by its markup and axe's own "insufficient size" reason, matches; any other
 * target that is too small still fails. node: one of axe's failing nodes.
 */
function isSalesforceDateButton(node) {
  const html = String((node && node.html) || "");
  const reasons = [...((node && node.any) || []), ...((node && node.all) || [])]
    .map((c) => String(c.message || ""))
    .join(" ");
  return (
    /^<button\b/.test(html) &&
    /\bclass="[^"]*\bslds-button_icon\b/.test(html) &&
    /\btitle="Select a date for [^"]+"/.test(html) &&
    /\bpart="button button-icon"/.test(html) &&
    /insufficient size/i.test(reasons)
  );
}

/**
 * What proves a small calendar button is Salesforce's own (runs inside the page; Playwright sends
 * its source, so it uses nothing from outside itself). For each calendar button on screen: its
 * size; the components it is drawn inside, from the nearest outwards (the shadow roots it climbs
 * through, not a lookalike's markup); whether lightning-input passes ::part through to the app
 * (exportparts), which would let the app's own styles reach and size it; and the tallest text
 * box in the same field that can be typed in (not disabled, not read-only), where the date can
 * be typed instead.
 * @param {Document} doc
 * @param {(el: Element) => {width: number, height: number}} measure the size of an element
 */
function describeDateButtons(
  doc,
  measure = (el) => el.getBoundingClientRect()
) {
  const out = [];
  const walk = (root) => {
    root
      .querySelectorAll('button[title^="Select a date for "]')
      .forEach((b) => {
        const box = measure(b);
        // Earlier screens stay in the page, hidden: only what is on screen counts.
        if (!box.width || !box.height) return;
        const hosts = [];
        let typedHeight = 0;
        let exportsParts = false;
        let at = b.getRootNode();
        while (at && at.host) {
          const host = at.host;
          hosts.push(host.tagName.toLowerCase());
          at.querySelectorAll("input").forEach((i) => {
            // A box that is held or read-only is no way to type the date instead.
            if (i.type === "text" && !i.disabled && !i.readOnly) {
              typedHeight = Math.max(
                typedHeight,
                Math.round(measure(i).height)
              );
            }
          });
          if (host.tagName.toLowerCase() === "lightning-input") {
            exportsParts = !!host.getAttribute("exportparts");
            break;
          }
          at = host.getRootNode();
        }
        out.push({
          title: b.getAttribute("title"),
          width: Math.round(box.width),
          height: Math.round(box.height),
          hosts,
          exportsParts,
          typedHeight
        });
      });
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) walk(el.shadowRoot);
    });
  };
  walk(doc);
  return out;
}

/**
 * Whether one calendar button (describeDateButtons) is the one Salesforce draws and nobody else
 * can size: 16 by 16 px, inside lightning-datepicker inside lightning-input, with no ::part passed
 * through, and the date typeable in a text box 24 px or more tall beside it.
 */
function isSalesforcePickerFact(fact) {
  const picker = fact.hosts.indexOf("lightning-datepicker");
  const field = fact.hosts.indexOf("lightning-input");
  return (
    fact.width === 16 &&
    fact.height === 16 &&
    picker >= 0 &&
    field > picker &&
    !fact.exportsParts &&
    fact.typedHeight >= 24
  );
}

/**
 * Whether each small calendar button axe listed (nodes: axe's failing nodes) is proven Salesforce's
 * own, one by one: by its title, every small button on screen with that title (describeDateButtons)
 * must pass isSalesforcePickerFact, and there must be at least as many as axe listed. A lookalike
 * with the same title anywhere on screen therefore refuses them all. Returns the titles proven, or
 * null when any node is not.
 */
function matchDateButtons(nodes, facts) {
  const small = (facts || []).filter((f) => f.width < 24 || f.height < 24);
  const titles = [];
  for (const n of nodes || []) {
    const m = /\btitle="([^"]+)"/.exec(String((n && n.html) || ""));
    if (!m) return null;
    titles.push(m[1]);
  }
  if (!titles.length) return null;
  for (const t of new Set(titles)) {
    const mine = small.filter((f) => f.title === t);
    if (mine.length < titles.filter((x) => x === t).length) return null;
    if (!mine.every(isSalesforcePickerFact)) return null;
  }
  return titles;
}

/**
 * The words of a Roots card's label and of the picture on its face (runs inside the page). A card
 * is a button.card[data-card] drawn by c-roots, or a button.hcard[data-hand] of the hand (the
 * same: name, small tag and what is off as its label, a hidden picture beside them); its label is every visible text outside the
 * picture (the name, the small tag beside it); its face also draws a small picture of the camp's
 * own data (c-roots-glimpse, an svg hidden from screen readers) whose drawn words ("Juniors",
 * "Swim") are examples, not part of the label. axe's rule reads every visible word, pictures
 * included, as the label. One walk through the card, shadow roots too, sorts every text: outside
 * the picture's host it is the label; inside the host and inside an aria-hidden svg it is the
 * picture; inside the host and anywhere else it is stray (a text that is neither the label nor the
 * hidden picture). Returns one fact per card on screen.
 * @param {Document} doc
 * @param {(el: Element) => {width: number, height: number}} measure
 */
function describeRootsCards(doc, measure = (el) => el.getBoundingClientRect()) {
  const out = [];
  const words = (s) => (s || "").replace(/\s+/g, " ").trim();
  const deepFind = (el, selector) => {
    const here = el.querySelector(selector);
    if (here) return here;
    for (const child of el.querySelectorAll("*")) {
      const inside = child.shadowRoot && deepFind(child.shadowRoot, selector);
      if (inside) return inside;
    }
    return null;
  };
  const walk = (root, hosts) => {
    root
      .querySelectorAll("button.card[data-card], button.hcard[data-hand]")
      .forEach((b) => {
        const box = measure(b);
        if (!box.width || !box.height) return;
        // A hand card's face is a component of its own: its picture's host is in that shadow.
        const glimpseHost = deepFind(b, ".glimpse");
        let label = "";
        const picture = [];
        const stray = [];
        let svgs = 0;
        let svgsShown = 0;
        const visit = (node, inGlimpse, inHiddenSvg) => {
          if (node.nodeType === 3) {
            // The label is joined exactly as written, as axe joins it (a space between two
            // elements is a text node of its own, and without one the words run together).
            if (!inGlimpse) {
              label += node.textContent;
              return;
            }
            const text = words(node.textContent);
            if (!text) return;
            if (inHiddenSvg) picture.push(text);
            else stray.push(text);
            return;
          }
          if (node.nodeType !== 1) return;
          const tag = node.tagName.toLowerCase();
          if (tag === "style" || tag === "script" || node.hidden) return;
          const isSvg = tag === "svg";
          if (isSvg && inGlimpse) {
            svgs += 1;
            if (node.getAttribute("aria-hidden") !== "true") svgsShown += 1;
          }
          const glimpse = inGlimpse || node === glimpseHost;
          const hiddenSvg =
            inHiddenSvg ||
            (isSvg && node.getAttribute("aria-hidden") === "true");
          node.childNodes.forEach((c) => visit(c, glimpse, hiddenSvg));
          if (node.shadowRoot) {
            node.shadowRoot.childNodes.forEach((c) =>
              visit(c, glimpse, hiddenSvg)
            );
          }
        };
        b.childNodes.forEach((c) => visit(c, false, false));
        const inHand = b.classList.contains("hcard");
        out.push({
          card: b.getAttribute(inHand ? "data-hand" : "data-card"),
          hand: inHand,
          name: words(b.getAttribute("aria-label")),
          label: words(label),
          picture,
          stray,
          pictureHidden: svgs > 0 && svgsShown === 0,
          hasPicture: !!glimpseHost,
          // A table card is drawn by c-roots, a hand card by c-roots-hand inside it.
          inRoots:
            hosts.some((h) => /(^|-)roots$/.test(h)) &&
            (!inHand || hosts.some((h) => /(^|-)roots-hand$/.test(h)))
        });
      });
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot)
        walk(el.shadowRoot, hosts.concat(el.tagName.toLowerCase()));
    });
  };
  walk(doc, []);
  return out;
}

/** The words of a text as axe's label-in-name compares them: lower case, no punctuation. */
function labelWords(text) {
  return String(text)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter(Boolean);
}

/** Whether the label's words appear in the name in a row, in order (axe's own test). */
function nameHoldsLabel(name, label) {
  const want = labelWords(label);
  const have = labelWords(name);
  if (!want.length) return true;
  for (let i = 0; i + want.length <= have.length; i++) {
    if (want.every((w, j) => have[i + j] === w)) return true;
  }
  return false;
}

/**
 * The one named exception to axe's label-in-name rule (WCAG 2.5.3): the words drawn inside a
 * Roots card's picture. axe reads them as part of the label, but they are examples drawn from the
 * camp's data, in an svg hidden from screen readers, not the label a person says to press the
 * card. The exception holds only for a card whose own label (name and small tag, outside the
 * picture) is in its spoken name, whose picture is that hidden svg, and which c-roots (or its hand) drew. A
 * card whose name lacks a word of its label still fails. node: one of axe's failing nodes; facts:
 * describeRootsCards.
 */
function isRootsPictureMismatch(node, facts) {
  const html = String((node && node.html) || "");
  // A table card is class "card" with data-card, a hand card class "hcard" with data-hand.
  const hand = /\bclass="hcard"/.test(html);
  const key =
    hand || /\bclass="card"/.test(html)
      ? new RegExp(
          `^<button\\b[^>]*\\bdata-${hand ? "hand" : "card"}="([^"]+)"`
        ).exec(html)
      : null;
  const fact =
    key && (facts || []).find((f) => f.card === key[1] && f.hand === hand);
  return (
    !!fact &&
    fact.inRoots &&
    fact.hasPicture &&
    fact.pictureHidden &&
    fact.picture.length > 0 &&
    // Every visible text is the label or the hidden picture's: nothing stray in the picture's host.
    Array.isArray(fact.stray) &&
    fact.stray.length === 0 &&
    !!fact.label &&
    !!fact.name &&
    nameHoldsLabel(fact.name, fact.label)
  );
}

/**
 * Where focus goes after a line's own Undo (Start over's, Rebuild's, Clear day's): the Edit menu,
 * where Undo is, once the line is gone (ADR 0008 part 7; Jest: c/generatedSchedule versions test).
 * Not Build, not the page: a pattern that fails when focus is anywhere else.
 */
const AFTER_LINE_UNDO = { name: /^Edit$/ };

/**
 * The screens axe must have reported on, by run mode ("all" is the whole run, no --only). A screen
 * missing from a run's report is a failure: its step stopped before axe, or axe itself broke, and
 * a screen nobody checked is not a screen that passed.
 */
const AXE_SCREENS = {
  all: [
    "Activities",
    "Activities, a guessed mark open",
    "Activities, a row's details open",
    "Camp words",
    "Camp words, a word of the camp's own",
    "Copy this season",
    "Elective seats: By camper",
    "Elective seats: By offering",
    "Elective seats: Clear, one week",
    "Elective seats: Clear, the whole season",
    "Elective seats: the Download menu",
    "Elective seats: the roster, full screen",
    "Elective seats: the start",
    "Electives",
    "Electives, Import a list open",
    "Electives, a choices file given to Import a list",
    "Electives, a linked choice edited",
    "Electives, an offering's linked choices open",
    "Electives, the seats corner open",
    "Fixed activities",
    "Generated Schedule",
    "Generated Schedule: Build open",
    "Generated Schedule: Publish question",
    "Generated Schedule: Update to match setup",
    "Generated Schedule: Versions open",
    "Generated Schedule: what needs a look, open",
    "Groups",
    "Groups, Import a list with a file laid into the table",
    "Groups, Import a list with pasted cells laid into the table",
    "Groups, a row's details open",
    "Import choices: 1 of 3",
    "Import choices: 2 of 3",
    "Import choices: 3 of 3",
    "Import choices: the start",
    "Import last year: a count opened",
    "Import last year: electives read from the file",
    "Import last year: the drop well",
    "Import last year: the one page",
    "Manual Build",
    "Manual Build: Publish question",
    "Manual Build: Update to match setup",
    "Manual Build: Versions open",
    "Manual Build: a tile held",
    "Manual Build: an elective set on the grid",
    "Manual Build: what needs a look, open",
    "New season",
    "Programs",
    "Programs, Import a list with a file laid into the table",
    "Programs, a program without time blocks",
    "Recurring activities",
    "Roots",
    "Roots (a meld open)",
    "Roots (the hand)",
    "Same location?",
    "Saved versions, Activity View's cards",
    "Saved versions, Group View",
    "Saved versions, a day a special day replaces",
    "Saved versions, a rainy day in Activity View",
    "Saved versions, a rainy day in Daily View",
    "Saved versions, a rainy day in Group View",
    "Saved versions, a special day's block in Group View",
    "Saved versions, an activity's week",
    "Saved versions, an event's own schedule",
    "Schedules, the weeks",
    "Season details",
    "Season details, blank name",
    "Settings",
    "Settings, About and Legal",
    "Special events",
    "Special events, a special day just taken off a day",
    "Special events, a special day's schedule",
    "Special events, an item's details open",
    "Special events, putting a special day on a day",
    "Weeks"
  ],
  locks: [],
  roots: ["Roots", "Season details, blank name"],
  publish: ["Manual Build: Publish question"],
  settings: ["Settings", "Settings, About and Legal"],
  lists: [
    "Groups, Import a list with a file laid into the table",
    "Groups, Import a list with pasted cells laid into the table",
    "Programs, Import a list with a file laid into the table",
    "Special events, Import a list with a file laid into the table",
    "Electives, Import a list open",
    "Electives, a choices file given to Import a list"
  ],
  electives: [
    "Electives",
    "Electives, Import a list open",
    "Electives, a choices file given to Import a list",
    "Electives, a linked choice edited",
    "Electives, an offering's linked choices open",
    "Electives, the seats corner open",
    "Manual Build: an elective set on the grid"
  ],
  seats: [
    "Elective seats: By camper",
    "Elective seats: By offering",
    "Elective seats: Clear, one week",
    "Elective seats: Clear, the whole season",
    "Elective seats: the Download menu",
    "Elective seats: the roster, full screen",
    "Elective seats: the start"
  ]
};

/**
 * The screens of this run mode that have no axe row (a pass, or a failure of a rule), in order.
 * An axe step that was "not run" does not count as having reported.
 * @param {Results} results
 * @param {string|null} mode the --only value, or null for the whole run
 */
function missingAxeScreens(results, mode) {
  const want = AXE_SCREENS[mode || "all"];
  // A mode with no list would let a screen axe never saw pass.
  if (!want) throw new Error(`--only ${mode} has no list in AXE_SCREENS.`);
  const reported = new Set(
    results.rows
      .filter(
        (r) =>
          r.outcome !== "not run" &&
          (r.step === "axe" || r.step.startsWith("axe:"))
      )
      .map((r) => r.screen)
  );
  return want.filter((screen) => !reported.has(screen));
}

/** The checks one run makes, in order, each passed, failed or not run. */
class Results {
  constructor() {
    this.rows = [];
  }

  add(screen, step, outcome, detail = "") {
    if (!["pass", "fail", "not run"].includes(outcome)) {
      throw new Error(`Unknown outcome ${outcome}`);
    }
    this.rows.push({ screen, step, outcome, detail: scrub(detail) });
  }

  pass(screen, step, detail) {
    this.add(screen, step, "pass", detail);
  }

  fail(screen, step, detail) {
    this.add(screen, step, "fail", detail);
  }

  notRun(screen, step, detail) {
    this.add(screen, step, "not run", detail);
  }

  count(outcome) {
    return this.rows.filter((r) => r.outcome === outcome).length;
  }
}

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

/**
 * The report as Markdown: a summary, then what failed (screen and step), what could not be
 * run, and what passed.
 * @param {Results} results
 * @param {{date: string, commit: string, browser: string, axeVersion: string, camp: string, week: string}} about
 */
function renderReport(results, about) {
  const table = (rows) =>
    [
      "| Screen | Step | What happened |",
      "| ------ | ---- | ------------- |",
      ...rows.map(
        (r) => `| ${cell(r.screen)} | ${cell(r.step)} | ${cell(r.detail)} |`
      )
    ].join("\n");
  const failed = results.rows.filter((r) => r.outcome === "fail");
  const notRun = results.rows.filter((r) => r.outcome === "not run");
  const passed = results.rows.filter((r) => r.outcome === "pass");
  const parts = [
    `# Real-browser accessibility check, ${about.date}`,
    "",
    "Made by `scripts/a11y-browser-check.mjs` (how to run it: `docs/ci-setup.md`). It drives the",
    "Shoresh Scheduling tab in the test org with the keyboard only, in a real browser, and checks where focus",
    "lands after each menu, dialog and tool closes, what the live regions say after saves, builds",
    "and publishing, that every toolbar action is reachable with Tab, and runs axe-core on each",
    "screen. It fixes nothing in the app and changes only its own made-up camp; failures are",
    "listed for follow-up.",
    "",
    `- Code checked: \`${about.commit}\``,
    `- Browser: ${about.browser}`,
    `- axe-core ${about.axeVersion}, rules: WCAG 2.0, 2.1 and 2.2, levels A and AA`,
    `- Data: the made-up camp "${about.camp}" (the walkthrough's seed, \`scripts/apex/sample-version.apex\`, under its own name), on ${about.week}, the check's own week, made fresh for this run`,
    "",
    `**${passed.length} passed, ${failed.length} failed, ${notRun.length} not run.**`,
    "",
    "## Failed",
    "",
    failed.length ? table(failed) : "Nothing failed.",
    "",
    "## Not run",
    "",
    notRun.length ? table(notRun) : "Every step ran.",
    "",
    "## Passed",
    "",
    passed.length ? table(passed) : "Nothing passed.",
    "",
    "## Not checked here",
    "",
    "- A screen reader itself (VoiceOver, NVDA): the check reads the live regions' text, not what",
    "  is spoken.",
    "- Pointer-only actions (drag and drop) and touch.",
    "- axe-core finds about a third of WCAG problems; colour contrast it can only judge where the",
    "  colours are plain.",
    ""
  ];
  return parts.join("\n");
}

/**
 * LOCK-1.1 (docs/protocol): what the browser check judges of one cell on Generated Schedule.
 * cell: { name, locked (drawn as a locked cell), padlock (its padlock is seen) } as measured, or
 * nothing when the cell is not on the grid; want: { name, padlock }. A cell changed by hand wants
 * its choice and no padlock, whether it was just changed or a Rebuild has run since; a cell a
 * person locked wants its padlock. Returns the problems, empty when it is right.
 */
function handEditProblems(cell, want) {
  if (!cell) return ["is not on the grid"];
  const problems = [];
  if (cell.name !== want.name) {
    problems.push(`shows "${cell.name}", not "${want.name}"`);
  }
  if (want.padlock) {
    if (!cell.padlock)
      problems.push("shows no padlock though a person locked it");
  } else {
    if (cell.padlock) problems.push("shows a padlock though no one locked it");
    if (cell.locked) problems.push("is drawn locked though no one locked it");
  }
  return problems;
}

/**
 * A locked cell refuses a change and says why: said is the words the screen showed ("Locked: Bunk
 * 1 · Monday · Period 2"), before and after the cell's name around the try.
 */
function lockRefusalProblems({ said, before, after }) {
  const problems = [];
  if (!/^Locked: /.test(said || "")) {
    problems.push('said no reason (wanted words starting "Locked: ")');
  }
  if (before !== after) problems.push(`changed from "${before}" to "${after}"`);
  return problems;
}

module.exports = {
  describeFocus,
  formatFocus,
  focusMatches,
  failingElements,
  AFTER_LINE_UNDO,
  isSalesforceDateButton,
  describeDateButtons,
  isSalesforcePickerFact,
  matchDateButtons,
  describeRootsCards,
  nameHoldsLabel,
  isRootsPictureMismatch,
  scrub,
  Results,
  renderReport,
  AXE_SCREENS,
  missingAxeScreens,
  handEditProblems,
  lockRefusalProblems
};
