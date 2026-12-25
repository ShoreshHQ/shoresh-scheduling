/**
 * download_schedule, download_special_schedule, download_elective_files and download_setup
 * (API-1.86 to API-1.89): every file a screen's Download, Excel or Print makes, made here on the
 * person's own computer exactly as the screen makes it. What the screen reads before its file is
 * read (GET /v1/<api>); the file is worked out with the screen's own modules (shipped beside this
 * file: c/scheduleExport, c/electiveSeats downloads.js, c/lists export.js),
 * turned into an Excel file by the same code and SheetJS copy the screen uses
 * (c/download workbook.js), and saved in the person's Downloads folder (API-1.90). Nothing
 * is sent anywhere else.
 *
 * Print: the screen hands its printout component the pages and asks the browser to print. Here
 * the same component, compiled unchanged, and the same pages are saved as one HTML page
 * (print-view.html) that opens the browser's print when opened; Save as PDF there makes a PDF.
 * A PDF made here would need a second way of laying pages out, so it would not be the screen's.
 */
const fs = require("fs");
const path = require("path");
const { queryFields } = require("./camp");
const {
  refused,
  asTheScreenReads,
  foundByName,
  oneNamed
} = require("./common");
const { scriptError } = require("./support");
const words = require("./screenWords");

/** What a file holds, as the screens' Excel and Print menus offer it (PUB-6.6). */
const WHAT = [
  "week",
  "day",
  "group",
  "activity",
  "location",
  "division",
  "staff"
];

/** The camp's word for what a file of each kind holds a choice of (CORE-1.0). */
const TERM = {
  group: "Group",
  activity: "Activity",
  location: "Location",
  division: "Division"
};

/** The Downloads folder, as a browser saves into it: in the Windows profile folder on Windows. */
function downloadsFolder(env = process.env, platform = process.platform) {
  if (platform === "win32") {
    return path.win32.join(env.USERPROFILE || env.HOME || ".", "Downloads");
  }
  return path.posix.join(env.HOME || env.USERPROFILE || ".", "Downloads");
}

/**
 * Saves the bytes under the name in the folder; a name already there gets " (1)", " (2)"... as a
 * browser's download does, so nothing the person has is replaced. Answers the full path.
 */
function saveFile(folder, name, bytes) {
  fs.mkdirSync(folder, { recursive: true });
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 0; ; n++) {
    const file = path.join(folder, n ? `${stem} (${n})${ext}` : name);
    try {
      fs.writeFileSync(file, bytes, { flag: "wx" });
      return file;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
}

/** The screen's printout page with its pages in it. */
function printoutPage(page, printout) {
  // Inside a script: no "</script>" can end it early.
  const data = JSON.stringify(printout).replace(/</g, "\\u003c");
  return page.replace(
    "window.PRINTOUT = /* PRINTOUT */ null;",
    () => `window.PRINTOUT = ${data};`
  );
}

/** An Excel file name as the screen gives it, for the printout page: .html instead. */
function htmlName(m, title) {
  return m.fileNameOf(title).replace(/\.xlsx$/, ".html");
}

/**
 * The menu's choice a person asked for ({ kind, key }), or { problem }: what names the kind
 * (the whole week when left out; staff is By staff member, PUB-6.13); which names one of its
 * choices as the menu says it ("Cedar", "Monday, Jun 29", "Monday", "Dana Levi"), or every one
 * (left out, or "every").
 */
function choiceOf(m, choices, input, t) {
  const kind = input.what || "week";
  if (!WHAT.includes(kind)) {
    return {
      problem:
        "what is week, day, group, activity, location, division or staff."
    };
  }
  if (kind === "week") return { kind };
  const found = choices.find((c) => c.kind === kind);
  if (!found) {
    return { problem: `This ${t.sIn("Week")} has no ${kind} to choose.` };
  }
  const which = String(input.which || "").trim();
  const named = found.options.filter((o) => o.key !== m.EVERY);
  if (!which || ["every", "all"].includes(which.toLowerCase())) {
    // Only one of the kind: that one, named as itself.
    return { kind, key: named.length === 1 ? named[0].key : m.EVERY };
  }
  // As the menu names it, "(removed)" left off as a person says it, found and refused as every
  // name is (oneNamed, API-1.182); a day by its name alone, unless something is called what was
  // said.
  const said = (label) => label.replace(/ \(removed\)$/, "");
  // The menu's label itself (as a refusal names it) finds it too.
  const labels = (o) => [o.label, said(o.label)];
  const whole = named.some((o) => foundByName(labels(o), which).length);
  const [one, many] =
    kind === "day"
      ? ["day", "days"]
      : kind === "staff"
        ? ["staff member", "staff members"]
        : [t.sIn(TERM[kind]), t.pIn(TERM[kind])];
  const chosen = oneNamed(named, which, {
    names: (o) =>
      whole ? labels(o) : [...labels(o), said(o.label).split(",")[0]],
    one,
    many,
    where: " to choose",
    input: "which"
  });
  if (chosen.problem) return { problem: chosen.problem };
  return { kind, key: chosen.item.key };
}

/** The schedule's file, as the Schedules screen's Excel or Print menu makes it. */
function scheduleFile(m, body, input, t) {
  const { opened, setup, week } = body;
  // As the screen names the version on screen: the opened schedule's own name.
  const version = opened.schedule ? opened.schedule.name : body.version;
  if (!opened.days || !opened.days.length) {
    return { problem: `This ${t.sIn("Version")} has no days saved.` };
  }
  // DIV-1.4: two groups of one name with their divisions, as on the screen.
  const shown = m.withRaindrops(
    m.withDivisionNames(m.withSpecials(opened), setup)
  );
  const catalogue = setup.activities || [];
  const choices = m.printChoices(shown, catalogue, setup, t);
  const choice = choiceOf(m, choices, input, t);
  if (choice.problem) return choice;
  const title = m.fileTitle(choices, choice, week, version);
  if (input.as === "print") {
    return {
      print: {
        kind: "schedule",
        title,
        props: {
          pages: m.pagesFor(shown, choice, catalogue, setup, t),
          week,
          version,
          corner: t.s("TimeBlock")
        }
      },
      name: htmlName(m, title)
    };
  }
  const offerings = m.offeringNames(setup);
  return {
    sheets: m.sheetsFor(shown, choice, catalogue, setup, t, offerings),
    name: m.fileNameOf(title)
  };
}

/** A special day's or event's schedule, as its page's Download makes it. */
function specialFile(m, body, input, t) {
  const view = body.view;
  const schedule = view.schedule;
  const day = schedule && schedule.days.length ? schedule.days[0] : null;
  if (!day || day.problem) {
    return {
      problem:
        (day && day.problem) ||
        view.problem ||
        `${view.name} has no schedule yet, so there is nothing to download.`
    };
  }
  const [sheet] = m.scheduleSheets(
    { days: [day] },
    [],
    t,
    m.offeringNames(body.setup)
  );
  return {
    sheets: [{ ...sheet, name: view.name }],
    name: m.fileNameOf(view.name)
  };
}

/** A final run's file, as the Elective seats screen's Download menu makes it. */
function electiveFile(m, body, input, t) {
  const d = m.readDownload(body.download, t);
  if (input.file === "print_rosters") {
    const file = m.downloadTitle(d, "rosters");
    return {
      print: {
        kind: "rosters",
        title: file,
        props: { pages: m.rosterPages(d), header: d.header, file }
      },
      name: htmlName(m, file)
    };
  }
  const activityNames = new Map(
    (body.setup.activities || []).map((a) => [a.Id, a.Name])
  );
  const made = {
    rosters: () => [m.rosterSheets(d), "rosters"],
    camper_schedules: () => [m.camperScheduleSheets(d), "camper schedules"],
    full_report: () => [m.fullReportSheets(d), "full report"],
    campers: () => [m.campersSheets(d, activityNames), t.pIn("Camper")]
  }[input.file || "rosters"];
  if (!made) {
    return {
      problem:
        "file is rosters, print_rosters, camper_schedules, full_report or campers."
    };
  }
  const [sheets, what] = made();
  return { sheets, name: m.fileNameOf(m.downloadTitle(d, what)) };
}

/** A setup list or the whole-camp worksheet, as Download this list and Download worksheet make them. */
function setupFile(m, body, input, t) {
  const setup = body.setup;
  if (!input.list || input.list === "worksheet") {
    return {
      sheets: m.campWorkbookSheets(setup, t),
      name: m.fileNameOf(`${setup.season.Name} - worksheet`)
    };
  }
  // The camp workbook's lists, and Special events' (not in the worksheet: items stay in their season).
  const lists = [...m.LIST_SCREENS, "specialEvents"];
  const list = words.engineWord(input.list, lists);
  const screenName = m.screenLabels(t)[list];
  if (!lists.includes(list) || !screenName) {
    return {
      problem: `list is worksheet or one of: ${lists.map((k) => words.aiWord(k, lists)).join(", ")}.`
    };
  }
  return {
    sheets: [{ name: screenName, rows: m.listRows(list, setup, t) }],
    name: m.fileNameOf(`${screenName} - ${setup.season.Name}`)
  };
}

/** What a schedule had no room for (INGEST-4.20): its days' and its special days' and events'. */
function notPlacedIn({ opened, view }) {
  const shown = opened || (view && view.schedule) || {};
  const { notPlaced = [], specials } = shown;
  return [...notPlaced, ...((specials && specials.notPlaced) || [])];
}

const MAKERS = {
  schedule: scheduleFile,
  special: specialFile,
  electives: electiveFile,
  setup: setupFile
};

async function makeFile(
  capability,
  input,
  { read, answer, load, folder = downloadsFolder() }
) {
  const query = {};
  for (const field of queryFields(capability)) {
    if (input[field] !== undefined && input[field] !== "") {
      query[field] = input[field];
    }
  }
  const got = await read(capability.api, query);
  if (got.status !== 200) return answer(got);
  const body = asTheScreenReads(JSON.parse(got.body));
  const m = await load();
  m.nameDaysFor(body.setup);
  const t = m.buildTerms((body.setup && body.setup.labels) || []);
  let made;
  try {
    made = MAKERS[capability.does](m, body, input, t);
  } catch (e) {
    // A bug is said with a support code (client.js, API-1.166), never in JavaScript's words.
    if (scriptError(e)) throw e;
    // The screen's own refusal (a cell longer than Excel holds), in its words.
    return refused(e.message);
  }
  if (made.problem) return refused(made.problem);
  const notPlaced = notPlacedIn(body);
  const bytes = made.print
    ? printoutPage(m.printPage(), made.print)
    : Buffer.from(m.workbookBytes(m.XLSX, made.sheets));
  const file = saveFile(folder, made.name, bytes);
  return {
    ok: true,
    status: 200,
    about: capability.about,
    text: JSON.stringify(
      {
        saved: `Saved ${path.basename(file)} in the Downloads folder on this computer.`,
        file_name: path.basename(file),
        path: file,
        ...(made.print
          ? {
              print:
                "Opening it shows the printout and the browser's Print; choose Save as PDF there for a PDF."
            }
          : {}),
        // In no cell of the file: what the screen lists as "Not placed: the cell was taken".
        ...(notPlaced.length ? { not_placed: notPlaced } : {})
      },
      null,
      2
    )
  };
}

// The files a tool can make, each its `does` (families.js).
const FILES_MADE = Object.keys(MAKERS);

module.exports = { makeFile, downloadsFolder, FILES_MADE };
