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
    return noting(ids, noted, new List<String>{ 'Period 2' });
  }

  /** The same, with the noted item in each of the blocks named, each a placement of its own. */
  private static Id noting(
    Map<String, Id> ids,
    ScheduleGrid.Item noted,
    List<String> blockNames
  ) {
    Id draftId = ManualBuildController.startBlankWeek(
        ids.get('Main'),
        ids.get('Week 1')
      )
      .schedule.schedule.id;
    for (ScheduleDays.DayGrid read : ScheduleDays.read(draftId)) {
      if (read.day == MONDAY) {
        read.grid.items.add(noted);
        Integer g = SlotIds.indexOf(read.grid.groupIds(), ids.get('Group A'));
        for (String blockName : blockNames) {
          Integer b = SlotIds.indexOf(read.grid.blockIds(), ids.get(blockName));
          read.grid.rows[g][b] = String.valueOf(read.grid.items.size());
        }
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
      Assert.areEqual(
        'Rest',
        SetupMatchTestData.mondayAt(updated.view, 'Group B', 'Period 2')
      );
    }
  }

  // SPECIAL-1.7: a run only partly under the trip keeps the rest, as the imported week has it.
  @IsTest
  static void aRunPartlyUnderATripKeepsWhatTheTripDoesNotCover() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id draftId = noting(ids, new ScheduleGrid.Item('T', '', 'Zoo trip'));
      RecurringActivity__c swim = SetTimeTestData.recurring(
        ids,
        'Long swim',
        'Period 2'
      );
      swim.Length__c = 2;
      SetTimeGuard.defer();
      try {
        Database.insert(swim, AccessLevel.SYSTEM_MODE);
      } finally {
        SetTimeGuard.resume();
      }

      Test.startTest();
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Zoo trip',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2')
      );
      Assert.areEqual(
        'Long swim',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Lunch'),
        'The block the trip leaves keeps its part of the run, starting there'
      );
      Assert.areEqual(
        '^',
        SetupMatchTestData.mondayAt(updated.view, 'Group B', 'Lunch'),
        'Group B has the whole run'
      );
    }
  }

  // SPECIAL-1.7: two trips on one run in a row leave the rest between them as one run.
  @IsTest
  static void twoTripsOnOneRunLeaveTheRestBetweenThemAsOneRun() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id period3 = ShoreshTestData.timeBlock(ids.get('Main'), 'Period 3', 13)
        .Id;
      ids.put('Period 3', period3);
      SlotRunsTestData.useBlocks(
        new List<Id>{
          ids.get('Period 1'),
          ids.get('Period 2'),
          ids.get('Lunch'),
          period3
        }
      );
      Id draftId = noting(
        ids,
        new ScheduleGrid.Item('T', '', 'Zoo trip'),
        new List<String>{ 'Period 1', 'Period 3' }
      );
      RecurringActivity__c day = SetTimeTestData.recurring(
        ids,
        'Long day',
        'Period 1'
      );
      day.Length__c = 4;
      SetTimeGuard.defer();
      try {
        Database.insert(day, AccessLevel.SYSTEM_MODE);
      } finally {
        SetTimeGuard.resume();
      }

      Test.startTest();
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Long day',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2'),
        'The rest starts after the first trip'
      );
      Assert.areEqual(
        '^',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Lunch'),
        'and carries on as one run'
      );
      Assert.areEqual(
        'Zoo trip',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 3')
      );
    }
  }

  // SPECIAL-1.7: a timed set the trip takes for Group A frees Group A's own placement of it.
  @IsTest
  static void aGroupWhoseTimedSetATripTakesKeepsItsOwnPlacementOfIt() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id draftId = noting(ids, new ScheduleGrid.Item('T', '', 'Zoo trip'));
      ElectiveSet__c chugim = new ElectiveSet__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim'
      );
      Database.insert(chugim, AccessLevel.USER_MODE);
      SlotEdits.Result placed = ManualBuildController.saveSlots(
        draftId,
        new List<SlotEdits.Edit>{
          SlotRunsTestData.edit(
            SlotRunsTestData.at(
              MONDAY,
              ids.get('Group A'),
              ids.get('Period 1')
            ),
            new List<String>{ '' },
            new List<String>{ 'E:' + chugim.Id }
          )
        }
      );
      Assert.isTrue(placed.conflicts.isEmpty());
      Database.update(
        new ElectiveSet__c(
          Id = chugim.Id,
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
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 1'),
        'Kept: the set\'s time is the trip\'s for Group A'
      );
    }
  }

  // SPECIAL-1.7: a trip over part of a timed set leaves the group the rest, so its own placement
  // elsewhere stays left out, as at the set's time.
  @IsTest
  static void aTripOverPartOfATimedSetLeavesTheRestAtItsTime() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      Id draftId = noting(ids, new ScheduleGrid.Item('T', '', 'Zoo trip'));
      ElectiveSet__c chugim = new ElectiveSet__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim'
      );
      Database.insert(chugim, AccessLevel.USER_MODE);
      SlotEdits.Result placed = ManualBuildController.saveSlots(
        draftId,
        new List<SlotEdits.Edit>{
          SlotRunsTestData.edit(
            SlotRunsTestData.at(MONDAY, ids.get('Group A'), ids.get('Lunch')),
            new List<String>{ '' },
            new List<String>{ 'E:' + chugim.Id }
          )
        }
      );
      Assert.isTrue(placed.conflicts.isEmpty());
      // A double period, Period 1 to Period 2; the trip has Group A's Period 2.
      Database.update(
        new ElectiveSet__c(
          Id = chugim.Id,
          TimeBlock__c = ids.get('Period 1'),
          LastTimeBlock__c = ids.get('Period 2'),
          Monday__c = true
        ),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Chugim',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 1'),
        'The part the trip leaves'
      );
      Assert.areEqual(
        'Zoo trip',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2')
      );
      Assert.areEqual(
        '',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Lunch'),
        'Not carried: the set is at its time for Group A'
      );
    }
  }

  // SPECIAL-1.7: a placed event is kept on its cells as a noted one is.
  @IsTest
  static void aPlacedEventKeepsItsCells() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      SpecialEvent__c kept = new SpecialEvent__c(
        Season__c = ids.get('Season'),
        Name = 'Carnival'
      );
      Database.insert(kept, AccessLevel.USER_MODE);
      Id keptDraft = noting(
        ids,
        new ScheduleGrid.Item('S', kept.Id, 'Carnival')
      );
      restInPeriod2(ids);

      Test.startTest();
      SetupMatch.Updated updated = updateAll(keptDraft);
      Test.stopTest();

      Assert.isNull(updated.refused);
      Assert.areEqual(
        'Carnival',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2')
      );
    }
  }

  // SPECIAL-1.7: a placed event deleted since is left out with why, and setup comes in there.
  @IsTest
  static void aPlacedEventDeletedSinceIsLeftOutWithWhy() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      SpecialEvent__c gone = new SpecialEvent__c(
        Season__c = ids.get('Season'),
        Name = 'Fair'
      );
      Database.insert(gone, AccessLevel.USER_MODE);
      Database.delete(gone.Id, AccessLevel.USER_MODE);
      Id draftId = noting(ids, new ScheduleGrid.Item('S', gone.Id, 'Fair'));
      restInPeriod2(ids);

      Test.startTest();
      SetupMatch.Preview preview = SetupMatchController.getSetupChanges(
        draftId
      );
      SetupMatch.Updated updated = updateAll(draftId);
      Test.stopTest();

      Assert.isNotNull(
        SetupReminders.at(
          preview.dots,
          MONDAY,
          new List<Id>{ ids.get('Group A'), ids.get('Period 2') }
        ),
        'Said why it goes'
      );
      Assert.areEqual(
        'Rest',
        SetupMatchTestData.mondayAt(updated.view, 'Group A', 'Period 2')
      );
    }
  }
}
