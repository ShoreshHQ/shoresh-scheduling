/**
 * Server side of Apply to other weeks (WeekApply), the same on Manual Build and Generated Schedule:
 * the draft named says which screen it is. One week per call; the screen goes through them. Copy
 * from another week on Generated Schedule (WEEK-6.20) is the same two calls with the week on
 * screen as the target and the source chosen from getWeekSources. Every query runs in user mode
 * and every write uses user-mode DML.
 */
public with sharing class WeekApplyController {
  /**
   * What Generated Schedule's Copy from another week can copy from (WEEK-6.20): the program's
   * other weeks' Generated Schedule, each week's published schedule and every version, none of
   * this week's own.
   */
  @AuraEnabled
  public static List<ManualBuildViews.WeekSource> getWeekSources(
    Id programId,
    Id weekId
  ) {
    TermsGate.require();
    try {
      return ScheduleSourceList.of(
        programId,
        weekId,
        GeneratedDrafts.GENERATED
      );
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /** What applying the week on screen to that week would do; nothing changes. */
  @AuraEnabled
  public static WeekApply.Outcome previewApply(
    Id scheduleId,
    Id weekId,
    String seenRevisions
  ) {
    TermsGate.require();
    try {
      return WeekApply.preview(scheduleId, weekId, seenRevisions);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /** Applies it, refused with nothing changed (changedSince) if either week was saved since. */
  @AuraEnabled
  public static WeekApply.Outcome applyToWeek(
    Id scheduleId,
    Id weekId,
    String seen
  ) {
    TermsGate.require();
    try {
      return WeekApply.apply(scheduleId, weekId, seen);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }
}
