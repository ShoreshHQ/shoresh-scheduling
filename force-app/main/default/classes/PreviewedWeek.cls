/**
 * The week a Publish preview has just named and found the special days of (SchedulePublish), kept
 * for the publish of the same draft that follows it in the same request: an AI's Publish previews
 * first, as the screen does (AgentSchedules). With the draft's days as the preview read them
 * (their stamp), the publish reads neither its names nor its special days again: nothing in one
 * request renames setup between the two. A publish in a request of its own (a screen's) reads
 * them itself. Runs in user mode.
 */
public with sharing class PreviewedWeek {
  // The last preview's, until a publish takes it.
  private static PreviewedWeek kept;

  private Id draftId;
  private String stamp;
  private ManualBuildNamesNow names;
  public List<Group__c> groups;
  public List<ScheduleSpecials.Special> specials;

  private PreviewedWeek(Id draftId, String stamp) {
    this.draftId = draftId;
    this.stamp = stamp;
  }

  /**
   * The draft's days (stamp: as read) named in place by setup's names now (ManualBuildSetupNow),
   * the program's groups and the week's special days, kept for the publish that may follow.
   */
  public static PreviewedWeek of(
    Schedule__c draft,
    List<ScheduleDays.DayGrid> days,
    String stamp
  ) {
    PreviewedWeek previewed = new PreviewedWeek(draft.Id, stamp);
    previewed.groups = ProgramReads.groupsOf(draft.Program__c);
    previewed.names = ManualBuildSetupNow.ofProgram(
      draft.Program__c,
      days,
      previewed.groups
    );
    previewed.names.applyTo(days);
    previewed.specials = ScheduleSpecials.now(draft.Week__c, days);
    kept = previewed;
    return previewed;
  }

  /**
   * For a publish: the draft's days named in place as the screen shows them, and the week's
   * special days; the preview's when it kept them for these same days, read now otherwise.
   */
  public static List<ScheduleSpecials.Special> specialsOf(
    Schedule__c draft,
    List<ScheduleDays.DayGrid> days
  ) {
    PreviewedWeek previewed = kept;
    kept = null;
    if (
      previewed == null ||
      previewed.draftId != draft.Id ||
      !previewed.stamp.equals(WeekTickets.stamp(days))
    ) {
      ManualBuildSetupNow.asShown(draft, days);
      return ScheduleSpecials.now(draft.Week__c, days);
    }
    previewed.names.applyTo(days);
    return previewed.specials;
  }
}
