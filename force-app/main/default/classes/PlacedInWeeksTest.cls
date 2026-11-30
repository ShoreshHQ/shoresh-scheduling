/**
 * Slots already placed in a week's drafts (desktop ExclusionConfirmDialog's count): by group, by
 * activity (each block of a longer one counts), and by location (its activities' cells), in
 * Manual Build and Generated Schedule drafts only. Synthetic camp (ShoreshTestData).
 */
@IsTest
private class PlacedInWeeksTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);

  private class Camp {
    Map<String, Id> ids = new Map<String, Id>();
    List<Week__c> weeks;
  }

  private static Camp camp() {
    Camp c = new Camp();
    Season__c season = ShoreshTestData.fullSeason(
      ShoreshTestData.camp('Test Camp').Id
    );
    c.ids = ShoreshTestData.placesAndActivities(season.Id);
    c.weeks = [
      SELECT Id, StartDate__c
      FROM Week__c
      WHERE Season__c = :season.Id
      ORDER BY StartDate__c
    ];
    Program__c program = [
      SELECT Id
      FROM Program__c
      WHERE Season__c = :season.Id
    ];
    c.ids.put('Main', program.Id);
    for (Group__c grp : [
      SELECT Id, Name
      FROM Group__c
      WHERE Division__r.Program__c = :program.Id
    ]) {
      c.ids.put(grp.Name, grp.Id);
    }
    return c;
  }

  /** Swim for Group A in both blocks of Monday; nothing for Group B. kind: Status/Origin. */
  private static void draftWithSwim(Camp c, Week__c week, String kind) {
    List<String> statusAndOrigin = kind.split('/');
    Schedule__c schedule = new Schedule__c(
      Program__c = c.ids.get('Main'),
      Week__c = week.Id,
      Name = 'Draft',
      Status__c = statusAndOrigin[0],
      Origin__c = statusAndOrigin[1]
    );
    if (schedule.Status__c == 'Version') {
      schedule.VersionReason__c = 'SavedByHand';
    }
    Database.insert(schedule, AccessLevel.SYSTEM_MODE);
    List<TimeBlock__c> blocks = [
      SELECT Id, Name
      FROM TimeBlock__c
      WHERE Program__c = :c.ids.get('Main')
      ORDER BY StartTime__c
    ];
    ScheduleGrid grid = new ScheduleGrid();
    for (TimeBlock__c block : blocks) {
      grid.blocks.add(
        new ScheduleGrid.Block(block.Id, block.Name).at('09:00', '09:45')
      );
    }
    grid.items.add(new ScheduleGrid.Item('A', c.ids.get('Swim'), 'Swim'));
    grid.groups.add(new ScheduleGrid.GroupRef(c.ids.get('Group A'), 'Group A'));
    grid.groups.add(new ScheduleGrid.GroupRef(c.ids.get('Group B'), 'Group B'));
    grid.rows.add(new List<String>{ '1', '^' });
    grid.rows.add(new List<String>{ '', '' });
    ScheduleDaySaves.write(
      schedule.Id,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(week.StartDate__c, grid, null)
      }
    );
  }

  private static RunsIn.WeekOff ask(Id target, Id week) {
    RunsIn.WeekOff off = new RunsIn.WeekOff();
    off.target = target;
    off.week = week;
    return off;
  }

  private static Map<String, Integer> counted(
    Camp c,
    List<RunsIn.WeekOff> asks
  ) {
    Map<Id, String> names = new Map<Id, String>();
    for (String name : c.ids.keySet()) {
      names.put(c.ids.get(name), name);
    }
    Map<String, Integer> result = new Map<String, Integer>();
    for (PlacedInWeeks.Placed placed : RunsInController.placedInWeeks(asks)) {
      String weekName = placed.week == c.weeks[0].Id ? 'Week 1' : 'Week 2';
      result.put(names.get(placed.target) + ' ' + weekName, placed.cells);
    }
    return result;
  }

  @IsTest
  static void countsEachBlockByGroupActivityAndLocation() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      draftWithSwim(c, c.weeks[0], 'Draft/Manual');
      Id week1 = c.weeks[0].Id;
      Test.startTest();
      Map<String, Integer> found = counted(
        c,
        new List<RunsIn.WeekOff>{
          ask(c.ids.get('Group A'), week1),
          ask(c.ids.get('Group B'), week1),
          ask(c.ids.get('Swim'), week1),
          ask(c.ids.get('Pool'), week1),
          ask(c.ids.get('Gym'), week1),
          ask(c.ids.get('Group A'), c.weeks[1].Id)
        }
      );
      Test.stopTest();
      Assert.areEqual(
        new Map<String, Integer>{
          'Group A Week 1' => 2,
          'Swim Week 1' => 2,
          'Pool Week 1' => 2
        },
        found
      );
    }
  }

  // WEEK-6.17: a fixed or recurring activity counts its own cells, and its location counts them,
  // so turning one off for a week where it is placed asks first (desktop ExclusionConfirmDialog).
  @IsTest
  static void fixedAndRecurringActivitiesCountTheirCellsAndTheirLocations() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      List<TimeBlock__c> blocks = [
        SELECT Id, Name
        FROM TimeBlock__c
        WHERE Program__c = :c.ids.get('Main')
        ORDER BY StartTime__c
      ];
      FixedActivity__c flagpole = new FixedActivity__c(
        Program__c = c.ids.get('Main'),
        Name = 'Flagpole',
        TimeBlock__c = blocks[0].Id,
        Length__c = 1,
        Location__c = c.ids.get('Gym')
      );
      RecurringActivity__c rest = new RecurringActivity__c(
        Program__c = c.ids.get('Main'),
        Name = 'Rest',
        TimeBlock__c = blocks[1].Id,
        Length__c = 1,
        Monday__c = true,
        Location__c = c.ids.get('Field A')
      );
      Database.insert(
        new List<SObject>{ flagpole, rest },
        AccessLevel.USER_MODE
      );
      c.ids.put('Flagpole', flagpole.Id);
      c.ids.put('Rest', rest.Id);
      Schedule__c schedule = new Schedule__c(
        Program__c = c.ids.get('Main'),
        Week__c = c.weeks[0].Id,
        Name = 'Draft',
        Status__c = 'Draft',
        Origin__c = 'Manual'
      );
      Database.insert(schedule, AccessLevel.SYSTEM_MODE);
      ScheduleGrid grid = new ScheduleGrid();
      for (TimeBlock__c block : blocks) {
        grid.blocks.add(
          new ScheduleGrid.Block(block.Id, block.Name).at('09:00', '09:45')
        );
      }
      grid.items.add(new ScheduleGrid.Item('F', flagpole.Id, 'Flagpole'));
      grid.items.add(new ScheduleGrid.Item('R', rest.Id, 'Rest'));
      grid.groups.add(
        new ScheduleGrid.GroupRef(c.ids.get('Group A'), 'Group A')
      );
      grid.groups.add(
        new ScheduleGrid.GroupRef(c.ids.get('Group B'), 'Group B')
      );
      grid.rows.add(new List<String>{ '1', '2' });
      grid.rows.add(new List<String>{ '1', '2' });
      ScheduleDaySaves.write(
        schedule.Id,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(c.weeks[0].StartDate__c, grid, null)
        }
      );
      Id week1 = c.weeks[0].Id;
      Test.startTest();
      Map<String, Integer> found = counted(
        c,
        new List<RunsIn.WeekOff>{
          ask(flagpole.Id, week1),
          ask(rest.Id, week1),
          ask(c.ids.get('Gym'), week1),
          ask(c.ids.get('Field A'), week1)
        }
      );
      Test.stopTest();
      Assert.areEqual(
        new Map<String, Integer>{
          'Flagpole Week 1' => 2,
          'Rest Week 1' => 2,
          'Gym Week 1' => 2,
          'Field A Week 1' => 2
        },
        found
      );
    }
  }

  @IsTest
  static void aGeneratedDraftCountsAndAVersionDoesNot() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      draftWithSwim(c, c.weeks[0], 'Version/Manual');
      draftWithSwim(c, c.weeks[1], 'Draft/Generated');
      Test.startTest();
      Map<String, Integer> found = counted(
        c,
        new List<RunsIn.WeekOff>{
          ask(c.ids.get('Group A'), c.weeks[0].Id),
          ask(c.ids.get('Group A'), c.weeks[1].Id)
        }
      );
      Test.stopTest();
      Assert.areEqual(new Map<String, Integer>{ 'Group A Week 2' => 2 }, found);
    }
  }

  @IsTest
  static void someoneWithoutShoreshIsRefusedInPlainWords() {
    Camp c;
    System.runAs(ShoreshTestData.scheduler()) {
      c = camp();
    }
    System.runAs(ShoreshTestData.outsider()) {
      try {
        RunsInController.placedInWeeks(
          new List<RunsIn.WeekOff>{ ask(c.ids.get('Group A'), c.weeks[0].Id) }
        );
        Assert.fail('An outsider read the drafts.');
      } catch (AuraHandledException e) {
        Assert.isFalse(e.getMessage().contains('__c'), e.getMessage());
      }
    }
  }

  private static String refusal(Camp c) {
    try {
      RunsInController.placedInWeeks(
        new List<RunsIn.WeekOff>{ ask(c.ids.get('Group A'), c.weeks[0].Id) }
      );
    } catch (AuraHandledException e) {
      return e.getMessage()
        .replaceAll(' For support: [A-Z0-9]{3}-[A-Z0-9]{3}\\.$', '');
    }
    return null;
  }

  // CORE-6.19: a day that can't be read is said, never counted as nothing (the question would go missing).
  @IsTest
  static void aDayThatCantBeReadIsSaid() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      draftWithSwim(c, c.weeks[0], 'Draft/Manual');
      ScheduleDay__c day = [
        SELECT Id, Schedule__r.Week__r.Name
        FROM ScheduleDay__c
        WHERE Schedule__r.Week__c = :c.weeks[0].Id
        WITH USER_MODE
        LIMIT 1
      ];
      Database.update(
        new ScheduleDay__c(Id = day.Id, Grid__c = 'not a grid'),
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      String said = refusal(c);
      Test.stopTest();
      Assert.areEqual(
        'Shoresh couldn\'t read a day of ' +
          day.Schedule__r.Week__r.Name +
          '\'s schedules, so it can\'t say what is placed there.',
        said
      );
    }
  }

  // CORE-6.19: a day the screens can't read (here saved by a newer Shoresh) is said too. Before
  // the shared reader (ScheduleDayTexts) it was read past its format and counted.
  @IsTest
  static void aDaySavedByANewerShoreshIsSaid() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      draftWithSwim(c, c.weeks[0], 'Draft/Manual');
      ScheduleDay__c day = [
        SELECT Id, Schedule__r.Week__r.Name
        FROM ScheduleDay__c
        WHERE Schedule__r.Week__c = :c.weeks[0].Id
        WITH USER_MODE
        LIMIT 1
      ];
      Database.update(
        new ScheduleDay__c(Id = day.Id, GridFormatVersion__c = 99),
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      String said = refusal(c);
      Test.stopTest();
      Assert.areEqual(
        'Shoresh couldn\'t read a day of ' +
          day.Schedule__r.Week__r.Name +
          '\'s schedules, so it can\'t say what is placed there.',
        said
      );
    }
  }

  // CORE-6.19: days past the query cap are said, never left out of the count.
  @IsTest
  static void daysPastTheCapAreSaid() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      draftWithSwim(c, c.weeks[0], 'Draft/Manual');
      ScheduleDayTexts.queryBudget = 0;
      Test.startTest();
      String said = refusal(c);
      Test.stopTest();
      Assert.areEqual(
        'Shoresh couldn\'t count every cell placed in these weeks. Turn them off a few weeks at a time.',
        said
      );
    }
  }
}
