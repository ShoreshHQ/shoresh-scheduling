import { LightningElement, api } from "lwc";
import previewCopy from "@salesforce/apex/SeasonSetupController.previewCopy";
import copySeason from "@salesforce/apex/SeasonSetupController.copySeason";
import { suggestedCopyName, suggestedCopyStart } from "c/setupRules";
import { failed, saveFailed } from "c/errors";
import { electiveSeatsTitle } from "c/terms";
import { FIELD } from "c/schema";
import { savingNow, wholeRequest } from "c/savingNow";
import { numberedDay } from "c/dayNames";
import { dayLabel } from "c/scheduleViews";

/** "Day 1, Jun 29" in a numbered-days season (WEEK-1.7). */
function shortDate(value) {
  const { short, sub } = dayLabel(value);
  return `${short}, ${sub}`;
}

/** "Day 1, June 29, 2026" in a numbered-days season (WEEK-1.7). */
function longDate(value) {
  const date = new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC"
  });
  return `${numberedDay(value)}, ${date}`;
}

/**
 * Copy season, a page of its own (wiki decision 56, copy-season-a): the new season's name and
 * first day; the weeks drawn twice, last season's faint over the new ones, so the dates can be
 * seen to move; then what comes along and what stays behind. A first day on another weekday is
 * marked and said ("2027 started on a Sunday"), never refused. The button names the result
 * ("Copy to 2028"). The original season is never changed.
 *
 * What comes along is what SeasonCopier copies (setup belongs to a season, ADR 0018 choice 10
 * for electives); what stays behind belongs to the summer it happened in (ADR 0014 choice 2,
 * ADR 0018 choice 10, decision 56).
 * Fires: copied { seasonId }, cancel, saving (c/savingNow).
 */
export default class CopySeason extends LightningElement {
  /** The season being copied: its Id, Name, and start and end dates. */
  @api season;
  @api terms;

  newName;
  newStart;
  preview;
  error;
  busy = false;

  focused = false;

  connectedCallback() {
    const start = this.season[FIELD.Season.StartDate];
    this.newStart = suggestedCopyStart(start);
    this.newName = suggestedCopyName(this.season.Name, start, this.newStart);
    this.loadPreview();
  }

  /** Opened: the cursor goes to its heading, where the copy starts (WCAG 2.4.3). */
  renderedCallback() {
    if (!this.focused) {
      const title = this.template.querySelector('[data-id="copy-title"]');
      if (title) {
        this.focused = true;
        title.focus();
      }
    }
  }

  get trimmedName() {
    return (this.newName || "").trim();
  }

  get labels() {
    const t = this.terms;
    return {
      title: `Copy ${t.sIn("Season")}`,
      // Read as one: the page draws the two apart.
      titleName: `Copy ${t.sIn("Season")} ${this.season.Name}`,
      name: `New ${t.sIn("Season")}`,
      start: "First day",
      // A field's refusal names the field (word walk W4).
      nameMissing: `New ${t.sIn("Season")}: needed.`,
      startMissing: "First day: needed.",
      startBad: "First day: not a date.",
      weeks: `${t.p("Week")} in ${this.season.Name} and in the new ${t.sIn("Season")}`,
      // The button names the result.
      copy: this.trimmedName
        ? `Copy to ${this.trimmedName}`
        : `Copy ${t.sIn("Season")}`,
      comesAlong: "Comes Along",
      staysBehind: `Stays in ${this.season.Name}`
    };
  }

  /** What the copy brings, in the camp's words (SeasonCopier, ElectiveCopier). */
  get comesAlong() {
    const t = this.terms;
    return [
      t.p("Week"),
      t.p("Program"),
      t.p("Division"),
      t.p("Group"),
      t.p("TimeBlock"),
      t.p("Location"),
      t.p("Activity"),
      t.p("FixedActivity"),
      t.p("RecurringActivity"),
      t.p("ElectiveSet")
    ].map((label) => ({ key: label, label }));
  }

  /**
   * What stays with this season: its schedules and saved versions, its special days and events
   * (ADR 0014 choice 2), its elective seats and the campers' choices (ADR 0018 choice 10).
   */
  get staysBehind() {
    const t = this.terms;
    return [
      "Schedules",
      t.p("Version"),
      t.p("SpecialDay"),
      t.p("SpecialEvent"),
      electiveSeatsTitle(t),
      `${t.s("Camper")} choices`
    ].map((label) => ({ key: label, label }));
  }

  /** "2027 started on a Sunday": only when the new first day is another weekday. */
  get weekdayNote() {
    if (!this.preview || !this.preview.weekdaysChange) {
      return null;
    }
    const article = this.season[FIELD.Season.NumberedDays] ? "" : "a ";
    return `${this.season.Name} started on ${article}${this.preview.oldWeekday}`;
  }

  get previewWeeks() {
    return ((this.preview && this.preview.weeks) || []).map((w, i) => ({
      key: `w${i}`,
      ...w,
      oldDayDate: this.numbered ? shortDate(w.oldStartDate) : null,
      dayDate: this.numbered ? shortDate(w.startDate) : null
    }));
  }

  get hasPreviewWeeks() {
    return this.previewWeeks.length > 0;
  }

  /** The season says its days by number: dates carry the number, not the weekday. */
  get numbered() {
    return !!this.preview && numberedDay(this.preview.startDate) !== null;
  }
  get startDateWords() {
    return this.numbered ? longDate(this.preview.startDate) : null;
  }
  get endDateWords() {
    return this.numbered ? longDate(this.preview.endDate) : null;
  }

  /** A season without weeks: its new dates in words instead. */
  get showDates() {
    return !!this.preview && !this.hasPreviewWeeks;
  }

  /** One column per week, each as wide as the page allows. */
  get weeksStyle() {
    return `--weeks: ${Math.max(this.previewWeeks.length, 1)}`;
  }

  get newSeasonLabel() {
    return this.trimmedName || `New ${this.terms.sIn("Season")}`;
  }

  get copyDisabled() {
    return this.busy || !this.preview || !this.trimmedName;
  }

  handleName(event) {
    this.newName = event.detail.value;
  }

  handleStart(event) {
    this.newStart = event.detail.value;
    this.loadPreview();
  }

  async loadPreview() {
    this.preview = null;
    this.error = null;
    const asked = this.newStart;
    if (!asked) {
      return;
    }
    try {
      const preview = await previewCopy({
        seasonId: this.season.Id,
        newStartDate: asked
      });
      // A slower answer for an earlier date must not replace the current one.
      if (asked === this.newStart) {
        this.preview = preview;
      }
    } catch (e) {
      if (asked === this.newStart) {
        this.error = failed("Couldn't work out the copy.", e);
      }
    }
  }

  async handleCopy() {
    this.busy = true;
    this.error = null;
    const name = this.trimmedName;
    // CORE-6.25: with no answer the copy may be there; copying again would be refused.
    const notCopied = (e) =>
      saveFailed(`${this.terms.s("Season")} not copied.`, e, {
        whether: `"${name}" was made`,
        look: `Reload the page and look for "${name}" in the ${this.terms.sIn("Season")} list before copying again.`
      });
    const request = {
      seasonId: this.season.Id,
      newName: this.newName,
      newStartDate: this.newStart
    };
    try {
      const seasonId = await savingNow(
        this,
        copySeason({
          seasonId: request.seasonId,
          newName: request.newName,
          newStartDate: request.newStartDate
        }),
        {
          work: wholeRequest("copy a season", request),
          done: () => `Copied "${name}".`,
          failed: notCopied
        }
      );
      this.dispatchEvent(new CustomEvent("copied", { detail: { seasonId } }));
    } catch (e) {
      this.error = notCopied(e);
    } finally {
      this.busy = false;
    }
  }

  handleCancel() {
    this.dispatchEvent(new CustomEvent("cancel"));
  }
}
