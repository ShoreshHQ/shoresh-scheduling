/**
 * A screen's Publish refused, in the screen's words, with nothing published: Generated Schedule's
 * on a Manual Build draft, Manual Build's on a Generated draft, and either on a schedule that
 * isn't there (ScreenPublish, through each screen's controller). Synthetic camp
 * (GeneratedTestData).
 */
@IsTest
private class ScreenPublishTest {
  private static Id manualDraft(Map<String, Id> ids) {
    Schedule__c draft = new Schedule__c(
      Program__c = ids.get('Main'),
      Week__c = ids.get('Week 1'),
      Name = ManualDrafts.NAME,
      Status__c = ManualDrafts.DRAFT,
      Origin__c = ManualDrafts.MANUAL
    );
    Database.insert(draft, AccessLevel.USER_MODE);
    return draft.Id;
  }

  private static Id generatedDraft(Map<String, Id> ids) {
    GeneratedSetup setup = new GeneratedSetup(
      ids.get('Main'),
      ids.get('Week 1')
    );
    return GeneratedDrafts.startBlank(setup, setup.blankWeek());
  }

  private static Integer publishedSchedules() {
    return [
      SELECT COUNT()
      FROM Schedule__c
      WHERE Status__c = :SchedulePublish.PUBLISHED
      WITH SYSTEM_MODE
    ];
  }

  /** The refusal a screen's Publish answers with (manual: Manual Build's, else Generated's). */
  private static String refusal(Id scheduleId, Boolean manual) {
    String stamp = WeekTickets.stamp(ScheduleDays.read(scheduleId));
    try {
      if (manual) {
        ManualBuildController.publish(scheduleId, stamp, null);
      } else {
        GeneratedScheduleController.publish(scheduleId, stamp, null);
      }
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  @IsTest
  static void generatedSchedulesPublishRefusesAManualBuildDraft() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = manualDraft(ids);
      Test.startTest();
      String refused = refusal(draftId, false);
      Test.stopTest();
      Assert.isNotNull(refused, 'Refused');
      Assert.isTrue(
        refused.startsWith(
          'Only this week\'s Generated Schedule can be saved here.'
        ),
        refused
      );
      Assert.areEqual(0, publishedSchedules());
    }
  }

  @IsTest
  static void manualBuildsPublishRefusesAGeneratedDraft() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = generatedDraft(ids);
      Test.startTest();
      String refused = refusal(draftId, true);
      Test.stopTest();
      Assert.areEqual('A saved version can\'t be changed.', refused);
      Assert.areEqual(0, publishedSchedules());
    }
  }

  @IsTest
  static void aScheduleThatIsntThereIsRefusedOnBothScreens() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      // A schedule's Id that names no record.
      Id gone = Id.valueOf(
        Schedule__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
          .getKeyPrefix() + '000000000001'
      );
      Test.startTest();
      String onManualBuild = refusal(gone, true);
      String onGenerated = refusal(gone, false);
      Test.stopTest();
      Assert.areEqual(ScreenErrorWords.SCHEDULE_NOT_FOUND, onManualBuild);
      Assert.areEqual(ScreenErrorWords.SCHEDULE_NOT_FOUND, onGenerated);
      Assert.areEqual(0, publishedSchedules());
    }
  }
}
