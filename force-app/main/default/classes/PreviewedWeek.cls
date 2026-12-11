/**
 * The week a Publish preview has just named and found the special days of (SchedulePublish),
 * carried on that preview (Preview.shown) to the publish it is handed to in the same request: an
 * AI's Publish previews first, as the screen does, and hands its preview on (AgentSchedules).
 * With the draft's days still as the preview read them (their stamp), the publish reads neither
 * their names nor the special days again: nothing in that request renames setup between the two.
 * A screen's publish, a request of its own, is handed no preview and reads them itself. Runs in
 * user mode.
 */
public with sharing class PreviewedWeek {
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
   * the program's groups and the week's special days.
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
    return previewed;
  }

  /**
   * For a publish: the draft's days named in place as the screen shows them, and the week's
   * special days; previewed's when it was read for this draft and these same days (null: none
   * handed over), read now otherwise.
   */
  public static List<ScheduleSpecials.Special> specialsOf(
    PreviewedWeek previewed,
    Schedule__c draft,
    List<ScheduleDays.DayGrid> days
  ) {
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

  /** What a screen's publish sends, as a preview with nothing read: its revisions and published schedule. */
  public static SchedulePublish.Preview seen(String revisions, Id publishedId) {
    SchedulePublish.Preview seen = new SchedulePublish.Preview();
    seen.revisions = revisions;
    if (publishedId != null) {
      seen.published = new SchedulePublish.PublishState();
      seen.published.id = publishedId;
    }
    return seen;
  }

  /** The published schedule a preview showed, or null for none. */
  public static Id publishedIdOf(SchedulePublish.Preview seen) {
    return seen.published?.id;
  }
}
