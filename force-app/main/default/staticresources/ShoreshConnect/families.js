/**
 * Each tool family in one place: the screens' own modules its tools are worked out with, and how
 * they are done. A capability names its family (and, where a family does several things, which
 * one: `does`); client.js does it with the family's own `handle`, and scripts/build-connect.js
 * ships every family's modules beside the connector (API-1.19: the screen's own modules, shipped
 * and used), so what ships, what loads and what the tests use can't drift apart.
 *
 * A module is named as it ships: "shoreshTerms.shoreshTerms" is c/shoreshTerms/shoreshTerms.js.
 */
const path = require("path");
const { editCells, specialCell } = require("./cells");
const { assignElectiveSeats } = require("./electives");
const { readLinkedChoices, saveLinkedChoice } = require("./linked");
const { readOfferings, changeOffering } = require("./offerings");
const { importFile, undoImport } = require("./imports");
const { importLastYear } = require("./lastYear");
const { importSpecialSchedule } = require("./specialFile");
const { makeFile, FILES_MADE } = require("./exports");
const {
  readLearned,
  forgetPattern,
  forgetAnswer,
  changeAnswer,
  holdUndo,
  undoLearned
} = require("./learned");
const { bringInChoices } = require("./choices");
const { readFromSetup } = require("./setupRead");
const undoHeld = require("./undo");
const { downloadAgain } = require("./camp");
const {
  build,
  weekChecks,
  readDraft,
  lockCells,
  listVersions
} = require("./week");

/**
 * What a family's tool is given (client.js callOnce): `at` (read, send and answer as the person),
 * `asked` (one request as the person), `request` (the tool's own request), `org`, `folder`, and
 * `load(family)`: that family's modules, its own when none is named.
 */

/** A family that does several things: each tool's `does` names which. */
function byDoes(handlers) {
  const handle = (capability, input, ctx) =>
    handlers[capability.does](capability, input, ctx);
  handle.does = Object.keys(handlers);
  return handle;
}

/** The modules merged into one, as most families use them. */
const merged = (modules) => Object.assign({}, ...modules);

const FAMILIES = {
  // A week built as Generated Schedule's Generate, Rebuild and Build menu build it (API-1.19,
  // API-1.127 to API-1.130): its own build module; the count after it is the counter's (checks).
  build: {
    modules: ["shoreshGeneratedWeek.build"],
    cant: "has no build engine",
    handle: (capability, input, { at, load }) =>
      build(
        capability,
        input,
        at,
        () => load("build"),
        () => load("checks")
      )
  },

  // A week's checks as Generated Schedule's counter and Manual Build's check work them out
  // (API-1.30, API-1.44), from the week checked to the lines its dropdown lists, its Build menu
  // (API-1.127 to API-1.130), and the week as its screen opens it (API-1.123).
  checks: {
    modules: [
      "shoreshGeneratedWeek.build",
      "shoreshTerms.shoreshTerms",
      "shoreshGeneratedSchedule.counter",
      "shoreshGeneratedSchedule.buildMenu",
      "shoreshWeekEditor.measure",
      "shoreshWeekEditor.manualChecks",
      "shoreshWeekChecks.lines"
    ],
    cant: "can't read a week's checks",
    handle: byDoes({
      counter: (capability, input, { at, load }) =>
        weekChecks(
          capability,
          input,
          at,
          () => load("checks"),
          () => load("edits")
        ),
      draft: (capability, input, { at, load }) =>
        readDraft(
          capability,
          input,
          at,
          () => load("checks"),
          () => load("edits")
        )
    })
  },

  // One thing in a season's setup, read (API-1.49), with the season's Needs a look as Camp Setup
  // and Roots show it, by their own module (API-1.179).
  setup: {
    modules: [
      "shoreshSetupRules.shoreshSetupRules",
      "shoreshTerms.shoreshTerms",
      "shoreshScreens.shoreshScreens",
      "shoreshImportEngine.weeks"
    ],
    cant: "can't say what needs a look in setup",
    handle: readFromSetup
  },

  // A week's versions as its Versions panel words them (API-1.32).
  versions: {
    modules: ["shoreshVersions.words"],
    cant: "can't list a week's versions",
    handle: async (capability, input, { at, asked, request, load }) =>
      listVersions(capability, await asked(request), load, at.answer)
  },

  // The grid's own edits of a week (API-1.38): the week opened as Generated Schedule opens it, the
  // week editor's edits and commands, the days a special day replaces, locks, rain plans and
  // moves; a special day's own cell (API-1.141); the Lock menu (API-1.37); and Undo (API-1.14).
  edits: {
    modules: [
      "shoreshGeneratedWeek.build",
      "shoreshTerms.shoreshTerms",
      "shoreshGeneratedSchedule.counter",
      "shoreshGeneratedSchedule.locks",
      "shoreshWeekEditor.measure",
      "shoreshWeekEditor.specials",
      "shoreshWeekEditor.slotEdits",
      "shoreshWeekEditor.locks",
      "shoreshWeekEditor.handEdits",
      "shoreshWeekEditor.rain",
      "shoreshWeekEditor.moves",
      "shoreshWeekEditor.commands",
      // lockTargetOf: the locks an Undo leaves, as the editor's history works them out (undo.js).
      "shoreshWeekEditor.saveQueue"
    ],
    cant: "can't change several cells",
    handle: byDoes({
      edit: (capability, input, { at, org, load }) =>
        editCells(capability, input, {
          ...at,
          load: () => load(),
          hold: (undo, back) => undoHeld.hold(org, undo, back)
        }),
      specialCell: (capability, input, { at, org, load }) =>
        specialCell(capability, input, {
          ...at,
          load: () => load(),
          hold: (undo, back) => undoHeld.hold(org, undo, back)
        }),
      lock: (capability, input, { at, asked, request, org, load }) =>
        lockCells(request, input, {
          ...at,
          asked,
          org,
          load: () => load()
        }),
      // What the connector holds while it runs goes with it: Salesforce keeps nothing for Undo (API-1.14).
      undo: async (capability, input, { at, asked, request, org, load }) => {
        const body = JSON.parse(request.body);
        const m = undoHeld.needsEditor(org) ? await load() : null;
        return at.answer(
          await asked({
            ...request,
            body: JSON.stringify({ ...body, held: undoHeld.heldNow(org, m) })
          })
        );
      }
    })
  },

  // Elective seats assigned as the Elective seats screen assigns them (API-1.67): its own working,
  // from its run to the engine's input and back, and its seat engine.
  electives: {
    modules: [
      "shoreshTerms.shoreshTerms",
      "shoreshElectiveEngine.shoreshElectiveEngine",
      "shoreshElectiveSeats.seats"
    ],
    cant: "can't assign elective seats",
    handle: (capability, input, { at, load }) =>
      assignElectiveSeats(capability, input, { ...at, load: () => load() })
  },

  // Linked choices as their editor reads and changes them (API-1.131 to API-1.133).
  linked: {
    modules: ["shoreshElectiveDetails.linkedChoices"],
    cant: "can't read or change linked choices",
    handle: byDoes({
      read: (capability, input, { at, load }) =>
        readLinkedChoices(capability, input, { ...at, load: () => load() }),
      save: (capability, input, { at, load }) =>
        saveLinkedChoice(capability, input, { ...at, load: () => load() })
    })
  },

  // Electives as the Electives list reads and changes them (API-1.135).
  offerings: {
    modules: ["shoreshElectiveDetails.offerings"],
    cant: "can't read or change electives",
    handle: byDoes({
      read: (capability, input, { at, load }) =>
        readOfferings(capability, input, { ...at, load: () => load() }),
      change: (capability, input, { at, load }) =>
        changeOffering(capability, input, { ...at, load: () => load() })
    })
  },

  // A file imported as an import screen imports it (API-1.80, API-1.81): Import a list's and
  // Import worksheet's own reading, review and save request, their table and the words they are
  // said in; Import last year's own steps and counts (API-1.84); a special schedule's own file
  // reading (API-1.85); and Undo import. Each module's own names, so the list's questionCards is
  // the one Import a list asks with (Import last year's has the same name).
  imports: {
    modules: [
      "shoreshImportEngine.shoreshImportEngine",
      "shoreshLists.shoreshLists",
      "shoreshListImport.table",
      "shoreshTerms.shoreshTerms",
      "shoreshScreens.shoreshScreens",
      "shoreshRemembered.shoreshRemembered",
      "shoreshPatterns.shoreshPatterns",
      "shoreshChoicesReader.shoreshChoicesReader",
      "shoreshImport.flow",
      "shoreshImport.summary",
      "shoreshSpecialSchedule.fromFile"
    ],
    cant: "can't import a file",
    shape: ([
      engine,
      lists,
      table,
      terms,
      screens,
      remembered,
      patterns,
      choices,
      flow,
      summary,
      fromFile
    ]) =>
      importModules({
        engine,
        lists,
        table,
        terms,
        screens,
        remembered,
        patterns,
        choices,
        flow,
        summary,
        fromFile
      }),
    handle: byDoes({
      file: (capability, input, { at, load }) =>
        importFile(capability, input, { ...at, load: () => load() }),
      lastYear: (capability, input, { at, load, mayRead }) =>
        importLastYear(capability, input, {
          ...at,
          load: () => load(),
          mayRead
        }),
      specialSchedule: (capability, input, { at, load }) =>
        importSpecialSchedule(capability, input, {
          ...at,
          load: () => load()
        }),
      undo: (capability, input, { at, load }) =>
        undoImport(capability, input, { ...at, load: () => load() })
    })
  },

  // Campers' elective choices imported as Import choices does (API-1.117): the reader, the
  // review's working, the import engine's files and names, the camp's words and field names.
  choices: {
    modules: [
      "shoreshImportEngine.shoreshImportEngine",
      "shoreshChoicesReader.shoreshChoicesReader",
      "shoreshChoicesImport.review",
      "shoreshTerms.shoreshTerms",
      "shoreshSchema.shoreshSchema"
    ],
    cant: "can't import elective choices",
    handle: (capability, input, { at, load }) =>
      bringInChoices(capability, input, { ...at, load: () => load() })
  },

  // The screens' own files (API-1.86 to API-1.89): Schedules' Excel and printout pages, a special
  // schedule's sheet, the Elective seats screen's downloads and rosters, Camp Setup's lists and
  // Roots' worksheet, and the Excel file's bytes and name; with SheetJS, as the screens save Excel
  // files with it, and the printout page, both shipped by scripts/build-connect.js.
  files: {
    modules: [
      "shoreshScheduleExport.shoreshScheduleExport",
      "shoreshScheduleViews.shoreshScheduleViews",
      "shoreshElectiveDetails.offerings",
      "shoreshElectiveSeats.downloads",
      "shoreshDownload.workbook",
      "shoreshLists.shoreshLists",
      "shoreshScreens.shoreshScreens",
      "shoreshTerms.shoreshTerms",
      "shoreshImportEngine.weeks"
    ],
    cant: "can't make a file",
    shape: ([
      scheduleExport,
      views,
      offerings,
      electives,
      workbook,
      lists,
      screens,
      terms,
      weeks
    ]) =>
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
        XLSX: require("./engine.SheetJS.cjs"),
        printPage: () =>
          require("fs").readFileSync(
            path.join(__dirname, "print-view.html"),
            "utf8"
          )
      }),
    // Each tool's does is the file it makes (exports.js).
    handle: Object.assign(
      (capability, input, { at, load, folder }) =>
        makeFile(capability, input, {
          ...at,
          load: () => load(),
          ...(folder ? { folder } : {})
        }),
      { does: FILES_MADE }
    )
  },

  // "What Shoresh has learned" as its screen lists, changes, forgets and undoes it (API-1.93 to
  // API-1.97).
  learned: {
    modules: [
      "shoreshLearned.history",
      "shoreshLearned.builtIn",
      "shoreshLearned.view",
      "shoreshPatterns.shoreshPatterns",
      "shoreshTerms.shoreshTerms"
    ],
    cant: "can't read what Shoresh has learned",
    handle: byDoes({
      read: (capability, input, { at, load }) =>
        readLearned(capability, input, { ...at, load: () => load() }),
      forgetPattern: async (capability, input, { at, org, load }) =>
        holdUndo(
          await forgetPattern(capability, input, {
            ...at,
            load: () => load()
          }),
          org
        ),
      change: async (capability, input, { at, org, load }) =>
        holdUndo(
          await changeAnswer(capability, input, { ...at, load: () => load() }),
          org
        ),
      forget: async (capability, input, { at, org, load }) =>
        holdUndo(
          await forgetAnswer(capability, input, { ...at, load: () => load() }),
          org
        ),
      undo: (capability, input, { at, asked, request, org }) =>
        undoLearned(
          input,
          { ask: () => asked(request), answer: at.answer },
          org
        )
    })
  }
};

/** One of the screens' own modules, as scripts/build-connect.js ships it beside this file. */
function loadModule(name) {
  return import(
    require("url").pathToFileURL(path.join(__dirname, `engine.${name}.mjs`))
      .href
  );
}

/**
 * The Schedules view module (the files family's too), with the camp's namespace on its field
 * names: the published group schedule's rows name two groups of one name with it (DIV-1.4,
 * client.js twinsNamed).
 */
function loadViews(namespace) {
  globalThis.SHORESH_NAMESPACE = namespace;
  return loadModule("shoreshScheduleViews.shoreshScheduleViews");
}

/**
 * A family's modules, with the camp's namespace on the field names they use (the shipped schema
 * module reads it); missing ones say what this copy can't do.
 */
async function loadFamily(name, namespace) {
  const { modules, cant, shape = merged } = FAMILIES[name];
  globalThis.SHORESH_NAMESPACE = namespace;
  let loaded;
  try {
    loaded = await Promise.all(modules.map(loadModule));
  } catch {
    throw new Error(downloadAgain(cant));
  }
  return shape(loaded);
}

/** The names the file actions use, each from its own module. */
function exportModules(m) {
  return {
    nameDaysFor: m.weeks.nameDaysFor,
    scheduleSheets: m.scheduleExport.scheduleSheets,
    printChoices: m.scheduleExport.printChoices,
    pagesFor: m.scheduleExport.pagesFor,
    sheetsFor: m.scheduleExport.sheetsFor,
    fileTitle: m.scheduleExport.fileTitle,
    EVERY: m.scheduleExport.EVERY,
    withRaindrops: m.views.withRaindrops,
    withSpecials: m.views.withSpecials,
    withDivisionNames: m.views.withDivisionNames,
    offeringNames: m.offerings.offeringNames,
    readDownload: m.electives.readDownload,
    downloadTitle: m.electives.downloadTitle,
    rosterPages: m.electives.rosterPages,
    rosterSheets: m.electives.rosterSheets,
    camperScheduleSheets: m.electives.camperScheduleSheets,
    fullReportSheets: m.electives.fullReportSheets,
    campersSheets: m.electives.campersSheets,
    workbookBytes: m.workbook.workbookBytes,
    fileNameOf: m.workbook.fileNameOf,
    listRows: m.lists.listRows,
    campWorkbookSheets: m.lists.campWorkbookSheets,
    LIST_SCREENS: m.lists.LIST_SCREENS,
    screenLabels: m.screens.screenLabels,
    buildTerms: m.terms.buildTerms,
    XLSX: m.XLSX,
    printPage: m.printPage
  };
}

/** The names the import actions use, each from its own module. */
function importModules(m) {
  return {
    ...m.engine,
    ...m.lists,
    importTable: m.table.importTable,
    buildTerms: m.terms.buildTerms,
    listed: m.terms.listed,
    screenLabels: m.screens.screenLabels,
    rememberedByKey: m.remembered.rememberedByKey,
    suggestionsFor: m.patterns.suggestionsFor,
    withLearning: m.patterns.withLearning,
    readChoices: m.choices.readChoices,
    // Import last year's questions: the engine's, as its screen asks them (the list's
    // questionCards above has the same name).
    yearCards: m.engine.questionCards,
    // Import last year's own steps and counts (API-1.84).
    ...m.flow,
    comingIn: m.summary.comingIn,
    countTiles: m.summary.countTiles,
    // A special schedule's own file reading (API-1.85).
    pagesOf: m.fromFile.pagesOf,
    planFromPage: m.fromFile.planFromPage
  };
}

module.exports = {
  FAMILIES,
  loadFamily,
  loadViews,
  importModules,
  exportModules
};
