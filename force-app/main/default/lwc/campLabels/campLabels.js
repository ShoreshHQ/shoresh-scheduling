import { LightningElement, api } from "lwc";
import getLabels from "@salesforce/apex/SeasonSetupController.getLabels";
import saveCampLabels from "@salesforce/apex/SeasonSetupController.saveCampLabels";
import campWordsBlockedReason from "@salesforce/apex/SeasonSetupController.campWordsBlockedReason";
import {
  closeRefusal,
  failed,
  floatRefusal,
  saveRefusedBecause,
  doneButUnshown
} from "c/errors";
import { sendSave } from "c/saveSender";
import { leftField } from "c/savedMark";
import { guessPlural, UNSHOWN_TERMS } from "c/terms";

const NOT_SAVED = "Camp Words not saved.";

// The words in sections, as the menu groups the screens (camp-words-b): each standard word's
// term, in the server's glossary order inside its section. A term not listed goes in the last.
const SECTIONS = [
  {
    key: "camp",
    title: "Camp",
    terms: [
      "Season",
      "Week",
      "Program",
      "Division",
      "Group",
      "Availability",
      "TimeBlock",
      "Location",
      "LocationType",
      "Camper",
      "StaffMember"
    ]
  },
  {
    key: "activities",
    title: "Activities",
    terms: [
      "Activity",
      "Length",
      "TimesPerWeek",
      "GroupsThatFit",
      "GroupsAtOnce",
      "FixedActivity",
      "RecurringActivity",
      "SpecialDay",
      "SpecialEvent",
      "Station",
      "Trip",
      "RainyDay",
      "RainPlan"
    ]
  },
  {
    key: "electives",
    title: "Electives",
    terms: ["Elective", "ElectiveSet", "Seats", "MinimumToRun", "LinkedChoice"]
  },
  { key: "schedules", title: "Schedules", terms: [] }
];
const SECTION_OF = new Map(
  SECTIONS.flatMap((section) => section.terms.map((term) => [term, section]))
);
const LAST = SECTIONS[SECTIONS.length - 1];

/** "TimeBlock" -> "Time block". */
function standardWord(term) {
  const words = (term || "").replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0) + words.slice(1).toLowerCase();
}

/** A word as the server shows it, "Bunk / Bunks": what a save says was seen (CORE-6.26). */
function shownOf(row) {
  return `${row.singular} / ${row.plural}`;
}

/** One word as the server takes it: a plural not typed is the guess; the standard word is blank. */
function wordOf(row) {
  // A plural typed beside the standard word keeps the standard word with it.
  const plural = row.plural.trim();
  const singular = row.singular.trim() || (plural ? row.modelSingular : "");
  return {
    singular,
    plural: singular
      ? plural || guessPlural(singular, row.modelSingular, row.modelPlural)
      : ""
  };
}

function keyOf(word) {
  return `${word.singular}\u0000${word.plural}`;
}

/**
 * A word as the server holds it, for the screen: the box empty for the standard word, a saved
 * plural the guess would give shown as the guess; what it showed (seen), and what saving it
 * unchanged would send (base), so only a word changed on screen is sent.
 */
function rowOf(row) {
  const singular = row.isCustom ? row.singular || "" : "";
  // A saved plural the guess would give is shown as the guess, so it follows the word.
  const guessed = guessPlural(singular, row.modelSingular, row.modelPlural);
  const plural =
    row.isCustom && row.plural && row.plural !== guessed ? row.plural : "";
  const result = {
    term: row.term,
    // The server always names the standard words; the term itself only stands in.
    modelSingular: row.modelSingular || standardWord(row.term),
    // An empty box shows the word the screens use: the standard one, or the camp word
    // it follows (CORE-1.34: "Chug" for Elective set once Elective is "Chug").
    shown:
      (!row.isCustom && row.singular) ||
      row.modelSingular ||
      standardWord(row.term),
    modelPlural: row.modelPlural || "",
    singular,
    plural,
    seen: shownOf(row)
  };
  result.base = keyOf(wordOf(result));
  return result;
}

/**
 * The camp's own words for each term (decision 0006), one box per word (wiki decision 56,
 * camp-words-b): the standard word quiet in the box until the camp types its own; beside a word
 * of the camp's own, its plural, guessed (Bunk -> Bunks) and typed over where the guess is wrong
 * (Chug -> Chugim). A plural typed stays, even when the word changes after.
 *
 * Saved as you go, like the setup tables (ADR 0011, decision 26 (4)): a word is saved when the
 * director leaves its box (or presses Enter), one save at a time, each with the words changed on
 * screen then, a guessed plural sent as guessed, and each with what it showed (CORE-6.27): a
 * word someone else changed since is refused, saying what it is now. The rail says how many words are the camp's
 * own and shows "Saved" quietly; a refusal shows under the box that was left, with the typing
 * kept. There is no Save button.
 *
 * Fires: saved (after each save); failed { message } (a save refused).
 * @api focusHeading(): the cursor to the screen's heading.
 */
export default class CampLabels extends LightningElement {
  @api campId;
  @api campName;

  // Each term: { term, modelSingular, modelPlural, singular (the camp's word, "" for the
  // standard one), plural (typed, "" for the guess), seen (the word as the server last showed
  // it), base (what it would send unchanged) }.
  rows = [];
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
  blockedReason;
  loaded = false;
  // Something typed and not sent yet.
  dirty = false;
  // Saves go one at a time, in order.
  saves = Promise.resolve();
  // Words refused because someone else changed them since: each goes again only when its own box
  // is left again, never because another box was left (CORE-6.27, as the season box).
  held = new Set();
  // What the refusal that held them said (it names each word and what it is now).
  heldMessage = null;
  // Why the last save was refused, under the box that was left: { term, field, message }.
  fieldError = null;

  connectedCallback() {
    this.load();
  }

  async load() {
    try {
      const [labels, blockedReason] = await Promise.all([
        getLabels({ campId: this.campId }),
        campWordsBlockedReason({ campId: this.campId })
      ]);
      this.blockedReason = blockedReason;
      this.loaded = true;
      const unshown = new Set(UNSHOWN_TERMS);
      this.rows = labels.filter((row) => !unshown.has(row.term)).map(rowOf);
    } catch (e) {
      this.error = failed("Couldn't open the camp words.", e);
    }
  }

  get readOnly() {
    return this.loaded && !!this.blockedReason;
  }

  /** How many words are the camp's own, for the rail ("4 changed"); no line at 0 (CORE-6.13). */
  get changedCount() {
    return this.rows.filter((row) => row.singular.trim()).length;
  }

  /** The rows as shown, in sections, each with its guess and any refusal under its boxes. */
  get sections() {
    const at = this.fieldError;
    const errorFor = (row, field) => {
      const here = !!at && at.term === row.term && at.field === field;
      return here ? at.message : null;
    };
    const bySection = new Map(SECTIONS.map((section) => [section.key, []]));
    this.rows.forEach((row) => {
      const own = !!row.singular.trim();
      // Every word's plural can be seen and set (word walk W1): the standard plural until the
      // camp types its own word, then the guess from it.
      const guess = own
        ? guessPlural(row.singular, row.modelSingular, row.modelPlural)
        : row.modelPlural;
      const section = SECTION_OF.get(row.term) || LAST;
      bySection.get(section.key).push({
        ...row,
        own,
        guess,
        singularClass: own ? "word-box word-box_own" : "word-box",
        pluralClass: row.plural.trim()
          ? "plural-box plural-box_typed"
          : "plural-box",
        pluralLabel:
          row.modelPlural && row.modelPlural !== row.modelSingular
            ? row.modelPlural
            : `${row.modelSingular}, more than one`,
        singularError: errorFor(row, "singular"),
        pluralError: errorFor(row, "plural")
      });
    });
    return SECTIONS.map((section) => ({
      key: section.key,
      title: section.title,
      rows: bySection.get(section.key)
    })).filter((section) => section.rows.length > 0);
  }

  /** The screen was left (CampSetup): its floating refusal was about that visit, so it goes. */
  @api
  leave() {
    this.error = null;
  }

  /** The floating refusal is put away (the next change takes it away too). */
  handleCloseError() {
    closeRefusal(this, () => this.template.querySelector("[data-heading]"));
  }

  @api
  focusHeading() {
    const heading = this.template.querySelector("[data-heading]");
    if (heading) {
      heading.focus();
    }
  }

  handleChange(event) {
    const { term, field } = event.target.dataset;
    const value = event.target.value;
    this.rows = this.rows.map((row) => {
      if (row.term !== term) {
        return row;
      }
      // Back to the standard word: its plural goes with it.
      return field === "singular" && !value.trim()
        ? { ...row, singular: value, plural: "" }
        : { ...row, [field]: value };
    });
    this.dirty = true;
    if (
      this.fieldError &&
      this.fieldError.term === term &&
      this.fieldError.field === field
    ) {
      this.fieldError = null;
    }
    const mark = this.template.querySelector('[data-id="saved-mark"]');
    if (mark) {
      mark.clear();
    }
  }

  handleLeave(event) {
    if (leftField(event)) {
      this.save(event.currentTarget.dataset);
    }
  }

  handleKey(event) {
    if (event.key === "Enter") {
      this.save(event.currentTarget.dataset);
    }
  }

  /** What went was saved: its refusal no longer stands; a held word's still does. */
  wordsSaved() {
    // Nothing says Saved while one waits.
    if (!this.fieldError || !this.held.has(this.fieldError.term)) {
      // A word still held keeps the refusal said, under it, until it goes again.
      const still = [...this.held][0];
      this.fieldError = still
        ? { term: still, field: "singular", message: this.heldMessage }
        : null;
    }
    const mark = this.template.querySelector('[data-id="saved-mark"]');
    if (mark && !this.held.size) {
      mark.saved();
    }
    this.dispatchEvent(
      new CustomEvent("saved", { detail: { waits: this.held.size > 0 } })
    );
  }

  /**
   * The words as typed when the box was left (typed: term -> word) that differ from what the
   * server last showed, each with what it showed (seen, CORE-6.26), read when the save's turn
   * comes, so a save never compares with what an earlier one of its own replaced. A word not changed is never sent, so a change someone else (or the
   * AI) made to it stays (CORE-6.27).
   */
  changedWords(typed) {
    return this.rows
      .filter((row) => keyOf(typed.get(row.term)) !== row.base)
      .map((row) => ({
        term: row.term,
        ...typed.get(row.term),
        seen: row.seen
      }));
  }

  /**
   * The camp's words as the server holds them now (a save's answer, or read again after a
   * refusal). A word left as it was, or as it was just sent, shows the server's; one typed since
   * keeps its typing, now compared with what the server holds. The server finds each word's
   * record itself, so the screen keeps none (CORE-1.37).
   */
  takeNow(labels, sent) {
    const now = new Map((labels || []).map((row) => [row.term, row]));
    const sentKeys = new Map(sent.map((word) => [word.term, keyOf(word)]));
    this.rows = this.rows.map((row) => {
      if (!now.has(row.term)) {
        return row;
      }
      const fresh = rowOf(now.get(row.term));
      const typed = keyOf(wordOf(row));
      if (typed === row.base || typed === sentKeys.get(row.term)) {
        return fresh;
      }
      return { ...row, seen: fresh.seen, base: fresh.base, shown: fresh.shown };
    });
  }

  /** Sends the words changed, after any save still under way. */
  save({ term, field }) {
    // A word held after a refusal goes when its own box is left, typed in again or not.
    const goesAgain = this.held.has(term);
    if ((!this.dirty && !goesAgain) || this.readOnly || !this.loaded) {
      return this.saves;
    }
    this.dirty = false;
    // The words as they were when the box was left.
    const typed = new Map(this.rows.map((row) => [row.term, wordOf(row)]));
    this.saves = this.saves.then(async () => {
      // What is held is decided now, after any refusal before it was said: a word held when its
      // own box was left goes again; one refused since (the director hasn't seen why) stays held.
      if (goesAgain) {
        this.held.delete(term);
      }
      const labels = this.changedWords(typed).filter(
        (word) => !this.held.has(word.term)
      );
      if (!labels.length) {
        return;
      }
      // The words as they are now, read again: what someone else changed shows, and the typing
      // stays to save again, now over what was said (never stuck on what the screen read first).
      const readNow = async () =>
        this.takeNow(await getLabels({ campId: this.campId }), []);
      // Changed by someone else, it says what the word is now (CORE-6.27); with no answer the
      // words may have been saved (CORE-6.25).
      const notSaved = async (e, read) => {
        // Still to save: the next box left sends it again. An earlier save's Saved goes with it.
        this.dirty = true;
        const mark = this.template.querySelector('[data-id="saved-mark"]');
        if (mark) {
          mark.clear();
        }
        const message = saveRefusedBecause(NOT_SAVED, e, {
          whether: "the camp words were saved"
        });
        this.fieldError = { term, field, message };
        // The setup page says it at the top too if this screen is no longer showing.
        this.dispatchEvent(new CustomEvent("failed", { detail: { message } }));
        // Not read: the next save is compared with what was read before, and says so again.
        if (!(await read).ok) {
          return;
        }
        // A word that now shows something else was changed by someone else: held until its own
        // box is left again.
        const nowSeen = new Map(this.rows.map((row) => [row.term, row.seen]));
        const changed = labels.filter(
          (word) => nowSeen.get(word.term) !== word.seen
        );
        changed.forEach((word) => this.held.add(word.term));
        if (changed.length) {
          this.heldMessage = message;
          // Said under the word someone else changed, not the box that was left, so it stays
          // until that word goes again (another word's save never takes it away).
          this.fieldError = {
            term: changed[0].term,
            field: "singular",
            message
          };
        }
      };
      await sendSave(
        {
          save: () => saveCampLabels({ campId: this.campId, labels }),
          // The save's own answer is the words as they are now.
          answered: (now) => this.takeNow(now, labels),
          answerShows: true,
          readAgain: readNow,
          // "Saved" is said by the saved mark (doneUnshown above); the cursor stays in the box the
          // director moved to.
          onceShown: { say: () => {}, focus: () => {} },
          fallback: {
            notDone: NOT_SAVED,
            show: (message) => {
              this.fieldError = { term, field, message };
            }
          }
        },
        {
          saved: () => this.wordsSaved(),
          // Done (CORE-6.44): nothing is left to send again, and no refusal sits under the box.
          doneUnshown: async ({ error, read }) => {
            if ((await read).ok) {
              this.wordsSaved();
            } else {
              this.fieldError = {
                term,
                field,
                message: doneButUnshown(error)
              };
            }
          },
          cantTell: ({ error, read }) => notSaved(error, read),
          refused: ({ error }) =>
            notSaved(
              error,
              readNow().then(
                () => ({ ok: true }),
                () => ({ ok: false })
              )
            )
        }
      );
    });
    return this.saves;
  }

  /** ‹ Roots on this screen's rail: said again to the page, which goes home (repo ADR 0020). */
  handleBackToRoots(event) {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent("backtoroots", { bubbles: true }));
  }
}
