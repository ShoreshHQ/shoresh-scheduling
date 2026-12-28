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
import { focusedElement } from "./setupSaves";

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
