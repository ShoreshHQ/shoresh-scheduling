/**
 * The screens' files made through an AI tool or the command line (docs/protocol/api.md API-1.86
 * to API-1.90): each is the screen's own file, made by the screen's own modules from what the
 * screen reads, and saved only in the Downloads folder on this computer. No Salesforce here: the
 * sf command line is a stand-in, and the data is made up.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { byName } = require("../capabilities");
const { exportModules } = require("../client");
const { frontDoor, door, DECIDES, DECIDES_ONLY } = require("./data/frontDoor");
// A camp without a namespace (an org deployed without it); namespaces are camp.test.js's.
const call = frontDoor({
  camp: async () => ({ namespace: "", version: null })
});
const { downloadsFolder } = require("../exports");

const LWC = path.resolve(__dirname, "../../force-app/main/default/lwc");
const XLSX = require("../../force-app/main/default/staticresources/SheetJS.js");
const scheduleExport = require(`${LWC}/scheduleExport/scheduleExport.js`);
const views = require(`${LWC}/scheduleViews/scheduleViews.js`);
const offerings = require(`${LWC}/electiveDetails/offerings.js`);
const electives = require(`${LWC}/electiveSeats/downloads.js`);
const workbook = require(`${LWC}/download/workbook.js`);
const lists = require(`${LWC}/lists/lists.js`);
const screens = require(`${LWC}/screens/screens.js`);
const terms = require(`${LWC}/terms/terms.js`);
const weeks = require(`${LWC}/importEngine/weeks.js`);
const { LABELS, opened } = require(
  `${LWC}/scheduleViews/__tests__/data/scheduleFixture.js`
);
const { finalDownload } = require(
  `${LWC}/electiveSeats/__tests__/data/download.js`
);
const { camp: listsCamp } = require(`${LWC}/lists/__tests__/data/camp.js`);
// The lists' made-up camp, its season named as the screens read it.
const camp = () => {
  const setup = listsCamp();
  return { ...setup, season: { ...setup.season, Name: "Summer 2026" } };
};

const PAGE = "<p>window.PRINTOUT = /* PRINTOUT */ null;</p>";
const files = async () =>
  exportModules({
    scheduleExport,
    views,
    offerings,
    electives,
    workbook,
    lists,
    screens,
    terms,
    weeks,
    XLSX,
    printPage: () => PAGE
  });

/** What an AI is told of a saved file, its folder written as this or any other system writes it. */
const savedAs = (name) => ({
  asymmetricMatch(text) {
    let told;
    try {
      told = JSON.parse(text);
    } catch {
      return false;
    }
    const folders = String(told.path).split(/[\\/]/);
    return (
      Object.keys(told).join() === "saved,file_name,path" &&
      told.saved.includes(name) &&
      told.file_name === name &&
      folders.at(-1) === name &&
      folders.at(-2).startsWith("connector-files-")
    );
  },
  toString: () => `savedAs ${name}`
});

/** One action against a stand-in sf answering the read; what was asked and what was saved. */
async function make(name, input, read, status = 200) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "connector-files-"));
  const sent = [];
  const done = await call(name, input, {
    run: async (args, stdin) => {
      sent.push({ args, stdin });
      return `HTTP/1.1 ${status}\ncontent-type: application/json\n\n${JSON.stringify(read)}`;
    },
    files,
    folder
  });
  const saved = fs.readdirSync(folder);
  return { done, sent, folder, saved };
}

/** An .xlsx file's sheets as names and rows of text. */
function sheetsIn(file) {
  const wb = XLSX.read(new Uint8Array(fs.readFileSync(file)), {
    type: "array"
  });
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], {
      header: 1,
      defval: "",
      raw: false
    })
  }));
}

/** The screen's sheets as they come back out of an .xlsx (the same SheetJS reading). */
function asWritten(sheets) {
  const wb = XLSX.read(workbook.workbookBytes(XLSX, sheets), { type: "array" });
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], {
      header: 1,
      defval: "",
      raw: false
    })
  }));
}

/** The printout page's pages, as saved. */
function printoutIn(file) {
  const text = fs.readFileSync(file, "utf8");
  const json = /window\.PRINTOUT = (.*);<\/p>/.exec(text)[1];
  return JSON.parse(json);
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const t = terms.buildTerms(LABELS);

describe("the screens' files, made on this computer", () => {
  // API-1.86
  it("aScheduleFileIsTheScreensExcelAndPrintout: the Schedules screen's Excel and Print of the version read, saved as the screen names them", async () => {
    const setup = {
      activities: [{ Id: "a1", Name: "Swim" }],
      labels: LABELS,
      electives: { sets: [], offerings: [], linkedChoices: [] }
    };
    const read = {
      week: "Week 1",
      program: "Main",
      version: "Published Oct 18, 2:40 PM",
      opened: opened(),
      setup
    };
    const shown = views.withRaindrops(views.withSpecials(opened()));
    const excel = await make(
      "download_schedule",
      {
        season: "Summer 2026",
        week: "Week 1",
        version: "Published Oct 18, 2:40 PM"
      },
      read
    );
    expect(excel.sent).toHaveLength(1);
    expect(excel.sent[0].args.slice(3, 6)).toEqual([
      "/services/apexrest/v1/schedule_file?season=Summer+2026&week=Week+1&version=Published+Oct+18%2C+2%3A40+PM",
      "--method",
      "GET"
    ]);
    expect(excel.done.ok).toBe(true);
    // As the screen names it: fileNameOf(`${week} - ${version}`).
    // As the screen names it: fileNameOf(`${week} - ${opened.schedule.name}`).
    expect(excel.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx.xlsx"
    ]);
    const answer = JSON.parse(excel.done.text);
    expect(answer.path).toBe(path.join(excel.folder, excel.saved[0]));
    expect(sheetsIn(answer.path)).toEqual(
      asWritten(
        scheduleExport.scheduleSheets(
          shown,
          setup.activities,
          t,
          offerings.offeringNames(setup)
        )
      )
    );

    const printed = await make(
      "download_schedule",
      { week: "Week 1", as: "print", what: "group" },
      read
    );
    // Named for what it holds, as the screen's Excel of the same choice.
    expect(printed.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Every Bunk.html"
    ]);
    expect(JSON.parse(printed.done.text).print).toMatch(/Save as PDF/);
    expect(printoutIn(path.join(printed.folder, printed.saved[0]))).toEqual({
      kind: "schedule",
      title: "Week 1 - Imported from sample-week.xlsx - Every Bunk",
      props: plain({
        pages: scheduleExport.pagesFor(
          shown,
          { kind: "group", key: scheduleExport.EVERY },
          setup.activities,
          setup,
          t
        ),
        week: "Week 1",
        version: "Imported from sample-week.xlsx",
        corner: t.s("TimeBlock")
      })
    });

    // PUB-6.6: what and which, as the screen's menu offers them.
    const oneBunk = await make(
      "download_schedule",
      { week: "Week 1", as: "print", what: "group", which: "bunk 2" },
      read
    );
    expect(oneBunk.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Bunk 2.html"
    ]);
    expect(
      printoutIn(path.join(oneBunk.folder, oneBunk.saved[0])).props.pages
    ).toEqual(
      plain(
        scheduleExport.pagesFor(
          shown,
          { kind: "group", key: "g2" },
          setup.activities,
          setup,
          t
        )
      )
    );
    const monday = await make(
      "download_schedule",
      { week: "Week 1", what: "day", which: "Monday" },
      read
    );
    expect(monday.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Monday, Jun 29.xlsx"
    ]);
    expect(
      sheetsIn(path.join(monday.folder, monday.saved[0])).map((x) => x.name)
    ).toEqual(["Monday"]);
    // Every day (the menu has no row for it): named so, never a bare " - ".
    const days = await make(
      "download_schedule",
      { week: "Week 1", what: "day" },
      read
    );
    expect(days.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Every Day.xlsx"
    ]);
    // A removed one is chosen by its name, as a person says it.
    const removed = await make(
      "download_schedule",
      { week: "Week 1", what: "activity", which: "Pottery" },
      read
    );
    expect(removed.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Pottery (removed).xlsx"
    ]);
    // API-1.182: the menu's own label, as a refusal names it, chooses it too.
    const labelled = await make(
      "download_schedule",
      { week: "Week 1", what: "activity", which: "Pottery (removed)" },
      read
    );
    expect(labelled.saved).toEqual(removed.saved);
    const unknown = await make(
      "download_schedule",
      { week: "Week 1", what: "group", which: "Cedar" },
      read
    );
    expect(unknown.done.ok).toBe(false);
    expect(unknown.done.text).toBe(
      `There is no Bunk called "Cedar" to choose. The Bunks: Bunk 1, Bunk 2. ${DECIDES}`
    );
    expect(unknown.saved).toEqual([]);
    // API-1.182: two of one name are asked about in the server's words, nothing saved.
    const twin = (o) => ({
      ...o,
      days: o.days.map((d) => ({
        ...d,
        groups: d.groups.map((g) => ({ ...g, name: "Bunk 1" }))
      }))
    });
    const twins = await make(
      "download_schedule",
      { week: "Week 1", what: "group", which: "bunk 1" },
      { ...read, opened: twin(opened()) }
    );
    expect(twins.done.text).toBe(
      `There are 2 Bunks called "Bunk 1", so Shoresh can't tell which you mean. Nothing was changed. ${DECIDES_ONLY}`
    );
    expect(twins.saved).toEqual([]);
    // A name said exactly wins over another that only starts with it.
    const upper = (o) => ({
      ...o,
      days: o.days.map((d) => ({
        ...d,
        groups: d.groups.map((g) =>
          g.id === "g1" ? { ...g, name: "Bunk 2, Upper" } : g
        )
      }))
    });
    const exact = await make(
      "download_schedule",
      { week: "Week 1", what: "group", which: "bunk 2" },
      { ...read, opened: upper(opened()) }
    );
    expect(exact.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Bunk 2.xlsx"
    ]);
    // API-1.25: chosen as every name is found (foundByName): "&" read as "and", punctuation aside.
    const ampersand = (o) => ({
      ...o,
      days: o.days.map((d) => ({
        ...d,
        groups: d.groups.map((g) =>
          g.id === "g2" ? { ...g, name: "Arts & Crafts" } : g
        )
      }))
    });
    const andSaid = await make(
      "download_schedule",
      { week: "Week 1", what: "group", which: "arts and crafts" },
      { ...read, opened: ampersand(opened()) }
    );
    expect(andSaid.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Arts & Crafts.xlsx"
    ]);
    // Only one of the kind: every one is that one, named as itself.
    const alone = (o) => ({
      ...o,
      days: o.days.map((d) => ({
        ...d,
        groups: d.groups.filter((g) => g.id === "g2"),
        rows: d.rows.slice(1)
      }))
    });
    const onlyOne = await make(
      "download_schedule",
      { week: "Week 1", what: "group" },
      { ...read, opened: alone(opened()) }
    );
    expect(onlyOne.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Bunk 2.xlsx"
    ]);

    // What had no room is in no cell of the file, so it is said beside it (INGEST-4.20).
    const lines = ["Art · Bunk 3 · Monday", "Relay · Blue · Opening"];
    const crowded = await make(
      "download_schedule",
      { week: "Week 1" },
      {
        ...read,
        opened: {
          ...opened(),
          notPlaced: [lines[0]],
          specials: { days: [], events: [], notPlaced: [lines[1]] }
        }
      }
    );
    expect(JSON.parse(crowded.done.text).not_placed).toEqual(lines);
    const plainly = await make("download_schedule", { week: "Week 1" }, read);
    expect(JSON.parse(plainly.done.text)).not.toHaveProperty("not_placed");

    const empty = await make(
      "download_schedule",
      { week: "Week 1" },
      {
        ...read,
        opened: { ...opened(), days: [] }
      }
    );
    expect(empty.done).toEqual({
      ok: false,
      status: 400,
      text: `This ${t.sIn("Version")} has no days saved. ${DECIDES}`
    });
    expect(empty.saved).toEqual([]);

    const refused = await make(
      "download_schedule",
      { week: "Week 9" },
      { message: 'There is no week called "Week 9".' },
      400
    );
    expect(refused.done).toEqual({
      ok: false,
      status: 400,
      text: `There is no week called "Week 9". ${DECIDES}`
    });
    expect(refused.saved).toEqual([]);
    door.shows("download_schedule", {
      sent: [["GET", "/services/apexrest/v1/schedule_file?week=Week+1"]],
      told: [
        "The file was made on this computer exactly as the Schedules screen makes it and saved in its Downloads folder; nothing else was changed or sent.",
        savedAs("Week 1 - Imported from sample-week.xlsx.xlsx")
      ]
    });
  });

  // PUB-6.13, PUB-6.14
  it("aStaffMembersWeekIsTheScreensByStaffMember: what staff and which name, as the menu offers them, made with the screen's own code", async () => {
    const setup = {
      activities: [
        {
          Id: "a1",
          Name: "Swim",
          Leaders__r: {
            totalSize: 1,
            done: true,
            records: [{ Id: "al1", StaffMember__c: "s1" }]
          }
        }
      ],
      staff: [{ Id: "s1", Name: "Dana Levi" }],
      labels: LABELS,
      electives: { sets: [], offerings: [], linkedChoices: [] }
    };
    const read = {
      week: "Week 1",
      program: "Main",
      version: "Draft",
      opened: opened(),
      setup
    };
    const shown = views.withRaindrops(views.withSpecials(opened()));
    const dana = await make(
      "download_schedule",
      { week: "Week 1", as: "print", what: "staff", which: "dana levi" },
      read
    );
    expect(dana.saved).toEqual([
      "Week 1 - Imported from sample-week.xlsx - Dana Levi.html"
    ]);
    const pages = printoutIn(path.join(dana.folder, dana.saved[0])).props.pages;
    expect(pages).toEqual(
      plain(
        scheduleExport.pagesFor(
          shown,
          { kind: "staff", key: "s1" },
          setup.activities,
          setup,
          t
        )
      )
    );
    expect(pages.map((p) => p.title)).toEqual(["Dana Levi"]);
    // No one leads what is placed: nothing to choose, in words.
    const none = await make(
      "download_schedule",
      { week: "Week 1", what: "staff" },
      { ...read, setup: { ...setup, staff: [] } }
    );
    expect(none.done.text).toBe(
      `This ${t.sIn("Week")} has no staff to choose. ${DECIDES}`
    );
    expect(none.saved).toEqual([]);
  });

  // API-1.87
  it("aSpecialScheduleFileIsItsPagesDownload: the page's one sheet, named for the item", async () => {
    const day = opened().days[0];
    const setup = { activities: [], labels: LABELS };
    const read = {
      view: {
        name: "Color War",
        kind: "SpecialEvent",
        schedule: { days: [day] }
      },
      setup
    };
    const made = await make(
      "download_special_schedule",
      { special: "color war" },
      read
    );
    expect(made.sent[0].args[3]).toBe(
      "/services/apexrest/v1/special_schedule_file?special=color+war"
    );
    expect(made.saved).toEqual(["Color War.xlsx"]);
    const [sheet] = scheduleExport.scheduleSheets(
      { days: [day] },
      [],
      t,
      offerings.offeringNames(setup)
    );
    expect(sheetsIn(path.join(made.folder, made.saved[0]))).toEqual(
      asWritten([{ ...sheet, name: "Color War" }])
    );
    const none = await make(
      "download_special_schedule",
      { special: "x" },
      {
        view: { name: "Color War", schedule: { days: [] } },
        setup
      }
    );
    expect(none.done.ok).toBe(false);
    expect(none.saved).toEqual([]);
    door.shows("download_special_schedule", {
      sent: [
        ["GET", "/services/apexrest/v1/special_schedule_file?special=color+war"]
      ],
      told: [
        "The file was made on this computer exactly as its page makes it and saved in its Downloads folder; nothing else was changed or sent.",
        savedAs("Color War.xlsx")
      ]
    });
  });

  // API-1.88
  it("anElectiveFileIsTheDownloadMenusFile: each of a final run's files and its rosters on paper, as the menu makes them", async () => {
    const setup = {
      activities: [{ Id: "act1", Name: "Archery" }],
      labels: []
    };
    const read = { download: finalDownload(), setup };
    const et = terms.buildTerms([]);
    const d = electives.readDownload(finalDownload(), et);
    const expected = {
      rosters: [electives.rosterSheets(d), "rosters"],
      camper_schedules: [electives.camperScheduleSheets(d), "camper schedules"],
      full_report: [electives.fullReportSheets(d), "full report"],
      campers: [
        electives.campersSheets(d, new Map([["act1", "Archery"]])),
        et.pIn("Camper")
      ]
    };
    for (const [file, [sheets, what]] of Object.entries(expected)) {
      const made = await make(
        "download_elective_files",
        { week: "Week 1", elective_set: "Chugim", file },
        read
      );
      const name = workbook.fileNameOf(electives.downloadTitle(d, what));
      expect([file, made.saved]).toEqual([file, [name]]);
      expect(sheetsIn(path.join(made.folder, name))).toEqual(asWritten(sheets));
    }
    const printed = await make(
      "download_elective_files",
      { week: "Week 1", file: "print_rosters" },
      read
    );
    const title = electives.downloadTitle(d, "rosters");
    expect(printed.saved).toEqual([`${title}.html`]);
    expect(printoutIn(path.join(printed.folder, printed.saved[0]))).toEqual({
      kind: "rosters",
      title,
      props: plain({
        pages: electives.rosterPages(d),
        header: d.header,
        file: title
      })
    });
    expect(printed.sent[0].args[3]).toBe(
      "/services/apexrest/v1/elective_file?week=Week+1"
    );
    door.shows("download_elective_files", {
      sent: [
        [
          "GET",
          "/services/apexrest/v1/elective_file?week=Week+1&elective_set=Chugim"
        ]
      ],
      told: [
        "The file was made on this computer exactly as the Elective Seats screen makes it and saved in its Downloads folder; nothing else was changed or sent.",
        savedAs("Chugim Week 1 campers.xlsx")
      ]
    });
  });

  // API-1.89, API-1.99
  it("aSetupFileIsTheScreensListOrWorksheet: Download this list and Download worksheet, as the screens make them, from times as the web address gives them", async () => {
    const setup = camp();
    const st = terms.buildTerms(setup.labels);
    const worksheet = await make("download_setup", {}, { setup });
    expect(worksheet.sent[0].args[3]).toBe("/services/apexrest/v1/setup_file");
    expect(worksheet.saved).toEqual([
      workbook.fileNameOf(`${setup.season.Name} - worksheet`)
    ]);
    expect(sheetsIn(path.join(worksheet.folder, worksheet.saved[0]))).toEqual(
      asWritten(lists.campWorkbookSheets(setup, st))
    );
    const screenName = screens.screenLabels(st).groups;
    const groups = await make("download_setup", { list: "groups" }, { setup });
    expect(groups.saved).toEqual([
      workbook.fileNameOf(`${screenName} - ${setup.season.Name}`)
    ]);
    expect(sheetsIn(path.join(groups.folder, groups.saved[0]))).toEqual(
      asWritten([
        { name: screenName, rows: lists.listRows("groups", setup, st) }
      ])
    );
    // API-1.99: times as the web address gives them ("09:00:00.000Z") make the same file.
    const web = (value) =>
      Array.isArray(value)
        ? value.map(web)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.entries(value).map(([key, v]) => [
                key,
                /^(Start|End)Time__c$/.test(key) && typeof v === "number"
                  ? `${new Date(v).toISOString().slice(11, 23)}Z`
                  : web(v)
              ])
            )
          : value;
    expect(JSON.stringify(web(setup))).toMatch(
      /"StartTime__c":"\d\d:\d\d:00\.000Z"/
    );
    const fromWeb = await make("download_setup", {}, { setup: web(setup) });
    expect(sheetsIn(path.join(fromWeb.folder, fromWeb.saved[0]))).toEqual(
      asWritten(lists.campWorkbookSheets(setup, st))
    );
    // The Special events list too, which the worksheet doesn't carry (SPECIAL-2.3).
    const specialSetup = {
      ...setup,
      special: {
        specialDays: [{ Id: "sd1", Name: "Color War", Notes__c: null }],
        specialEvents: [],
        briefs: []
      }
    };
    const special = await make(
      "download_setup",
      { list: "specialEvents" },
      { setup: specialSetup }
    );
    const specialName = screens.screenLabels(st).specialEvents;
    expect(special.saved).toEqual([
      workbook.fileNameOf(`${specialName} - ${setup.season.Name}`)
    ]);
    expect(sheetsIn(path.join(special.folder, special.saved[0]))).toEqual(
      asWritten([
        {
          name: specialName,
          rows: lists.listRows("specialEvents", specialSetup, st)
        }
      ])
    );
    const unknown = await make("download_setup", { list: "bunks" }, { setup });
    expect(unknown.done.ok).toBe(false);
    expect(unknown.saved).toEqual([]);
    door.shows("download_setup", {
      sent: [["GET", "/services/apexrest/v1/setup_file"]],
      told: [
        "The file was made on this computer exactly as Camp Setup or Roots makes it and saved in its Downloads folder; nothing else was changed or sent.",
        savedAs("Bunks - Summer 2026.xlsx")
      ]
    });
  });

  it("a saved file's answer is known by its name, whichever way a system writes its folder", () => {
    const told = (at) =>
      JSON.stringify(
        {
          saved: "Saved A (1).xlsx.",
          file_name: "A (1).xlsx",
          path: at.join("x", "connector-files-Ab1", "A (1).xlsx")
        },
        null,
        2
      );
    for (const at of [path.posix, path.win32]) {
      expect(told(at)).toEqual(savedAs("A (1).xlsx"));
      expect(told(at)).not.toEqual(savedAs("B.xlsx"));
    }
  });

  // API-1.90
  it("filesStayOnThisComputer: one read, the file saved only in the Downloads folder, nothing there replaced", async () => {
    expect(downloadsFolder({ HOME: "/Users/someone" }, "darwin")).toBe(
      "/Users/someone/Downloads"
    );
    expect(
      downloadsFolder(
        { HOME: "/c/Users/someone", USERPROFILE: "C:\\Users\\someone" },
        "win32"
      )
    ).toBe("C:\\Users\\someone\\Downloads");
    const setup = camp();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "connector-files-"));
    const name = workbook.fileNameOf(`${setup.season.Name} - worksheet`);
    fs.writeFileSync(path.join(folder, name), "the person's own file");
    const sent = [];
    const run = async (args, stdin) => {
      sent.push({ args, stdin });
      return `HTTP/1.1 200\n\n${JSON.stringify({ setup })}`;
    };
    const first = await call("download_setup", {}, { run, files, folder });
    const second = await call("download_setup", {}, { run, files, folder });
    // Only the read: no save, no upload, nothing sent but the GET of what the screen reads.
    expect(sent.map((s) => s.args[5])).toEqual(["GET", "GET"]);
    expect(sent.every((s) => !s.stdin)).toBe(true);
    expect(fs.readFileSync(path.join(folder, name), "utf8")).toBe(
      "the person's own file"
    );
    const stem = name.replace(/\.xlsx$/, "");
    expect(JSON.parse(first.text).file_name).toBe(`${stem} (1).xlsx`);
    expect(JSON.parse(second.text).file_name).toBe(`${stem} (2).xlsx`);
    // The person hears which file, and where it is.
    expect(JSON.parse(first.text).saved).toBe(
      `Saved ${stem} (1).xlsx in the Downloads folder on this computer.`
    );
    for (const capability of [
      "download_schedule",
      "download_special_schedule",
      "download_elective_files",
      "download_setup"
    ]) {
      expect(byName(capability).description).toMatch(
        /save it in the Downloads folder on this computer \(nothing is sent anywhere else\)/
      );
    }
  });
  // API-1.86, API-1.88
  it("thePrintoutIsTheScreensOwnComponent: the shipped printout page is Schedules' and Elective seats' printout components compiled unchanged, and the shipped connector makes files with the shipped modules", async () => {
    const { PRINT_FILE, TO } = require("../../scripts/build-connect");
    const built = fs.readFileSync(path.join(TO, PRINT_FILE), "utf8");
    expect(
      fs.readFileSync(path.join(__dirname, "../view/print-entry.js"), "utf8")
    ).toMatch(/from "c\/schedulePrint";[\s\S]*from "c\/rosterPrint";/);
    expect(built).toContain("window.PRINTOUT = /* PRINTOUT */ null;");
    // The shipped connector, as Claude desktop runs it: its own modules, SheetJS and page.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "connector-files-"));
    const read = JSON.stringify({ setup: camp() });
    const said = execFileSync(
      process.execPath,
      [
        "-e",
        `const { call } = require(${JSON.stringify(path.join(TO, "client.js"))});
const read = process.argv[1];
// Where Shoresh is (camp.js), as Salesforce answers it: no namespace.
const at = (body) => async (args) =>
  "HTTP/1.1 200\\n\\n" + (args[3].startsWith("/services/data/") ? '{"records":[]}' : body);
Promise.all([
  call("download_setup", { list: "groups" }, { run: at(read), folder: process.argv[2] }),
  call("download_schedule", { week: "Week 1", as: "print" }, {
    run: at(process.argv[3]),
    folder: process.argv[2]
  })
]).then((a) => process.stdout.write(JSON.stringify(a)));`,
        read,
        folder,
        JSON.stringify({
          week: "Week 1",
          program: "Main",
          version: "Plain",
          opened: opened(),
          setup: { activities: [], labels: LABELS }
        })
      ],
      { maxBuffer: 64 * 1024 * 1024 }
    ).toString();
    const [list, printout] = JSON.parse(said);
    expect([list.ok, printout.ok]).toEqual([true, true]);
    const printName = "Week 1 - Imported from sample-week.xlsx.html";
    expect(fs.readdirSync(folder).sort()).toEqual(
      [JSON.parse(list.text).file_name, printName].sort()
    );
    const page = fs.readFileSync(path.join(folder, printName), "utf8");
    expect(page).toContain('window.PRINTOUT = {"kind":"schedule"');
  }, 120000);

  // API-1.166
  it("API-1.166: a bug while making a file is said with a support code, never in JavaScript's words; the screen's own refusal is said as it is", async () => {
    const setup = camp();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "connector-files-"));
    const sent = [];
    const broken = (failure) => async () => ({
      ...(await files()),
      campWorkbookSheets: () => {
        throw failure;
      }
    });
    const run = async (args, stdin) => {
      sent.push({ path: args[3], stdin });
      return /keep_support_code$/.test(args[3])
        ? 'HTTP/1.1 200\n\n{"message":"Kept."}'
        : `HTTP/1.1 200\n\n${JSON.stringify({ setup })}`;
    };
    const bug = await call(
      "download_setup",
      {},
      {
        run,
        files: broken(
          new TypeError("Cannot read properties of undefined (reading 'map')")
        ),
        folder
      }
    );
    expect(bug.ok).toBe(false);
    expect(bug.text).toMatch(
      /^That didn't work\. Try again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\. Nothing else was changed\. This is for the person to decide: tell them, and don't change anything to work around it\.$/
    );
    expect(sent.some((s) => /keep_support_code$/.test(s.path))).toBe(true);
    const words = await call(
      "download_setup",
      {},
      {
        run,
        files: broken(
          require(`${LWC}/errors/errors.js`).refusal(
            "Row 3 of Groups is longer than Excel holds in one cell."
          )
        ),
        folder
      }
    );
    expect(words.text).toMatch(
      /^Row 3 of Groups is longer than Excel holds in one cell\./
    );
    expect(fs.readdirSync(folder)).toEqual([]);
  });
});
