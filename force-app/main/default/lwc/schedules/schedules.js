import { LightningElement, api } from "lwc";
import { ShowToastEvent } from "lightning/platformShowToastEvent";
// The week's versions and its published schedule (PUB-6.11).
import getVersions from "@salesforce/apex/SchedulesController.getSavedSchedules";
import openSchedule from "@salesforce/apex/SchedulesController.openSchedule";
import renameSchedule from "@salesforce/apex/SchedulesController.renameSchedule";
import { closeRefusal, failed, floatRefusal, saveFailed } from "c/errors";
import { savingNow } from "c/savingNow";
import { notRenamed } from "c/versions";
import { FIELD } from "c/schema";
import {
  activityCards,
  activityGrid,
  dailyGrid,
  dayLabel,
  days,
  eventPlans,
  eventsOn,
  groupGrid,
  groups,
  withDivisionNames,
  withRaindrops,
  withSpecials
} from "c/scheduleViews";
import { BarFit } from "c/barFit";
import { noScheduleYet } from "c/scheduleExport";

// Activity View's picker: every activity's card, before one is chosen.
const ALL_ACTIVITIES = "all";

// What the Versions list says of a version: the same in both, it hasn't changed since it opened.
const VERSION_FIELDS = [
  "name",
  "origin",
  "reason",
  "savedAt",
  "publishedAt",
  "namedByPublish"
];
const sameVersion = (a, b) =>
  VERSION_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null));

/**
 * The schedule page (desktop: the schedule screen): pick a program and a week; its newest version
 * opens by itself, Versions switches to another, and the director looks at it in Daily View (all groups for one day), Group View (one
 * group's week), or Activity View (where one activity runs across the week). Read-only: placing
 * and moving things comes with Manual Build. Excel and Print, beside Versions, take out
 * the version on screen (ADR 0005 part 2): the version open is the choice, so nothing asks which.
 *
 * Laid out as Manual Build is (ADR 0005 §14, design-research/screens-r1 schedules.html): one rail
 * (the week, the views, then the days, the bunk or the activity over the grid, then Versions
 * naming the version on screen, Excel, and Print as the main button), one hairline, the grid.
 *
 * Special days and events (ADR 0014 slice 5): a day a special day replaces shows that special day's
 * own schedule, its pill and Group View column carrying its name, and under the grid its line (its
 * name, the camp's word for it, its notes). A day with special events placed on it lists them under
 * the grid, each with "Open <name>", which shows that event's own schedule, read-only, in the
 * grid's place; "← <day>" goes back (focus on the way back, then on that Open again, as Activity
 * View's drilldown). A version that is or was published shows them as it carried them when it was
 * published; any other, the week's as they are now (SchedulesController.openSchedule).
 *
 * setup: the season (SeasonSetupController.getSeasonSetup). terms: the camp's words.
 * Fires saving (c/savingNow) while a rename is on its way.
 */
export default class Schedules extends LightningElement {
  barFit = new BarFit();
  @api terms;
  /** An archived season (WEEK-1.10): its versions are looked at and downloaded, not renamed. */
  @api readOnly = false;

  _setup;
  programId;
  weekId;
  versions = [];
  opened;
  view = "day";
  dayIndex = 0;
  groupKey;
  activityId;
  // The special event whose own schedule is shown in Daily View's place, or null.
  eventId = null;
  // The opened version with its special days in their days' places, worked out once per open.
  shownMemo = { of: null, view: null };
  // Where the cursor goes at the next render: { picker } (Activity View's), { eventBack } or
  // { event: event Id }.
  focusAfter = null;
  pending = 0;
  // Another screen changed this week's versions while a read was on its way (readAgain).
  readWhenDone = false;
  // From choosing a week until its newest version is open (or it has none).
  loading = false;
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
  loadedFor;
  // Each open asks the server once; only the latest answer is shown.
  openTicket = 0;
  // The version the address asked for (API-1.28), opened instead of the newest once its week loads.
  versionToOpen = null;
  _opening;
  openingDone = false;

  /**
   * Where the screen starts when the page's address asked for it ({ programId, weekId,
   * scheduleId }, API-1.28): that program and week, on that version. Once; after that the
   * pickers lead.
   */
  @api
  get opening() {
    return this._opening;
  }
  set opening(value) {
    this._opening = value;
    this.openingDone = false;
    this.applyOpening();
  }

  applyOpening() {
    const asked = this._opening;
    if (!asked || this.openingDone || !this._setup) {
      return;
    }
    this.openingDone = true;
    const programs = this.programOptions.map((o) => o.value);
    const weeks = this.weekOptions.map((o) => o.value);
    if (programs.includes(asked.programId)) {
      this.programId = asked.programId;
    }
    if (weeks.includes(asked.weekId)) {
      this.weekId = asked.weekId;
      this.versionToOpen = asked.scheduleId || null;
    }
  }

  @api
  get setup() {
    return this._setup;
  }
  set setup(value) {
    this._setup = value;
    const programs = this.programOptions.map((o) => o.value);
    const weeks = this.weekOptions.map((o) => o.value);
    if (!programs.includes(this.programId)) {
      this.programId = programs[0];
    }
    if (!weeks.includes(this.weekId)) {
      this.weekId = weeks[0];
    }
    this.applyOpening();
    // The parent hands the setup again after every save; reload only when the choice changed.
    this.loadVersions();
  }

  // ---------- choosing a program and week ----------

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
    return this.terms.s("Program");
  }
  get weekLabel() {
    return this.terms.s("Week");
  }
  // No picker beside ‹ Roots: its own divider would stand doubled or alone.
  get hasSeveralPrograms() {
    return this.programOptions.length > 1;
  }
  /** The empty state says what is true only once nothing is still loading. */
  get showEmpty() {
    return this.canChoose && !this.loading && !this.busy;
  }
  get cannotChoose() {
    return !this.canChoose;
  }
  get canChoose() {
    return !!this.programId && !!this.weekId;
  }
  get weekName() {
    const week = this.weekOptions.find((o) => o.value === this.weekId);
    return week ? week.label : "";
  }

  handleProgram(event) {
    this.programId = event.detail.value;
    this.loadVersions();
  }
  handleWeek(event) {
    this.weekId = event.detail.value;
    this.loadVersions();
  }

  async loadVersions() {
    const key = `${this.programId}|${this.weekId}`;
    if (!this.canChoose) {
      // Any list or version read still on its way is out of date.
      this.listTicket += 1;
      this.openTicket += 1;
      this.versions = [];
      this.opened = null;
      this.loadedFor = null;
      this.loading = false;
      return;
    }
    if (key === this.loadedFor) {
      return;
    }
    this.loadedFor = key;
    this.opened = null;
    this.openTicket += 1;
    // Each read of the list is its own: only the latest one's answer or failure is shown, even
    // when the same week is chosen again after another (Week 1, 2, 1).
    const ticket = ++this.listTicket;
    const current = () => ticket === this.listTicket;
    this.versions = [];
    this.loading = true;
    const loaded = await this.run(
      async () => {
        const versions = await getVersions({
          programId: this.programId,
          weekId: this.weekId
        });
        // Another program or week chosen meanwhile: its own load wins.
        if (current()) {
          this.versions = versions || [];
        }
      },
      "Couldn't open the saved schedules.",
      false,
      current
    );
    if (!loaded && current()) {
      // Choosing the same week again tries again.
      this.loadedFor = null;
    } else if (loaded && current() && this.versions.length) {
      // The newest version opens by itself (Greg, 2026-10-16); Versions switches to another.
      // The address's version, when it is one of this week's (API-1.28), opens instead.
      const asked = this.versions.find((v) => v.id === this.versionToOpen);
      this.versionToOpen = null;
      await this.open(asked ? asked.id : this.versions[0].id);
    }
    if (current()) {
      this.loading = false;
    }
  }
  listTicket = 0;
  rereadTicket = 0;

  // ---------- versions ----------

  get openId() {
    return this.opened ? this.opened.schedule.id : null;
  }

  handleOpenVersion(event) {
    this.open(event.detail.id);
  }
  async open(scheduleId) {
    this.openTicket += 1;
    const ticket = this.openTicket;
    await this.run(
      async () => {
        const opened = await openSchedule({ scheduleId });
        if (ticket !== this.openTicket) {
          // Another version opened, or another week chosen, while this one loaded.
          return;
        }
        this.opened = opened;
        this.dayIndex = 0;
        const all = groups(opened);
        this.groupKey = all.length ? all[0].key : null;
        this.activityId = null;
        this.eventId = null;
      },
      "Couldn't open that schedule.",
      false,
      () => ticket === this.openTicket
    );
  }

  async handleRename(event) {
    const { id, name, onDone } = event.detail;
    const was = this.versions.find((v) => v.id === id);
    // The week it was for, whichever is shown when the save answers (CORE-6.39).
    const { weekId, programId } = this;
    let saved = false;
    const what = notRenamed(was && was.name);
    await this.run(
      async () => {
        await savingNow(this, renameSchedule({ scheduleId: id, name }), {
          work: `rename ${id}`,
          done: () => "Renamed.",
          failed: (e) => saveFailed(what, e)
        });
        saved = true;
        this.versions = this.versions.map((v) => {
          return v.id === id ? { ...v, name } : v;
        });
        if (this.opened && this.opened.schedule.id === id) {
          this.opened = {
            ...this.opened,
            schedule: { ...this.opened.schedule, name }
          };
        }
        this.dispatchEvent(
          new ShowToastEvent({ title: "Renamed.", variant: "success" })
        );
        // Manual Build's and Generated Schedule's Versions lists say the new name (WEEK-6.7).
        this.dispatchEvent(
          new CustomEvent("scheduleschanged", {
            detail: { weekId, programId, season: false }
          })
        );
      },
      what,
      true
    );
    onDone(saved);
  }

  // ---------- the opened version ----------

  get t() {
    return this.terms;
  }
  get openedName() {
    return this.opened.schedule.name;
  }
  /** Versions names the version on screen ("Published Oct 18, 2:40 PM"), as the mock-up's rail. */
  get versionLabel() {
    return this.opened ? this.openedName : null;
  }
  get noDaysMessage() {
    return `This ${this.t.sIn("Version")} has no days saved.`;
  }
  get hasNoDays() {
    return this.opened && this.opened.days.length === 0;
  }

  /** What its days, and its special days' and events' schedules, were saved with no room for. */
  get notPlaced() {
    const { notPlaced = [], specials } = this.opened;
    const lines = [...notPlaced, ...((specials && specials.notPlaced) || [])];
    return lines.length ? lines.map((text, key) => ({ key, text })) : null;
  }

  get viewButtons() {
    return [
      ["day", "Daily"],
      ["group", this.t.s("Group")],
      ["activity", this.t.s("Activity")]
    ].map(([key, label]) => ({
      key,
      label,
      // The chosen view is raised and said (aria-pressed), as on Manual Build.
      className:
        key === this.view
          ? "scheduler-item view-button scheduler-raised"
          : "scheduler-item view-button",
      pressed: String(key === this.view)
    }));
  }
  get isDaily() {
    return this.view === "day";
  }
  get isGroup() {
    return this.view === "group";
  }
  get isActivity() {
    return this.view === "activity";
  }
  get viewOptions() {
    return this.viewButtons.map(({ key, label }) => ({ value: key, label }));
  }
  handleView(event) {
    this.showView(event.currentTarget.dataset.view);
  }
  handleViewPicked(event) {
    this.showView(event.detail.value);
  }
  showView(view) {
    this.view = view;
    this.eventId = null;
    if (this.view !== "activity") {
      this.activityId = null;
    }
  }

  /**
   * The opened version as the views show it: each day a special day replaces is its schedule, and
   * a cell a rainy-day switch moved to its rain plan carries a raindrop before its name (issue
   * #129; on paper too, as the desktop prints what its screen shows; not in Excel, as the
   * desktop's workbook has no marks).
   */
  get shown() {
    if (
      this.shownMemo.of !== this.opened ||
      this.shownMemo.setup !== this._setup
    ) {
      this.shownMemo = {
        of: this.opened,
        setup: this._setup,
        // DIV-1.4: two groups of one name shown with their divisions.
        view: withRaindrops(
          withDivisionNames(withSpecials(this.opened), this._setup)
        )
      };
    }
    return this.shownMemo.view;
  }

  get corner() {
    return this.t.s("TimeBlock");
  }

  // Daily View
  /**
   * The days on the rail: "Fri", with a flag when a special day replaces it and a raindrop when a
   * rainy day switched cells on it, said from what is seen ("Fri, Jul 3, Visiting Day"; "Thu, Jul
   * 2, rainy day") for screen readers and under the pointer.
   */
  get dayPills() {
    return days(this.shown).map((day) => ({
      ...day,
      // Said as it is seen, "Tue", then the date (WCAG 2.5.3).
      name: [`${day.short}, ${day.sub}`, day.special, day.rain && "rainy day"]
        .filter(Boolean)
        .join(", "),
      specialText: day.special ? ` · ${day.special}` : "",
      // Under the pointer, and said as its description: the full day.
      title: [`${day.label}, ${day.sub}`, day.special, day.rain && "rainy day"]
        .filter(Boolean)
        .join(", "),
      className:
        day.index === this.dayIndex
          ? "scheduler-item pill scheduler-raised"
          : "scheduler-item pill",
      // Chosen is said to screen readers, and shown by more than colour (raised, value style).
      pressed: String(day.index === this.dayIndex)
    }));
  }
  get dayWord() {
    return "Day";
  }
  /** The days' place on the bar, held at the days' width whichever view shows (c/scheduleBar). */
  get showChoice() {
    return !!this.opened && !this.hasNoDays;
  }
  get daysClass() {
    return this.isDaily && !this.openedEvent
      ? "bar-group"
      : "bar-group bar-choice_held";
  }
  get dayPickerClass() {
    return this.isDaily && !this.openedEvent
      ? "bar-folded"
      : "bar-folded bar-choice_held";
  }
  get dayValue() {
    return String(this.dayIndex);
  }
  get dayOptions() {
    return this.dayPills.map((day) => ({
      value: String(day.index),
      label: `${day.short}${day.specialText}`
    }));
  }
  get selectedDay() {
    return this.shown.days[this.dayIndex];
  }
  get dayProblem() {
    const day = this.selectedDay;
    return day && day.problem
      ? `This day could not be read: ${day.problem}.`
      : null;
  }
  get dailyGrid() {
    return dailyGrid(this.shown, this.dayIndex, this.t);
  }
  get dailyGridLabel() {
    const day = this.dayPills.find((pill) => pill.index === this.dayIndex);
    return day ? `${day.label}${day.specialText}` : null;
  }
  handleDay(event) {
    this.showDay(Number(event.currentTarget.dataset.index));
  }
  handleDayPicked(event) {
    this.showDay(Number(event.detail.value));
  }
  showDay(index) {
    this.dayIndex = index;
    this.eventId = null;
  }

  // ---------- special days and events (ADR 0014 slice 5) ----------

  /** The special day replacing the day shown: its line under the grid, or null. */
  get specialLine() {
    const day = this.selectedDay;
    if (!day || !day.special) {
      return null;
    }
    return {
      name: day.special.name,
      kind: this.t.sFirst("SpecialDay"),
      notes: day.special.notes || ""
    };
  }
  /** A special day with no time blocks yet says so in its grid's place. */
  get noSpecialSchedule() {
    const day = this.selectedDay;
    return day && day.special && !day.problem && !day.blocks.length
      ? noScheduleYet(day.special.name)
      : null;
  }

  /** The special events on the day shown that have a schedule of their own, to open. */
  get dayEvents() {
    const plans = new Map(eventPlans(this.shown).map((e) => [e.eventId, e]));
    return eventsOn(this.selectedDay)
      .filter((item) => plans.has(item.id))
      .map((item) => {
        const name = plans.get(item.id).name;
        return { id: item.id, name, open: `View ${name}` };
      });
  }
  get hasDayEvents() {
    return this.dayEvents.length > 0;
  }
  get eventWord() {
    return this.t.sFirst("SpecialEvent");
  }
  get openedEvent() {
    if (!this.eventId || !this.isDaily) {
      return null;
    }
    return eventPlans(this.shown).find((e) => e.eventId === this.eventId);
  }
  get eventGrid() {
    const event = this.openedEvent;
    return event ? dailyGrid({ days: [event.plan] }, 0, this.t) : null;
  }
  get eventBackLabel() {
    const day = this.selectedDay;
    return `← ${day ? dayLabel(day.dateValue).label : ""}`;
  }
  /** Opening an event puts the cursor on the way back; going back, on its Open (WCAG 2.4.3). */
  handleOpenEvent(event) {
    this.eventId = event.currentTarget.dataset.event;
    this.focusAfter = { eventBack: true };
  }
  handleEventBack() {
    this.focusAfter = { event: this.eventId };
    this.eventId = null;
  }

  // Group View: the bunk is chosen on the rail, "‹ Cedar ›", as the week is.
  get groupOptions() {
    return groups(this.shown).map((grp) => ({
      label: grp.note ? `${grp.name} ${grp.note}` : grp.name,
      value: grp.key
    }));
  }
  get groupLabel() {
    return this.t.s("Group");
  }
  get showGroupPicker() {
    return this.isGroup;
  }
  /** A special day's block in a week grid: its own schedule, on the Special events screen. */
  handleOpenSpecial(event) {
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: { screen: "specialEvents", specialItemId: event.detail.opens }
      })
    );
  }

  get groupGrid() {
    return this.groupKey ? groupGrid(this.shown, this.groupKey, this.t) : null;
  }
  get groupGridLabel() {
    const grp = groups(this.shown).find((g) => g.key === this.groupKey);
    return grp ? grp.name : null;
  }
  handleGroup(event) {
    this.groupKey = event.detail.value;
  }

  // Activity View
  get catalogue() {
    return (this._setup && this._setup.activities) || [];
  }
  locationName(activityId) {
    const activity = this.catalogue.find((a) => a.Id === activityId);
    const location =
      activity &&
      ((this._setup && this._setup.locations) || []).find(
        (l) => l.Id === activity[FIELD.Activity.Location]
      );
    return location ? location.Name : null;
  }
  get activityCards() {
    return activityCards(this.shown, this.catalogue, this.t).map((card) => ({
      ...card,
      location: this.locationName(card.key)
    }));
  }
  get selectedActivity() {
    return this.activityCards.find((card) => card.key === this.activityId);
  }
  /** The activity is chosen on the rail, "‹ Swim ›"; its first choice is every activity's card. */
  get activityOptions() {
    return [
      { label: `All ${this.t.p("Activity")}`, value: ALL_ACTIVITIES },
      ...this.activityCards.map((card) => ({
        label: card.gone ? `${card.name} (removed)` : card.name,
        value: card.key
      }))
    ];
  }
  get activityValue() {
    return this.activityId || ALL_ACTIVITIES;
  }
  get activityLabel() {
    return this.t.s("Activity");
  }
  get showActivityPicker() {
    return !!this.opened && !this.hasNoDays && this.isActivity;
  }
  get activityGrid() {
    return activityGrid(this.shown, this.activityId, this.t);
  }
  get activityGridLabel() {
    const activity = this.selectedActivity;
    return activity ? activity.name : null;
  }
  /**
   * Opening an activity from its card puts the cursor on the rail's choice that now names it,
   * where the arrows and All activities are (WCAG 2.4.3): the card it came from is gone.
   */
  handleActivity(event) {
    this.activityId = event.currentTarget.dataset.key;
    this.focusAfter = { picker: true };
  }
  handleActivityPick(event) {
    const value = event.detail.value;
    this.activityId = value === ALL_ACTIVITIES ? null : value;
  }

  // ---------- getting it out: Excel and print ----------

  /** Nothing to get out: no version open, or one with no days, or the page is busy. */
  get cannotGetOut() {
    return !this.opened || this.hasNoDays || this.busy;
  }
  /** The version's name on each printed page (c-schedule-out). */
  get printVersion() {
    return this.opened ? this.opened.schedule.name : "";
  }
  handleOutFailed(event) {
    this.error = event.detail.message;
  }

  /**
   * Tells the page the program, week and version shown when one changes, so a reload comes back
   * to them (Greg 2026-11-12). Fires: weekstate { programId, weekId, scheduleId }.
   */
  tellWeekState() {
    const place = {
      programId: this.programId || null,
      weekId: this.weekId || null,
      scheduleId: this.opened ? this.opened.schedule.id : null
    };
    const told = JSON.stringify(place);
    if (told === this.weekStateTold) {
      return;
    }
    this.weekStateTold = told;
    this.dispatchEvent(new CustomEvent("weekstate", { detail: place }));
  }

  disconnectedCallback() {
    this.barFit.stop();
  }

  renderedCallback() {
    const bar = this.template.querySelector('[data-id="rail"]');
    this.barFit.watch(
      bar,
      [
        this.showChoice && this.dayPills.map((day) => day.short),
        this.viewButtons.map((button) => button.label),
        this.versionLabel,
        bar.childElementCount
      ].join()
    );
    this.tellWeekState();
    if (!this.focusAfter) {
      return;
    }
    const { picker, eventBack, event } = this.focusAfter;
    this.focusAfter = null;
    let target;
    if (picker) {
      target = this.template.querySelector('[data-id="activity-picker"]');
    } else if (eventBack) {
      target = this.template.querySelector('[data-id="event-back"]');
    } else if (event) {
      target = [...this.template.querySelectorAll("[data-event]")].find(
        (el) => el.dataset.event === event
      );
    }
    if (target) {
      target.focus();
    }
  }

  // ---------- empty states ----------

  /** The empty state's title (desktop: a title only, the same on every screen). */
  get emptyMessage() {
    const t = this.t;
    if (!this.programId) {
      return `No ${t.pIn("Program")} yet`;
    }
    if (!this.weekId) {
      return `No ${t.pIn("Week")} yet`;
    }
    if (this.versions.length === 0) {
      return `Nothing saved for ${this.weekName} yet`;
    }
    return "Nothing open yet";
  }

  // ---------- helpers ----------

  get busy() {
    return this.pending > 0;
  }

  /**
   * The screen opened again from the menu (CampSetup), or a version of a week kept, renamed or
   * deleted on another screen ({ weekId, programId }, WEEK-6.7): the week's versions read again,
   * so they show without a reload (word walk W6), the one open staying open while it is still
   * there. A change to another week is not this one's; while a read or rename is on its way, it
   * is read once that is done.
   */
  @api
  readAgain(changed) {
    const { weekId, programId } = changed || {};
    if (
      !this.canChoose ||
      (weekId && weekId !== this.weekId) ||
      (programId && programId !== this.programId)
    ) {
      return;
    }
    if (this.busy) {
      this.readWhenDone = true;
      return;
    }
    this.readWhenDone = false;
    if (this.loadedFor !== `${this.programId}|${this.weekId}`) {
      // The week's list never came: read it as on choosing the week.
      this.versionToOpen = this.openId;
      this.loadedFor = null;
      this.loadVersions();
      return;
    }
    this.readListAgain();
  }

  /**
   * The week's versions read again in place: the list and the version open stay on screen
   * meanwhile. The one open stays as it is while it is still there unchanged; one changed is
   * read again, and one gone gives way to the newest. A version opened meanwhile is left open.
   */
  async readListAgain() {
    const list = this.listTicket;
    const reread = ++this.rereadTicket;
    const current = () =>
      list === this.listTicket && reread === this.rereadTicket;
    const ticket = this.openTicket;
    let versions = null;
    await this.run(
      async () => {
        versions =
          (await getVersions({
            programId: this.programId,
            weekId: this.weekId
          })) || [];
      },
      "Couldn't open the saved schedules.",
      false,
      current
    );
    if (!versions || !current()) {
      return;
    }
    this.versions = versions;
    if (ticket !== this.openTicket) {
      return;
    }
    const open = this.opened && this.opened.schedule;
    const row = open && versions.find((v) => v.id === open.id);
    if (row && sameVersion(row, open)) {
      return;
    }
    if (versions.length) {
      await this.open(row ? row.id : versions[0].id);
    } else {
      this.opened = null;
    }
  }

  /** The screen was left (CampSetup): its floating refusal was about that visit, so it goes. */
  @api
  leave() {
    this.error = null;
  }

  /** The floating refusal is put away (the next change takes it away too). */
  handleCloseError() {
    closeRefusal(this, () =>
      this.template.querySelector("lightning-combobox, button:not([disabled])")
    );
  }

  /**
   * Runs a server call; if it fails, says what didn't happen (what), then why; for a save (save),
   * only when that is known, otherwise that Shoresh can't tell (CORE-6.25). Returns whether it
   * worked. A failure of a read that a later one has replaced (current() says no) is not shown
   * over the later one's screen (CORE-6.39).
   */
  async run(
    work,
    what = "That didn't go through.",
    save = false,
    current = () => true
  ) {
    this.pending += 1;
    this.error = null;
    try {
      await work();
      return true;
    } catch (e) {
      if (current()) {
        this.error = save ? saveFailed(what, e) : failed(what, e);
      }
      return false;
    } finally {
      this.pending -= 1;
      // A change on another screen came while this was on its way (WEEK-6.7).
      if (!this.busy && this.readWhenDone) {
        this.readAgain();
      }
    }
  }
}
