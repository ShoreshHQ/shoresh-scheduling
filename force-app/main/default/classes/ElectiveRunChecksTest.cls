/**
 * What an elective run checks against the rest of the camp (repo ADR 0018 choices 33 and 34):
 * Finalize counts other programs at a place (ELECT-5.13), and a run notices when who shares a
 * session changed (ELECT-5.14). Every test acts as a scheduler with only the Shoresh Scheduler
 * permission set and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class ElectiveRunChecksTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);
  // Half of Salesforce's limits for one request (CORE-6.22), as ElectiveLargeCampTest holds a
  // large camp's saves to: queries under 50 of 100, CPU under 5 of 10 s, heap under 3 of 6 MB.
  private static final Integer HALF_QUERIES = 50;
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;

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
    Program__c teens = TestData.program(camp.ids.get('Season'), 'Teens');
    TimeBlock__c morning = new TimeBlock__c(
      Program__c = teens.Id,
      Name = 'Morning',
      StartTime__c = Time.newInstance(9, 0, 0, 0),
      EndTime__c = Time.newInstance(10, 0, 0, 0),
      PartOfDay__c = 'Morning',
      SortOrder__c = 1
    );
    Database.insert(morning, AccessLevel.SYSTEM_MODE);
    Division__c division = TestData.division(teens.Id, 'Teen groups');
    Group__c teen = TestData.groupIn(division.Id, 'Teen 1');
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

  // ELECT-5.13: the Range fits one group. Juniors' Chugim is there (Archery) on Monday's
  // Period 1, and Teens' published week has Teen 1 at Archery then too: two where one fits, so
  // Finalize is refused, naming what the other program does there. Before, only this program's
  // bunks were counted and it was finalized without a word.
  @IsTest
  static void finalizeCountsAnotherProgramAtThePlace() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Location__c range = new Location__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Range',
        GroupsThatFit__c = 1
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

  // ELECT-5.13: with room for everyone (the Range fits two), the other program counts and
  // Finalize goes through.
  @IsTest
  static void anotherProgramWithRoomLeftFinalizes() {
    System.runAs(TestData.scheduler()) {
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
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Test.stopTest();

      Assert.areEqual('Final', view.run.status);
    }
  }

  /** A Range that fits one group, where Archery is. */
  private static Id archeryAtARangeForOne(ElectiveSeatsCamp camp) {
    Location__c range = new Location__c(
      Season__c = camp.ids.get('Season'),
      Name = 'Range',
      GroupsThatFit__c = 1
    );
    Database.insert(range, AccessLevel.USER_MODE);
    Database.update(
      new Activity__c(Id = camp.ids.get('Archery'), Location__c = range.Id),
      AccessLevel.USER_MODE
    );
    return range.Id;
  }

  private static String finalizeNow(ElectiveSeatsCamp camp) {
    ElectiveSeatSaves.AssignRequest request = camp.everyoneInDrama(1);
    request.closedOfferingIds = ElectiveSeatsController.openRun(camp.runId)
      .closedOfferingIds;
    ElectiveSeats.RunView view = camp.assign(request);
    return finalizeRefusal(camp.runId, view.revision);
  }

  // ELECT-5.15 (Greg 2026-12-11): two bunks of Juniors take Chugim together, and the Range fits
  // one group. Only the campers who chose Archery are there, so that is one group. Before, each
  // bunk counted there, and Finalize was refused as double-booked.
  @IsTest
  static void bunksOfOneDivisionTakingAnElectiveAreOneGroupAtItsPlace() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      archeryAtARangeForOne(camp);
      Test.startTest();
      Assert.isNull(finalizeNow(camp));
      Test.stopTest();
      Assert.areEqual(
        'Final',
        [SELECT Status__c FROM ElectiveRun__c WHERE Id = :camp.runId].Status__c
      );
    }
  }

  // ELECT-5.15, ELECT-4.10: the bunks in No division share one session, so they are one group.
  @IsTest
  static void bunksInNoDivisionTakingAnElectiveAreOneGroupAtItsPlace() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      archeryAtARangeForOne(camp);
      Database.update(
        new Division__c(Id = camp.ids.get('Juniors'), NoDivision__c = true),
        AccessLevel.USER_MODE
      );
      Division__c holding = new Division__c(
        Program__c = camp.ids.get('Main'),
        Name = 'Group B',
        NoDivision__c = true
      );
      Database.insert(holding, AccessLevel.USER_MODE);
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = holding.Id),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      Assert.isNull(finalizeNow(camp));
      Test.stopTest();
    }
  }

  // ELECT-5.15: Seniors hold Chugim then too, but Archery isn't set up for them, so none of their
  // campers are at the Range.
  @IsTest
  static void anElectiveNotOpenToADivisionPutsNoneOfItAtThePlace() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      archeryAtARangeForOne(camp);
      Division__c seniors = TestData.division(camp.ids.get('Main'), 'Seniors');
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = seniors.Id),
        AccessLevel.USER_MODE
      );
      Database.insert(
        new ActivityEligibility__c(
          Activity__c = camp.ids.get('Archery'),
          Division__c = camp.ids.get('Juniors')
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      Assert.isNull(finalizeNow(camp));
      Test.stopTest();
    }
  }

  // ELECT-5.15: two electives of one set at one place are two groups there.
  @IsTest
  static void twoElectivesOfASetAtOnePlaceAreTwoGroupsThere() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Id rangeId = archeryAtARangeForOne(camp);
      Database.update(
        new Activity__c(Id = camp.ids.get('Pottery'), Location__c = rangeId),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      Assert.areEqual(
        'Double-booked on the schedule (Range, Monday, Period 1; Range, Tuesday, Period 1). Fix it, then finalize.',
        finalizeNow(camp)
      );
      Test.stopTest();
    }
  }

  // ELECT-5.15: another set on the schedule then counts the same way. On Monday, Group B takes
  // Arts in place of Chugim, and Arts' Ceramics is at the Range too: two groups where one fits.
  @IsTest
  static void anotherSetAtThePlaceThenCountsToo() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      Id rangeId = archeryAtARangeForOne(camp);
      Database.update(
        new Activity__c(Id = camp.ids.get('Ceramics'), Location__c = rangeId),
        AccessLevel.USER_MODE
      );
      ElectiveSet__c arts = new ElectiveSet__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Arts'
      );
      Database.insert(arts, AccessLevel.USER_MODE);
      Database.insert(
        new Offering__c(
          ElectiveSet__c = arts.Id,
          Activity__c = camp.ids.get('Ceramics'),
          Seats__c = 5
        ),
        AccessLevel.USER_MODE
      );
      ScheduleGrid both = camp.grid(new List<String>{ '1,', '2,' });
      both.items.add(new ScheduleGrid.Item('E', arts.Id, 'Arts'));
      ScheduleDaySaves.write(
        camp.scheduleId,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(MONDAY, both, 1)
        }
      );
      Test.startTest();
      Assert.areEqual(
        'Double-booked on the schedule (Range, Monday, Period 1). Fix it, then finalize.',
        finalizeNow(camp)
      );
      Test.stopTest();
    }
  }

  /** Monday with Group A and another row, "Bunk 9", both taking Chugim. */
  private static void alsoTakenBy(ElectiveSeatsCamp camp, Id bunkId) {
    ScheduleGrid both = camp.grid(new List<String>{ '1,', '1,' });
    both.groups[1] = new ScheduleGrid.GroupRef(bunkId, 'Bunk 9');
    ScheduleDaySaves.write(
      camp.scheduleId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(MONDAY, both, 1)
      }
    );
  }

  // ELECT-5.15, GEN-9.12: a row on the schedule whose bunk is in another program now still counts,
  // as the week's checks count it: Juniors' Chugim and the Teens bunk's are two groups.
  @IsTest
  static void aBunkNowInAnotherProgramStillCounts() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      archeryAtARangeForOne(camp);
      Program__c teens = TestData.program(camp.ids.get('Season'), 'Teens');
      Division__c division = TestData.division(teens.Id, 'Teen groups');
      alsoTakenBy(camp, TestData.groupIn(division.Id, 'Bunk 9').Id);
      Test.startTest();
      Assert.areEqual(
        'Double-booked on the schedule (Range, Monday, Period 1). Fix it, then finalize.',
        finalizeNow(camp)
      );
      Test.stopTest();
    }
  }

  // ELECT-5.15, GEN-9.12: one deleted since is in no division, so it counts on its own.
  @IsTest
  static void aBunkDeletedSinceStillCounts() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      archeryAtARangeForOne(camp);
      Group__c bunk = TestData.groupIn(camp.ids.get('Juniors'), 'Bunk 9');
      alsoTakenBy(camp, bunk.Id);
      Database.delete(bunk, AccessLevel.USER_MODE);
      Test.startTest();
      Assert.areEqual(
        'Double-booked on the schedule (Range, Monday, Period 1). Fix it, then finalize.',
        finalizeNow(camp)
      );
      Test.stopTest();
    }
  }

  private static void closeActivity(ElectiveSeatsCamp camp, Id activityId) {
    Database.insert(
      new WeekException__c(
        Week__c = camp.ids.get('Week 1'),
        Activity__c = activityId
      ),
      AccessLevel.SYSTEM_MODE
    );
  }

  /** Arts: Group B takes it on Monday, and its Ceramics is at the Range too (as the test above). */
  private static void artsAtTheRange(ElectiveSeatsCamp camp, Id rangeId) {
    Database.update(
      new Activity__c(Id = camp.ids.get('Ceramics'), Location__c = rangeId),
      AccessLevel.USER_MODE
    );
    ElectiveSet__c arts = new ElectiveSet__c(
      Season__c = camp.ids.get('Season'),
      Name = 'Arts'
    );
    Database.insert(arts, AccessLevel.USER_MODE);
    Database.insert(
      new Offering__c(
        ElectiveSet__c = arts.Id,
        Activity__c = camp.ids.get('Ceramics'),
        Seats__c = 5
      ),
      AccessLevel.USER_MODE
    );
    ScheduleGrid both = camp.grid(new List<String>{ '1,', '2,' });
    both.items.add(new ScheduleGrid.Item('E', arts.Id, 'Arts'));
    ScheduleDaySaves.write(
      camp.scheduleId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(MONDAY, both, 1)
      }
    );
  }

  // ELECT-4.13: another set's elective that is closed that week takes no room at its place.
  @IsTest
  static void anotherSetsClosedElectiveAtThePlaceTakesNoRoom() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      artsAtTheRange(camp, archeryAtARangeForOne(camp));
      closeActivity(camp, camp.ids.get('Ceramics'));
      Test.startTest();
      Assert.isNull(finalizeNow(camp));
      Test.stopTest();
    }
  }

  // ELECT-4.13, ELECT-5.15: a bunk deleted since counts on its own, but not a closed elective.
  @IsTest
  static void aClosedElectiveIsNotCountedForABunkDeletedSince() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      archeryAtARangeForOne(camp);
      Group__c bunk = TestData.groupIn(camp.ids.get('Juniors'), 'Bunk 9');
      alsoTakenBy(camp, bunk.Id);
      Database.delete(bunk, AccessLevel.USER_MODE);
      // The deleted bunk's Chugim lands on each elective of the set, Archery at the Range among
      // them; with Archery closed that week it takes no room there.
      closeActivity(camp, camp.ids.get('Archery'));
      Test.startTest();
      Assert.isNull(finalizeNow(camp));
      Test.stopTest();
    }
  }

  // ELECT-5.14: who shares a session is part of where the set sits. Group B moved to another
  // division after seats were assigned: its campers now take Seniors' times, not Juniors', so the
  // run shows the schedule changed and Finalize wants Assign again; once final, the run shows it
  // out of date. Before, the cells were the same, so the counts regrouped silently.
  @IsTest
  static void aBunkThatChangesDivisionShowsTheRunChanged() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Division__c seniors = TestData.division(camp.ids.get('Main'), 'Seniors');

      Test.startTest();
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = seniors.Id),
        AccessLevel.USER_MODE
      );
      ElectiveSeats.RunView moved = ElectiveSeatsController.openRun(camp.runId);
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
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Division__c seniors = TestData.division(camp.ids.get('Main'), 'Seniors');

      Test.startTest();
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = seniors.Id),
        AccessLevel.USER_MODE
      );
      ElectiveSeats.RunView after = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      Assert.areEqual('Final', view.run.status);
      Assert.isFalse(view.scheduleChanged, 'Not before the move');
      Assert.isTrue(after.scheduleChanged, 'Out of date: said on the screen');
    }
  }

  /**
   * Teens at a large camp's size (LargeCampTestData: 40 groups), published for Week 1 in four
   * time blocks at Main's own clock times (Periods 1 to 4), Monday to Friday: 800 cells, each at
   * one of 20 activities' places, Chugim's three among them. Every place fits 50, so nothing is
   * double-booked and Finalize goes all the way.
   */
  private class LargeTeens {
    ElectiveSeatsCamp camp;
    Id seasonId;
    Id teensId;
    List<Id> activityIds = new List<Id>();
    List<TimeBlock__c> blocks = new List<TimeBlock__c>();
    List<Group__c> groups = new List<Group__c>();

    LargeTeens(ElectiveSeatsCamp camp) {
      this.camp = camp;
      seasonId = camp.ids.get('Season');
      SetTimeGuard.defer();
      try {
        placeActivities();
        makeProgram();
        SetTimeGuard.checkPending();
      } finally {
        SetTimeGuard.resume();
      }
      publishWeek();
    }

    /** Chugim's three activities and 17 more, each at its own place that fits 50. */
    void placeActivities() {
      List<Activity__c> more = new List<Activity__c>();
      for (Integer a = 4; a <= 20; a++) {
        more.add(TestData.activity(seasonId, 'Teen activity ' + a, null));
      }
      Database.insert(more, AccessLevel.SYSTEM_MODE);
      activityIds.add(camp.ids.get('Archery'));
      activityIds.add(camp.ids.get('Drama'));
      activityIds.add(camp.ids.get('Pottery'));
      for (Activity__c each : more) {
        activityIds.add(each.Id);
      }
      List<Location__c> places = new List<Location__c>();
      for (Integer a = 0; a < activityIds.size(); a++) {
        places.add(
          new Location__c(
            Season__c = seasonId,
            Name = 'Place ' + (a + 1),
            GroupsThatFit__c = 50
          )
        );
      }
      Database.insert(places, AccessLevel.SYSTEM_MODE);
      List<Activity__c> placed = new List<Activity__c>();
      for (Integer a = 0; a < activityIds.size(); a++) {
        placed.add(
          new Activity__c(Id = activityIds[a], Location__c = places[a].Id)
        );
      }
      Database.update(placed, AccessLevel.SYSTEM_MODE);
    }

    /** Teens: four time blocks at Main's Periods 1 to 4, and 40 groups in one division. */
    void makeProgram() {
      teensId = TestData.program(seasonId, 'Teens').Id;
      for (Integer b = 1; b <= 4; b++) {
        blocks.add(
          new TimeBlock__c(
            Program__c = teensId,
            Name = 'Teen period ' + b,
            StartTime__c = Time.newInstance(8 + b, 0, 0, 0),
            EndTime__c = Time.newInstance(8 + b, 45, 0, 0),
            PartOfDay__c = 'Morning',
            SortOrder__c = b
          )
        );
      }
      Database.insert(blocks, AccessLevel.SYSTEM_MODE);
      Id divisionId = TestData.division(teensId, 'Teen groups').Id;
      for (Integer g = 0; g < LargeCampTestData.LARGE_GROUPS; g++) {
        groups.add(
          new Group__c(
            Division__c = divisionId,
            Name = 'Teen ' + (g + 1),
            Availability__c = 'AllDay',
            SortOrder__c = g
          )
        );
      }
      Database.insert(groups, AccessLevel.SYSTEM_MODE);
    }

    /** Week 1 published, Monday to Friday, every group busy in every block. */
    void publishWeek() {
      Schedule__c published = new Schedule__c(
        Program__c = teensId,
        Week__c = camp.ids.get('Week 1'),
        Name = 'Teens Week 1',
        Status__c = 'Published',
        Origin__c = 'Manual'
      );
      List<ScheduleDaySaves.DaySave> days = new List<ScheduleDaySaves.DaySave>();
      for (Integer d = 0; d < 5; d++) {
        days.add(
          new ScheduleDaySaves.DaySave(MONDAY.addDays(d), dayOf(d), null)
        );
      }
      PublishedGuard.allow();
      try {
        Database.insert(published, AccessLevel.SYSTEM_MODE);
        ScheduleDaySaves.write(published.Id, days);
      } finally {
        PublishedGuard.done();
      }
    }

    /** One day's grid: each group's place moves on block by block and day by day. */
    ScheduleGrid dayOf(Integer d) {
      ScheduleGrid grid = new ScheduleGrid();
      for (TimeBlock__c block : blocks) {
        String hour = String.valueOf(block.StartTime__c.hour()).leftPad(2, '0');
        grid.blocks.add(
          new ScheduleGrid.Block(block.Id, block.Name)
            .at(hour + ':00', hour + ':45')
        );
      }
      for (Integer a = 0; a < activityIds.size(); a++) {
        grid.items.add(
          new ScheduleGrid.Item('A', activityIds[a], 'Activity ' + a)
        );
      }
      for (Integer g = 0; g < groups.size(); g++) {
        grid.groups.add(
          new ScheduleGrid.GroupRef(groups[g].Id, groups[g].Name)
        );
        List<String> row = new List<String>();
        for (Integer b = 0; b < blocks.size(); b++) {
          // Item numbers start at 1.
          row.add(String.valueOf(Math.mod(g + b + d, activityIds.size()) + 1));
        }
        grid.rows.add(row);
      }
      return grid;
    }
  }

  // ELECT-5.13, CORE-6.22: Finalize at a large camp's size, with a second program at the same
  // places all week (40 groups, 800 published cells), stays under half the limits for one
  // request: other programs are read once and looked up by day, never once per seat or cell.
  @IsTest
  static void finalizeWithALargeSecondProgramIsUnderHalfTheLimits() {
    System.runAs(TestData.scheduler()) {
      // Chugim in Periods 1 to 4, Monday to Friday, for both bunks: 20 elective times, as many
      // campers as Finalize names in one request (99: 1,980 seats, each counting three rows of
      // ElectiveSeatSaves' 6,000), saved in one request.
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(
          (ElectiveSeatSaves.ONE_SAVE_ROWS - 20) /
          (20 * ElectiveFinalize.NAMED_SEAT_ROWS)
        )
        .wholeWeek();
      LargeTeens teens = new LargeTeens(camp);
      Assert.areEqual(LargeCampTestData.LARGE_GROUPS, teens.groups.size());
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDramaAllWeek(1));
      CampLabels.forget();

      Test.startTest();
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Integer queries = Limits.getQueries();
      Integer cpu = Limits.getCpuTime();
      Integer heap = Limits.getHeapSize();
      Test.stopTest();

      Assert.areEqual('Final', view.run.status);
      Assert.isTrue(
        queries < HALF_QUERIES,
        'Finalize used ' + queries + ' queries'
      );
      Assert.isTrue(cpu < HALF_CPU_MS, 'Finalize used ' + cpu + ' ms of CPU');
      Assert.isTrue(
        heap < HALF_HEAP,
        'Finalize held ' + heap + ' bytes of heap'
      );
    }
  }
}
