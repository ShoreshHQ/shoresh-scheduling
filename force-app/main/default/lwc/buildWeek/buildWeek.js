/**
 * The week on a build screen (Generated Schedule, Manual Build): what acts on "the week as this
 * screen last read it", written once for both. What setup changed since the week was made,
 * "Update to match setup" (ADR 0008 part 6, SetupMatch), Publish and Unpublish (ADR 0008
 * part 5; ADR 0010 "Publish"), and Versions: the list, Save version, rename, delete and Restore
 * (ADR 0008 part 4b; ADR 0010 "Versions").
 *
 * Each screen passes an adapter (its weekAdapter.js: where the week is saved, which c/buildScreen
 * reads too, for weekSources and keepBeforeRain):
 * - screen: the component. Read: weekName, t, error, weekEditor, setupPreview, setupAsk,
 *   setupWorking, publishDisabled, editBusy, checked, measure, publishState, publishAsk,
 *   unpublishAsk, programId, weekId, versions, versionsBusy, schedule. Set: setupPreview, setupAsk,
 *   setupWorking, focusOn, publishing, publishState, publishAsk, unpublishAsk, versions,
 *   versionsWorking. Called: say(text), announce(text), load(true), tellSchedulesChanged(). Each
 *   save is told to the page from it (c/savingNow, CORE-6.39).
 * - scheduleId(): the week's schedule, or null when it has none yet.
 * - revision(): the week's revisions as this screen last read them.
 * - origin: which screen ("Generated", "Manual"), for the publish question.
 * - weekKey(): which week is shown, so an answer for a week no longer shown is dropped.
 * - busy(): Update to match setup waits ("One moment").
 * - reading(): a read of the week is on its way.
 * - previewPublish(args), publish(args), unpublish(args), saveVersion(args),
 *   deleteVersion(args): the screen's controller's.
 * - restoreVersion({ scheduleId, versionId, seenRevisions, undo }): restores on the server;
 *   resolves to { refused } (someone else saved the week since), with what the screen needs to
 *   show the week restored.
 * - showRestored(result, ticket, restored): shows the week as the Restore left it, saying
 *   restored.said (restored: { id, said, focus }); false when it can't now (the screen says
 *   so, and reads it again once this is over).
 * - refuseRestore(text): the line with Reload, focus on Reload.
 * - versionsOver(): a versions action is over, just before Versions are back.
 * - sayDone(text): said after an action that changed the week.
 * - showError(error): the screen's error line (null clears it).
 * - beginUpdate(): a read on its way must not replace the week as this work leaves it (an
 *   update, a publish, a Restore); returns a ticket, and isCurrent(ticket) says whether the
 *   week is still the one updated.
 * - showUpdated(result, ticket): shows the week as the update left it; false when it can't now.
 * - readAfterWork(): the week is read again once this is over; readIfAsked(): now, if asked.
 * - edited(): a hand edit was made: the screen drops a read of the week already on its way (it
 *   is older than the edit) and what it held about a version just restored.
 *
 * Also written once here for both screens (and, for the editor's saves, Special events' day):
 * after a hand edit saves, whether what setup changed is read again (saved), what a hand edit
 * does to Published (edited), and the answer the week editor takes from a save (runsSaved,
 * runsRefused, savedRuns).
 */
import getSetupChanges from "@salesforce/apex/SetupMatchController.getSetupChanges";
import updateToMatchSetupOnServer from "@salesforce/apex/SetupMatchController.updateToMatchSetup";
import getVersions from "@salesforce/apex/SchedulesController.getVersions";
import renameSchedule from "@salesforce/apex/SchedulesController.renameSchedule";
import { failed, reasonOf, saveFailed } from "c/errors";
import { notRenamed } from "c/versions";
import { publishQuestion } from "c/publish";
import { savingNow } from "c/savingNow";

export const EDIT_STILL_SAVING = "One moment: an edit is still saving.";

/** Why "Update to match setup" was refused, with nothing changed (SetupMatch.cls). */
export const CHANGED_SINCE = "changedSince";
export const SETUP_CHANGED = "setupChanged";

/** The week editor's answer for a save that worked: { conflicts, schedule } from the server. */
export function runsSaved(result) {
  return {
    status: "saved",
    conflicts: result.conflicts,
    marksFound: result.marksFound || [],
    schedule: result.schedule
  };
}

/** The week editor's answer for a refused save: nothing saved, said in message. */
export function runsRefused(error, message = reasonOf(error)) {
  return { status: "refused", conflicts: [], schedule: null, message, error };
}

/** A screen's save of the editor's edits (save: the server call), as the week editor takes it. */
export async function savedRuns(save) {
  try {
    return runsSaved(await save());
  } catch (e) {
    return runsRefused(e);
  }
}

/** SetupMatch.Preview with every list there. */
function previewOf(preview) {
  return {
    changes: (preview && preview.changes) || [],
    dots: (preview && preview.dots) || [],
    revisions: (preview && preview.revisions) || "",
    closedActivityIds: (preview && preview.closedActivityIds) || [],
    awayGroupIds: (preview && preview.awayGroupIds) || [],
    problem: (preview && preview.problem) || null
  };
}

export class BuildWeek {
  constructor(adapter) {
    this.adapter = adapter;
    this.setupTicket = 0;
    // Whether the publish under way has been sent (CORE-6.25), not only previewed.
    this.publishSent = false;
    // The newest read of the setup changes (a promise), or null.
    this.setupRead = null;
    // The "couldn't check against setup" message while it is shown, so a later read that works
    // clears it and nothing else.
    this.setupError = null;
    // Counts each time the list's words are to be read out, even the same words again.
    this.setupSaid = 0;
    // Each read of the Versions list moves this on; only the latest one's answer is shown.
    this.versionsTicket = 0;
  }

  /**
   * Reads what setup changed since the week was made (its own request, so opening the week costs
   * no more). An answer older than the latest ask, or for a week no longer shown, is dropped.
   * Returns the preview, or null.
   */
  loadSetupChanges() {
    const read = this.readSetupChanges();
    // The newest read, for one that finds it was overtaken (openSetupMatch).
    this.setupRead = read;
    return read;
  }

  async readSetupChanges() {
    const { screen } = this.adapter;
    this.setupTicket += 1;
    const ticket = this.setupTicket;
    const scheduleId = this.adapter.scheduleId();
    if (!scheduleId) {
      screen.setupPreview = null;
      return null;
    }
    try {
      const preview = previewOf(await getSetupChanges({ scheduleId }));
      if (ticket !== this.setupTicket) {
        return null;
      }
      screen.setupPreview = preview;
      // Checked now: a "couldn't check" from an earlier read goes (any other error stays).
      if (screen.error && screen.error === this.setupError) {
        this.adapter.showError(null);
      }
      this.setupError = null;
      return preview;
    } catch (e) {
      // Said, never hidden: the dots and the box stay as last read rather than vanishing, which
      // would make the week look as if it matched setup.
      if (ticket === this.setupTicket) {
        this.setupError = failed(
          `Shoresh couldn't check ${screen.weekName} against setup.`,
          e
        );
        this.adapter.showError(this.setupError);
      }
      return null;
    }
  }

  /**
   * A hand edit saved. What setup changed is read again when the week differed from setup (an
   * edit may have settled a difference), an activity is closed or a group away this week, or the
   * edit touched a fixed or recurring activity or a time a group isn't at camp (remind: any of
   * these makes a new difference, the hand edit's reminder in the Why list, Greg 2026-10-26), or
   * when no read has answered yet for a week that has a schedule (the one on its way read the
   * week before this edit). WEEK-6.17.
   */
  saved(remind = false) {
    const preview = this.adapter.screen.setupPreview;
    const again = preview
      ? remind ||
        (preview.changes || []).length > 0 ||
        (preview.closedActivityIds || []).length > 0 ||
        (preview.awayGroupIds || []).length > 0
      : !!this.adapter.scheduleId();
    if (again) {
      this.loadSetupChanges();
    }
    return again;
  }

  /**
   * A hand edit was made: a read of the week already on its way is older than it (the screen
   * drops it), and the week is no longer what was published (the next read says exactly).
   */
  edited() {
    const { screen } = this.adapter;
    this.adapter.edited();
    if (screen.publishState && !screen.publishState.changedSince) {
      screen.publishState = { ...screen.publishState, changedSince: true };
    }
  }

  /** Another week is shown: the last one's setup changes go, and a read still on its way is dropped. */
  forgetSetup() {
    const { screen } = this.adapter;
    screen.setupPreview = null;
    screen.setupAsk = null;
    this.setupError = null;
    this.setupTicket += 1;
  }

  /**
   * "Update to match setup": what it would change is read fresh and shown first; nothing changes
   * until the director chooses a change, or all of them.
   */
  async openSetupMatch() {
    const { screen } = this.adapter;
    if (this.adapter.busy()) {
      screen.say(EDIT_STILL_SAVING);
      return;
    }
    const week = this.adapter.weekKey();
    screen.setupWorking = true;
    try {
      const preview = await this.newestSetupChanges(
        this.loadSetupChanges(),
        week
      );
      if (week !== this.adapter.weekKey() || !preview) {
        return;
      }
      if (preview.problem) {
        // Can't be compared now: said, never "matches" (the box says the same).
        screen.say(preview.problem);
      } else if (preview.changes.length) {
        // A new opening of the list: its first update that takes a placement keeps a version.
        screen.setupAsk = { notice: null, kept: false, updated: false };
      } else {
        screen.say(`${screen.weekName} matches setup.`);
      }
    } finally {
      screen.setupWorking = false;
      // For the week still shown only: focus is not moved for a week no longer there.
      if (week === this.adapter.weekKey()) {
        this.afterSetup();
      }
    }
  }

  /**
   * A read's answer, or, when a newer read overtook it (the week read again on coming back to the
   * window), that read's: the one shown. So a click waits for it rather than doing nothing.
   */
  async newestSetupChanges(read, week) {
    const preview = await read;
    if (
      !preview &&
      week === this.adapter.weekKey() &&
      this.setupRead !== read
    ) {
      return this.newestSetupChanges(this.setupRead, week);
    }
    return preview;
  }

  closeSetupMatch() {
    this.adapter.screen.setupAsk = null;
    this.afterSetup();
  }

  /** The list is closed: focus back to the menu's Update, and a read asked for meanwhile is done. */
  afterSetup() {
    const { screen } = this.adapter;
    if (!screen.setupAsk) {
      screen.focusOn = "update-to-match";
      this.adapter.readIfAsked();
    }
  }

  /** The list, open again with words to read out (read out even when the same as last time). */
  setupAskWith(notice, announcement, kept, updated = false) {
    this.setupSaid += 1;
    return { notice, announcement, kept, updated, said: this.setupSaid };
  }

  /**
   * Makes the chosen changes (keys), on the week as the list showed it, then shows the week as it
   * is now. Refused, with nothing changed, when someone saved the week since (it is read again)
   * or setup changed again (the list shows what it would change now). After one change the list
   * stays open with what is left.
   */
  async updateToMatchSetup(keys) {
    const { adapter } = this;
    const { screen } = adapter;
    const preview = screen.setupPreview;
    if (!preview || !keys.length || screen.setupWorking || !screen.setupAsk) {
      return;
    }
    let kept = screen.setupAsk.kept;
    // A read already on its way read the week before this update: its answer must not replace
    // the updated week. A change of week while it runs drops this answer.
    const ticket = adapter.beginUpdate();
    screen.setupWorking = true;
    adapter.showError(null);
    const { weekName } = screen;
    const notUpdated = (e) => saveFailed(`${weekName} was not updated.`, e);
    try {
      const result = await savingNow(
        screen,
        updateToMatchSetupOnServer({
          scheduleId: adapter.scheduleId(),
          ask: { keys, seenRevisions: preview.revisions, versionKept: !!kept }
        }),
        {
          work: keys.map((key) => `update ${adapter.weekKey()} ${key}`),
          done: () => `Updated ${weekName} to match setup.`,
          failed: notUpdated,
          refused: ({ refused }) =>
            refused &&
            `${weekName} was not updated. Something changed while you looked.`
        }
      );
      if (!adapter.isCurrent(ticket)) {
        return;
      }
      const { refused } = result;
      if (refused === CHANGED_SINCE) {
        screen.setupAsk = null;
        screen.weekEditor.setNotice(
          `Someone else changed this ${screen.t.sIn("Week")} since, so nothing was updated.`
        );
        adapter.readAfterWork();
        return;
      }
      if (refused === SETUP_CHANGED) {
        const fresh = await this.loadSetupChanges();
        const again =
          "Something changed while you looked, so nothing was updated.";
        // The list shows what it would change now, in place.
        screen.setupAsk =
          fresh && fresh.changes.length
            ? this.setupAskWith(again, null, kept, screen.setupAsk.updated)
            : null;
        if (fresh && !screen.setupAsk) {
          // Nothing left to change (or it can't be compared now): the list closes, and says why.
          screen.say(
            `${again} ${fresh.problem || `${screen.weekName} matches setup now.`}`
          );
        }
        return;
      }
      kept = kept || !!result.kept;
      if (result.kept) {
        // Versions lists the week as it was, kept just now, here and elsewhere (WEEK-6.7).
        this.loadVersions();
        screen.tellSchedulesChanged();
      }
      const done =
        keys.length === 1
          ? "Updated to match setup."
          : `Made ${keys.length} changes to match setup.`;
      if (!(await adapter.showUpdated(result, ticket))) {
        // Updated, but the week can't be shown just now: said, and read again once this is over.
        screen.setupAsk = null;
        adapter.sayDone(done);
        return;
      }
      const fresh = await this.loadSetupChanges();
      const all = keys.length === preview.changes.length;
      // While the list stays open it says so itself: a screen reader in the dialog hears only
      // the dialog.
      screen.setupAsk =
        !all && fresh && fresh.changes.length
          ? this.setupAskWith(null, done, kept, true)
          : null;
      if (!screen.setupAsk) {
        adapter.sayDone(done);
      }
    } catch (e) {
      screen.setupAsk = null;
      adapter.showError(notUpdated(e));
    } finally {
      screen.setupWorking = false;
      if (adapter.isCurrent(ticket)) {
        this.afterSetup();
      }
    }
  }

  // ---------- Publish and Unpublish ----------

  /**
   * Publish and Unpublish wait while anything is under way (publishDisabled: the question is
   * worked out from the week shown, so it waits for the week as it is). Said when an edit is
   * still saving.
   */
  publishWaits() {
    const { screen } = this.adapter;
    if (!screen.publishDisabled) {
      return false;
    }
    if (screen.editBusy) {
      screen.say(EDIT_STILL_SAVING);
    }
    return true;
  }

  /**
   * Publish: the server's preview says what would change; with the week's checks (the Open
   * cells and their reasons, the dots) that decides whether to ask first (c/publish). A
   * week already published as it is needs nothing.
   */
  async publish() {
    const { adapter } = this;
    const { screen } = adapter;
    const scheduleId = adapter.scheduleId();
    if (this.publishWaits() || !scheduleId) {
      return;
    }
    // The answer is for this week; one for a week no longer shown is dropped.
    const week = adapter.weekKey();
    screen.publishing = true;
    adapter.showError(null);
    this.publishSent = false;
    try {
      const preview = await adapter.previewPublish({ scheduleId });
      if (week !== adapter.weekKey()) {
        return;
      }
      // Someone else saved the week since this screen read it: what would be published isn't
      // what is shown. Nothing is published; the week is read again for the director to see.
      if (preview.revisions !== adapter.revision()) {
        this.refusePublish(this.draftChangedText);
        return;
      }
      const question = publishQuestion({
        preview,
        checked: screen.checked,
        counts: null,
        measure: screen.measure,
        specials: screen.weekEditor ? screen.weekEditor.specials : null,
        // DIV-1.4: the special day's bunks named as its grid heads them.
        setup: screen.weekEditor ? screen.weekEditor.setup : null,
        weekDays: (screen.schedule && screen.schedule.days) || [],
        weekName: screen.weekName,
        t: screen.t,
        origin: adapter.origin
      });
      if (question.kind === "same") {
        screen.publishState = { ...preview.published, changedSince: false };
        screen.say(`${screen.weekName} is already published as it is.`);
      } else if (question.kind === "now") {
        await this.publishNow({ preview, week, scheduleId });
      } else {
        screen.publishAsk = { ...question, preview, week, scheduleId };
      }
    } catch (e) {
      this.publishFailed(week, "published", e, this.publishSent);
    } finally {
      if (!screen.publishAsk) {
        this.publishDone(week, "publish");
      }
    }
  }

  async answerPublish(yes) {
    const { screen } = this.adapter;
    const ask = screen.publishAsk;
    screen.publishAsk = null;
    this.publishSent = false;
    try {
      if (yes) {
        // The server refuses it if the week changed since the preview.
        await this.publishNow(ask);
      }
    } catch (e) {
      this.publishFailed(ask.week, "published", e, this.publishSent);
    } finally {
      this.publishDone(ask.week, "publish");
    }
  }

  /**
   * Publishes the week the preview showed; a week or publish changed since is refused. The
   * answer is always shown, unless another week is shown by then.
   */
  async publishNow({ preview, week, scheduleId }) {
    const { adapter } = this;
    const { screen } = adapter;
    this.dropRead();
    // From here a failure may have published it all the same (CORE-6.25).
    this.publishSent = true;
    const { weekName } = screen;
    const result = await savingNow(
      screen,
      adapter.publish({
        scheduleId,
        seenRevisions: preview.revisions,
        seenPublishedId: preview.published ? preview.published.id : null
      }),
      {
        work: `publish ${week}`,
        done: () => `Published ${weekName}.`,
        failed: (e) => saveFailed(`${weekName} was not published.`, e),
        refused: ({ draftChanged, publishedChanged }) =>
          (draftChanged || publishedChanged) &&
          `${weekName} was not published. Someone else changed it since.`
      }
    );
    if (week !== adapter.weekKey()) {
      // Published, though another week is shown now: the other screens still show it (WEEK-6.7).
      if (
        !result.draftChanged &&
        !result.publishedChanged &&
        !result.unchanged
      ) {
        screen.tellSchedulesChanged(true, week);
      }
      return;
    }
    if (result.draftChanged || result.publishedChanged) {
      this.refusePublish(
        result.draftChanged
          ? this.draftChangedText
          : `Someone else published this ${screen.t.sIn("Week")} since, so nothing was replaced.`
      );
      return;
    }
    screen.publishState = { ...result.published, changedSince: false };
    if (result.unchanged) {
      screen.say(`${screen.weekName} is already published as it is.`);
      return;
    }
    adapter.sayDone(`Published ${screen.weekName}.`);
    // A published schedule it replaced is a version now: Versions lists it before Publish is back.
    await this.loadVersions();
    // The week's published schedule, on every screen (WEEK-6.7): for the week published, even if
    // another is shown by now.
    screen.tellSchedulesChanged(true, week);
  }

  /**
   * Unpublish (Greg, 2026-10-18): asks first, Cancel focused. The week then has no published
   * schedule; the one it had is kept as a version marked Published, as one replaced is.
   */
  askUnpublish() {
    const { adapter } = this;
    const { screen } = adapter;
    if (!screen.publishState || this.publishWaits()) {
      return;
    }
    screen.publishing = true;
    adapter.showError(null);
    screen.unpublishAsk = {
      heading: `Unpublish ${screen.weekName}?`,
      lines: [`Nothing will be published for this ${screen.t.sIn("Week")}.`],
      publishedId: screen.publishState.id,
      week: adapter.weekKey(),
      weekName: screen.weekName,
      scheduleId: adapter.scheduleId()
    };
  }

  /** Unpublished, and any elective seats that stayed on what was published (ELECT-2.12). */
  unpublishedText(weekName, { seatsLeft }) {
    return [`Unpublished ${weekName}.`, seatsLeft].filter(Boolean).join(" ");
  }

  async answerUnpublish(yes) {
    const { screen } = this.adapter;
    const ask = screen.unpublishAsk;
    screen.unpublishAsk = null;
    try {
      if (yes) {
        await this.unpublishNow(ask);
      }
    } catch (e) {
      this.publishFailed(ask.week, "unpublished", e);
    } finally {
      // Back to Unpublish, or to Publish once the week has nothing published.
      this.publishDone(ask.week, "unpublish");
    }
  }

  /** Refused when the week was published or unpublished since the screen showed it. */
  async unpublishNow(ask) {
    const { adapter } = this;
    const { screen } = adapter;
    this.dropRead();
    const result = await savingNow(
      screen,
      adapter.unpublish({
        scheduleId: ask.scheduleId,
        seenPublishedId: ask.publishedId
      }),
      {
        work: `unpublish ${ask.week}`,
        done: (answer) => this.unpublishedText(ask.weekName, answer),
        failed: (e) => saveFailed(`${ask.weekName} was not unpublished.`, e),
        refused: ({ publishedChanged }) =>
          publishedChanged &&
          `${ask.weekName} was not unpublished. Someone else changed it since.`
      }
    );
    if (ask.week !== adapter.weekKey()) {
      // Unpublished, though another week is shown now: the other screens still show it.
      if (!result.publishedChanged) {
        screen.tellSchedulesChanged(true, ask.week);
        if (result.seatsLeft) {
          adapter.sayDone(this.unpublishedText(ask.weekName, result));
        }
      }
      return;
    }
    if (result.publishedChanged) {
      this.refusePublish(
        `Someone else published or unpublished this ${screen.t.sIn("Week")} since, so nothing was unpublished.`
      );
      return;
    }
    screen.publishState = null;
    adapter.sayDone(this.unpublishedText(screen.weekName, result));
    // The copy is a version now, marked Published: Versions lists it before Unpublish is back.
    await this.loadVersions();
    // No published schedule for the week now, on every screen (WEEK-6.7): for the week
    // unpublished, even if another is shown by now.
    screen.tellSchedulesChanged(true, ask.week);
  }

  /**
   * A read already on its way read the week before this publish or unpublish: its answer must
   * not show the old publish state again. It is dropped, and the week is read again once this is
   * over, so what the read was for (a failed save, other people's changes) is still shown.
   */
  dropRead() {
    if (this.adapter.reading()) {
      this.adapter.beginUpdate();
      this.adapter.readAfterWork();
    }
  }

  /**
   * Said on the error line, for the week still shown only: not done only when that is known
   * (sent: false while only the preview was read), otherwise that Shoresh can't tell (CORE-6.25).
   */
  publishFailed(week, what, e, sent = true) {
    const { adapter } = this;
    if (week === adapter.weekKey()) {
      adapter.showError(
        saveFailed(`${adapter.screen.weekName} was not ${what}.`, e, { sent })
      );
    }
  }

  /**
   * A publish or unpublish is over: builds, edits and the pickers go on, focus goes back to its
   * button (WCAG 2.4.3), and a read asked for meanwhile (the season read again, a read dropped)
   * is done now. An answer for a week no longer shown leaves the week shown as it is: showing it
   * let go of the publish (forgetPublish), and a publish asked from it since is still on its way.
   */
  publishDone(week, button) {
    const { adapter } = this;
    if (week !== adapter.weekKey()) {
      return;
    }
    adapter.screen.publishing = false;
    adapter.screen.focusOn = button;
    adapter.readIfAsked();
  }

  /**
   * Another week is shown (or none): a publish question open for the last one goes (nothing was
   * sent), and a publish on its way for it holds this one no longer.
   */
  forgetPublish() {
    const { screen } = this.adapter;
    screen.publishing = false;
    screen.publishAsk = null;
    screen.unpublishAsk = null;
  }

  get draftChangedText() {
    return `Someone else changed this ${this.adapter.screen.t.sIn("Week")} since, so nothing was published.`;
  }

  /** Nothing was published: the quiet line says why, and the week is read again for the director. */
  refusePublish(text) {
    const { screen } = this.adapter;
    screen.say(text);
    screen.load(true);
  }

  // ---------- Versions (desktop VersionsDropdown, useSnapshots) ----------

  /** The week's versions. An older read answering after a newer one (or another week) is dropped. */
  async loadVersions() {
    const { screen } = this.adapter;
    this.versionsTicket += 1;
    const ticket = this.versionsTicket;
    const latest = () => ticket === this.versionsTicket;
    try {
      const rows = await getVersions({
        programId: screen.programId,
        weekId: screen.weekId
      });
      if (latest()) {
        screen.versions = rows || [];
        this.versionsRead(null);
      }
    } catch (e) {
      // Said, never hidden (WEEK-6.12): the list stays as last read, and says it couldn't be read
      // rather than "None yet", which would look as if the week's versions were gone.
      if (latest()) {
        this.versionsRead(
          failed(`Couldn't read the versions of ${screen.weekName}.`, e)
        );
      }
    }
  }

  /**
   * Versions read (problem null) or not: the list says so, and so does the error line unless
   * another failure is shown there. Read again, its own line goes (any other error stays).
   */
  versionsRead(problem) {
    const { screen } = this.adapter;
    const shown = screen.error;
    if (problem && !shown) {
      this.adapter.showError(problem);
    } else if (!problem && shown && shown === screen.versionsUnread) {
      this.adapter.showError(null);
    }
    screen.versionsUnread = problem;
  }

  /** Another week is shown: the last one's versions go, and a list still on its way is dropped. */
  forgetVersions() {
    this.adapter.screen.versions = [];
    this.adapter.screen.versionsUnread = null;
    this.versionsTicket += 1;
  }

  /**
   * Runs a versions action, then reads the list again before it is done (so the list never shows
   * a version just deleted as if it were there). One that fails says what didn't happen, then
   * why, for the week still shown only. A read asked for meanwhile (the season read again) is
   * done after it. Done, the other screens are told, for the week it was for (WEEK-6.7); season:
   * it started the week's schedule. True when done and the week is still the one shown.
   */
  async versionsAction(what, work, season = false) {
    const { adapter } = this;
    const { screen } = adapter;
    const week = adapter.weekKey();
    screen.versionsWorking = true;
    adapter.showError(null);
    let done = false;
    try {
      await work();
      done = true;
    } catch (e) {
      if (week === adapter.weekKey()) {
        adapter.showError(saveFailed(what, e));
      }
    } finally {
      await this.loadVersions();
      adapter.versionsOver();
      screen.versionsWorking = false;
      adapter.readIfAsked();
      if (done) {
        screen.tellSchedulesChanged(season, week);
      }
    }
    return done && week === adapter.weekKey();
  }

  /** A versions action's save, told to the page (c/savingNow): which it is, what isn't done, and what is. */
  versionSave(which, save, what, said, refused) {
    return savingNow(this.adapter.screen, save, {
      work: which,
      done: () => said,
      failed: (e) => saveFailed(what, e),
      refused
    });
  }

  /** The version's name, or null when the list no longer has it. */
  versionName(id) {
    const version = this.adapter.screen.versions.find((v) => v.id === id);
    return version ? version.name : null;
  }

  /**
   * Save version: the week as it is now (on Generated Schedule its locks and option too), kept
   * under a name. Waits while anything else changes the week (onDone(false): the name stays).
   */
  async saveVersion(name, onDone) {
    const { adapter } = this;
    const { screen } = adapter;
    if (screen.versionsBusy) {
      onDone(false);
      return;
    }
    const scheduleId = adapter.scheduleId();
    const notSaved = `${name} wasn't saved.`;
    const saved = await this.versionsAction(notSaved, () =>
      this.versionSave(
        `save version ${scheduleId} ${name}`,
        adapter.saveVersion({ scheduleId, name }),
        notSaved,
        `Saved ${name}.`
      )
    );
    if (saved) {
      screen.say(`Saved ${name}.`);
    }
    onDone(saved);
  }

  async renameVersion(id, name, onDone) {
    if (this.adapter.screen.versionsBusy) {
      onDone(false);
      return;
    }
    const what = notRenamed(this.versionName(id));
    const renamed = await this.versionsAction(what, () =>
      this.versionSave(
        `rename ${id}`,
        renameSchedule({ scheduleId: id, name }),
        what,
        "Renamed."
      )
    );
    onDone(renamed);
  }

  async deleteVersion(id) {
    const { adapter } = this;
    const { screen } = adapter;
    if (screen.versionsBusy) {
      return;
    }
    const name = this.versionName(id);
    const scheduleId = adapter.scheduleId();
    const notDeleted = `${name || "That version"} wasn't deleted.`;
    const done = await this.versionsAction(notDeleted, () =>
      this.versionSave(
        `delete ${id}`,
        adapter.deleteVersion({ scheduleId, versionId: id }),
        notDeleted,
        `Deleted ${name || "that version"}.`
      )
    );
    if (done) {
      screen.say(`Deleted ${name || ""}.`);
    }
  }

  /** Restore, from Versions: waits, saying so, while anything else changes the week. */
  restoreVersion(id) {
    const { screen } = this.adapter;
    if (screen.versionsBusy) {
      screen.say(EDIT_STILL_SAVING);
      return Promise.resolve();
    }
    const name = this.versionName(id);
    return this.restore(id, `Restored ${name || ""}.`, { name });
  }

  /**
   * Restores a version (Restore, and on Generated Schedule the Undo of Start over or Rebuild):
   * the week as it was is kept first ("Before Restore", "Before Undo": the way back), then the
   * version's cells become the week's and the week is shown as the server left it; Undo starts
   * over, as on the desktop. said: what the line says once it is shown; focus: where focus goes
   * after (a selector), when the control used is gone. Someone else's save since this screen
   * read the week: nothing is restored, and the line says so with Reload. A read already on its
   * way read the week before this Restore: its answer must not replace the restored week. An
   * answer for a week no longer shown is dropped.
   */
  async restore(id, said, { focus = null, name = null, undo = false } = {}) {
    const { adapter } = this;
    const scheduleId = adapter.scheduleId();
    const seenRevisions = adapter.revision();
    const ticket = adapter.beginUpdate();
    const notRestored = undo
      ? `${name} wasn't undone.`
      : `${name || "That version"} wasn't restored.`;
    await this.versionsAction(
      notRestored,
      async () => {
        const result = await this.versionSave(
          `restore ${id}`,
          adapter.restoreVersion({
            scheduleId,
            versionId: id,
            seenRevisions,
            undo
          }),
          notRestored,
          said,
          (answer) =>
            answer.refused &&
            `${notRestored} Someone else changed it since you opened it.`
        );
        if (!adapter.isCurrent(ticket)) {
          return;
        }
        if (result.refused) {
          // Nothing was changed: someone else's newer week is never replaced unseen. The line is
          // an alert, so it is read out once, there; it stays, with Reload.
          adapter.refuseRestore(this.restoreRefusedText);
          return;
        }
        // Restored, though maybe not shown just now: the screen says so, and reads it again.
        await adapter.showRestored(result, ticket, { id, said, focus });
      },
      // A week with no schedule yet: the version becomes its schedule, a schedule started.
      !scheduleId
    );
  }

  get restoreRefusedText() {
    return `Someone else changed this ${this.adapter.screen.t.sIn("Week")} since you opened it, so nothing was restored.`;
  }
}
