/**
 * What a week can start or copy from (ManualBuildViews.WeekSource rows): the program's other
 * weeks' drafts of one screen, each week's published schedule and every version (the published
 * schedules replaced since among them), by week, newest first. Manual Build's Start from another
 * week (ADR 0008 part 4b) lists this week's own published schedule and versions too; Generated
 * Schedule's Copy from another week (WEEK-6.20) lists none of them: bringing one back is Restore.
 * One query, in user mode.
 */
public with sharing class ScheduleSourceList {
  /** origin: the screen, ManualDrafts.MANUAL or GeneratedDrafts.GENERATED. */
  public static List<ManualBuildViews.WeekSource> of(
    Id programId,
    Id weekId,
    String origin
  ) {
    Boolean otherWeeksOnly = origin != ManualDrafts.MANUAL;
    List<ManualBuildViews.WeekSource> result = new List<ManualBuildViews.WeekSource>();
    for (Schedule__c schedule : [
      SELECT
        Id,
        Name,
        Status__c,
        Origin__c,
        Week__c,
        Week__r.Name,
        PublishedAt__c,
        CreatedDate
      FROM Schedule__c
      WHERE
        Program__c = :programId
        AND (Status__c = 'Version'
        OR Status__c = :SchedulePublish.PUBLISHED
        OR (Status__c = 'Draft'
        AND Origin__c = :origin
        AND Week__c != :weekId))
      WITH USER_MODE
      ORDER BY Week__r.StartDate__c, Status__c, CreatedDate DESC, Id
      LIMIT 1000
    ]) {
      if (!otherWeeksOnly || schedule.Week__c != weekId) {
        result.add(rowOf(schedule, programId));
      }
    }
    return result;
  }

  private static ManualBuildViews.WeekSource rowOf(
    Schedule__c schedule,
    Id programId
  ) {
    ManualBuildViews.WeekSource source = new ManualBuildViews.WeekSource();
    source.id = schedule.Id;
    source.weekName = schedule.Week__r.Name;
    source.name = schedule.Name;
    source.isVersion = schedule.Status__c == 'Version';
    source.isPublished = schedule.Status__c == SchedulePublish.PUBLISHED;
    source.savedAt = schedule.CreatedDate;
    source.namedByPublish = PublishedRows.namedByPublish(schedule, programId);
    return source;
  }
}
