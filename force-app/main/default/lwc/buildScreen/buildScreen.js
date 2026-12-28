/**
 * The week on a build screen (Generated Schedule, Manual Build), written once for both: choosing
 * a program and week (the pickers, the season read again, the Schedules doorway's openWeek and a
 * reload's openPlace), what's still needed, the setup dots and the menu's Update, applying to
 * other weeks, what the week can start from (each answer for a week no longer shown dropped),
 * Publish's buttons and words, the counter's lines, the editor's quiet line and live region,
 * focus back after Publish, coming back to the window, and telling the page what changed. Each
 * screen keeps its own fields and what differs, and says it through showsBuiltWeek (a built week
 * with days is shown), weekPickerHeld (the week picker waits on work under way), refresh() (the
 * week read again, when nothing is under way) and its adapter (this.adapter, its weekAdapter.js:
 * where the week is saved, every Apex call that differs between the two screens; the two calls
 * that are the same for both, setUpItem and takeOffDay, are imported here on purpose). What acts on
 * the week (Update to match setup, publish, the Versions list and its actions, a hand edit's
 * save) is c/buildWeek; reading the week stays on each screen.
 */
import setUpItem from "@salesforce/apex/SpecialPlacingController.setUpItem";
import takeOffDay from "@salesforce/apex/SpecialPlacingController.takeOffDay";
import { campZone } from "c/campClock";
import { failed } from "c/errors";
import { publishedWord } from "c/publish";
import { STILL_SAVING, passOnSaving } from "c/savingNow";
import { stillNeeded, stillNeededSentence } from "c/setupRules";

/**
 * " · Jun 29, 9:00 AM": when a version was saved, as Versions shows it, so versions with the same
 * name can be told apart. Empty when unknown, or when the name already says it (a copy kept when
 * the week was published again or unpublished: "Published Oct 18, 2:40 PM").
 */
function savedWhen(source) {
  if (!source.savedAt || source.namedByPublish) {
    return "";
  }
  return ` · ${new Date(source.savedAt).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: campZone()
  })}`;
}

/** The week's main button, and the one Getting started's last step clicks (guide/guideSteps.js). */
export const PUBLISH_LABEL = "Publish";

export const BuildScreen = (Base) =>
  class extends Base {
    /** Given to Versions, so what it says is read out from this screen's one live region. */
    announceText = (text) => this.announce(text);
    /** "Set it up" on a cell noted from a file. */
    setUpWith = (request) => this.setUpNoted(request);
    /** "Take off <day>" on a day a special day replaces. */
    takeOffWith = (request) => this.takeOffSpecialDay(request);
    /**
     * Rainy day (repo docs/adr/0019): the week editor switches the day; first the week (on
     * Generated Schedule its locks and option too) is kept as an automatic version under the
     * name it gives ("Before rainy Monday"), as on the desktop.
     */
    rainyWith = (name) => this.keepBeforeRain(name);
    /** When it was published, on the camp's clock (CORE-6.11). */
    get campTimeZone() {
      return campZone();
    }
    get t() {
      return this.terms;
    }
    get programOptions() {
      return ((this._setup && this._setup.programs) || []).map((entry) => ({
        label: entry.program.Name,
        value: entry.program.Id
      }));
    }
    get weekOptions() {
      return ((this._setup && this._setup.weeks) || []).map((week) => ({
        label: week.Name,
        value: week.Id
      }));
    }
    get programLabel() {
      return this.t.sFirst("Program");
    }
    get weekLabel() {
      return this.t.sFirst("Week");
    }
    get hasSeveralPrograms() {
      return this.programOptions.length > 1;
    }
    get canChoose() {
      return !!this.programId && !!this.weekId;
    }
    get weekName() {
      const week = this.weekOptions.find((o) => o.value === this.weekId);
      return week ? week.label : "";
    }
    get programName() {
      const program = this.programOptions.find(
        (o) => o.value === this.programId
      );
      return program ? program.label : "";
    }
    /**
     * Another week's schedules to start or copy from (Manual Build's Start from another week,
     * Generated Schedule's Copy from another week, WEEK-6.20), each said as the list says it:
     * "Week 2 · Manual Build", "Week 1 · Published schedule" (the week's published schedule now,
     * in the camp's word), "Week 1 · Before the trip (version)".
     */
    get weekSourceItems() {
      return (this.weekSources || []).map((source) => ({
        value: source.id,
        label: source.isPublished
          ? `${source.weekName} · ${this.t.sFirst("PublishedSchedule")}`
          : `${source.weekName} · ${source.name}${source.isVersion ? ` (${this.t.sIn("Version")})${savedWhen(source)}` : ""}`
      }));
    }
    /** The program and week shown ("programId|weekId"). */
    get weekKey() {
      return `${this.programId}|${this.weekId}`;
    }
    /**
     * The season (setup) as given: the program and week shown stay while they are still the
     * season's, else the first of each.
     */
    takeSetup(value) {
      this._setup = value;
      const programs = this.programOptions.map((o) => o.value);
      const weeks = this.weekOptions.map((o) => o.value);
      if (!programs.includes(this.programId)) {
        this.programId = programs[0];
      }
      if (!weeks.includes(this.weekId)) {
        this.weekId = weeks[0];
      }
    }
    /**
     * Opens a week of the season, as choosing it in the week picker does (the Schedules doorway,
     * wiki decision 61). Not while the picker waits on work under way (weekPickerHeld): the week
     * shown stays, and the picker says which it is. True when that week is the one shown.
     */
    chooseWeek(weekId) {
      if (!this.weekOptions.some((o) => o.value === weekId)) {
        return false;
      }
      if (weekId === this.weekId) {
        return true;
      }
      if (this.weekPickerHeld) {
        return false;
      }
      this.weekId = weekId;
      this.load();
      return true;
    }
    /**
     * A reload back where the screen was (Greg 2026-11-12; WEEK-6.3): its program, when still the
     * season's, and its week, as chooseWeek. True when that is what is shown.
     */
    choosePlace({ programId, weekId }) {
      const program = this.programOptions.some((o) => o.value === programId)
        ? programId
        : this.programId;
      if (program !== this.programId) {
        if (this.weekPickerHeld) {
          return false;
        }
        const sameWeek = weekId === this.weekId;
        this.programId = program;
        // The week opens with it; a week that isn't there any more: the program on its week shown.
        if (sameWeek || !this.chooseWeek(weekId)) {
          this.load();
        }
        return true;
      }
      return this.chooseWeek(weekId);
    }
    /**
     * Kept on the page behind another screen of Camp Setup (offScreen): coming back to it reads the
     * week when a window focus was missed meanwhile; when it can't be read yet (work under way),
     * once that work is done (WEEK-6.16).
     */
    putOffScreen(value) {
      const back = this._offScreen && !value;
      this._offScreen = !!value;
      if (back && this.focusMissed && !this.refresh()) {
        this.readAfterRun = true;
      }
    }
    /**
     * Coming back to the browser window reads the week again, so other people's changes show. Off
     * screen, only what setup changed is read (the small read behind its menu item's dot), not the
     * week (at a big camp every read counts); the week is read once the screen is shown again.
     */
    connectedCallback() {
      this.onWindowFocus = () => {
        if (!this._offScreen) {
          this.refresh();
          return;
        }
        this.focusMissed = true;
        if (this.adapter.scheduleId()) {
          this.buildWeek.loadSetupChanges();
        }
      };
      window.addEventListener("focus", this.onWindowFocus);
    }
    disconnectedCallback() {
      window.removeEventListener("focus", this.onWindowFocus);
    }
    get hasWeekSources() {
      return this.weekSources.length > 0;
    }
    get startFromLabel() {
      return `Start From Another ${this.t.sFirst("Week")}`;
    }
    /**
     * What the week shown can start or copy from (WEEK-6.20); an answer for a week no longer shown
     * is dropped. True once listed for the week still shown. Said when they can't be listed: then
     * only what needs no other week is offered.
     */
    async loadWeekSources() {
      const key = this.weekKey;
      this.weekSourcesError = null;
      try {
        const sources = await this.adapter.weekSources({
          programId: this.programId,
          weekId: this.weekId
        });
        if (key === this.weekKey) {
          this.weekSources = sources || [];
        }
        return key === this.weekKey;
      } catch (e) {
        if (key === this.weekKey) {
          this.weekSources = [];
          this.weekSourcesError = failed(
            `Other ${this.t.pIn("Week")} couldn't be listed.`,
            e
          );
        }
        return false;
      }
    }
    /** The editor that draws and edits the week (drawn from the start). */
    get weekEditor() {
      return this.template.querySelector('[data-id="week-editor"]');
    }
    /**
     * Said on the editor's quiet line and read out (its live region, the one on the screen, so two
     * regions never talk over each other).
     */
    say(text) {
      if (this.weekEditor) {
        this.weekEditor.say(text);
      }
    }
    /** What the week editor has to take out as Excel or Print, for the Publish menu's rows. */
    handleOutChange(event) {
      this.out = event.detail;
    }
    /** Excel or Print chosen in the Publish menu: the week editor makes it. */
    handleTakeOut(event) {
      this.weekEditor.takeOut(event.detail);
    }

    /** Read out through the editor's live region. The same words twice are still read out. */
    announce(text) {
      const editor = this.weekEditor;
      if (editor) {
        editor.announce(text);
      }
    }
    /**
     * "Set it up" on a cell noted from a file as a special event or day (ADR 0014 slice 4): made
     * on the server from what the file had, then the week and the season are read again (the
     * Special events screen lists it). Resolves to what to say.
     */
    async setUpNoted({ kind, name }) {
      const scheduleId = this.adapter.scheduleId();
      if (!scheduleId) {
        return null;
      }
      const done = await setUpItem({ scheduleId, kind, name });
      this.dispatchEvent(new CustomEvent("seasonchanged"));
      this.load(true);
      return done && done.said;
    }
    /**
     * "Take off <day>" on a day a special day replaces (ADR 0014 slice 6): taken off on the server,
     * then the week and the season are read again, so the day's own cells are back. Resolves to
     * what to say.
     */
    async takeOffSpecialDay({ specialDayId, day }) {
      const done = await takeOffDay({
        request: { specialDayId, weekId: this.weekId, day, answer: null }
      });
      this.dispatchEvent(new CustomEvent("seasonchanged"));
      this.load(true);
      return done && done.said;
    }
    /**
     * Rainy day (repo docs/adr/0019): the week editor switches the day; first the week is kept as
     * an automatic version under the name it gives ("Before rainy Monday"), as on the desktop.
     */
    async keepBeforeRain(name) {
      const adapter = this.adapter;
      await adapter.keepBeforeRain({ scheduleId: adapter.scheduleId(), name });
      this.buildWeek.loadVersions();
      this.tellSchedulesChanged();
    }
    /**
     * Focus back to the button it was on (focusOn) once that is drawn enabled again. Unpublish is
     * gone once the week has nothing published: Publish then. Update to match setup is gone once
     * the week matches setup: the grid's cell then (the one last focused, on Generated Schedule;
     * Publish may not be there, and is no place to land after an update).
     */
    focusBack() {
      const id = this.focusOn;
      this.focusOn = null;
      if (!this.focusIsLost()) {
        return;
      }
      if (id === "update-to-match") {
        // The menu's Update to match setup opened the list (ADR 0015 §9): focus goes back to it,
        // or, once the week matches setup and it is gone, to the grid. After the page has drawn
        // the menu with what this screen just told it (tellSetupState).
        Promise.resolve().then(() => {
          if (
            this.focusIsLost() &&
            !this.focusMenuUpdate() &&
            this.weekEditor
          ) {
            this.weekEditor.focusCell(this.focusedCellKey);
          }
        });
        return;
      }
      const button = this.publishMenu;
      if (button) {
        button.focus();
      } else if (this.weekEditor) {
        this.weekEditor.focusCell(this.focusedCellKey);
      }
    }
    /**
     * Why the pickers wait, when it is for work in the editor: a moment, so they keep the
     * keyboard's focus and a screen reader says this (c-rail-pop heldFor). editorHeld is the
     * editor's own answer (its statechange), so no week is left while anything made on it is still
     * on its way (CORE-6.40).
     */
    get pickerWaits() {
      if (this.editorAsks) {
        return "First choose Keep Theirs or Use Yours.";
      }
      return this.editorHeld ? STILL_SAVING : null;
    }
    /** The editor's leftproblem, passed on to the page; heard also once this screen is off it. */
    passOnLeftProblem(event) {
      this.dispatchEvent(
        new CustomEvent("leftproblem", { detail: event.detail })
      );
    }
    /** A screen in here is saving: the page hears it (c/savingNow, CORE-6.39). */
    passOnSaving(event) {
      passOnSaving(this, event);
    }
    /** A picker pressed while it waits: why, said by a screen reader. */
    sayWhyHeld() {
      this.announce(this.pickerWaits);
    }
    handleProgram(event) {
      if (this.editorHeld) {
        return;
      }
      this.programId = event.detail.value;
      this.load();
    }
    handleWeek(event) {
      if (this.editorHeld) {
        return;
      }
      this.weekId = event.detail.value;
      this.load();
    }
    /** "Open <special day>" from a day it replaces: its schedule, on the Special events screen. */
    handleOpenSpecial(event) {
      this.dispatchEvent(
        new CustomEvent("navigate", {
          detail: {
            screen: "specialEvents",
            specialItemId: event.detail.itemId
          }
        })
      );
    }
    /**
     * A problem chosen in Publish's question (PUB-6.4, PUB-6.5), which is answered no: a cell or a
     * bunk's line, as the Why list goes there; an activity, in Activity View; a special day, on
     * the Special events screen. go: c-ask's answer.
     */
    goToProblem(go) {
      if (go.specialItemId) {
        this.handleOpenSpecial({ detail: { itemId: go.specialItemId } });
      } else if (this.weekEditor && go.activityId) {
        this.weekEditor.showActivity(go.activityId);
      } else if (this.weekEditor && go.line) {
        this.weekEditor.showLine(go.line);
      }
    }
    /** What building still needs (desktop readiness.js): Generate and Start wait for all of it. */
    get stillNeeded() {
      return stillNeeded(this._setup, this.t, this.programId);
    }
    /** The desktop's one sentence, each missing thing a link to its screen. */
    get stillNeededParts() {
      return stillNeededSentence(this.stillNeeded);
    }
    /** The desktop's main action: "Set up <the first thing missing>". */
    get setUpFirstLabel() {
      const [first] = this.stillNeeded;
      return first ? `Set Up ${first.label}` : "";
    }
    get setUpFirstScreen() {
      const [first] = this.stillNeeded;
      return first ? first.screen : null;
    }
    handleStillNeeded(event) {
      event.preventDefault();
      this.dispatchEvent(
        new CustomEvent("navigate", {
          detail: { screen: event.currentTarget.dataset.screen }
        })
      );
    }
    get isDaily() {
      return this.view === "day";
    }
    get isGroup() {
      return this.view === "group";
    }
    /** A save failed: what is saved is read again. */
    handleEditorReload() {
      this.load(true);
    }
    /** The cells setup changed, as the editor takes them: cell key to the dot's words. */
    get setupDots() {
      const preview = this.setupPreview;
      if (this.setupDotsMemo.preview !== preview) {
        this.setupDotsMemo = {
          preview,
          dots: new Map(
            ((preview && preview.dots) || []).map((dot) => [dot.key, dot.words])
          )
        };
      }
      return this.setupDotsMemo.dots;
    }
    get setupChanges() {
      return (this.setupPreview && this.setupPreview.changes) || [];
    }
    get setupProblem() {
      return this.setupPreview ? this.setupPreview.problem : null;
    }
    /**
     * Tells the page whether this week can be updated to match setup, and whether its Update waits,
     * when either changes: the menu's foot shows it too (ADR 0015). Fires: setupstate
     * { changed, busy }.
     */
    tellSetupState() {
      const changed = this.showSetupChanged && this.canUpdateToMatch;
      const busy = !!this.versionsBusy;
      const told = this.setupStateTold;
      if (told && told.changed === changed && told.busy === busy) {
        return;
      }
      this.setupStateTold = { changed, busy };
      this.dispatchEvent(
        new CustomEvent("setupstate", { detail: { changed, busy } })
      );
    }
    /**
     * Setup changed (the menu's foot says so), or it can't be compared (said under the rail): only
     * while a built week with days is shown (showsBuiltWeek, each screen's own).
     */
    get showSetupChanged() {
      return (
        this.showsBuiltWeek &&
        (this.setupChanges.length > 0 || !!this.setupProblem)
      );
    }
    get showSetupProblem() {
      return this.showsBuiltWeek && !!this.setupProblem;
    }
    /** The Build list's "Changed since: setup" row: what the menu's foot shows too. */
    get setupRowShown() {
      return this.showSetupChanged && this.canUpdateToMatch;
    }
    /** That row was chosen: the same place as the menu's Update to match setup. */
    handleMatchSetupRow() {
      this.askToMatchSetup();
    }
    /** The menu's Update to match setup (ADR 0015 §9): the list of what setup changed. */
    askToMatchSetup() {
      if (
        this.showSetupChanged &&
        this.canUpdateToMatch &&
        !this.versionsBusy
      ) {
        this.handleSetupMatch();
      }
    }
    /** A hand edit saved (c/buildWeek saved: whether what setup changed is read again). */
    handleSaved(event) {
      this.buildWeek.saved(!!(event && event.detail && event.detail.remind));
    }
    /** A hand edit was made (c/buildWeek edited). */
    handleEdited() {
      this.buildWeek.edited();
    }
    /**
     * Tells the page the week shown and whether the week picker waits on work under way
     * (weekPickerHeld, each screen's own), when either changes: the Schedules doorway holds its
     * other weeks for this screen meanwhile, as the picker does (openWeek). Fires: weekstate
     * { weekId, programId, locked }.
     */
    tellWeekState() {
      const weekId = this.weekId || null;
      const programId = this.programId || null;
      const locked = !!this.weekPickerHeld;
      const told = this.weekStateTold;
      if (
        told &&
        told.weekId === weekId &&
        told.programId === programId &&
        told.locked === locked
      ) {
        return;
      }
      this.weekStateTold = { weekId, programId, locked };
      this.dispatchEvent(
        new CustomEvent("weekstate", { detail: { weekId, programId, locked } })
      );
    }
    get canUpdateToMatch() {
      return this.setupChanges.length > 0 && !this.setupProblem;
    }
    get setupHeading() {
      return `Update ${this.weekName} to match setup?`;
    }
    /**
     * Asks the page to put focus on the menu's Update to match setup (setupfocus { focused }: the
     * page says whether it could). False when nothing took it.
     */
    focusMenuUpdate() {
      const detail = { focused: false };
      this.dispatchEvent(new CustomEvent("setupfocus", { detail }));
      return detail.focused;
    }
    /** The season's other weeks: what Apply to other weeks works on, in every season (WEEK-6.19). */
    get otherWeeks() {
      return this.weekOptions.filter((o) => o.value !== this.weekId);
    }
    get applyLabel() {
      return this.otherWeeks.length
        ? `Apply to Other ${this.t.pFirst("Week")}`
        : null;
    }
    handleApply() {
      this.applying = true;
    }
    handleApplyClose(event) {
      this.applying = false;
      this.publishMenu.focus();
      if (event.detail.sourceChanged) {
        this.load(true);
      }
    }
    /** Publish and Unpublish (c/buildWeek): the question first, when there is one. */
    handlePublish() {
      return this.buildWeek.publish();
    }
    handlePublishAnswer(event) {
      const done = this.buildWeek.answerPublish(event.detail.yes);
      if (event.detail.go) {
        this.goToProblem(event.detail.go);
      }
      return done;
    }
    handleUnpublish() {
      this.buildWeek.askUnpublish();
    }
    handleUnpublishAnswer(event) {
      return this.buildWeek.answerUnpublish(event.detail.yes);
    }
    /** "Published from Manual Build " before the date (c/publish). */
    get publishedWord() {
      return publishedWord(this.publishState);
    }
    get publishedBy() {
      return this.publishState && this.publishState.publishedBy
        ? ` by ${this.publishState.publishedBy}`
        : "";
    }
    /**
     * The main button's word: "Published" once the week is out as it is, "Publish" before and
     * again once it has changed since (UX pass 2026-11-10: the word stays on the button, so the
     * bar never grows when a week is published).
     */
    get publishLabel() {
      return this.publishState && !this.publishState.changedSince
        ? "Published"
        : PUBLISH_LABEL;
    }
    /** The green button read out, when the week changed since it was published (its corner). */
    get publishedName() {
      return this.publishState && this.publishState.changedSince
        ? // Greg's pick (2026-11-12): "Changed since" and what changed.
          "Publish · Changed since: cells edited"
        : null;
    }
    /** When the week was published, for the green button's menu (c-publish-menu). */
    get published() {
      const state = this.publishState;
      return state
        ? {
            at: state.publishedAt,
            word: this.publishedWord,
            by: this.publishedBy,
            zone: this.campTimeZone,
            changedSince: state.changedSince
          }
        : null;
    }
    /** The Versions list in the green button's menu, as c-versions takes it. */
    get versionsList() {
      return {
        versions: this.versions,
        unread: this.versionsUnread,
        openId: this.restoredId,
        terms: this.terms,
        busy: this.versionsBusy,
        announceWith: this.announceText,
        applyLabel: this.applyLabel,
        copyLabel: this.copyLabel
      };
    }
    /**
     * Something other screens show was just saved here (WEEK-6.7): a version kept, renamed,
     * deleted or restored, a week built or published. season: the season's schedules themselves
     * changed (one started or published), so the page reads the season again; this screen
     * already has its own answer, so that season read doesn't read its week again. week: the
     * "programId|weekId" saved, when the screen has moved on to another since. Fires:
     * scheduleschanged { weekId, programId, season }.
     */
    tellSchedulesChanged(season = false, week = null) {
      const [programId, weekId] = week
        ? week.split("|")
        : [this.programId, this.weekId];
      if (season) {
        this.ownSeasonRead = `${programId}|${weekId}`;
      }
      this.dispatchEvent(
        new CustomEvent("scheduleschanged", {
          detail: { weekId, programId, season }
        })
      );
    }
    /**
     * An activity was added from a cell, or its Undo took it off (LOCK-6.3): the page reads the
     * season again, so Activities and the other screens show it now; this screen already has it,
     * so that read doesn't read its week again. Fires: seasonchanged.
     */
    handleActivitiesChanged() {
      this.ownSeasonRead = `${this.programId}|${this.weekId}`;
      this.dispatchEvent(new CustomEvent("seasonchanged"));
    }
    /**
     * Whether this season read is the one this screen asked for, for the week it shows (it has
     * its own answer already). Asked once per season read: the next one is read as usual.
     */
    seasonReadIsOwn() {
      const own = this.ownSeasonRead === `${this.programId}|${this.weekId}`;
      this.ownSeasonRead = null;
      return own;
    }
    /** Whether a change on another screen ({ weekId, programId }) is about the week shown here. */
    showsWeekOf(changed) {
      const { weekId, programId } = changed || {};
      return (
        this.canChoose &&
        (!weekId || weekId === this.weekId) &&
        (!programId || programId === this.programId)
      );
    }
    /** The green button and its menu (Publish, Print, Excel, Versions). */
    get publishMenu() {
      return this.template.querySelector('[data-id="publish-menu"]');
    }
    /**
     * Focus fell to the page (or stayed on Publish or Unpublish while they were held), rather than
     * being on something the director chose since.
     */
    focusIsLost() {
      const inside = this.template.activeElement;
      if (inside) {
        const id = inside.dataset ? inside.dataset.id : null;
        return id === "publish-menu";
      }
      const page = document.activeElement;
      return !page || page === document.body;
    }
    get editable() {
      return !this.readOnly;
    }
    /**
     * Save version (c/buildWeek): the week as it is now, kept under a name (on Generated
     * Schedule, its locks and option too).
     */
    handleSaveVersion(event) {
      const { name, onDone } = event.detail;
      return this.buildWeek.saveVersion(name, onDone);
    }
    /**
     * Restore (c/buildWeek): the version becomes the week, after the week as it was is kept
     * as "Before Restore" (the way back). Each screen shows the week it left (showRestored).
     */
    handleRestore(event) {
      return this.buildWeek.restoreVersion(event.detail.id);
    }
    handleDeleteVersion(event) {
      return this.buildWeek.deleteVersion(event.detail.id);
    }
    handleRenameVersion(event) {
      const { id, name, onDone } = event.detail;
      return this.buildWeek.renameVersion(id, name, onDone);
    }
    /** "Update to match setup" (c/buildWeek): the list, read fresh, before anything changes. */
    handleSetupMatch() {
      return this.buildWeek.openSetupMatch();
    }
    handleSetupClose() {
      this.buildWeek.closeSetupMatch();
    }
    handleSetupUpdate(event) {
      return this.buildWeek.updateToMatchSetup(event.detail.keys);
    }
  };
