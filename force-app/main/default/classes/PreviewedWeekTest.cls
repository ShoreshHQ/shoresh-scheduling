/**
 * The week a preview read, handed to the publish that follows it in the same request (an AI's
 * Publish): used only for the same draft and the same days; a publish handed none, or another
 * draft's, or one read from days changed since, reads the week itself. Synthetic camp
 * (GeneratedTestData); Group A is renamed after the preview, so which names a publish's days
 * get shows which was used.
 */
@IsTest
private class PreviewedWeekTest {
  private static Id startedBlank(Map<String, Id> ids) {
    GeneratedSetup setup = new GeneratedSetup(
      ids.get('Main'),
      ids.get('Week 1')
    );
    return GeneratedDrafts.startBlank(setup, setup.blankWeek());
  }

  private static void renameGroupA(Map<String, Id> ids) {
    SetTimeGuard.defer();
    try {
      Database.update(
        new Group__c(Id = ids.get('Group A'), Name = 'Bunk Nine'),
        AccessLevel.SYSTEM_MODE
      );
    } finally {
      SetTimeGuard.resume();
    }
  }

  private static Schedule__c draftOf(Map<String, Id> ids, Id draftId) {
    return new Schedule__c(
      Id = draftId,
      Program__c = ids.get('Main'),
      Week__c = ids.get('Week 1')
    );
  }

  private static PreviewedWeek previewOf(Schedule__c draft) {
    List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
    return PreviewedWeek.of(draft, days, WeekTickets.stamp(days));
  }

  /** Group A's name on the first day, once the publish's days are named. */
  private static String groupAAfter(
    PreviewedWeek previewed,
    Schedule__c draft
  ) {
    List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
    PreviewedWeek.specialsOf(previewed, draft, days);
    return days[0].grid.groups[GeneratedTestData.GROUP_A].name;
  }

  @IsTest
  static void thePreviewOfTheSameDaysIsUsed() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Schedule__c draft = draftOf(ids, startedBlank(ids));
      Test.startTest();
      PreviewedWeek previewed = previewOf(draft);
      renameGroupA(ids);
      List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
      List<ScheduleSpecials.Special> specials = PreviewedWeek.specialsOf(
        previewed,
        draft,
        days
      );
      Test.stopTest();
      Assert.areEqual(
        'Group A',
        days[0].grid.groups[GeneratedTestData.GROUP_A].name
      );
      Assert.isTrue(specials === previewed.specials);
    }
  }

  @IsTest
  static void noPreviewIsReadAsTheScreensPublishReadsIt() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Schedule__c draft = draftOf(ids, startedBlank(ids));
      Test.startTest();
      renameGroupA(ids);
      String named = groupAAfter(null, draft);
      Test.stopTest();
      Assert.areEqual('Bunk Nine', named);
    }
  }

  @IsTest
  static void anotherDraftsPreviewIsNotUsed() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Schedule__c draft = draftOf(ids, startedBlank(ids));
      Schedule__c another = draftOf(
        ids,
        Id.valueOf(
          Schedule__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
            .getKeyPrefix() + '000000000001'
        )
      );
      Test.startTest();
      List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
      PreviewedWeek previewed = PreviewedWeek.of(
        another,
        days,
        WeekTickets.stamp(days)
      );
      renameGroupA(ids);
      String named = groupAAfter(previewed, draft);
      Test.stopTest();
      Assert.areEqual('Bunk Nine', named);
    }
  }

  @IsTest
  static void aPreviewOfDaysChangedSinceIsNotUsed() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Schedule__c draft = draftOf(ids, startedBlank(ids));
      Test.startTest();
      PreviewedWeek previewed = previewOf(draft);
      saveMondayAgain(draft.Id);
      renameGroupA(ids);
      String named = groupAAfter(previewed, draft);
      Test.stopTest();
      Assert.areEqual('Bunk Nine', named);
    }
  }

  // A publish refused for a week changed since its preview is refused again with that preview;
  // with a new one it publishes the week by setup's names now.
  @IsTest
  static void aRefusedPublishPublishesSetupsNamesWithANewPreview() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = startedBlank(ids);
      Test.startTest();
      SchedulePublish.Preview seen = GeneratedScheduleController.previewPublish(
        draftId
      );
      saveMondayAgain(draftId);
      SchedulePublish.Result refused = ScreenPublish.generated(draftId, seen);
      renameGroupA(ids);
      SchedulePublish.Result again = ScreenPublish.generated(draftId, seen);
      SchedulePublish.Result published = ScreenPublish.generated(
        draftId,
        GeneratedScheduleController.previewPublish(draftId)
      );
      Test.stopTest();
      Assert.isTrue(refused.draftChanged);
      Assert.isTrue(again.draftChanged);
      Assert.isFalse(published.draftChanged || published.publishedChanged);
      Assert.areEqual(
        'Bunk Nine',
        ScheduleDays.read(published.published.id)[0]
          .grid.groups[GeneratedTestData.GROUP_A]
          .name
      );
    }
  }

  /** Monday saved again as it is: a new revision, so the week's stamp changes. */
  private static void saveMondayAgain(Id draftId) {
    ScheduleDays.DayGrid monday = ScheduleDays.read(draftId)[0];
    ScheduleDaySaves.write(
      draftId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(monday.day, monday.grid, monday.revision)
      }
    );
  }
}
