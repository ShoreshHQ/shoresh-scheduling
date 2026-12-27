import { LightningElement, api } from "lwc";
import { loadStyle } from "lightning/platformResourceLoader";
import PRINT_STYLE from "@salesforce/resourceUrl/Print";
import { failed } from "c/errors";
import { downloadWorkbook, fileNameOf } from "c/download";
import { offeringNames } from "c/electiveDetails";
import { withDivisionNames } from "c/scheduleViews";
import { fileTitle, pagesFor, printChoices, sheetsFor } from "c/scheduleExport";

/**
 * Getting a week out, the same on the Schedules page, Generated Schedule and Manual Build
 * (PUB-6.6 to PUB-6.11): Excel and Print, each a menu of the whole week, a day, a bunk, an
 * activity, a location or a division (c-print-menu). Excel saves the file at once; Print
 * puts the printout on the page (c-schedule-print, on paper only), opens the browser's
 * print, and takes the printout away after (ADR 0005 choice 13). Salesforce's header and menu stay
 * off the paper through the Print static resource, loaded the first time Print is chosen.
 *
 * view: the week as the screen shows it (withSpecials; the Schedules page adds its raindrops).
 * setup: the season. terms: the camp's words (c/terms buildTerms). weekName, versionName: said on each page and in
 * the file's name. disabled: nothing to take out (no week, or the screen busy). primary: Print is
 * the screen's main button (the Schedules page).
 * Fires: starting when a file is asked for; failed { message } when it wasn't made.
 */
export default class ScheduleOut extends LightningElement {
  @api view;
  @api setup;
  @api terms;
  @api weekName;
  @api versionName;
  @api disabled = false;
  @api primary = false;
  // The menus are elsewhere (the Publish menu, c-publish-menu): this only does what they choose.
  @api menuless = false;

  exporting = false;
  // The printout's pages while it is being printed, else null.
  printout = null;
  printPending = false;
  printStyleLoaded = false;
  afterPrint = null;
  choicesMemo = {};

  get t() {
    return this.terms;
  }
  get catalogue() {
    return (this.setup && this.setup.activities) || [];
  }
  get corner() {
    return this.t.sFirst("TimeBlock");
  }

  /** DIV-1.4: the week as printed and exported, two groups of one name with their divisions. */
  get shownView() {
    if (
      this.shownMemo.view !== this.view ||
      this.shownMemo.setup !== this.setup
    ) {
      this.shownMemo = {
        view: this.view,
        setup: this.setup,
        shown: withDivisionNames(this.view, this.setup)
      };
    }
    return this.shownMemo.shown;
  }
  shownMemo = {};

  get showsMenus() {
    return !this.menuless;
  }

  /** What the menus offer for the week shown, worked out once per week and setup. */
  @api
  get choices() {
    const memo = this.choicesMemo;
    if (
      memo.view !== this.view ||
      memo.setup !== this.setup ||
      memo.terms !== this.terms
    ) {
      this.choicesMemo = {
        view: this.view,
        setup: this.setup,
        terms: this.terms,
        list: printChoices(this.shownView, this.catalogue, this.setup, this.t)
      };
    }
    return this.choicesMemo.list;
  }

  get printing() {
    return !!this.printout;
  }

  handleExport(event) {
    this.exportFile(event.detail);
  }
  handlePrint(event) {
    this.printPages(event.detail);
  }

  /** A choice made in a menu elsewhere: way "excel" or "print", choice { kind, key }. */
  @api
  take(way, choice) {
    return way === "print" ? this.printPages(choice) : this.exportFile(choice);
  }

  /** The Excel file for the choice (PUB-6.10, c/scheduleExport sheetsFor). */
  async exportFile(choice) {
    if (this.disabled || this.exporting) {
      return;
    }
    const { catalogue, setup, t } = this;
    const view = this.shownView;
    this.exporting = true;
    this.dispatchEvent(new CustomEvent("starting"));
    try {
      await downloadWorkbook(
        this,
        sheetsFor(view, choice, catalogue, setup, t, offeringNames(setup)),
        fileNameOf(
          fileTitle(this.choices, choice, this.weekName, this.versionName)
        )
      );
    } catch (e) {
      this.dispatchEvent(
        new CustomEvent("failed", {
          detail: { message: failed("The schedule wasn't downloaded.", e) }
        })
      );
    } finally {
      this.exporting = false;
    }
  }

  /** The printout for the choice (PUB-6.6 to PUB-6.9), then the browser's print. */
  async printPages(choice) {
    if (this.disabled || this.printout) {
      return;
    }
    if (!this.printStyleLoaded) {
      try {
        await loadStyle(this, PRINT_STYLE);
        this.printStyleLoaded = true;
      } catch {
        // Without it the paper also shows the page around the printout; it still prints.
      }
    }
    const pages = pagesFor(
      this.shownView,
      choice,
      this.catalogue,
      this.setup,
      this.t
    );
    if (!pages.length) {
      return;
    }
    this.printout = pages;
    this.printPending = true;
  }

  renderedCallback() {
    if (
      this.printPending &&
      this.template.querySelector('[data-id="schedule-print"]')
    ) {
      this.printPending = false;
      this.afterPrint = () => this.endPrint();
      window.addEventListener("afterprint", this.afterPrint);
      window.print();
    }
  }

  endPrint() {
    if (this.afterPrint) {
      window.removeEventListener("afterprint", this.afterPrint);
      this.afterPrint = null;
    }
    this.printout = null;
  }

  disconnectedCallback() {
    this.endPrint();
  }
}
