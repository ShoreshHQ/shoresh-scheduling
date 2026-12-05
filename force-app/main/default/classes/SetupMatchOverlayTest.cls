/**
 * "Update to match setup" with a trip or special event in the week (SPECIAL-1.7, Greg 2026-12-05:
 * a trip is an overlay of exactly its cells). Synthetic camp (SetupMatchTestData, as
 * SetupMatchTest): Group A and Group B, Period 1, Period 2 and Lunch, Main on Mondays; Week 1's
 * Manual Build starts blank, then Group A's Monday Period 2 holds what a file noted.
 */
@IsTest
private class SetupMatchOverlayTest {
  private static final Date MONDAY = SetupMatchTestData.MONDAY;

  /** Week 1's Manual Build, blank, with the noted item in Group A's Monday Period 2. */
  private static Id noting(Map<String, Id> ids, ScheduleGrid.Item noted) {
    Id draftId = ManualBuildController.startBlankWeek(
        ids.get('Main'),
        ids.get('Week 1')
      )
      .schedule.schedule.id;
    for (ScheduleDays.DayGrid read : ScheduleDays.read(draftId)) {
      if (read.day == MONDAY) {
        read.grid.items.add(noted);
        Integer g = SlotIds.indexOf(read.grid.groupIds(), ids.get('Group A'));
        Integer b = SlotIds.indexOf(read.grid.blockIds(), ids.get('Period 2'));
        read.grid.rows[g][b] = String.valueOf(read.grid.items.size());
        ScheduleDaySaves.write(
          draftId,
          new List<ScheduleDaySaves.DaySave>{
            new ScheduleDaySaves.DaySave(read.day, read.grid, read.revision)
          }
        );
      }
    }
    return draftId;
  }

  /** Every change the preview lists, made. */
  private static SetupMatch.Updated updateAll(Id draftId) {
    SetupMatch.Preview preview = SetupMatchController.getSetupChanges(draftId);
    SetupMatch.Ask ask = new SetupMatch.Ask();
    ask.keys = SetupMatchTestData.keysOf(preview);
    ask.seenRevisions = preview.revisions;
    ask.versionKept = false;
    return SetupMatchController.updateToMatchSetup(draftId, ask);
  }

  /** Rest, a recurring activity for everyone in Period 2 on Mondays, added to setup now. */
  private static void restInPeriod2(Map<String, Id> ids) {
    SetTimeGuard.defer();
    try {
      Database.insert(
        SetTimeTestData.recurring(ids, 'Rest', 'Period 2'),
        AccessLevel.SYSTEM_MODE
      );
    } finally {
      SetTimeGuard.resume();
    }
  }

  // SPECIAL-1.7
  @IsTest
  static void aTripKeepsItsCellsAndARecurringActivityNewlySetUpThereGivesWayForThatGroup() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id draftId = noting(ids, new ScheduleGrid.Item('T', '', 'Zoo trip'));
      restInPeriod2(ids);

      Test.startTest();
      SetupMatch.Preview preview = SetupMatchController.getSetupChanges(
        draftId
      );
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNull(
        SetupReminders.at(
          preview.dots,
          MONDAY,
          new List<Id>{ ids.get('Group A'), ids.get('Period 2') }
        ),
        'Nothing is offered over the trip'
      );
      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Zoo trip',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2'),
        'The trip wins its cell'
      );
      Assert.areEqual(
        'Rest',
        SetupMatchTestData.mondayAt(updated.view, 'Group B', 'Period 2'),
        'Everywhere else Rest comes in as setup has it'
      );
    }
  }

  // SPECIAL-1.7: a timed elective set gives way too.
  @IsTest
  static void aTripKeepsItsCellsUnderAnElectiveSetGivenATime() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id draftId = noting(ids, new ScheduleGrid.Item('T', '', 'Zoo trip'));
      Database.insert(
        new ElectiveSet__c(
          Season__c = ids.get('Season'),
          Name = 'Chugim',
          TimeBlock__c = ids.get('Period 2'),
          Monday__c = true
        ),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Zoo trip',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2')
      );
      Assert.areEqual(
        'Chugim',
        SetupMatchTestData.mondayAt(updated.view, 'Group B', 'Period 2')
      );
    }
  }

  // SPECIAL-1.7: an event a file noted is an overlay as a trip is.
  @IsTest
  static void anEventANotedFileHadKeepsItsCellsToo() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id draftId = noting(ids, new ScheduleGrid.Item('S', '', 'Carnival'));
      restInPeriod2(ids);

      Test.startTest();
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Carnival',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2')
      );
    }
  }
}
