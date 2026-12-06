import { LightningElement, api, wire } from "lwc";
import { CurrentPageReference } from "lightning/navigation";
import { ShowToastEvent } from "lightning/platformShowToastEvent";
import { loadStyle } from "lightning/platformResourceLoader";
import TABLE from "@salesforce/resourceUrl/Table";
import FONTS from "@salesforce/resourceUrl/Fonts";
import getCamps from "@salesforce/apex/SeasonSetupController.getCamps";
import getSeasons from "@salesforce/apex/SeasonSetupController.getSeasons";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import getSeasonSetup from "@salesforce/apex/SeasonSetupController.getSeasonSetupInCamp";
import saveRecords from "@salesforce/apex/SeasonSetupController.saveRecords";
import setUpNamed from "@salesforce/apex/SpecialPlacingController.setUpNamed";
import addWeeksFromSeasonDates from "@salesforce/apex/SeasonSetupController.addWeeksFromSeasonDates";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import confirmGuess from "@salesforce/apex/SetupGuessesController.confirmGuess";
import {
  MONDAY_TO_FRIDAY,
  WEEKDAYS,
  firstDayOf,
  nameDaysFor,
  programDays,
  undoImportQuestion,
  undoMessage,
  holdsNoDivision,
  realDivisionsOf
} from "c/importEngine";
import { article, buildTerms } from "c/terms";
import { areaHeading, eventWords } from "c/lists";
import { menuMarks, setupProblems } from "c/setupRules";
import {
  closeRefusal,
  failed,
  doneButUnshown,
  floatRefusal,
  saveFailed
} from "c/errors";
import {
  canOpen,
  menuSections,
  nextScreen,
  previewScreen,
  screenLabels
} from "c/screens";
import { leftField } from "c/savedMark";
import { newRow } from "c/newRows";
import {
  briefOf,
  NO_PLACE,
  NO_SCHEDULE,
  placedOnText,
  scheduleText,
  specialOf
} from "c/specialDetails";
import {
  electivesOf,
  seatsNeedingLook,
  seatsLookWords,
  linkedNames,
  openCount
} from "c/electiveDetails";
import {
  CHILDREN,
  childRows,
  FIELD,
  NAMESPACE_PREFIX,
  OBJECT,
  PARENT
} from "c/schema";
import { RootsTravel } from "c/rootsTravel";
import { rememberedPlace, rememberPlace } from "c/place";
import { ListFit } from "./listFit";
import {
  closeActivityDetails,
  closeSameLocation,
  deleteAsked,
  focusedElement,
  mergeAsked,
  openActivityDetails,
  saveActivityField,
  saveLinkedChoiceEdit,
  saveProblemFix,
  saveTableRow,
  showSameLocation,
  turnOffAnyway,
  weeksBack
} from "./setupSaves";
import {
  bringBack,
  deleteSeasonAsked,
  saveSeasonChoice,
  saveSeasonField,
  SEASON_INPUTS
} from "./seasonSaves";

// Names as the package has them (c/schema).
const SEASON = FIELD.Season;
/** Every day a program can run on, in the order the camp's week runs (its programs' days). */
function campWeek(setup) {
  const first = firstDayOf(programDays(setup));
  return [...WEEKDAYS.slice(first), ...WEEKDAYS.slice(0, first)];
}
const WEEK = FIELD.Week;
const LOCATION = FIELD.Location;
const STAFF = FIELD.StaffMember;
const ACTIVITY = FIELD.Activity;
const OFFER = FIELD.Offering;
// The schedules: their rail, grid and drawer are the frame's zones (each with its own inset); and
// the setup screens in the shared table pattern: their rail, then their list (ADR 0015 choice 11).
const FLUSH_SCREENS = new Set([
  "roots",
  "manualBuild",
  "generatedSchedule",
  "weeks",
  "programs",
  "campWords",
  "divisions",
  "groups",
  "timeBlocks",
  "locations",
  "staff",
  "activities",
  "fixedActivities",
  "recurringActivities",
  "specialEvents",
  "electives",
  "bringInChoices",
  "electiveSeats",
  "schedules",
  "learned",
  "import"
]);
// The setup screens with a rail: what each counts, and in which of the camp's words.
const COUNTED = {
  weeks: "Week",
  programs: "Program",
  divisions: "Division",
  groups: "Group",
  timeBlocks: "TimeBlock",
  locations: "Location",
  staff: "StaffMember",
  activities: "Activity",
  fixedActivities: "FixedActivity",
  recurringActivities: "RecurringActivity"
};

const SCREENS = [
  "roots",
  "weeks",
  "programs",
  "divisions",
  "groups",
  "timeBlocks",
  "locations",
  "staff",
  "campWords",
  "activities",
  "fixedActivities",
  "recurringActivities",
  "specialEvents",
  "electives",
  "generatedSchedule",
  "manualBuild",
  "schedules",
  "scheduleWeeks",
  "import",
  "bringInChoices",
  "electiveSeats",
  "learned"
];
// The schedule screens a week can be opened on (the Schedules doorway, wiki decision 61).
const WEEK_SCREENS = {
  generatedSchedule: '[data-id="generated-schedule"]',
  manualBuild: '[data-id="manual-build"]',
  electiveSeats: '[data-id="elective-seats"]'
};

// What a screen holds that says something about the visit (leaveScreen).
const LEAVING = [
  '[data-id="generated-schedule"]',
  '[data-id="manual-build"]',
  '[data-id="elective-seats"]',
  // Each screen's Import a list: data-id "<screen>-list-import".
  '[data-id$="-list-import"]',
  '[data-id="import-screen"]',
  '[data-id="camp-labels"]',
  '[data-id="choices-import"]',
  '[data-id="schedules"]'
];

/** A card from Roots' hand (repo ADR 0020 choice 10), not one of its melds'. */
const isHandCard = (key) => typeof key === "string" && key.startsWith("hand:");

/** An activity's priority section: High, or Low (blank is Low, ADR 0002 choice 10). */
function isHighPriority(activity) {
  return activity[ACTIVITY.Priority] === "High";
}
function isLowPriority(activity) {
  return !isHighPriority(activity);
}

/**
 * The Shoresh page: a director picks (or starts) a season, then moves between screens with the
 * left-hand menu (desktop-style): Roots, the home, and one screen each for weeks, programs,
 * divisions, groups, time blocks, locations, camp words, activities, fixed activities, and
 * recurring activities, and the schedule page (Schedules). A season can also be
 * copied to start a new one. Every model term is shown in the camp's own words.
 *
 * Every screen stays on the page while another is shown, so typing that is not saved yet is still
 * there when the director comes back to it. Each setup screen ends with the next one's button, in
 * menu order (desktop SetupScreenShell.jsx).
 *
 * The season's name and dates are edited next to the season picker, and saved as you go like
 * everything else in setup (decision 26 (4) and (5)).
 */
/** A batch's questions kept on its import (JSON [{ key, title }]), for the screen. */
function outsideQuestions(open) {
  try {
    const list = JSON.parse(open || "[]");
    return Array.isArray(list)
      ? list.map((q, i) => ({ key: `${i}`, title: q && q.title }))
      : [];
  } catch {
    return [];
  }
}

/**
 * The page address's own fields by bare name ({ preview, camp, ... }). Salesforce wants a managed
 * package's address fields named with its namespace (HereComesThe__preview once installed), and
 * c__ only for a component outside one ("Add Query Parameters", LWC guide), so both are read:
 * c__ still opens a link written before the namespace. The namespace's spelling wins over c__.
 */
function addressOf(state) {
  const fields = {};
  for (const [key, value] of Object.entries(state)) {
    if (
      key.startsWith("c__") &&
      !Object.prototype.hasOwnProperty.call(fields, key.slice(3))
    ) {
      fields[key.slice(3)] = value;
    } else if (NAMESPACE_PREFIX && key.startsWith(NAMESPACE_PREFIX)) {
      fields[key.slice(NAMESPACE_PREFIX.length)] = value;
    }
  }
  return fields;
}

/** The page address's own fields, as one string to tell one link from another. */
function linkOf(fields) {
  return JSON.stringify(
    Object.keys(fields)
      .sort()
      .map((key) => [key, fields[key]])
  );
}

export default class CampSetup extends LightningElement {
  camps = [];
  campId;
  seasons = [];
  seasonId;
  setup;
  termLabels = [];
  mode = "loading"; // loading | noCamp | screens | newSeason | copy
  screen = "roots";
  busy = false;
  // The floating refusal at the window's foot: one at a time on the page, and Close puts the
  // cursor back where it was (errors floatRefusal).
  floatingError = null;
  get error() {
    return this.floatingError;
  }
  set error(message) {
    floatRefusal(this, message, this.floatingError);
    this.floatingError = message || null;
  }
  // A question before saving (c-ask): { heading, lines, confirmLabel }.
  ask;
  // The screen's heading is to take the cursor once the screen is drawn (focusHeading).
  headingWanted = false;

  // Forms
  newCamp = { Name: "" };
  newSeason = {};
  seasonForm = {};
  // The season's details, opened from the pencil beside the season picker.
  seasonOpen = false;
  // Season fields changed and not sent yet; and those sent, not yet answered (field -> count).
  seasonDirty = new Set();
  seasonSending = new Map();
  // What each season field changed showed when the director saw it, before typing (CORE-6.30).
  seasonSeen = new Map();
  // Why a season field's last save was refused: data-field -> message, shown under it.
  seasonErrors = {};
  // A screen whose heading takes the cursor once it shows (after the menu or a "next" button).
  focusHeadingOf = null;
  // Something else that takes the cursor at the next render (a selector), such as the button
  // that opened New season once it is cancelled.
  focusAfter = null;
  // The screen shown at the last draw (leaveScreen).
  shownScreen = null;
  // Which location type the Locations table shows; "all" shows every location.
  locationFilter = "all";
  // "Same location?" while it is asked: the places, [{ id, name, fits, activities }].
  sameLocation = null;
  // The activity whose details are open (opened from its row), or null.
  activityDetailsFor = null;
  // The special day or event whose details are open, or null.
  specialDetailsFor = null;
  // The special day or event whose schedule is open in the list's place, or null; and whether
  // anything inside it was saved since it opened.
  specialScheduleFor = null;
  specialScheduleChanged = false;
  // The weeks just followed a program's new days: { said, moved } for Programs' line and Undo.
  weeksFollowed = null;
  // What the special day just added started from, said under the list (role=status).
  seededNote = "";
  // The offering whose linked choices are open beside the Electives list, or null.
  electiveDetailsFor = null;
  // Where Bring in choices starts when Elective seats opened it ({ setId, weekId, scheduleId }).
  choicesOpening = null;
  // Where Elective seats starts when a Roots hand card opened it ({ weekId, setId }).
  seatsOpening = null;
  // The screen the page's address asks for (?c__preview=electives, repo ADR 0018;
  // ?c__preview=bringInChoices, ADR 0017 choice 19), and whether it has been opened once (after
  // that the menu leads, as for any screen).
  preview = null;
  previewOpened = false;
  // WEEK-6.9: the season being read (its loadTicket), and a screen asked for meanwhile.
  readingTicket = null;
  askedWhileLoading = null;
  // Where Schedules starts when the address asked for a week ({ programId, weekId, scheduleId }).
  schedulesOpening = null;
  // Why the last Merge was refused, shown in the question only (one alert, not two).
  sameLocationError = null;
  // Merging: the question's buttons wait.
  merging = false;
  // A delete's question is open, or the delete is under way.
  deleting = false;
  // Whether each schedule screen's week can be updated to match setup: screen -> { changed, busy }.
  setupStates = {};
  // The week each schedule screen shows, and whether its week picker waits on work under way:
  // screen -> { weekId, locked }. The Schedules doorway holds that screen's other weeks meanwhile.
  weekStates = {};
  // Where this tab was before a reload, until the season is on screen again (place), and
  // the week its schedule screen goes back to once drawn.
  placeToRestore = null;
  weekToRestore = null;
  placeKept = null;
  // The page address that names somewhere (c__preview and its fields), and whether it is still to
  // be followed: not when this tab followed it before a reload.
  addressLink = null;
  linkToOpen = false;
  // Import a list open on a screen's rail: { [screen]: "open" | "review" } (handleListOpen).
  importing = {};
  // A screen growing out of a Roots card, or shrinking home into it (repo ADR 0020):
  // { screen, card, dir: "out" | "home" } while it travels; and the step to start once drawn.
  travel = null;
  travelNext = null;
  // What memo() keeps: name -> { inputs, value }.
  memos = {};
  traveller = null;
  // The Roots card that takes the cursor at the next render (coming home without motion).
  focusCardOf = null;
  /** The hand card the shown screen was opened from: { card, screen }, or null. */
  handOrigin = null;
  /** A week the Schedules doorway puts the cursor on once it shows (a hand card's week). */
  weekToFocus = null;
  // Table rows are saved one at a time across the whole page, in the order they were left.
  rowSaves = Promise.resolve();
  // Each read of the season is numbered; an answer older than the latest read is dropped.
  loadTicket = 0;
  /**
   * Asked before a week is unticked on a saved row: ({ recordId, name, weekId, weekName }) ->
   * Promise<boolean>. The desktop's "Turn off … for Week 3?" when it is placed that week; false
   * puts the tick back and saves nothing.
   */
  beforeWeekOff = ({ recordId, name, weekId, weekName }) =>
    turnOffAnyway(
      this,
      [{ target: recordId, week: weekId }],
      name && weekName
        ? `"${name}" not turned off for ${weekName}.`
        : "Not turned off."
    );

  /**
   * The page's address. ?c__preview=bringInChoices opens Bring in choices, which is not in the
   * menu (it is reached from Elective seats), so the checks can open it directly (repo ADR 0017
   * choice 19); ?c__preview=electives and ?c__preview=electiveSeats open those screens, as the
   * menu does since slice E11 (ADR 0018 choice 59). ?c__preview=schedules with c__camp,
   * c__season, c__program, c__week and c__schedule (a chat's link, API-1.28) opens Schedules on
   * that camp's season, week and version. Any other value is ignored. Installed, each field may
   * carry the package's namespace instead of c__ (HereComesThe__preview; addressOf).
   */
  @wire(CurrentPageReference)
  wiredPageReference(reference) {
    const address = addressOf((reference && reference.state) || {});
    this.preview = previewScreen(address.preview);
    // The address stays in the browser after it is followed: a reload of it goes back where this
    // tab was since, not to the link again (Greg 2026-11-12; WEEK-6.3).
    const named = !!(this.preview || address.camp || address.season);
    this.addressLink = named ? linkOf(address) : null;
    const place = rememberedPlace();
    this.linkToOpen = named && !(place && place.link === this.addressLink);
    if (!this.linkToOpen) {
      this.previewOpened = !!this.preview;
      return;
    }
    this.placeToRestore = null;
    this.schedulesOpening =
      this.preview === "schedules" && address.week
        ? {
            programId: address.program,
            weekId: address.week,
            scheduleId: address.schedule
          }
        : null;
    const elsewhere =
      (address.camp && address.camp !== this.campId) ||
      (address.season && address.season !== this.seasonId);
    if (elsewhere) {
      this.campId = address.camp || this.campId;
      this.seasonId = address.season || this.seasonId;
      // Already open on another season: open the one asked for (loadCamp keeps seasonId).
      if (this.setup) {
        this.loadCamps(this.campId);
        return;
      }
    }
    this.openPreview();
  }

  /** The screen the address asked for, once the season is on screen. */
  openPreview() {
    if (
      this.preview &&
      !this.previewOpened &&
      this.mode === "screens" &&
      this.setup
    ) {
      this.previewOpened = true;
      this.openScreen(this.preview);
    }
  }

  /**
   * Whether the page is drawn: false once LWC has emptied it because something it was drawing
   * threw (c-app then opens it again; CORE-6.23).
   */
  @api
  isDrawn() {
    return this.template.querySelector(".app") !== null;
  }

  /**
   * The cursor on the screen's heading, now or once the screen is drawn (c-app, after
   * its line is closed or the page is opened again: never the page's top, WCAG 2.4.3).
   */
  @api
  focusHeading() {
    this.headingWanted = true;
    this.focusHeadingWhenReady();
  }

  focusHeadingWhenReady() {
    if (!this.headingWanted || this.mode !== "screens" || !this.setup) {
      return;
    }
    this.headingWanted = false;
    this.focusScreenHeading(this.screen);
  }

  disconnectedCallback() {
    this.traveller?.stop();
    this.traveller = null;
    this.listFit?.stop();
    this.listFit = null;
  }

  connectedCallback() {
    // Setup tables' fields read as words at rest; without it they show as boxes, and work.
    loadStyle(this, TABLE).catch(() => {});
    // Inter and the one mono (ADR 0015); without them every word shows in the system font.
    loadStyle(this, `${FONTS}/fonts.css`).catch(() => {});
    // A reload comes back where the director was (Greg 2026-11-12), unless the address asks for
    // somewhere (wiredPageReference).
    const place = rememberedPlace();
    if (place && !this.campId && !this.linkToOpen) {
      this.campId = place.campId;
      this.seasonId = place.seasonId;
      this.placeToRestore = place;
      // Schedules takes its week and version as it reads the season, as from a link (API-1.28).
      if (place.screen === "schedules" && place.weekId) {
        this.schedulesOpening = {
          programId: place.programId,
          weekId: place.weekId,
          scheduleId: place.scheduleId
        };
      }
    }
    this.loadCamps();
  }

  // ---------- loading ----------

  async loadCamps(selectCampId) {
    try {
      this.camps = await getCamps();
      if (this.camps.length === 0) {
        this.mode = "noCamp";
        this.placeToRestore = null;
        return;
      }
      const keep = selectCampId || this.campId;
      this.campId = this.camps.some((c) => c.Id === keep)
        ? keep
        : this.camps[0].Id;
      await this.loadCamp();
    } catch (e) {
      this.placeToRestore = null;
      this.showError(e, "Couldn't open the camp setup.");
    }
  }

  async loadCamp(selectSeasonId) {
    this.termLabels = await getLabels({ campId: this.campId });
    this.seasons = await getSeasons({ campId: this.campId });
    const keep = selectSeasonId || this.seasonId;
    // WEEK-1.11: the season shown stays, archived or not; the one chosen for you never is archived.
    const live = this.seasons.find((s) => !s[SEASON.Archived]);
    this.seasonId = this.seasons.some((s) => s.Id === keep)
      ? keep
      : live
        ? live.Id
        : null;
    this.mode = this.seasonId ? "screens" : "newSeason";
    if (this.mode === "newSeason") {
      this.newSeason = {};
    }
    await this.loadSeason();
    this.openPreview();
    this.restorePlace();
  }

  /**
   * After a reload, the screen this tab was on, and on a schedule screen its program, week and
   * version; never when the address asked for somewhere, or the season is another.
   */
  restorePlace() {
    const place = this.placeToRestore;
    this.placeToRestore = null;
    if (!place || this.mode !== "screens" || !this.setup) {
      return;
    }
    const here =
      !this.linkToOpen &&
      place.seasonId === this.seasonId &&
      SCREENS.includes(place.screen);
    if (!here) {
      return;
    }
    this.weekToRestore = place.weekId ? place : null;
    this.openScreen(place.screen);
  }

  /** The restored schedule screen on its week, once drawn (renderedCallback). */
  restoreWeek() {
    const place = this.weekToRestore;
    if (!place) {
      return;
    }
    this.weekToRestore = null;
    const screen = this.template.querySelector(
      `[data-setup-state="${place.screen}"]`
    );
    if (screen && typeof screen.openPlace === "function") {
      screen.openPlace({ programId: place.programId, weekId: place.weekId });
    }
  }

  /** Keeps where this tab is, for a reload (place); not before a reload is restored. */
  keepPlace() {
    if (this.mode !== "screens" || !this.setup || this.placeToRestore) {
      return;
    }
    const screen = this.currentScreen;
    const week = this.weekStates[screen] || {};
    const place = {
      campId: this.campId,
      seasonId: this.seasonId,
      screen,
      programId: week.programId || null,
      weekId: week.weekId || null,
      scheduleId: week.scheduleId || null,
      // The address this tab has followed, so a reload doesn't follow it again.
      link: this.addressLink || null
    };
    const kept = JSON.stringify(place);
    if (kept !== this.placeKept) {
      this.placeKept = kept;
      rememberPlace(place);
    }
  }

  async loadSeason() {
    if (!this.seasonId) {
      // No season: any read still on its way is out of date.
      this.loadTicket += 1;
      this.setup = null;
      // The screens go with it, and any Import a list open on them.
      this.importing = {};
      return;
    }
    if (this.setup && this.setup.season.Id !== this.seasonId) {
      // Another season: start its tables fresh rather than carrying unsaved rows across,
      // and forget the old season's "setup changed". The screens are rebuilt with Import a
      // list closed, so no screen keeps its rail and table put away for it.
      this.setup = null;
      this.setupStates = {};
      this.importing = {};
    }
    const ticket = ++this.loadTicket;
    this.readingTicket = ticket;
    let setup;
    try {
      setup = await getSeasonSetup({
        campId: this.campId,
        seasonId: this.seasonId
      });
    } finally {
      if (this.readingTicket === ticket) {
        this.readingTicket = null;
        // Not read: a click held for it is let go, never opened later by another read.
        if (!setup) {
          this.askedWhileLoading = null;
        }
      }
    }
    if (ticket !== this.loadTicket) {
      // A newer read is on its way: this answer would show older data over it.
      return;
    }
    // Keep typed but unsaved season details when something else was saved.
    const sameSeason = this.seasonForm.Id === setup.season.Id;
    const form = { ...setup.season };
    if (sameSeason) {
      Object.values(SEASON_INPUTS).forEach((field) => {
        if (this.seasonDirty.has(field) || this.seasonSending.has(field)) {
          form[field] = this.seasonForm[field];
        }
      });
    } else {
      this.seasonDirty = new Set();
      this.seasonSending = new Map();
      this.seasonSeen = new Map();
      this.seasonErrors = {};
    }
    // Before the screens draw this season: they say its days as it does (WEEK-1.5).
    nameDaysFor(setup);
    this.setup = setup;
    this.termLabels = setup.labels;
    this.seasonForm = form;
    // WEEK-6.9: a screen asked for while the season was being read opens now.
    const asked = this.askedWhileLoading;
    this.askedWhileLoading = null;
    if (asked && this.mode === "screens") {
      this.handleNavigate({ detail: asked });
    }
  }

  /** A season is chosen and being read: its screens can be asked for (WEEK-6.9). */
  get seasonComing() {
    return this.mode === "screens" && !this.setup && !!this.readingTicket;
  }

  renderedCallback() {
    // Setup lists scroll sideways only while too wide, so nothing opening in them is cut off.
    if (!this.listFit) {
      this.listFit = new ListFit();
    }
    this.listFit.watch(this.template);
    this.leaveScreen();
    this.startTravel();
    if (this.focusAfter) {
      const target = this.template.querySelector(this.focusAfter);
      this.focusAfter = null;
      if (target && typeof target.focus === "function") {
        target.focus();
      }
    }
    if (this.focusHeadingOf) {
      const screen = this.focusHeadingOf;
      this.focusHeadingOf = null;
      this.focusScreenHeading(screen);
    }
    this.focusWeekOnDoorway();
    this.restoreWeek();
    this.keepPlace();
    this.focusHeadingWhenReady();
  }

  /** Once the doorway shows (its journey over), the cursor on the week asked for. */
  focusWeekOnDoorway() {
    if (!this.weekToFocus || this.travel) {
      return;
    }
    if (this.currentScreen !== "scheduleWeeks") {
      this.weekToFocus = null;
      return;
    }
    const weekId = this.weekToFocus;
    this.weekToFocus = null;
    this.template
      .querySelector('[data-id="schedule-weeks"]')
      ?.focusWeek(weekId);
  }

  focusScreenHeading(screen) {
    const heading = this.template.querySelector(
      `[data-screen="${screen}"] [data-heading]`
    );
    if (heading) {
      heading.focus();
      return;
    }
    // A screen drawn by its own component (Roots, Camp words, Import last year) focuses its own;
    // on Settings that component comes after Connect your AI, so the first that can is asked.
    const own = [
      ...this.template.querySelectorAll(`[data-screen="${screen}"] > *`)
    ].find((child) => typeof child.focusHeading === "function");
    if (own) {
      own.focusHeading();
    }
  }

  /** The floating refusal is put away (it goes by itself with the next change too). */
  handleCloseError() {
    closeRefusal(this, () => {
      if (this.mode === "screens") {
        this.focusScreenHeading(this.screen);
      }
      return null;
    });
  }

  // ---------- what the template shows ----------

  /**
   * The camp's words, one object per read of them. Every screen is handed it, shown or not, and a
   * new object each time would redraw them all: a page-wide redraw on every change of screen held
   * a card's first frame on Roots for half a second (repo ADR 0020 choice 6).
   */
  get terms() {
    return this.memo("terms", [this.termLabels], () =>
      buildTerms(this.termLabels)
    );
  }

  /**
   * The same object while its inputs are the same ones, so the screens handed it (shown or not)
   * aren't redrawn when the page is.
   */
  memo(name, inputs, make) {
    const kept = this.memos[name];
    if (
      kept &&
      kept.inputs.length === inputs.length &&
      kept.inputs.every((value, i) => value === inputs[i])
    ) {
      return kept.value;
    }
    const value = make();
    this.memos[name] = { inputs, value };
    return value;
  }

  get isLoading() {
    return this.mode === "loading";
  }
  get isNoCamp() {
    return this.mode === "noCamp";
  }
  get isNewSeason() {
    return this.mode === "newSeason";
  }
  get isCopy() {
    return this.mode === "copy" && !!this.setup;
  }

  // ---------- menu and screens ----------

  get menu() {
    const marks = { ...menuMarks(this.setup) };
    // Generated Schedule and Manual Build carry the setup-changed dot while their week can be
    // updated to match setup, so it is seen without scrolling to the menu's foot. An archived
    // season's week isn't updated (WEEK-1.10).
    if (this.setup && this.editable) {
      for (const screen of ["generatedSchedule", "manualBuild"]) {
        if (this.setupStates[screen] && this.setupStates[screen].changed) {
          marks[screen] = "changed";
        }
      }
    }
    // While the season is being read its screens stay ready to click, never greyed as if
    // there were none (WEEK-6.9).
    return menuSections(this.terms, !!this.setup || this.seasonComing, marks);
  }
  /**
   * A screen just left (it stays on the page, hidden): its message row and floating refusal were
   * about that visit, so they go (word walk W4: status lines clear when the screen changes).
   */
  leaveScreen() {
    const now = this.currentScreen;
    const left = this.shownScreen;
    this.shownScreen = now;
    if (!left || left === now) {
      return;
    }
    this.template
      .querySelectorAll(
        LEAVING.map((part) => `[data-screen="${left}"] ${part}`).join(", ")
      )
      .forEach((screen) => {
        if (typeof screen.leave === "function") {
          screen.leave();
        }
      });
  }

  get currentScreen() {
    return this.mode === "screens" ? this.screen : null;
  }
  /** Each screen's class: shown, or hidden (kept on the page with its unsaved typing). */
  /**
   * The frame's body: inset like every zone, except under a schedule, whose rail, grid and
   * drawer are zones of the frame themselves, each with its own inset and the hairline between
   * them running edge to edge (docs/design/manual-build.html).
   */
  get bodyClass() {
    // Copy season draws its own rail and inset, as a setup screen does.
    const screen = this.travel ? this.travel.screen : this.currentScreen;
    return FLUSH_SCREENS.has(screen) || this.isCopy
      ? "zone body body_flush"
      : "zone body";
  }

  /** What Shoresh has learned reads the camp's answers each time it is shown (repo ADR 0021). */
  get learnedActive() {
    return this.currentScreen === "learned";
  }

  /** The schedule screens read their week on window focus only while shown (WEEK-6.16). */
  get scheduleOffScreen() {
    return {
      generatedSchedule: this.currentScreen !== "generatedSchedule",
      manualBuild: this.currentScreen !== "manualBuild"
    };
  }

  /** Roots reads its table each time it is shown (repo ADR 0020). */
  get rootsActive() {
    return this.currentScreen === "roots";
  }

  /** Drawn only while it is shown: its start reads the season's elective sets. */
  get showsBringInChoices() {
    return this.currentScreen === "bringInChoices";
  }

  /** Drawn only while it is shown: its start reads the season's elective runs (ADR 0018). */
  get showsElectiveSeats() {
    return this.currentScreen === "electiveSeats";
  }

  get shown() {
    const result = {};
    const travel = this.travel;
    SCREENS.forEach((screen) => {
      result[screen] = screen === this.currentScreen ? "" : "slds-hide";
      // While a screen travels to or from its Roots card, Roots lies behind it and the screen
      // is drawn over it (repo ADR 0020).
      if (travel && screen === "roots") {
        result[screen] =
          travel.dir === "home"
            ? "screen_behind screen_behind_live"
            : "screen_behind";
      } else if (travel && screen === travel.screen) {
        result[screen] = "screen_travel";
      }
      // Import a list open on its rail: it takes the rail's place, and the table's while a
      // file is reviewed (Greg's decision 56; ADR 0007 choice 33).
      const importing = this.importing[screen];
      if (importing) {
        result[screen] +=
          ` screen_importing${importing === "review" ? " screen_import-review" : ""}`;
      }
    });
    return result;
  }

  /** Import a list opened, reviewing a file, or closed, on a screen's rail. */
  handleListOpen(event) {
    const { open, review } = event.detail;
    this.importing = {
      ...this.importing,
      [event.currentTarget.screenKey]: open
        ? review
          ? "review"
          : "open"
        : null
    };
  }
  /** One camp words editor per camp: choosing another camp starts it afresh. */
  get campKeys() {
    return this.campId ? [this.campId] : [];
  }
  /**
   * The menu, Roots, or a screen's own link: that screen, with the cursor on its heading, so a
   * keyboard or screen-reader user lands where the new screen starts (WCAG 2.4.3).
   */
  handleNavigate(event) {
    const screen = event.detail.screen;
    if (!canOpen(screen, !!this.setup)) {
      // WEEK-6.9: the season is still being read: the click waits for it, never dropped, and
      // wins over a reload or a link still bringing the tab somewhere (WEEK-6.5).
      if (this.seasonComing && canOpen(screen, true)) {
        this.placeToRestore = null;
        this.weekToRestore = null;
        this.previewOpened = true;
        this.askedWhileLoading = event.detail;
      }
      return;
    }
    this.askedWhileLoading = null;
    // The person's own click wins over a reload still bringing the tab back (WEEK-6.5): the
    // screen and week it was on are not opened over it later.
    this.placeToRestore = null;
    this.weekToRestore = null;
    // A special day's schedule saved, then left through the menu rather than its own back: the
    // season is read again, as that back does, so the days it replaces show what was saved.
    if (this.specialScheduleChanged && screen !== "specialEvents") {
      this.specialScheduleChanged = false;
      this.readSeasonAgain();
    }
    // Roots' card for what last year's schedule named: set up by name first, then opened.
    if (event.detail.setUpNoted) {
      this.setUpNoted(event.detail.setUpNoted, event.detail.fromCard);
      return;
    }
    // A week chosen on the Schedules doorway, or a hand card's week: that schedule opens on it.
    // Refused while its week picker waits on work under way: the doorway (or Roots) stays, that
    // week's button held (weekStates), rather than opening the screen on another week.
    const weekId = event.detail.weekId;
    const target =
      weekId && WEEK_SCREENS[screen]
        ? this.template.querySelector(WEEK_SCREENS[screen])
        : null;
    const { setId, scheduleId, runId } = event.detail;
    if (target && !target.openWeek(weekId, setId, scheduleId, runId)) {
      return;
    }
    // Elective seats is drawn only while shown: the hand card's run waits for it.
    this.seatsOpening =
      screen === "electiveSeats" && weekId && !target
        ? { weekId, setId, scheduleId, runId }
        : null;
    this.readAgainFor(screen);
    const fromCard = event.detail.fromCard;
    // A week on the Schedules doorway (a hand card's week not built yet): the cursor goes to it.
    this.weekToFocus = screen === "scheduleWeeks" ? weekId || null : null;
    if (screen !== "roots") {
      // Opened from a hand card: going back to Roots goes home to that card while it is held.
      this.handOrigin = isHandCard(fromCard)
        ? { card: fromCard, screen }
        : null;
    }
    // A Roots card: its screen grows out of it; and back to Roots: home into the same card
    // (repo ADR 0020). Without motion, the screen simply shows.
    if (this.travelFrom(screen, fromCard)) {
      this.openSpecialItem(
        event.detail.specialItemId,
        event.detail.detailsOnly
      );
      return;
    }
    // Bring in choices from Elective seats starts on the set, week and schedule shown there.
    this.choicesOpening =
      screen === "bringInChoices" ? event.detail.choices || null : null;
    this.openScreen(screen);
    this.openSpecialItem(event.detail.specialItemId, event.detail.detailsOnly);
    this.resumeImport(event.detail.resumeImport);
  }

  /**
   * What a screen shows from other screens' work, read again as it opens (word walk W6: a week
   * started on Manual Build or generated a second time, versions kept, renamed or deleted there,
   * showed only after a reload): the season's schedules for Bring in choices and Elective seats,
   * and the week's versions for Saved versions. Not for the screen already shown.
   */
  readAgainFor(screen) {
    if (screen === this.currentScreen || !this.setup) {
      return;
    }
    if (screen === "bringInChoices" || screen === "electiveSeats") {
      this.readSeasonAgain("Couldn't show the season's latest changes here.");
    } else if (screen === "schedules") {
      const saved = this.template.querySelector('[data-id="schedules"]');
      if (saved && typeof saved.readAgain === "function") {
        saved.readAgain();
      }
    }
  }

  /**
   * A screen saved something other screens show (WEEK-6.7: a schedule started, built or published;
   * a version kept, renamed, deleted or restored; seats finalized), scheduleschanged { weekId,
   * programId, season }: every other screen showing that week's versions reads them again now,
   * with no reload and no trip through the menu (word walk W6). season: the season's schedules
   * themselves changed, so the season is read again, and with it Bring in choices' and Elective
   * seats' schedules, and Manual Build's and Generated Schedule's week with its Versions list
   * (each as on coming back to the window: not while work is under way there), so they aren't
   * also told to read the list: each other screen reads once per change. Saved versions reads
   * its list either way (the season doesn't change which week it shows).
   */
  handleSchedulesChanged(event) {
    const from = event.currentTarget;
    const changed = event.detail || {};
    if (changed.season) {
      this.readSeasonAgain();
    }
    this.template
      .querySelectorAll(
        '[data-id="manual-build"], [data-id="generated-schedule"], [data-id="schedules"]'
      )
      .forEach((screen) => {
        if (screen === from) {
          return;
        }
        if (typeof screen.readVersions === "function") {
          if (changed.season) {
            return;
          }
          screen.readVersions(changed);
        } else if (typeof screen.readAgain === "function") {
          screen.readAgain(changed);
        }
      });
  }

  /**
   * "Set it up" on Roots' card for a special day or event last year's schedule named (repo ADR
   * 0027): made by name on no day, the season read again, then its details open on Special
   * events, where it is put on a day.
   */
  async setUpNoted({ kind, name }, fromCard) {
    let done = null;
    // A save like any other (run): made, but not read back, is said as done (CORE-6.25).
    await this.run(
      async (saved) => {
        done = await setUpNamed({
          seasonId: this.seasonId,
          kind,
          name
        });
        saved();
        await this.loadSeason();
      },
      `"${name}" wasn't set up.`,
      `"${name}" was set up`
    );
    if (done && !this.error) {
      this.handleNavigate({
        detail: {
          screen: "specialEvents",
          specialItemId: done.itemId,
          detailsOnly: true,
          fromCard
        }
      });
    }
  }

  /** Roots' "N import questions left": Import last year opens on them (review.md INGEST-5.5). */
  resumeImport(importId) {
    if (importId) {
      Promise.resolve().then(() => {
        const screen = this.template.querySelector('[data-id="import-screen"]');
        if (screen) {
          screen.resume(importId);
        }
      });
    }
  }

  /**
   * "Open <special day>" from a day it replaces (ADR 0014 slice 4), or a hand card about one: its
   * details, then its schedule in the list's place, as Open schedule there does.
   */
  openSpecialItem(itemId, detailsOnly) {
    if (itemId) {
      Promise.resolve().then(() => {
        const details = this.template.querySelector(
          '[data-id="special-details"]'
        );
        if (details && details.open(itemId)) {
          this.specialDetailsFor = itemId;
          // One just set up from Roots is on no day yet: its details, to put it on one.
          this.specialScheduleFor = detailsOnly ? null : itemId;
        }
      });
    }
  }

  /**
   * ‹ Roots on a screen's rail (wiki decision 68): what the menu's Roots does, so the screen
   * shrinks home into its card (repo ADR 0020 choice 6).
   */
  handleBackToRoots(event) {
    event.stopPropagation();
    this.handleNavigate({ detail: { screen: "roots" } });
  }

  /**
   * The Electives list was given a file of camper choices, and the director chose to bring them
   * in (plan §6.2): Bring in choices, with the cursor on its heading.
   */
  handleBringInChoices() {
    if (canOpen("bringInChoices", !!this.setup)) {
      this.readAgainFor("bringInChoices");
      this.choicesOpening = null;
      this.openScreen("bringInChoices");
    }
  }

  /**
   * Something on another screen changed the season's special days or events (Set it up on a
   * schedule, Put on a day): the season is read again, so every screen shows it.
   */
  handleSeasonChanged() {
    this.readSeasonAgain();
  }

  /**
   * Shows a screen with the cursor on its heading. The screen already open takes it now: the
   * page may not redraw, and a cursor move left waiting would jump at the next unrelated redraw.
   */
  openScreen(screen) {
    // Another screen chosen mid-journey: the journey ends where it is.
    if (this.travel) {
      this.traveller?.finish();
      this.travel = null;
      this.travelNext = null;
    }
    const already = this.currentScreen === screen;
    this.screen = screen;
    this.mode = "screens";
    // A message about another screen's save does not belong on this one.
    this.error = null;
    if (already) {
      this.focusHeadingOf = null;
      this.focusScreenHeading(screen);
    } else {
      this.focusHeadingOf = screen;
    }
  }

  // ---------- travel: a screen out of its Roots card, and home again (repo ADR 0020) ----------

  /** Whether the browser can say motion is wanted, and it is (no travel otherwise). */
  get moves() {
    if (typeof window.matchMedia !== "function") {
      return false;
    }
    if (typeof requestAnimationFrame !== "function") {
      return false;
    }
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  get rootsElement() {
    return this.template.querySelector('[data-id="roots"]');
  }

  /**
   * Starts a journey for this navigation, or turns one round; true when it did (the screen is
   * then shown by the journey). Out: a card was clicked on Roots. Home: Roots was chosen while a
   * screen with a card on Roots (or the one the journey left from) is shown. With reduced motion,
   * coming home still puts the cursor on that card.
   */
  travelFrom(screen, fromCard) {
    const roots = this.rootsElement;
    if (!roots || this.mode !== "screens" || !this.setup) {
      return false;
    }
    if (fromCard && screen !== "roots") {
      if (!this.moves || !roots.hasCard(fromCard)) {
        return false;
      }
      this.error = null;
      this.screen = screen;
      this.travel = { screen, card: fromCard, dir: "out" };
      this.travelNext = "out";
      this.focusHeadingOf = screen;
      return true;
    }
    if (screen !== "roots") {
      return false;
    }
    const leaving = this.travel ? this.travel.screen : this.currentScreen;
    // Home to the hand card the screen was opened from, while the hand still holds it; else to
    // the screen's own card, or the card the journey came from.
    const origin = this.handOrigin;
    const card =
      origin && origin.screen === leaving && roots.hasCard(origin.card)
        ? origin.card
        : leaving && roots.hasCard(leaving)
          ? leaving
          : this.travel
            ? this.travel.card
            : null;
    if (!leaving || leaving === "roots" || !card) {
      return false;
    }
    this.error = null;
    this.screen = "roots";
    this.focusHeadingOf = null;
    if (!this.moves) {
      this.travel = null;
      this.travelNext = null;
      this.focusCardOf = card;
      return true;
    }
    this.travel = { screen: leaving, card, dir: "home" };
    this.travelNext = "home";
    return true;
  }

  /** The journey's first frame, once the screens it joins are drawn (renderedCallback). */
  startTravel() {
    if (this.focusCardOf) {
      const card = this.focusCardOf;
      this.focusCardOf = null;
      this.rootsElement?.focusCard(card);
    }
    if (!this.travelNext || !this.travel) {
      return;
    }
    const step = this.travelNext;
    this.travelNext = null;
    if (!this.traveller) {
      this.traveller = new RootsTravel({
        roots: () => this.rootsElement,
        screen: (key) => this.template.querySelector(`[data-screen="${key}"]`),
        body: () => this.template.querySelector('[data-id="frame-body"]'),
        done: (dir) => this.handleTravelled(dir)
      });
    }
    const { screen, card } = this.travel;
    const started =
      step === "out"
        ? this.traveller.out(screen, card)
        : this.traveller.home(screen, card);
    if (!started) {
      // Nothing to travel from: the screen simply shows.
      this.traveller.finish();
      this.travel = null;
      if (step === "home") {
        this.rootsElement?.focusCard(card);
      }
    }
  }

  /** The journey settled: the screen (or Roots) is simply itself again. */
  handleTravelled() {
    this.travel = null;
  }

  // ---------- setup changed, at the menu's foot ----------

  /**
   * Manual Build and Generated Schedule each say whether their week can be updated to match setup
   * ({ changed, busy }); the menu's foot shows it for the one on screen.
   */
  handleSetupState(event) {
    const screen = event.currentTarget.dataset.setupState;
    this.setupStates = { ...this.setupStates, [screen]: event.detail };
  }
  /** Manual Build and Generated Schedule each say the week shown and whether its picker waits. */
  handleWeekState(event) {
    const data = event.currentTarget.dataset;
    const screen = data.place || data.setupState;
    this.weekStates = { ...this.weekStates, [screen]: event.detail };
  }
  get shownSetupState() {
    // No season on screen (switching, or its read failed): nothing to say about setup.
    if (!this.setup) return {};
    return (this.currentScreen && this.setupStates[this.currentScreen]) || {};
  }
  get menuSetupChanged() {
    return this.editable && !!this.shownSetupState.changed;
  }
  get menuSetupBusy() {
    return !!this.shownSetupState.busy;
  }

  /**
   * The schedule's list of changes closed: focus goes back to the menu's Update to match setup,
   * which opened it, when it is still there (setupfocus { focused }, said back to the screen).
   */
  handleSetupFocus(event) {
    const menu = this.template.querySelector('[data-id="menu"]');
    event.detail.focused = !!menu && menu.focusUpdateToMatch();
  }

  /** The menu's Update to match setup: the schedule on screen opens its list of changes. */
  handleMenuUpdateToMatch() {
    const screen = this.template.querySelector(
      `[data-setup-state="${this.currentScreen}"]`
    );
    if (screen) {
      screen.updateToMatchSetup();
    }
  }

  /** Each setup screen's next screen ({ key, label }), or null: screen -> next. */
  get next() {
    const result = {};
    SCREENS.forEach((screen) => {
      result[screen] = nextScreen(screen, this.terms, !!this.setup);
    });
    return result;
  }

  /** A screen's "next" button: that screen, with the cursor on its heading (WCAG 2.4.3). */
  handleNext(event) {
    const screen = event.currentTarget.dataset.next;
    if (!canOpen(screen, !!this.setup)) {
      return;
    }
    this.openScreen(screen);
  }
  get hasCamp() {
    return !!this.campId && !this.isNoCamp && !this.isLoading;
  }
  get hasSeveralCamps() {
    return this.camps.length > 1;
  }
  get hasSeasons() {
    return this.seasonOptions.length > 0;
  }
  /** WEEK-1.10: the season shown is archived (read-only, brought back from Season actions). */
  get isArchived() {
    const season = this.seasons.find((s) => s.Id === this.seasonId);
    return !!(season && season[SEASON.Archived]);
  }
  /**
   * WEEK-1.10 (ADR 0029): an archived season's screens are read-only, and look it. Every screen of
   * the season is told (read-only), so it shows its views and downloads but no edit controls; the
   * saves' own refusal (ArchivedSeasons) stays the safety net.
   */
  get readOnly() {
    return this.isArchived;
  }
  get editable() {
    return !this.isArchived;
  }
  /** The pencil opens the season's own form, which an archived season doesn't take. */
  get canEditSeason() {
    return !!this.setup && !this.isArchived;
  }
  /** WEEK-1.11: archived seasons, opened from Season actions rather than the picker. */
  get archivedSeasons() {
    return this.seasons
      .filter((s) => s[SEASON.Archived])
      .map((s) => ({ id: s.Id, name: s.Name, value: `open:${s.Id}` }));
  }
  get hasArchivedSeasons() {
    return this.archivedSeasons.length > 0;
  }
  get bringBackLabel() {
    return `Bring back ${this.seasonName}`;
  }
  get campName() {
    const camp = this.camps.find((c) => c.Id === this.campId);
    return camp ? camp.Name : "";
  }
  /** The season shown, by name, for the menu's camp row. */
  get seasonName() {
    const season = this.seasons.find((s) => s.Id === this.seasonId);
    return season ? season.Name : "";
  }
  get campOptions() {
    return this.camps.map((c) => ({ label: c.Name, value: c.Id }));
  }
  /** WEEK-1.11: the picker lists the seasons not archived, and the one shown. */
  get seasonOptions() {
    return this.seasons
      .filter((s) => !s[SEASON.Archived] || s.Id === this.seasonId)
      .map((s) => ({ label: s.Name, value: s.Id }));
  }
  /** What needs a look, on screens that can be opened (a coming screen's wait with it). */
  get problems() {
    return setupProblems(this.setup, this.terms).filter((problem) =>
      canOpen(problem.screen, true)
    );
  }
  /**
   * What needs a look on the screen shown (Roots lists everything in its own way); what the
   * screen marks in its own rows (markedInPlace) is not listed again above them.
   */
  get screenProblems() {
    return this.problems
      .filter(
        (problem) =>
          problem.screen === this.currentScreen && !problem.markedInPlace
      )
      .map((problem) => ({
        ...problem,
        // A fix saves; an archived season takes none (WEEK-1.10).
        actions: this.readOnly ? [] : problem.actions || []
      }));
  }

  /**
   * A fix offered on a needs-a-look item (a changed fixed or recurring activity): saved as its
   * row is, in turn with the rows and with what the item showed (CORE-6.31).
   */
  handleProblemAction(event) {
    const { problem, action } = event.currentTarget.dataset;
    const found = this.problems.find((p) => p.key === problem);
    const chosen = found.actions.find((a) => a.key === action);
    return saveProblemFix(this, found, chosen);
  }
  get hasScreenProblems() {
    return this.screenProblems.length > 0;
  }
  get hasNoWeeks() {
    return this.setup && this.setup.weeks.length === 0;
  }
  get offersFillWeeks() {
    return this.hasNoWeeks && this.editable;
  }
  /** Bringing in choices saves them: not in an archived season (WEEK-1.10). */
  get offersBringInChoices() {
    return this.showsBringInChoices && this.editable;
  }
  get showSeasonForm() {
    return this.seasonOpen && this.canEditSeason && this.mode === "screens";
  }
  get seasonOpenText() {
    return this.showSeasonForm ? "true" : "false";
  }
  get seasonNameError() {
    return this.seasonErrors.name;
  }
  get seasonStartError() {
    return this.seasonErrors.start;
  }
  get seasonEndError() {
    return this.seasonErrors.end;
  }
  /** Object and field names for the template's tables, as the package has them. */
  get objects() {
    return OBJECT;
  }

  /** The field that puts an offering in its set's section. */
  get offeringSetField() {
    return OFFER.ElectiveSet;
  }

  get locationTypeField() {
    return LOCATION.LocationType;
  }

  /** The season forms' dates and status, by the season's fields. */
  get newSeasonStart() {
    return this.newSeason[SEASON.StartDate];
  }

  get newSeasonEnd() {
    return this.newSeason[SEASON.EndDate];
  }

  get seasonStart() {
    return this.seasonForm[SEASON.StartDate];
  }

  get seasonEnd() {
    return this.seasonForm[SEASON.EndDate];
  }

  /**
   * The camp's "In a short week" choice (WEEK-4.2): a week with fewer days than its programs run
   * keeps each activity's weekly minimum (the default), or lowers it to match the days.
   */
  get shortWeekLabel() {
    return `In a short ${this.terms.sIn("Week")}`;
  }
  get shortWeekOptions() {
    return [
      {
        label: `Keep each ${this.terms.sIn("Activity")}'s minimum`,
        value: "keep"
      },
      { label: "Lower it to match the days", value: "lower" }
    ];
  }
  get shortWeek() {
    return this.seasonForm[SEASON.ShrinkShortWeek] ? "lower" : "keep";
  }
  get shortWeekError() {
    return this.seasonErrors.shortWeek;
  }

  /** A season's days by name or by number (WEEK-1.5), shown as they would read. */
  get dayNamingOptions() {
    return [
      { label: "Mon Tue Wed", value: "named" },
      { label: "Day 1 Day 2 Day 3", value: "numbered" }
    ];
  }
  get dayNaming() {
    return this.seasonForm[SEASON.NumberedDays] ? "numbered" : "named";
  }
  get dayNamingError() {
    return this.seasonErrors.dayNaming;
  }

  get copiedFromName() {
    const season = this.setup && this.setup.season;
    const from = season && season[PARENT.Season.CopiedFrom];
    return from ? from.Name : null;
  }
  get weekColumns() {
    return this.memo("weekColumns", [], () => this.readWeekColumns());
  }
  readWeekColumns() {
    return [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: WEEK.StartDate,
        label: "Start date",
        type: "date",
        required: true
      },
      {
        fieldName: WEEK.EndDate,
        label: "End date",
        type: "date",
        required: true
      }
    ];
  }
  get weekDefaults() {
    return this.memo("weekDefaults", [this.seasonId], () =>
      this.readWeekDefaults()
    );
  }
  readWeekDefaults() {
    return { [WEEK.Season]: this.seasonId };
  }
  get programs() {
    return this.memo("programs", [this.setup], () => this.readPrograms());
  }
  readPrograms() {
    return ((this.setup && this.setup.programs) || []).map((entry) => ({
      key: entry.program.Id,
      entry
    }));
  }
  get hasNoPrograms() {
    return this.programs.length === 0;
  }

  /**
   * The programs as the shared table's rows: one list per season read, so a redraw while a row
   * is saving doesn't look like fresh rows to the table (and wipe what was typed there).
   */
  get programRecords() {
    const setup = this.setup;
    if (this._programRecordsFor !== setup) {
      this._programRecordsFor = setup;
      this._programRecords = ((setup && setup.programs) || []).map(
        (entry) => entry.program
      );
    }
    return this._programRecords;
  }

  /**
   * A program's row (programs.png, wiki decision 56): its name, the days it runs as a strip of
   * ticks, then how many divisions, groups and time blocks it has, worked out and never edited
   * here. A program with no time blocks can't be scheduled: the zero is a value and the cell
   * carries the needs-a-look corner.
   */
  get programColumns() {
    return this.memo("programColumns", [this.setup, this.terms], () =>
      this.readProgramColumns()
    );
  }
  readProgramColumns() {
    const t = this.terms;
    const entries = new Map(
      ((this.setup && this.setup.programs) || []).map((entry) => [
        entry.program.Id,
        entry
      ])
    );
    const count = (pick) => (saved) => {
      const entry = entries.get(saved.Id);
      return entry ? String(pick(entry)) : "";
    };
    const divisions = (entry) => realDivisionsOf(entry).length;
    const groups = (entry) =>
      (entry.divisions || []).reduce(
        (sum, d) => sum + (d.groups || []).length,
        0
      );
    const blocks = (entry) => (entry.timeBlocks || []).length;
    const noBlocks = (saved) => {
      const entry = entries.get(saved.Id);
      return !!entry && blocks(entry) === 0;
    };
    return [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: "days",
        label: "Runs on",
        type: "days",
        needsADay: true,
        strip: true,
        width: 15,
        days: campWeek(this.setup).map((day) => ({
          fieldName: FIELD.Program[day],
          label: day
        }))
      },
      {
        fieldName: "divisionCount",
        label: t.p("Division"),
        type: "readonly",
        width: 8,
        textFor: count(divisions)
      },
      {
        fieldName: "groupCount",
        label: t.p("Group"),
        type: "readonly",
        width: 8,
        textFor: count(groups)
      },
      {
        fieldName: "timeBlockCount",
        label: t.p("TimeBlock"),
        type: "readonly",
        width: 8,
        textFor: count(blocks),
        exceptionFor: noBlocks,
        problemFor: (saved) => {
          return noBlocks(saved) ? `No ${t.pIn("TimeBlock")} yet` : null;
        }
      }
    ];
  }

  /**
   * A new program: in this season, last in order, running on the days the camp's other programs
   * run (Monday to Friday for the first one).
   */
  get programDefaults() {
    return this.memo(
      "programDefaults",
      [this.seasonId, this.programs, this.setup],
      () => this.readProgramDefaults()
    );
  }
  readProgramDefaults() {
    const defaults = {
      [FIELD.Program.Season]: this.seasonId,
      [FIELD.Program.SortOrder]: this.programs.length + 1
    };
    const runs = this.programs.length
      ? programDays(this.setup)
      : MONDAY_TO_FRIDAY;
    WEEKDAYS.forEach((day) => {
      defaults[FIELD.Program[day]] = runs.includes(day);
    });
    return defaults;
  }

  get locationTypeColumns() {
    return this.memo("locationTypeColumns", [], () =>
      this.readLocationTypeColumns()
    );
  }
  readLocationTypeColumns() {
    return [{ fieldName: "Name", label: "Name", type: "text", required: true }];
  }
  get locationTypeDefaults() {
    return this.memo("locationTypeDefaults", [this.seasonId], () =>
      this.readLocationTypeDefaults()
    );
  }
  readLocationTypeDefaults() {
    return { [FIELD.LocationType.Season]: this.seasonId };
  }
  /**
   * A place's row: its name, how many groups fit, its area of camp, what is held there (worked
   * out from the activities, never edited here), and its weeks. Its type (the section it sits in) and its
   * notes are its details, opened from the row.
   */
  get locationColumns() {
    return this.memo("locationColumns", [this.setup, this.terms], () =>
      this.readLocationColumns()
    );
  }
  readLocationColumns() {
    const t = this.terms;
    const activities = (this.setup && this.setup.activities) || [];
    return [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: LOCATION.GroupsThatFit,
        label: t.s("GroupsThatFit"),
        type: "number",
        min: 1,
        required: true,
        width: 9
      },
      // Areas of camp (ADR 0031 piece C): optional; most camps leave it blank.
      { fieldName: LOCATION.Area, label: areaHeading(t), type: "text" },
      {
        fieldName: "heldHere",
        label: `${t.p("Activity")} held here`,
        type: "readonly",
        textFor: (saved) =>
          activities
            .filter((a) => saved.Id && a[ACTIVITY.Location] === saved.Id)
            .map((a) => a.Name)
            .join(", ")
      },
      {
        fieldName: LOCATION.LocationType,
        label: t.s("LocationType"),
        type: "picklist",
        more: true,
        options: [
          { label: "None", value: "" },
          ...((this.setup && this.setup.locationTypes) || []).map((type) => ({
            label: type.Name,
            value: type.Id
          }))
        ]
      },
      { fieldName: LOCATION.Notes, label: "Notes", type: "text", more: true }
    ];
  }
  /**
   * A staff member's row (ADR 0031 piece B), as a location's: their name, the activities they
   * lead (set on each activity's Who leads it, never edited here), and their notes in the row's
   * details.
   */
  get staffColumns() {
    return this.memo("staffColumns", [this.setup, this.terms], () =>
      this.readStaffColumns()
    );
  }
  readStaffColumns() {
    const t = this.terms;
    const activities = (this.setup && this.setup.activities) || [];
    return [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: "leads",
        label: `${t.p("Activity")} led`,
        type: "readonly",
        textFor: (saved) =>
          activities
            .filter(
              (a) =>
                saved.Id &&
                childRows(a, CHILDREN.Activity.Leaders).some(
                  (row) => row[FIELD.ActivityLeader.StaffMember] === saved.Id
                )
            )
            .map((a) => a.Name)
            .join(", ")
      },
      { fieldName: STAFF.Notes, label: "Notes", type: "text", more: true }
    ];
  }
  get staffDefaults() {
    return this.memo("staffDefaults", [this.seasonId], () => ({
      [STAFF.Season]: this.seasonId,
      ...newRow("StaffMember")
    }));
  }
  get hasLocationTypes() {
    return ((this.setup && this.setup.locationTypes) || []).length > 0;
  }
  get locationFilterOptions() {
    const t = this.terms;
    return [
      { label: "All", value: "all" },
      ...((this.setup && this.setup.locationTypes) || []).map((type) => ({
        label: type.Name,
        value: type.Id
      })),
      { label: `No ${t.sIn("LocationType")}`, value: "" }
    ];
  }
  get locationFilterValue() {
    // A type deleted (or another season loaded) since it was chosen: show everything.
    const known = this.locationFilterOptions.some(
      (option) => option.value === this.locationFilter
    );
    return known ? this.locationFilter : "all";
  }
  /** The rail's choices: All and each type (and "No type" while a place has none). */
  get locationFilterItems() {
    const chosen = this.locationFilterValue;
    const untyped = this.untypedLocations.length > 0;
    return this.locationFilterOptions
      .filter((option) => option.value !== "" || untyped || chosen === "")
      .map((option) => ({
        ...option,
        pressed: option.value === chosen ? "true" : "false",
        className:
          option.value === chosen
            ? "scheduler-item scheduler-raised"
            : "scheduler-item"
      }));
  }
  get untypedLocations() {
    return ((this.setup && this.setup.locations) || []).filter(
      (l) => !l[LOCATION.LocationType]
    );
  }
  /**
   * Locations in sections, one per type in the camp's order, then the places with none ("No
   * type", or no heading at all while the camp has no types); one section when a type is chosen
   * on the rail. Each section is its own table with its own blank row, which starts in its type.
   */
  get locationSections() {
    return this.memo(
      "locationSections",
      [this.setup, this.terms, this.locationFilter],
      () => this.readLocationSections()
    );
  }
  readLocationSections() {
    const t = this.terms;
    const types = (this.setup && this.setup.locationTypes) || [];
    const chosen = this.locationFilterValue;
    const sections = types.map((type) => ({
      key: `type-${type.Id}`,
      value: type.Id,
      heading: type.Name,
      title: `${t.p("Location")}: ${type.Name}`
    }));
    if (!types.length) {
      sections.push({
        key: "type-none",
        value: "",
        heading: undefined,
        title: t.p("Location")
      });
    } else if (this.untypedLocations.length || chosen === "") {
      const none = `No ${t.sIn("LocationType")}`;
      sections.push({
        key: "type-none",
        value: "",
        heading: none,
        title: `${t.p("Location")}: ${none}`
      });
    }
    return sections
      .filter((section) => chosen === "all" || section.value === chosen)
      .map((section, index) => ({ ...section, first: index === 0 }));
  }
  handleLocationFilter(event) {
    this.locationFilter = event.currentTarget.dataset.value;
  }
  get locationDefaults() {
    return this.memo("locationDefaults", [this.seasonId], () =>
      this.readLocationDefaults()
    );
  }
  readLocationDefaults() {
    return { [LOCATION.Season]: this.seasonId, ...newRow("Location") };
  }
  /**
   * An activity's row, as docs/design/setup/activities.html draws it (ADR 0015 choice 12): its
   * name, where it is held, how often (bars at rest, scaled to the camp's highest weekly count,
   * decision 42), who can do it (quiet "Everyone" unless limited) and its weeks. Everything else
   * is in its details beside the table.
   */
  get activityColumns() {
    return this.memo("activityColumns", [this.setup, this.terms], () =>
      this.readActivityColumns()
    );
  }
  readActivityColumns() {
    const t = this.terms;
    const activities = (this.setup && this.setup.activities) || [];
    const who = this.whoNames;
    const whoIds = (saved) =>
      childRows(saved, CHILDREN.Activity.Eligibilities).map(
        (row) =>
          row[FIELD.ActivityEligibility.Division] ||
          row[FIELD.ActivityEligibility.Group]
      );
    return [
      {
        fieldName: "Name",
        label: t.s("Activity"),
        type: "text",
        required: true,
        minWidth: 8
      },
      {
        fieldName: ACTIVITY.Location,
        label: t.s("Location"),
        type: "picklist",
        width: 9,
        options: [
          { label: "None", value: "" },
          ...((this.setup && this.setup.locations) || []).map((l) => ({
            label: l.Name,
            value: l.Id
          }))
        ]
      },
      {
        fieldName: ACTIVITY.TimesPerWeekMin,
        type: "often",
        label: t.s("TimesPerWeek"),
        unit: article(t.sIn("Week")),
        minLabel: `${t.s("TimesPerWeek")}: at least`,
        min: 0,
        required: true,
        maxField: ACTIVITY.TimesPerWeekMax,
        maxLabel: `${t.s("TimesPerWeek")}: at most`,
        noMaxField: ACTIVITY.NoWeeklyMax,
        // The camp's highest weekly count: every activity's bars on one scale.
        scale: activities.reduce(
          (most, a) =>
            Math.max(
              most,
              Number(a[ACTIVITY.TimesPerWeekMin]) || 0,
              Number(a[ACTIVITY.TimesPerWeekMax]) || 0
            ),
          1
        )
      },
      {
        fieldName: "whoCanDoIt",
        label: "Who",
        type: "readonly",
        minWidth: 7,
        textFor: (saved) => {
          const ids = whoIds(saved);
          return ids.length
            ? ids
                .map((id) => who.get(id))
                .filter((name) => name)
                .join(", ")
            : "Everyone";
        },
        exceptionFor: (saved) => whoIds(saved).length > 0
      }
    ];
  }

  /**
   * What an import guessed and no one has looked at or changed since (ADR 0006 §21; the desktop's
   * provenance dots), for the tables: record Id -> { [column]: { field, words, name } }. A new
   * activity's how often and who, a new place's groups that fit, and a bunk's unit when only its
   * file's name gave it.
   */
  get guessesByRecord() {
    return this.memo("guessesByRecord", [this.setup, this.terms], () =>
      this.readGuessesByRecord()
    );
  }
  readGuessesByRecord() {
    const t = this.terms;
    const names = new Map();
    const setup = this.setup || {};
    (setup.activities || []).forEach((a) => names.set(a.Id, a.Name));
    (setup.locations || []).forEach((l) => names.set(l.Id, l.Name));
    (setup.programs || []).forEach((entry) =>
      (entry.divisions || []).forEach((d) =>
        (d.groups || []).forEach((g) => names.set(g.Id, g.Name))
      )
    );
    const fromFile = "Guessed from your file";
    const columns = {
      often: { column: ACTIVITY.TimesPerWeekMin, label: t.s("TimesPerWeek") },
      who: { column: "whoCanDoIt", label: "Who" },
      fits: { column: LOCATION.GroupsThatFit, label: t.s("GroupsThatFit") }
    };
    const result = {};
    for (const guess of setup.guesses || []) {
      const name = names.get(guess.recordId) || "";
      let mark;
      if (guess.field === "division") {
        const words = `${guess.value} guessed from the file name`;
        mark = { column: "Name", words, name: `${name}: ${words}` };
      } else if (columns[guess.field]) {
        const { column, label } = columns[guess.field];
        mark = {
          column,
          words: fromFile,
          name: `${label} for ${name}: ${fromFile.toLowerCase()}`
        };
      }
      if (mark) {
        result[guess.recordId] = {
          ...(result[guess.recordId] || {}),
          [mark.column]: {
            field: guess.field,
            words: mark.words,
            name: mark.name
          }
        };
      }
    }
    return result;
  }

  /** Looks right on a guess: the camp forgets it, and the season is read again. */
  async handleConfirmGuess(event) {
    const { recordId, field, onDone } = event.detail;
    await this.run(
      async (saved) => {
        await confirmGuess({ recordId, field });
        saved();
        await this.loadSeason();
        if (onDone) {
          onDone();
        }
      },
      "Not marked as looked at.",
      "it was marked as looked at"
    );
  }

  /** Division and group names by Id, across the season's programs (for who can do it). */
  get whoNames() {
    const names = new Map();
    ((this.setup && this.setup.programs) || []).forEach((entry) => {
      (entry.divisions || []).forEach((d) => {
        // DIV-1.1: a holding record reads as its group, never by its own name.
        const named = holdsNoDivision(d.division)
          ? ((d.groups || [])[0] || {}).Name
          : d.division.Name;
        if (named) {
          names.set(d.division.Id, named);
        }
        (d.groups || []).forEach((g) => names.set(g.Id, g.Name));
      });
    });
    return names;
  }

  /**
   * Activities in two sections by priority, High then Low (the desktop's ActivitiesScreen.jsx:
   * "High Priority", "Low Priority"; a blank priority is Low, ADR 0002 choice 10). Each section
   * is a table over every activity showing its own (rowFilter), so same-name dots compare
   * across both; its blank row starts in its priority. As on the desktop, High shows only
   * while it holds an activity. Low always shows: new activities start Low (Greg, 2026-10-16),
   * so its blank row is where they are added. With no activities at all there is no heading,
   * only the empty list. An activity whose priority is changed in its details moves to the
   * other section on the next read.
   */
  get activitySections() {
    return this.memo(
      "activitySections",
      [this.setup, this.terms, this.seasonId],
      () => this.readActivitySections()
    );
  }
  readActivitySections() {
    const activities = (this.setup && this.setup.activities) || [];
    const anyHigh = activities.some(isHighPriority);
    const sections = [];
    if (anyHigh) {
      sections.push({
        key: "priority-high",
        value: "High",
        heading: "High priority",
        rowFilter: isHighPriority
      });
    }
    sections.push({
      key: "priority-low",
      value: "Low",
      heading: activities.length ? "Low priority" : undefined,
      rowFilter: isLowPriority
    });
    return sections.map((section, index) => ({
      ...section,
      first: index === 0,
      title: section.heading
        ? `${this.labels.catalogue}: ${section.heading}`
        : this.labels.catalogue,
      defaults: {
        ...this.activityDefaults,
        [ACTIVITY.Priority]: section.value
      }
    }));
  }

  get activityDefaults() {
    return this.memo("activityDefaults", [this.seasonId], () =>
      this.readActivityDefaults()
    );
  }
  readActivityDefaults() {
    return { [ACTIVITY.Season]: this.seasonId, ...newRow("Activity") };
  }

  // ---------- special events (ADR 0014 choice 11) ----------

  /**
   * The words for events on this screen: the camp's own word when it has one, else "Event", as
   * the approved mock-up and the desktop say it (the screen's own name already says "Special").
   */
  get eventWords() {
    return eventWords(this.terms);
  }

  get special() {
    return this.memo("special", [this.setup], () => this.readSpecial());
  }
  readSpecial() {
    return specialOf(this.setup);
  }

  /** The rail: "3 special days" and "4 events". */
  get specialCounts() {
    const t = this.terms;
    const events = this.eventWords;
    const days = this.special.specialDays.length;
    const count = this.special.specialEvents.length;
    return {
      days,
      daysNoun: ` ${days === 1 ? t.sIn("SpecialDay") : t.pIn("SpecialDay")}`,
      events: count,
      eventsNoun: ` ${count === 1 ? events.sIn : events.pIn}`
    };
  }

  /**
   * The columns both lists share, as design-research special-r1 special-events.html draws them:
   * Name, Where, Schedule, Placed on, Notes. Schedule and Placed on are worked out (the plan in
   * brief, the days it is on), quiet while there is none. Widths are fixed so the two lists'
   * columns line up.
   */
  specialColumns(isEvent) {
    const t = this.terms;
    const setup = this.setup;
    const weeks = (setup && setup.weeks) || [];
    const brief = (saved) => briefOf(setup, saved.Id);
    const where = isEvent
      ? {
          fieldName: FIELD.SpecialEvent.Location,
          label: "Where",
          type: "picklist",
          width: 11,
          options: [
            // No place: a dash; "None" read two ways (coordinator's wording, 2026-11-12).
            { label: NO_PLACE, value: "" },
            ...((setup && setup.locations) || []).map((l) => ({
              label: l.Name,
              value: l.Id
            }))
          ]
        }
      : {
          fieldName: "where",
          label: "Where",
          type: "readonly",
          width: 11,
          textFor: () => "Whole camp"
        };
    return [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      where,
      {
        fieldName: "schedule",
        label: "Schedule",
        type: "readonly",
        width: 9,
        // The blank row has nothing to show yet.
        textFor: (saved) => {
          if (!saved.Id) return "";
          return scheduleText(brief(saved), isEvent, t) || NO_SCHEDULE;
        },
        exceptionFor: (saved) => !!saved.Id && brief(saved).planned
      },
      {
        fieldName: "placedOn",
        label: "Placed on",
        type: "readonly",
        width: 11,
        textFor: (saved) => {
          if (!saved.Id) return "";
          return placedOnText(brief(saved), weeks) || "Not placed";
        },
        exceptionFor: (saved) => !!saved.Id && brief(saved).days.length > 0
      },
      {
        fieldName: isEvent ? FIELD.SpecialEvent.Notes : FIELD.SpecialDay.Notes,
        label: "Notes",
        type: "text"
      }
    ];
  }

  get specialDayColumns() {
    return this.memo("specialDayColumns", [this.setup, this.terms], () =>
      this.readSpecialDayColumns()
    );
  }
  readSpecialDayColumns() {
    return this.specialColumns(false);
  }

  get specialEventColumns() {
    return this.memo("specialEventColumns", [this.setup, this.terms], () =>
      this.readSpecialEventColumns()
    );
  }
  readSpecialEventColumns() {
    return this.specialColumns(true);
  }

  get specialDayDefaults() {
    return this.memo("specialDayDefaults", [this.seasonId], () =>
      this.readSpecialDayDefaults()
    );
  }
  readSpecialDayDefaults() {
    return { [FIELD.SpecialDay.Season]: this.seasonId };
  }

  get specialEventDefaults() {
    return this.memo("specialEventDefaults", [this.seasonId], () =>
      this.readSpecialEventDefaults()
    );
  }
  readSpecialEventDefaults() {
    return { [FIELD.SpecialEvent.Season]: this.seasonId };
  }

  /** A row's chevron: its details open beside the lists (decision 47.1). */
  handleOpenSpecialDetails(event) {
    const { recordId } = event.detail;
    const details = this.template.querySelector('[data-id="special-details"]');
    if (details && details.open(recordId)) {
      this.specialDetailsFor = recordId;
    }
  }

  /** Closed: the cursor goes back to that row's chevron. */
  handleCloseSpecialDetails(event) {
    const { itemId } = event.detail;
    this.specialDetailsFor = null;
    const table = [
      ...this.template.querySelectorAll(
        '[data-id="special-days"], [data-id="special-events"]'
      )
    ].find((list) => list.showsRow(itemId));
    if (table) {
      table.focusDetailsOf(itemId);
    }
  }

  /** "Open schedule" in an item's details: its schedule opens in the list's place. */
  handleOpenSpecialSchedule(event) {
    this.specialScheduleFor = event.detail.itemId;
  }

  /**
   * Back from a schedule: the list as it was (read again if anything inside was saved, for its
   * counts and briefs), the cursor on that item's Open schedule.
   */
  handleCloseSpecialSchedule() {
    this.specialScheduleFor = null;
    if (this.specialScheduleChanged) {
      this.specialScheduleChanged = false;
      this.readSeasonAgain();
    }
    Promise.resolve().then(() => {
      const details = this.template.querySelector(
        '[data-id="special-details"]'
      );
      if (details) {
        details.focusOpenSchedule();
      }
    });
  }

  handleSpecialScheduleChanged() {
    this.specialScheduleChanged = true;
  }

  /** The list stays drawn under an open schedule, hidden, so going back finds it as it was. */
  get specialListClass() {
    return this.specialScheduleFor ? "slds-hide" : "";
  }

  // ---------- electives (repo ADR 0018, slice E4) ----------

  get electives() {
    return this.memo("electives", [this.setup], () => this.readElectives());
  }
  readElectives() {
    return electivesOf(this.setup);
  }

  /** The rail: "2 elective sets", in the camp's word. */
  get electiveCount() {
    const t = this.terms;
    const count = this.electives.sets.length;
    return {
      count,
      noun: ` ${count === 1 ? t.sIn("ElectiveSet") : t.pIn("ElectiveSet")}`
    };
  }

  /** An activity's name, by Id. */
  get activityNames() {
    return new Map(
      ((this.setup && this.setup.activities) || []).map((a) => [a.Id, a.Name])
    );
  }

  /** An offering's name: its activity's (its own Name is a number that means nothing). */
  get offeringName() {
    const names = this.activityNames;
    return (values) => names.get(values[OFFER.Activity]) || "";
  }

  /**
   * One section per elective set (design-research electives-r1 setup-a, decision 53): its name
   * and its count of confirmed, open offerings ("Chugim 4"), a row per offering, and a blank row
   * "Add to Chugim". Each section is its own table over every offering, showing its set's.
   */
  get electiveSections() {
    return this.memo("electiveSections", [this.setup, this.terms], () =>
      this.readElectiveSections()
    );
  }
  readElectiveSections() {
    const electives = this.electives;
    return electives.sets.map((set, index) => {
      const mine = electives.offerings.filter(
        (o) => o[OFFER.ElectiveSet] === set.Id
      );
      return {
        key: set.Id,
        setId: set.Id,
        heading: set.Name,
        first: index === 0,
        count: openCount(mine),
        title: `${set.Name}: ${this.terms.p("Elective")}`,
        addLabel: `Add to ${set.Name}`,
        columns: this.offeringColumns(set.Id),
        defaults: { [OFFER.ElectiveSet]: set.Id }
      };
    });
  }

  /**
   * 'Add "Drama" to activities' on an offering: the activity is made at How often 0, as a
   * choices sheet's Add makes it (ELECT-2.3), so the generator leaves it out of regular weeks;
   * the season is read again and its Id given back for the row. Null when it couldn't be saved.
   */
  async addOfferingActivity(name) {
    const A = FIELD.Activity;
    let id = null;
    // A save like any other (run): made, but not read back, is said as done and the row still
    // takes it, so a second click never makes a second one (CORE-6.25).
    await this.run(
      async (saved) => {
        [id] = await saveRecords({
          records: [
            {
              sobjectType: OBJECT.Activity,
              Name: name,
              [A.Season]: this.setup.season.Id,
              [A.TimesPerWeekMin]: 0,
              [A.TimesPerWeekMax]: 0
            }
          ]
        });
        saved();
        await this.loadSeason();
      },
      `"${name}" wasn't added.`,
      `"${name}" was added`
    );
    return id || null;
  }

  /**
   * An offering's row, as the approved mock-up draws it (setup-a; desktop ElectiveSetDetail.jsx):
   * the activity, its seats (a number, "No limit", or nothing while blank), its minimum ("No minimum"
   * quiet), who can take it and where it happens (the activity's, read only, never typed twice),
   * and its linked choices. An activity is offered once in a set: the choice leaves out those
   * already offered there.
   */
  offeringColumns(setId) {
    const t = this.terms;
    const setup = this.setup || {};
    const activities = setup.activities || [];
    const byId = new Map(activities.map((a) => [a.Id, a]));
    const offered = new Set(
      this.electives.offerings
        .filter((o) => o[OFFER.ElectiveSet] === setId)
        .map((o) => o[OFFER.Activity])
    );
    const options = activities.map((a) => ({ label: a.Name, value: a.Id }));
    const locations = new Map(
      (setup.locations || []).map((l) => [l.Id, l.Name])
    );
    const who = this.whoNames;
    const whoIds = (activity) =>
      childRows(activity, CHILDREN.Activity.Eligibilities).map(
        (row) =>
          row[FIELD.ActivityEligibility.Division] ||
          row[FIELD.ActivityEligibility.Group]
      );
    const activityOf = (saved) => byId.get(saved[OFFER.Activity]);
    // The camp's own word for a minimum, else the mock-up's short "Minimum".
    const minimum =
      t.s("MinimumToRun") === "Minimum to run"
        ? "Minimum"
        : t.s("MinimumToRun");
    return [
      {
        fieldName: OFFER.Activity,
        label: t.s("Elective"),
        type: "picklist",
        required: true,
        width: 14,
        options,
        optionsFor: (saved) =>
          options.filter(
            (o) => o.value === saved[OFFER.Activity] || !offered.has(o.value)
          ),
        // Typed, not picked from a list that jumps: a name the season doesn't have is offered as
        // 'Add "Drama" to activities' (UX pass 2026-11-10), as a choices sheet's Add does.
        addName: {
          to: t.pIn("Activity"),
          make: (name) => this.addOfferingActivity(name)
        }
      },
      {
        fieldName: OFFER.Seats,
        label: t.p("Seats"),
        type: "seats",
        noLimitField: OFFER.NoSeatLimit,
        noLimitLabel: "No limit",
        min: 0,
        width: 10
      },
      {
        fieldName: OFFER.MinimumToRun,
        label: minimum,
        type: "number",
        min: 1,
        placeholder: "No minimum",
        width: 8.5
      },
      {
        fieldName: "who",
        label: "Who",
        type: "readonly",
        minWidth: 7,
        textFor: (saved) => {
          if (!saved.Id) return "";
          const ids = whoIds(activityOf(saved));
          return ids.length
            ? ids
                .map((id) => who.get(id))
                .filter((name) => name)
                .join(", ")
            : "Everyone";
        },
        exceptionFor: (saved) =>
          !!saved.Id && whoIds(activityOf(saved)).length > 0
      },
      {
        fieldName: "where",
        label: "Where",
        type: "readonly",
        width: 10,
        textFor: (saved) => {
          const activity = saved.Id && activityOf(saved);
          return (activity && locations.get(activity[ACTIVITY.Location])) || "";
        },
        exceptionFor: () => true
      },
      {
        fieldName: "linked",
        label: t.p("LinkedChoice"),
        type: "readonly",
        width: 10,
        textFor: (saved) => {
          return saved.Id ? linkedNames(this.setup, saved.Id).join(", ") : "";
        },
        exceptionFor: () => true
      }
    ];
  }

  /** A proposed offering's row: a dashed edge until it is confirmed (plan section 4.1). */
  get offeringRowClasses() {
    const result = {};
    this.electives.offerings
      .filter((o) => o[OFFER.Proposed])
      .forEach((o) => {
        result[o.Id] = "row_proposed";
      });
    return result;
  }

  /**
   * A guessed elective's Looks right (Greg's pick, 2026-11-12: Guessed + Looks right, never
   * Proposed/Confirm): saved at once, as the row's change; read out as guessed.
   */
  get offeringActions() {
    const result = {};
    const names = this.activityNames;
    this.electives.offerings
      .filter((o) => o[OFFER.Proposed])
      .forEach((o) => {
        const name = names.get(o[OFFER.Activity]) || "";
        result[o.Id] = [
          {
            key: "confirm",
            label: "Looks right",
            title: `${name ? `${name}: ` : ""}Guessed. Looks right`,
            changes: { [OFFER.Proposed]: false }
          }
        ];
      });
    return result;
  }

  /**
   * A limited offering with blank or 0 seats carries the needs-a-look corner on its seats, its
   * words only (the seat run places it with no limit and says so; Greg, 2026-10-26).
   */
  get offeringMarks() {
    const t = this.terms;
    const names = this.activityNames;
    const result = {};
    this.electives.offerings.forEach((o) => {
      const kind = seatsNeedingLook(o);
      if (!kind) return;
      const activity = names.get(o[OFFER.Activity]) || "";
      const words = seatsLookWords(activity, t.pIn("Seats"));
      result[o.Id] = {
        [OFFER.Seats]: {
          field: "seats",
          words,
          name: `${t.p("Seats")} for ${activity}: ${words}`,
          wordsOnly: true
        }
      };
    });
    return result;
  }

  get electiveSetColumns() {
    return this.memo("electiveSetColumns", [this.setup, this.terms], () =>
      this.readElectiveSetColumns()
    );
  }
  /**
   * A set's name, then its time, as a recurring activity's (repo ADR 0027): the time block (none
   * left blank: no time, placed by hand), the block it runs until (ELECT-7.5: a later block of
   * the same program; none, its block only), its days, and who it is for (ELECT-7.4: the
   * recurring screen's who; none, everyone). A fresh week starts with the set there.
   */
  readElectiveSetColumns() {
    const t = this.terms;
    const programs = (this.setup && this.setup.programs) || [];
    const many = programs.length > 1;
    const named = (entry, name) => {
      return many ? `${entry.program.Name} · ${name}` : name;
    };
    const blocks = programs.flatMap((entry) =>
      (entry.timeBlocks || []).map((block) => ({
        label: named(entry, block.Name),
        value: block.Id
      }))
    );
    // Each block's later blocks, in its program's order, and its program.
    const laterThan = new Map();
    const programOf = new Map();
    programs.forEach((entry) => {
      const own = entry.timeBlocks || [];
      own.forEach((block) => programOf.set(block.Id, entry.program.Id));
      own.forEach((block, i) =>
        laterThan.set(
          block.Id,
          own.slice(i + 1).map((later) => ({
            label: named(entry, later.Name),
            value: later.Id
          }))
        )
      );
    });
    const onlyItsBlock = { label: "None", value: "" };
    const who = this.electiveWhoOptions(programs);
    const SET = FIELD.ElectiveSet;
    return [
      { fieldName: "Name", label: "Name", type: "text", required: true },
      {
        fieldName: SET.TimeBlock,
        label: t.s("TimeBlock"),
        type: "picklist",
        options: blocks
      },
      {
        fieldName: SET.LastTimeBlock,
        label: "Until",
        type: "picklist",
        options: [onlyItsBlock, ...blocks],
        // The later blocks of the time block the row holds now; none without one.
        optionsForValues: (values) => [
          onlyItsBlock,
          ...(laterThan.get(values[SET.TimeBlock]) || [])
        ]
      },
      {
        fieldName: "days",
        label: "Days",
        type: "days",
        // Add waits for a day (word walk W4: never "Tick at least one day.").
        needsADay: true,
        width: 9,
        days: campWeek(this.setup).map((day) => ({
          fieldName: SET[day],
          label: day
        })),
        every: "Every day",
        none: "No days"
      },
      {
        fieldName: CHILDREN.ElectiveSet.Coverages,
        label: "Who",
        type: "who",
        everyone: "Everyone",
        options: who.all,
        // The divisions and groups of the time block's program (as the save checks); any
        // program's before the set has a block.
        optionsForValues: (values) =>
          who.byProgram.get(programOf.get(values[SET.TimeBlock])) || who.all,
        width: 12
      }
    ];
  }

  /**
   * ELECT-7.4: the divisions, then the groups (with their division), as a recurring activity's
   * who (program whoOptions): { all, named with their program when there are several,
   * byProgram: program Id -> its own }.
   */
  electiveWhoOptions(programs) {
    const t = this.terms;
    const many = programs.length > 1;
    const all = { divisions: [], groups: [] };
    const byProgram = new Map();
    programs.forEach((entry) => {
      const prefix = many ? `${entry.program.Name} · ` : "";
      const own = { divisions: [], groups: [] };
      const add = (kind, label, value) => {
        own[kind].push({ label, value });
        all[kind].push({ label: `${prefix}${label}`, value });
      };
      (entry.divisions || []).forEach((d) => {
        const none = !!d.division[FIELD.Division.NoDivision];
        if (!none) {
          add(
            "divisions",
            `${t.s("Division")}: ${d.division.Name}`,
            d.division.Id
          );
        }
        (d.groups || []).forEach((grp) => {
          add(
            "groups",
            none ? grp.Name : `${grp.Name} (${d.division.Name})`,
            grp.Id
          );
        });
      });
      byProgram.set(entry.program.Id, [...own.divisions, ...own.groups]);
    });
    return { all: [...all.divisions, ...all.groups], byProgram };
  }

  get electiveSetDefaults() {
    return this.memo("electiveSetDefaults", [this.seasonId], () =>
      this.readElectiveSetDefaults()
    );
  }
  readElectiveSetDefaults() {
    return { [FIELD.ElectiveSet.Season]: this.seasonId };
  }

  /** An offering's chevron: its linked choices open beside the list (setup-a). */
  handleOpenElectiveDetails(event) {
    const { recordId } = event.detail;
    const details = this.template.querySelector('[data-id="elective-details"]');
    if (details && details.open(recordId)) {
      this.electiveDetailsFor = recordId;
    }
  }

  /** Closed: the cursor goes back to that row's chevron. */
  handleCloseElectiveDetails(event) {
    const { offeringId } = event.detail;
    this.electiveDetailsFor = null;
    const table = [
      ...this.template.querySelectorAll('[data-id="offerings"]')
    ].find((list) => list.showsRow(offeringId));
    if (table) {
      table.focusDetailsOf(offeringId);
    }
  }

  /** Each counted screen's rail: how many, in the camp's word ("10 groups", "1 week"). */
  get counts() {
    const setup = this.setup || {};
    const programs = setup.programs || [];
    const inPrograms = (pick) =>
      programs.reduce((sum, entry) => sum + pick(entry), 0);
    const n = {
      weeks: (setup.weeks || []).length,
      programs: programs.length,
      divisions: inPrograms((e) => realDivisionsOf(e).length),
      groups: inPrograms((e) =>
        (e.divisions || []).reduce((sum, d) => sum + (d.groups || []).length, 0)
      ),
      timeBlocks: inPrograms((e) => (e.timeBlocks || []).length),
      locations: (setup.locations || []).length,
      staff: (setup.staff || []).length,
      activities: (setup.activities || []).length,
      fixedActivities: inPrograms((e) => (e.fixedActivities || []).length),
      recurringActivities: inPrograms(
        (e) => (e.recurringActivities || []).length
      )
    };
    const t = this.terms;
    const result = {};
    Object.keys(COUNTED).forEach((screen) => {
      const count = n[screen];
      result[screen] = {
        count,
        noun: ` ${count === 1 ? t.sIn(COUNTED[screen]) : t.pIn(COUNTED[screen])}`
      };
    });
    return result;
  }

  /**
   * The weeks in words, in the camp's word for a week: "Every week", "Off Week 3" (a camp that
   * calls them sessions: "Every session", "Off Session 3"), never "Wk" (word walk W1).
   */
  get weekWords() {
    return this.memo("weekWords", [this.terms], () => this.readWeekWords());
  }
  readWeekWords() {
    const t = this.terms;
    return {
      every: `Every ${t.sIn("Week")}`,
      none: `No ${t.pIn("Week")}`,
      off: "Off",
      one: t.s("Week"),
      many: t.p("Week")
    };
  }
  /** A place is closed, not off (docs/design/setup/locations.html). */
  get locationWeekWords() {
    return this.memo("locationWeekWords", [this.terms], () =>
      this.readLocationWeekWords()
    );
  }
  readLocationWeekWords() {
    return { ...this.weekWords, off: "Closed" };
  }
  /** With more than one program, each program's tables are headed with its name. */
  get hasSeveralPrograms() {
    return this.programs.length > 1;
  }

  get labels() {
    const t = this.terms;
    const screens = screenLabels(t);
    return {
      screens,
      camp: "Camp",
      season: t.s("Season"),
      newSeason: `New ${t.sIn("Season")}`,
      seasonActions: `${t.s("Season")} actions`,
      copySeason: `Copy this ${t.sIn("Season")}`,
      seasonName: `${t.s("Season")} name`,
      // A field's refusal names the field (word walk W4), never "Complete this field."
      seasonNameMissing: `${t.s("Season")} name: needed.`,
      firstDayMissing: "First day: needed.",
      lastDayMissing: "Last day: needed.",
      firstDayBad: "First day: not a date.",
      lastDayBad: "Last day: not a date.",
      editSeason: `Edit ${(this.setup && this.setup.season.Name) || t.sIn("Season")}`,
      seasonDetails: `${t.s("Season")} details`,
      deleteSeason: `Delete ${t.sIn("Season")}`,
      createSeason: `Create ${t.sIn("Season")}`,
      newSeasonTitle: `Start a new ${t.sIn("Season")}`,
      problems: "Needs a look",
      addWeek: `Add ${t.s("Week")}`,
      noWeeks: `No ${t.pIn("Week")} yet`,
      overlapsWeek: `Overlaps another ${t.sIn("Week")}`,
      fillWeeks: `Fill in ${t.pIn("Week")} from the ${t.sIn("Season")} dates`,
      addProgram: `Add ${t.s("Program")}`,
      noPrograms: `No ${t.pIn("Program")} yet`,
      copiedFrom: `Copied from "${this.copiedFromName}".`,
      locationTypes: t.p("LocationType"),
      showTypes: `Show ${t.pIn("LocationType")}`,
      weeksColumn: t.p("Week"),
      addLocationType: `Add ${t.s("LocationType")}`,
      noLocationTypes: `No ${t.pIn("LocationType")} yet`,
      addLocation: `Add ${t.s("Location")}`,
      // A section's count with its unit (word walk W1): "3 locations".
      countLocations: [t.sIn("Location"), t.pIn("Location")],
      countActivities: [t.sIn("Activity"), t.pIn("Activity")],
      noLocations: `No ${t.pIn("Location")} yet`,
      sameLocation: `Same ${t.sIn("Location")}?`,
      addStaffMember: `Add ${t.s("StaffMember")}`,
      noStaff: `No ${t.pIn("StaffMember")} yet`,
      catalogue: `${t.s("Activity")} catalogue`,
      addActivity: `Add ${t.s("Activity")}`,
      noActivities: `No ${t.pIn("Activity")} yet`,
      specialDays: t.p("SpecialDay"),
      addSpecialDay: `Add ${t.s("SpecialDay")}`,
      noSpecialDays: `No ${t.pIn("SpecialDay")} yet`,
      specialEvents: this.eventWords.p,
      addSpecialEvent: `Add ${this.eventWords.s}`,
      noSpecialEvents: `No ${this.eventWords.pIn} yet`,
      electiveSets: t.p("ElectiveSet"),
      addElectiveSet: `Add ${t.s("ElectiveSet")}`,
      noElectiveSets: `No ${t.pIn("ElectiveSet")} yet`,
      noOfferings: `No ${t.pIn("Elective")} yet`
    };
  }

  // ---------- camp ----------

  handleNewCampName(event) {
    this.newCamp = { ...this.newCamp, Name: event.detail.value };
  }

  async handleCreateCamp() {
    const input = this.template.querySelector(
      'lightning-input[data-id="camp-name"]'
    );
    if (input && !input.reportValidity()) {
      return;
    }
    await this.run(
      async (saved) => {
        const [campId] = await saveRecords({
          records: [{ sobjectType: OBJECT.Camp, Name: this.newCamp.Name }]
        });
        saved();
        await this.loadCamps(campId);
      },
      "Camp not created.",
      `the camp "${this.newCamp.Name}" was created`
    );
  }

  async handleCampChange(event) {
    this.campId = event.detail.value;
    this.seasonId = null;
    this.importing = {};
    await this.run(() => this.loadCamp());
  }

  /** Camp words saved (the editor shows "Saved"): every screen reads them again. */
  async handleLabelsSaved() {
    // The director stays where they are: the save ran as they left a box, maybe by clicking
    // another screen, New season or Copy this season. So only the words and the season are read
    // again, never loadCamp, which would choose the screen.
    await this.run(async () => {
      this.termLabels = await getLabels({ campId: this.campId });
      await this.loadSeason();
    });
  }

  /** Camp words refused: shown under the box, and at the top too if camp words is not showing. */
  handleLabelsFailed(event) {
    if (this.currentScreen !== "campWords") {
      this.error = event.detail.message;
    }
  }

  // ---------- season ----------

  async handleSeasonChange(event) {
    this.seasonId = event.detail.value;
    this.mode = "screens";
    await this.run(() => this.loadSeason());
  }

  handleToggleSeason() {
    this.seasonOpen = !this.seasonOpen;
  }

  handleSeasonField(event) {
    const input = event.target.dataset.field;
    const field = SEASON_INPUTS[input];
    if (!field) {
      return;
    }
    if (!this.seasonSeen.has(field)) {
      // What it showed before the director changed it (CORE-6.30).
      this.seasonSeen.set(field, this.seasonForm[field]);
    }
    this.seasonForm = { ...this.seasonForm, [field]: event.detail.value };
    this.seasonDirty.add(field);
    if (this.seasonErrors[input]) {
      this.seasonErrors = { ...this.seasonErrors, [input]: null };
    }
    const mark = this.template.querySelector('[data-id="season-saved"]');
    if (mark) {
      mark.clear();
    }
  }

  handleSeasonLeave(event) {
    if (leftField(event)) {
      saveSeasonField(this, event.currentTarget);
    }
  }

  handleSeasonKey(event) {
    if (event.key === "Enter") {
      saveSeasonField(this, event.currentTarget);
    }
  }

  /** Saves the short-week choice as soon as it is picked (WEEK-4.2). */
  handleShortWeek(event) {
    saveSeasonChoice(
      this,
      SEASON.ShrinkShortWeek,
      event.detail.value === "lower",
      "shortWeek"
    );
  }

  /** Saves days by name or by number as soon as it is picked (WEEK-1.5). */
  handleDayNaming(event) {
    saveSeasonChoice(
      this,
      SEASON.NumberedDays,
      event.detail.value === "numbered",
      "dayNaming"
    );
  }

  handleDeleteSeason() {
    return deleteSeasonAsked(this);
  }

  /**
   * The camp row's small menu (step 3b): New season, Copy this season, Bring back the archived
   * season shown, or open an archived season (WEEK-1.11).
   */
  handleSeasonMenu(event) {
    if (this.busy) {
      return;
    }
    const value = event.detail.value;
    if (value === "new") {
      this.handleStartNewSeason();
    } else if (value === "copy" && this.setup) {
      this.handleStartCopy();
    } else if (value === "bringBack") {
      bringBack(this);
    } else if (value.startsWith("open:")) {
      this.handleSeasonChange({ detail: { value: value.slice(5) } });
    }
  }

  handleStartNewSeason() {
    this.newSeason = {};
    this.mode = "newSeason";
    this.focusAfter = '[data-id="new-season-title"]';
  }

  handleNewSeasonField(event) {
    const field = SEASON_INPUTS[event.target.dataset.field];
    if (!field) {
      return;
    }
    this.newSeason = { ...this.newSeason, [field]: event.detail.value };
  }

  async handleCreateSeason() {
    if (!this.validInputs('[data-form="new-season"]')) {
      return;
    }
    await this.run(
      async (saved) => {
        const [seasonId] = await saveRecords({
          records: [
            {
              sobjectType: OBJECT.Season,
              [SEASON.Camp]: this.campId,
              [SEASON.Status]: "Planning",
              ...this.newSeason
            }
          ]
        });
        saved();
        this.screen = "roots";
        await this.loadCamp(seasonId);
      },
      `${this.terms.s("Season")} not created.`,
      `the ${this.terms.sIn("Season")} was created`
    );
  }

  handleCancelNewSeason() {
    // Back on the camp row's menu that opened it (its rows show only while it is open).
    const selector = '[data-id="season-menu"]';
    if (this.seasonId) {
      this.mode = "screens";
      this.focusAfter = selector;
      return;
    }
    // No season open: the form stays and the page may not redraw, so the button takes it now.
    const target = this.template.querySelector(selector);
    if (target && typeof target.focus === "function") {
      target.focus();
    }
  }

  // ---------- copy ----------

  handleStartCopy() {
    this.mode = "copy";
  }

  async handleCopied(event) {
    this.toast(
      `Copied. You are now looking at the new ${this.terms.sIn("Season")}.`
    );
    this.mode = "screens";
    this.screen = "roots";
    await this.run(() => this.loadCamp(event.detail.seasonId));
  }

  /** After an import is saved: the season again, with what it added (the summary stays up). */
  async handleImported() {
    await this.run(async () => {
      await this.loadSeason();
      this.seasons = await getSeasons({ campId: this.campId });
    });
  }

  /** In Settings, each outside system's last batch that stands (API-2.6). */
  get lastFromOutside() {
    // An archived season changes nothing, so it offers no Undo (ADR 0029 choice 9).
    if (this.readOnly) {
      return [];
    }
    return ((this.setup && this.setup.lastFromOutside) || []).map((last) => ({
      id: last.Id,
      files: last[FIELD.Import.Files],
      what: `Last from ${last[FIELD.Import.Source]}: ${
        String(last[FIELD.Import.Files] || "").split(" from ")[0]
      }`,
      questions: outsideQuestions(last[FIELD.Import.Open])
    }));
  }

  /** Each send to a saved destination that failed last time (API-6.3). */
  get failedSends() {
    return ((this.setup && this.setup.failedSends) || []).map((said, i) => ({
      key: `send-${i}`,
      said
    }));
  }

  /** Settings' Undo of an outside system's last batch: the same as Roots' Undo. */
  handleUndoOutside(event) {
    const { importId, files } = event.currentTarget.dataset;
    return this.handleUndoImport({ detail: { importId, files } });
  }

  /** Roots' Undo last import, confirmed first (desktop wording). */
  async handleUndoImport(event) {
    const { importId, files } = event.detail;
    const ok = await this.askFirst(undoImportQuestion(files));
    if (!ok) {
      return;
    }
    await this.run(
      async (saved) => {
        const result = await undoImport({ importId });
        saved();
        this.toast(undoMessage(result));
        if (result.seasonRemoved) {
          // Undoing Copy season took the new season away (INGEST-5.10): back to the camp.
          this.seasonId = null;
          this.seasonOpen = false;
          this.screen = "roots";
          await this.loadCamp();
          return;
        }
        await this.loadSeason();
      },
      "That import could not be undone.",
      "the import was undone"
    );
  }

  handleImportClosed() {
    this.screen = "roots";
    this.focusHeadingOf = "roots";
  }

  handleCancelCopy() {
    this.mode = "screens";
    this.focusAfter = '[data-id="season-menu"]';
  }

  // ---------- weeks, programs, and everything inside ----------

  async handleFillWeeks() {
    await this.run(
      async (saved) => {
        await addWeeksFromSeasonDates({ seasonId: this.seasonId });
        saved();
        await this.loadSeason();
      },
      `${this.terms.p("Week")} not added.`,
      `the ${this.terms.pIn("Week")} were added`
    );
  }

  // ---------- setup tables: saves, deletes, merges (./setupSaves) ----------

  handleOpenActivityDetails(event) {
    return openActivityDetails(this, event);
  }

  handleCloseActivityDetails(event) {
    closeActivityDetails(this, event);
  }

  handleSaveActivityDetails(event) {
    return saveActivityField(this, event);
  }

  handleSaveLinkedChoice(event) {
    return saveLinkedChoiceEdit(this, event);
  }

  /** A save from a table: one row, as the director leaves it (SetupTablesController.saveRow, ADR 0011). */
  async handleSaveRecords(event) {
    await saveTableRow(this, event.detail);
  }

  get weeksFollowedCanUndo() {
    return !!this.weeksFollowed && this.weeksFollowed.moved.length > 0;
  }

  handleWeeksBack() {
    return weeksBack(this);
  }

  /**
   * Shows the question and waits for the answer: true for yes. Focus goes back to where it was
   * (the table's Save, or the tick) when the question closes (WCAG 2.4.3).
   */
  askFirst(question) {
    this.focusBack = focusedElement();
    this.ask = question;
    return new Promise((resolve) => {
      this.answerAsk = resolve;
    });
  }

  handleAnswer(event) {
    const resolve = this.answerAsk;
    const back = this.focusBack;
    this.ask = null;
    this.answerAsk = null;
    this.focusBack = null;
    if (back && back.isConnected && typeof back.focus === "function") {
      back.focus();
    }
    if (resolve) {
      resolve(event.detail.yes);
    }
  }

  handleDeleteRecord(event) {
    return deleteAsked(this, event);
  }

  handleSameLocation(event) {
    showSameLocation(this, event);
  }

  handleCloseSameLocation() {
    closeSameLocation(this);
  }

  handleMergeLocations(event) {
    return mergeAsked(this, event);
  }

  // ---------- helpers ----------

  /**
   * Runs a server call; if it fails, says so. notDone, for a save, is what didn't happen: said
   * with why only when that is known, otherwise that Shoresh can't tell whether it was done
   * (whether names it, CORE-6.25). Left out, it is a read ("Couldn't open this."). work gets
   * saved(), to call once its change is saved, so a failure after it (the reload) says it was
   * done: kept for this call only, so two runs at once never clear each other's.
   */
  async run(work, notDone, whether) {
    this.busy = true;
    this.error = null;
    let changed = false;
    try {
      await work(() => {
        changed = true;
      });
    } catch (e) {
      if (changed) {
        this.showDoneButUnshown(e);
      } else if (notDone) {
        this.showSaveError(e, notDone, whether);
      } else {
        this.showError(e);
      }
    } finally {
      this.busy = false;
    }
  }

  validInputs(selector) {
    return [...this.template.querySelectorAll(selector)].reduce(
      (ok, input) => input.reportValidity() && ok,
      true
    );
  }

  /**
   * The season read again for work done elsewhere (WEEK-6.11): a read that fails is said, never
   * left showing the old season with no word.
   */
  readSeasonAgain(what = null) {
    const read = this.loadSeason();
    const ticket = this.loadTicket;
    read.catch((e) => {
      // A newer read (or another season) replaced this one: its failure isn't what's shown.
      if (ticket === this.loadTicket) {
        if (what) {
          this.showError(e, what);
        } else {
          this.showDoneButUnshown(e);
        }
      }
    });
  }

  /** Loading a camp or season. */
  get openFailed() {
    return "Couldn't open this.";
  }

  /**
   * A save that didn't go through: what it was (the rows' kind in the camp's words, or the
   * screen's name), said only when the reason isn't Shoresh's own (W4); what was typed is kept (ADR 0001 §9).
   */
  notSaved(records) {
    const type = records && records.length ? records[0].sobjectType : null;
    const kind = Object.keys(OBJECT).find((k) => OBJECT[k] === type);
    const what = kind
      ? this.terms.p(kind)
      : screenLabels(this.terms)[this.screen] || "Your changes";
    return `${what} not saved.`;
  }

  /**
   * What may have been saved, for "Shoresh can't tell whether …" (CORE-6.25): the row by its
   * name, else "your change to the season", in the camp's word as said mid-sentence.
   */
  changeSaved(records) {
    const name = records && records.length === 1 ? records[0].Name : null;
    if (name) {
      return `"${name}" was saved`;
    }
    const type = records && records.length ? records[0].sobjectType : null;
    const kind = Object.keys(OBJECT).find((k) => OBJECT[k] === type);
    return kind
      ? `your change to the ${this.terms.sIn(kind)} was saved`
      : "your change was saved";
  }

  // The floating message at the window's foot: nothing beside it names what failed, so it says
  // what didn't happen, then why (refusedBecause is for in-row messages only).
  showError(e, what = this.openFailed) {
    this.error = failed(what, e);
    if (this.mode === "loading") {
      this.mode = "screens";
    }
  }

  /**
   * A save that failed, at the window's foot: notDone only when that is known, otherwise that
   * Shoresh can't tell whether it was done (whether names it; CORE-6.25).
   */
  showSaveError(e, notDone, whether) {
    this.error = saveFailed(notDone, e, { whether });
    if (this.mode === "loading") {
      this.mode = "screens";
    }
  }

  /** A change that was saved, whose season couldn't be read again: said as done (CORE-6.25). */
  showDoneButUnshown(e) {
    this.error = doneButUnshown(e);
    if (this.mode === "loading") {
      this.mode = "screens";
    }
  }

  toast(message) {
    this.dispatchEvent(
      new ShowToastEvent({ title: message, variant: "success" })
    );
  }
}
