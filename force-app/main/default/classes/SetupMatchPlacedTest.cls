/**
 * The placed records "Update to match setup" looks for (SetupMatchPlaced, LOCK-5.7), as a
 * scheduler with the Shoresh Scheduler permission set: a placed elective set deleted since is
 * gone; a name only (not set up yet) is never looked for, even one that reads like a record Id.
 * Synthetic camp: SetupMatchTestData.
 */
@IsTest
private class SetupMatchPlacedTest {
  /** One day holding these items, each in a cell of its own (rows don't matter here). */
  private static List<ScheduleDays.DayGrid> dayHolding(
    List<ScheduleGrid.Item> items
  ) {
    ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
    day.day = SetupMatchTestData.MONDAY;
    day.grid = new ScheduleGrid();
    day.grid.items.addAll(items);
    return new List<ScheduleDays.DayGrid>{ day };
  }

  // LOCK-5.7
  @IsTest
  static void aNameThatReadsLikeAnIdIsNeverLookedForAndADeletedSetIsGone() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetupMatchTestData.camp();
      ElectiveSet__c kept = new ElectiveSet__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim'
      );
      ElectiveSet__c deleted = new ElectiveSet__c(
        Season__c = ids.get('Season'),
        Name = 'Moadon'
      );
      Database.insert(
        new List<ElectiveSet__c>{ kept, deleted },
        AccessLevel.USER_MODE
      );
      Database.delete(deleted.Id, AccessLevel.USER_MODE);
      // Named only, 15 and 18 letters and digits: text Id.valueOf may read as an Id.
      ScheduleGrid.Item fifteen = new ScheduleGrid.Item(
        'E',
        '',
        'Woodworking2026'
      );
      ScheduleGrid.Item eighteen = new ScheduleGrid.Item(
        'E',
        '',
        'Woodworking2026abc'
      );
      Test.startTest();
      Integer before = Limits.getQueries();
      SetupMatchPlaced placed = new SetupMatchPlaced(
        dayHolding(
          new List<ScheduleGrid.Item>{
            fifteen,
            eighteen,
            new ScheduleGrid.Item('E', kept.Id, 'Chugim'),
            new ScheduleGrid.Item('E', deleted.Id, 'Moadon')
          }
        )
      );
      Integer used = Limits.getQueries() - before;
      Test.stopTest();
      Assert.isFalse(placed.isGone(SlotIds.of(fifteen)));
      Assert.isFalse(placed.isGone(SlotIds.of(eighteen)));
      Assert.isFalse(placed.isGone('E:' + kept.Id));
      Assert.isTrue(placed.isGone('E:' + deleted.Id));
      Assert.areEqual(1, used, 'One query for the elective sets');

      // Named only, nothing is looked for at all.
      SetupMatchPlaced names = new SetupMatchPlaced(
        dayHolding(new List<ScheduleGrid.Item>{ fifteen, eighteen })
      );
      Assert.isFalse(names.isGone(SlotIds.of(fifteen)));
    }
  }
}
