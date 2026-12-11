/**
 * Elective seats on a published week, for the tests of what becomes of them (ELECT-2.12):
 * SeatsFollowPublishTest and SeatsLeftBehindTest. Names are made up.
 */
@IsTest
public class PublishedSeats {
  public static final Date MONDAY = Date.newInstance(2026, 6, 29);
  // The week's first published schedule, the one onPublished's run is worked against.
  public static Id first;

  /** The Manual Build draft published, over the one seen (null: none); the new one's Id. */
  public static Id publish(Id draftId, Id seenId) {
    return published(ManualDrafts.locked(draftId), seenId);
  }

  public static Id published(Schedule__c draft, Id seenId) {
    SchedulePublish.Result result = SchedulePublish.publish(
      draft,
      PreviewedWeek.seen(WeekTickets.stamp(ScheduleDays.read(draft.Id)), seenId)
    );
    Assert.isFalse(result.draftChanged || result.publishedChanged);
    Assert.isFalse(result.unchanged, 'Something to publish');
    return result.published.id;
  }

  /** The camp, its week published and its run worked against the published schedule. */
  public static ElectiveSeatsCamp onPublished(Integer campers) {
    ElectiveSeatsCamp camp = new ElectiveSeatsCamp(campers);
    first = publish(camp.scheduleId, null);
    Database.update(
      new ElectiveRun__c(Id = camp.runId, Schedule__c = first),
      AccessLevel.USER_MODE
    );
    return camp;
  }

  /** Another committed run of the camp's elective set and week, on this schedule. */
  public static Id anotherRun(ElectiveSeatsCamp camp, Id scheduleId) {
    ElectiveRun__c run = new ElectiveRun__c(
      Season__c = camp.ids.get('Season'),
      Name = 'Chugim · Week 1',
      ElectiveSet__c = camp.setId,
      Week__c = camp.ids.get('Week 1'),
      Schedule__c = scheduleId,
      Status__c = 'Committed',
      Revision__c = 1
    );
    Database.insert(run, AccessLevel.USER_MODE);
    return run.Id;
  }

  /** The week on Generated Schedule, with Chugim where Manual Build has it. */
  public static Id generatedDraft(ElectiveSeatsCamp camp) {
    Schedule__c generated = new Schedule__c(
      Program__c = camp.ids.get('Main'),
      Week__c = camp.ids.get('Week 1'),
      Name = 'Generated Schedule',
      Status__c = 'Draft',
      Origin__c = 'Generated'
    );
    Database.insert(generated, AccessLevel.USER_MODE);
    ScheduleDaySaves.write(
      generated.Id,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(
          MONDAY,
          camp.grid(new List<String>{ '1,', '1,' }),
          null
        )
      }
    );
    return generated.Id;
  }

  public static ElectiveRun__c runNow(Id runId) {
    return [
      SELECT
        Name,
        Status__c,
        Revision__c,
        Schedule__c,
        Schedule__r.Status__c,
        FinalSchedule__c,
        SaveTotal__c
      FROM ElectiveRun__c
      WHERE Id = :runId
    ];
  }
}
