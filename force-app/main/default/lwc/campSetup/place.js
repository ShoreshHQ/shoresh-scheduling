/**
 * Where Camp Setup is: the camp and season open now, and what has been asked for them (CORE-6.39).
 *
 * Every pick of a camp or season and every link goes through goTo, which moves the place on and
 * clears everything that belonged to the season left. Whatever answers later (a read, a save, a
 * question about to open) took now() when it began, and asks it before it shows or does anything.
 *
 * The page (c/campSetup) is handed in. Read: campId, seasonId, template, mode. Set: everything
 * leaveSeason clears. Called: endTravel().
 */
import { floatRefusal } from "c/errors";
import { STILL_SAVING } from "c/savingNow";
import { focusedElement } from "./setupSaves";

// Messages told so far: each one's key.
let told = 0;

/** What is still not made once this work is done again. */
function withoutWork(undone, work) {
  const again = new Set([].concat(work));
  return undone
    .map((one) => ({ ...one, works: one.works.filter((w) => !again.has(w)) }))
    .filter((one) => one.works.length);
}

// The keys that open a picker.
const OPENS_PICKER = new Set(["Enter", " ", "ArrowDown", "ArrowUp"]);

export class Place {
  // Moved on by every visit to a season, and to a camp: season 1, then 2, then 1 is three.
  visit = 0;
  campVisit = 0;
  // What is being read, by name -> { number, answer }: the latest one asked for.
  reads = new Map();
  camps = 0;

  constructor(page) {
    this.page = page;
  }

  /**
   * The place now, to ask about later. isHere: still this visit, nothing picked since. Two ask
   * only which record is open, whichever visit: isCamp and isSeason, for what a save changed.
   */
  now() {
    const { page, visit, campVisit } = this;
    const { campId, seasonId } = page;
    return {
      seasonId,
      isHere: () => visit === this.visit,
      isCampVisit: () => campVisit === this.campVisit,
      isCamp: () => campId === page.campId,
      isSeason: () => isCampSeason(page, campId, seasonId)
    };
  }

  /**
   * Reads something the page shows (what: its name): ask() gets it, show(answer) puts it on the
   * page, only while it belongs there (the same visit, or as belongs says). Asked for again
   * meanwhile, the later answer is the one shown, and waited for. A failure is thrown only when it
   * is the latest's and still belongs.
   */
  read(what, ask, show, belongs = this.now().isHere) {
    const mine = { answer: null };
    this.reads.set(what, mine);
    mine.answer = (async () => {
      let answer;
      let failure = null;
      try {
        answer = await ask();
      } catch (e) {
        failure = { e };
      }
      if (!belongs()) {
        return;
      }
      const latest = this.reads.get(what);
      if (latest !== mine) {
        await latest.answer;
        return;
      }
      if (failure) {
        throw failure.e;
      }
      show(answer);
    })();
    return mine.answer;
  }

  /** A camp being opened: whether it is still the one to open (nothing picked or opened since). */
  opening() {
    this.camps += 1;
    const asked = this.camps;
    const { isHere } = this.now();
    return () => isHere() && asked === this.camps;
  }
}

function isCampSeason(page, campId, seasonId) {
  return !!seasonId && campId === page.campId && seasonId === page.seasonId;
}

/** Opens another camp or season: the one left goes from the page at once, with all that was its. */
export function goTo(page, campId, seasonId) {
  const { place } = page;
  const anotherCamp = campId !== page.campId;
  place.visit += 1;
  place.campVisit += anotherCamp ? 1 : 0;
  leaveSeason(page);
  if (anotherCamp) {
    page.seasons = [];
    page.termLabels = [];
  }
  page.campId = campId;
  page.seasonId = seasonId;
}

/** The question on the page, unanswered: its words. */
function questionOpen(page) {
  if (page.ask) {
    return page.ask.heading;
  }
  return page.sameLocation && !page.merging ? page.labels.sameLocation : null;
}

/** Everything that belongs to the season left, in one place: a new one is added here. */
function leaveSeason(page) {
  const held = focusedElement();
  page.endTravel();
  // The season's tables and screens, and what each of them said.
  page.setup = null;
  page.readingTicket = null;
  page.setupStates = {};
  page.weekStates = {};
  page.importing = {};
  // Questions, answered no, and the acts that waited on them.
  const answer = page.answerAsk;
  const asked = questionOpen(page);
  if (asked) {
    page.leftSaid = `"${asked}" was closed: another season is open now.`;
  }
  page.ask = null;
  page.answerAsk = null;
  page.focusBack = null;
  page.deleting = false;
  page.sameLocation = null;
  page.sameLocationError = null;
  page.merging = false;
  // Undo offers and notes.
  page.weeksFollowed = null;
  page.seededNote = "";
  // Open details.
  page.activityDetailsFor = null;
  page.specialDetailsFor = null;
  page.specialScheduleFor = null;
  page.specialScheduleChanged = false;
  page.electiveDetailsFor = null;
  // Forms.
  page.newSeason = {};
  page.formSent = null;
  page.seasonForm = {};
  page.seasonDirty = new Set();
  page.seasonSending = new Map();
  page.seasonSeen = new Map();
  page.seasonErrors = {};
  if (page.mode === "newSeason" || page.mode === "copy") {
    page.mode = "screens";
  }
  // Where a link, a reload or a card was still bringing the page.
  page.schedulesOpening = null;
  page.choicesOpening = null;
  page.seatsOpening = null;
  page.placeToRestore = null;
  page.weekToRestore = null;
  page.weekToFocus = null;
  page.handOrigin = null;
  page.previewOpened = true;
  if (answer) {
    answer(false);
  }
  keepCursor(page, held);
}

/**
 * The cursor was in something that went (a question, a table): on the season's picker, else the
 * camp's, never the top of the page (WCAG 2.4.3).
 */
function keepCursor(page, held) {
  if (!held || held === document.body) {
    return;
  }
  Promise.resolve().then(() => {
    if (held.isConnected || focusedElement() !== document.body) {
      return;
    }
    const picker =
      page.template.querySelector('[data-id="season-picker"]') ||
      page.template.querySelector('[data-id="camp-picker"]');
    if (picker) {
      picker.focus();
    } else {
      page.focusHeading();
    }
  });
}

/**
 * What Camp Setup says of the person's own changes, and its pickers held while one is saved
 * (CORE-6.39), written here so the page's own file stays under Salesforce's size limit. The page
 * keeps the fields: floatingError, undone, formSent, isAbove, saves, heldAsked.
 */
export const SaysAndHolds = (Base) =>
  class extends Base {
    get error() {
      return this.floatingError;
    }
    set error(message) {
      if (message) {
        floatRefusal(this, message, this.hasRefusals);
        this.isAbove = false;
      }
      this.floatingError = message || null;
      this.letGo();
    }
    /**
     * The person's own change that wasn't made. work: exactly which (this row's field, this list,
     * this file), one name or several, so only doing that again takes the message away.
     */
    tellUndone(work, said) {
      floatRefusal(this, said, this.hasRefusals);
      this.isAbove = false;
      told += 1;
      const named = [].concat(work);
      this.undone = [
        ...withoutWork(this.undone, work),
        // Work with no name of its own is never done again: only Close takes it away.
        { key: `told-${told}`, works: named.length ? named : [told], said }
      ];
    }
    /** This work is being done again: a message goes once all it was about is. */
    workAgain(work) {
      if (this.undone.length) {
        this.undone = withoutWork(this.undone, work);
        this.letGo();
      }
    }
    /** A form being sent: the same form sent before with something else typed is done again too. */
    formAgain(work) {
      if (this.formSent) {
        this.workAgain(this.formSent);
      }
      this.formSent = work;
    }
    /** Another component's refusal is newer (c/errors): only the changes not made stay, above it. */
    makeWay() {
      this.floatingError = null;
      this.isAbove = this.hasRefusals;
    }
    letGo() {
      if (!this.hasRefusals) {
        floatRefusal(this, null);
        this.isAbove = false;
      }
    }
    get refusals() {
      return this.floatingError
        ? [...this.undone, { key: "error", said: this.floatingError }]
        : this.undone;
    }
    /** Work on a week or special schedule failed once it was being left: told here (CORE-6.40). */
    handleLeftProblem(event) {
      // Each is a work of its own: none replaces another, and only Close takes it away.
      this.tellUndone(`left ${told}`, event.detail.message);
    }
    get hasRefusals() {
      return this.refusals.length > 0;
    }
    get refusalClass() {
      return `scheduler-refusal_float${this.isAbove || this.heldSaid ? " refusal_above" : ""}`;
    }

    // ---------- the pickers held while a save is running (CORE-6.39) ----------

    get pickersHeld() {
      return this.saves > 0;
    }
    get heldSaid() {
      if (!this.pickersHeld || !this.heldAsked) {
        return null;
      }
      // A space more or fewer each time, so the same words are read out again. Three lengths: a
      // press and the pick it makes count as two, and must still differ from what was there.
      return STILL_SAVING + "\u00a0".repeat((this.heldAsked - 1) % 3);
    }
    /** Why the pickers wait, as each one's description. */
    get heldWhy() {
      return STILL_SAVING;
    }
    get heldBy() {
      return this.pickersHeld ? "held-why" : null;
    }
    /**
     * A picker pressed while it waits: why, said again each time. lightning-combobox can't be kept
     * from opening without being disabled, which would drop the cursor; what is picked in it is put
     * back (heldForSave).
     */
    handlePickerPress() {
      if (this.pickersHeld) {
        this.heldAsked += 1;
      }
    }
    handlePickerKey(event) {
      if (OPENS_PICKER.has(event.key)) {
        this.handlePickerPress();
      }
    }
    get campPickTitle() {
      return this.pickersHeld ? STILL_SAVING : this.campName;
    }
    get seasonPickTitle() {
      return this.pickersHeld ? STILL_SAVING : this.seasonName;
    }
    get pickClass() {
      return `head-pick herecomesthe-row herecomesthe-row_name${this.pickersHeld ? " head-pick_held" : ""}`;
    }

    /** A save begins: the pickers wait. Gives back what lets them go, once. */
    holdPickers() {
      this.saves += 1;
      let held = true;
      return () => {
        if (held) {
          held = false;
          this.saves -= 1;
          this.heldAsked = this.saves > 0 ? this.heldAsked : 0;
        }
      };
    }

    /**
     * A save on a screen inside the page (c/savingNow): the pickers are held until it is answered.
     * The screen says how it went; gone by then, the page does, and reads what it changed. Heard on
     * the layout for them all, and on the screens that work something out before they save (a build,
     * seats, a publish) themselves: one that has gone by then is no longer inside the layout.
     */
    async handleSaving(event) {
      event.stopPropagation();
      const {
        save,
        isShown,
        work,
        done,
        failed: notDone,
        refused
      } = event.detail;
      this.workAgain(work);
      const from = this.place.now();
      const release = this.holdPickers();
      let result;
      try {
        result = await save;
      } catch (e) {
        if (!isShown() && this.isConnected) {
          this.tellUndone(work, notDone(e));
        }
        return;
      } finally {
        release();
      }
      // The page itself may have closed meanwhile, with its screens.
      if (isShown() || !this.isConnected) {
        return;
      }
      const why = refused(result);
      if (why) {
        this.tellUndone(work, why);
      } else {
        this.toast(done(result));
      }
      await this.run(async (saved) => {
        saved();
        await this.seasonsChanged(from, () => this.readSaved(from));
        // What the screen would have told the others (WEEK-6.7): the versions they list.
        if (from.isSeason()) {
          this.tellVersions({});
        }
      });
    }

    /** Whether a pick has to wait: the picker keeps the cursor and what it showed, and it is said. */
    heldForSave(picker, shown) {
      if (!this.pickersHeld) {
        return false;
      }
      this.heldAsked += 1;
      if (picker) {
        picker.value = shown;
      }
      return true;
    }
  };
