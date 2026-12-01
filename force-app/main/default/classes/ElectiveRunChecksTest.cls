/**
 * What an elective run checks against the rest of the camp (repo ADR 0018 choices 33 and 34):
 * Finalize counts other programs at a place (ELECT-5.13), and a run notices when who shares a
 * session changed (ELECT-5.14). Every test acts as a scheduler with only the Shoresh Scheduler
 * permission set and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class ElectiveRunChecksTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);

  private static String finalizeRefusal(Id runId, Decimal revision) {
    try {
      ElectiveSeatsController.finalizeRun(runId, revision);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  /**
   * Teens, a second program of the season: Morning (09:00 to 10:00), Teen 1 in Teen groups, and
   * Week 1 published with Teen 1 at Archery on Monday morning.
   */
  private static void teensAtArcheryOnMonday(ElectiveSeatsCamp camp) {
    Program__c teens = ShoreshTestData.program(camp.ids.get('Season'), 'Teens');
    TimeBlock__c morning = new TimeBlock__c(
      Program__c = teens.Id,
      Name = 'Morning',
      StartTime__c = Time.newInstance(9, 0, 0, 0),
      EndTime__c = Time.newInstance(10, 0, 0, 0),
      PartOfDay__c = 'Morning',
      SortOrder__c = 1
    );
    Database.insert(morning, AccessLevel.SYSTEM_MODE);
    Division__c division = ShoreshTestData.division(teens.Id, 'Teen groups');
    Group__c teen = ShoreshTestData.groupIn(division.Id, 'Teen 1');
    ScheduleGrid grid = new ScheduleGrid();
    grid.blocks.add(
      new ScheduleGrid.Block(morning.Id, 'Morning').at('09:00', '10:00')
    );
    grid.groups.add(new ScheduleGrid.GroupRef(teen.Id, 'Teen 1'));
    grid.items.add(
      new ScheduleGrid.Item('A', camp.ids.get('Archery'), 'Archery')
    );
    grid.rows.add(new List<String>{ '1' });
    Schedule__c published = new Schedule__c(
      Program__c = teens.Id,
      Week__c = camp.ids.get('Week 1'),
      Name = 'Teens Week 1',
      Status__c = 'Published',
      Origin__c = 'Manual'
    );
    // Written directly, as Publish would write a published one (PublishedGuard).
    PublishedGuard.allow();
    try {
      Database.insert(published, AccessLevel.SYSTEM_MODE);
      ScheduleDaySaves.write(
        published.Id,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(MONDAY, grid, null)
        }
      );
    } finally {
      PublishedGuard.done();
    }
  }

  // ELECT-5.13: the Range fits two bunks. Chugim's two bunks are there (Archery) on Monday's
  // Period 1, and Teens' published week has Teen 1 at Archery then too: three where two fit, so
  // Finalize is refused, naming what the other program does there. Before, only this program's
  // bunks were counted and it was finalized without a word.
  @IsTest
  static void finalizeCountsAnotherProgramAtThePlace() {
    System.runAs(ShoreshTestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Location__c range = new Location__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Range',
        GroupsThatFit__c = 2
      );
      Database.insert(range, AccessLevel.USER_MODE);
      Database.update(
        new Activity__c(Id = camp.ids.get('Archery'), Location__c = range.Id),
        AccessLevel.USER_MODE
      );
      teensAtArcheryOnMonday(camp);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      Integer before = Limits.getQueries();
      String refusal = finalizeRefusal(camp.runId, view.revision);
      Integer used = Limits.getQueries() - before;
      Test.stopTest();

      Assert.areEqual(
        'Double-booked on the schedule (Range, Monday, Period 1, in use by Archery). Fix it, then finalize.',
        refusal
      );
      Assert.isTrue(used <= 40, 'Finalize stays bounded: ' + used);
      Assert.areEqual(
        'Committed',
        [SELECT Status__c FROM ElectiveRun__c WHERE Id = :camp.runId].Status__c
      );
    }
  }

  // ELECT-5.13: with room for everyone (the Range fits three), the other program counts and
  // Finalize goes through.
  @IsTest
  static void anotherProgramWithRoomLeftFinalizes() {
    System.runAs(ShoreshTestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Location__c range = new Location__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Range',
        GroupsThatFit__c = 3
      );
      Database.insert(range, AccessLevel.USER_MODE);
      Database.update(
        new Activity__c(Id = camp.ids.get('Archery'), Location__c = range.Id),
        AccessLevel.USER_MODE
      );
      teensAtArcheryOnMonday(camp);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Test.stopTest();

      Assert.areEqual('Final', view.run.status);
    }
  }

  // ELECT-5.14: who shares a session is part of where the set sits. Group B moved to another
  // division after seats were assigned: its campers now take Seniors' times, not Juniors', so the
  // run shows the schedule changed and Finalize wants Assign again; once final, the run shows it
  // out of date. Before, the cells were the same, so the counts regrouped silently.
  @IsTest
  static void aBunkThatChangesDivisionShowsTheRunChanged() {
    System.runAs(ShoreshTestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Division__c seniors = ShoreshTestData.division(
        camp.ids.get('Main'),
        'Seniors'
      );

      Test.startTest();
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = seniors.Id),
        AccessLevel.USER_MODE
      );
      ElectiveSeats.RunView moved = ElectiveSeatsController.openRun(
        camp.runId
      );
      String refusal = finalizeRefusal(camp.runId, moved.revision);
      Test.stopTest();

      Assert.isFalse(view.scheduleChanged, 'Not before the move');
      Assert.isTrue(moved.scheduleChanged, 'Said on the screen');
      Assert.areEqual(4, moved.times.size(), 'Two divisions, two days');
      Assert.areEqual(
        'Schedule changed since seats were assigned. Assign again first.',
        refusal
      );
    }
  }

  // ELECT-5.14: a final run, too, notices a bunk that changed division since.
  @IsTest
  static void aFinalRunIsOutOfDateWhenABunkChangesDivision() {
    System.runAs(ShoreshTestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Division__c seniors = ShoreshTestData.division(
        camp.ids.get('Main'),
        'Seniors'
      );

      Test.startTest();
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = seniors.Id),
        AccessLevel.USER_MODE
      );
      ElectiveSeats.RunView after = ElectiveSeatsController.openRun(
        camp.runId
      );
      Test.stopTest();

      Assert.areEqual('Final', view.run.status);
      Assert.isFalse(view.scheduleChanged, 'Not before the move');
      Assert.isTrue(after.scheduleChanged, 'Out of date: said on the screen');
    }
  }
}
