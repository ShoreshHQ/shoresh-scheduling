/**
 * What counts as built on Roots' table (repo ADR 0020 choices 2 and 3): a week is built only when a
 * schedule of it holds a placed cell, read by RootsPlaced, and the shown week says whether Generated
 * Schedule leads its pile. Run as a scheduler on a small synthetic camp of its own (the season's
 * blocks, one bunk, one activity). No real campers or staff.
 */
@IsTest
private class RootsPlacedTest {
  private static final Date WEEK_1_MONDAY = Date.newInstance(2026, 6, 29);
  private static final Date WEEK_2_MONDAY = Date.newInstance(2026, 7, 6);
  private static final Date WEEK_3_MONDAY = Date.newInstance(2026, 7, 13);
  private static final Map<String, Date> MONDAYS = new Map<String, Date>{
    'Week 1' => WEEK_1_MONDAY,
    'Week 2' => WEEK_2_MONDAY,
    'Week 3' => WEEK_3_MONDAY
  };

  /** The season, its blocks, one bunk and one activity: what a grid of one row needs. */
  private class Small {
    Map<String, Id> ids;
    List<TimeBlock__c> blocks;
    Group__c bunk;
    Activity__c activity;

    Small() {
      Camp__c camp = TestData.camp('Camp Synthetic Cove');
      TestData.fullSeason(camp.Id);
      ids = TestData.lastSeasonIds.clone();
      blocks = [
        SELECT Id, Name, StartTime__c, EndTime__c
        FROM TimeBlock__c
        WHERE Program__c = :ids.get('Main')
        WITH SYSTEM_MODE
        ORDER BY StartTime__c
      ];
      bunk = [
        SELECT Id, Name
        FROM Group__c
        WHERE Division__r.Program__c = :ids.get('Main')
        WITH SYSTEM_MODE
        ORDER BY Name
        LIMIT 1
      ];
      activity = TestData.activity(ids.get('Season'), 'Swim', null);
      Database.insert(activity, AccessLevel.SYSTEM_MODE);
    }

    /** A draft of one of the first three weeks with one grid on its Monday. */
    Id draft(String week, String origin, ScheduleGrid day) {
      Schedule__c schedule = new Schedule__c(
        Program__c = ids.get('Main'),
        Week__c = ids.get(week),
        Name = week + ' ' + origin,
        Status__c = 'Draft',
        Origin__c = origin
      );
      Database.insert(schedule, AccessLevel.USER_MODE);
      save(schedule.Id, MONDAYS.get(week), day);
      return schedule.Id;
    }

    void save(Id scheduleId, Date day, ScheduleGrid grid) {
      ScheduleDaySaves.write(
        scheduleId,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(day, grid, null)
        }
      );
    }

    /**
     * The bunk's first block holds an item of this kind (null: nothing placed at all), and a Lunch
     * everyone has, laid down from setup.
     */
    ScheduleGrid gridHolding(String kind) {
      ScheduleGrid grid = new ScheduleGrid();
      for (TimeBlock__c block : blocks) {
        grid.blocks.add(
          new ScheduleGrid.Block(block.Id, block.Name)
            .at(clock(block.StartTime__c), clock(block.EndTime__c))
        );
      }
      grid.items.add(new ScheduleGrid.Item('F', ids.get('Lunch'), 'Lunch'));
      grid.groups.add(new ScheduleGrid.GroupRef(bunk.Id, bunk.Name));
      grid.rows.add(row(kind));
      if (kind != null) {
        grid.items.add(new ScheduleGrid.Item(kind, itemId(kind), 'Placed'));
        ScheduleGridLocks.lock(grid, new List<Integer>{ 0, 0 });
      }
      return grid;
    }

    /** The same grid as gridHolding(null) with the bunk and its row repeated: a big camp's 28. */
    ScheduleGrid gridOfBunks(Integer count) {
      ScheduleGrid grid = gridHolding(null);
      for (Integer n = 1; n < count; n++) {
        grid.groups.add(new ScheduleGrid.GroupRef(bunk.Id, bunk.Name));
        grid.rows.add(grid.rows[0].clone());
      }
      return grid;
    }

    /** A kind set up in Shoresh points at a record: a grid whose item points at nothing is refused. */
    private Id itemId(String kind) {
      if (kind == 'A') {
        return activity.Id;
      }
      return ScheduleGridRules.SET_UP_KINDS.contains(kind)
        ? ids.get('Lunch')
        : null;
    }

    private List<String> row(String kind) {
      List<String> row = new List<String>();
      for (TimeBlock__c block : blocks) {
        row.add(block.Id == ids.get('Lunch') ? '1' : '');
      }
      if (kind != null) {
        row.set(0, '2');
      }
      return row;
    }
  }

  private static String clock(Time t) {
    return String.valueOf(t.hour()).leftPad(2, '0') +
      ':' +
      String.valueOf(t.minute()).leftPad(2, '0');
  }

  @IsTest
  static void aWeekIsBuiltOnlyWhenItsScheduleHoldsAPlacedCell() {
    System.runAs(TestData.scheduler()) {
      Small camp = new Small();
      // Week 1: generated, then cleared with Start over: the draft stays, its days hold only
      // Lunch, which setup lays down. Not built.
      camp.draft('Week 1', 'Generated', camp.gridHolding(null));
      // Week 2: a started week holding only a locked field trip. Built.
      camp.draft('Week 2', 'Manual', camp.gridHolding('T'));
      // Week 3: an activity placed. Built.
      camp.draft('Week 3', 'Generated', camp.gridHolding('A'));
      Test.startTest();
      Integer before = Limits.getQueries();
      RootsTable.Table table = RootsController.getTable(camp.ids.get('Season'));
      Integer queries = Limits.getQueries() - before;
      Test.stopTest();
      Assert.areEqual(
        new List<Id>{ camp.ids.get('Week 2'), camp.ids.get('Week 3') },
        table.builtWeekIds
      );
      // One query more than a camp with no drafts, however many weeks.
      Assert.isTrue(queries <= 20, 'Roots read with ' + queries + ' queries');
    }
  }

  @IsTest
  static void aSecondDayOfTheWeekCountsEvenWhenTheFirstIsCleared() {
    System.runAs(TestData.scheduler()) {
      Small camp = new Small();
      Id id = camp.draft('Week 1', 'Generated', camp.gridHolding(null));
      camp.save(id, WEEK_1_MONDAY.addDays(1), camp.gridHolding('T'));
      RootsTable.Table table = RootsController.getTable(camp.ids.get('Season'));
      Assert.areEqual(
        new List<Id>{ camp.ids.get('Week 1') },
        table.builtWeekIds
      );
    }
  }

  @IsTest
  static void generatedLeadsOnlyWhenItAloneHoldsAPlacedCellOnAnyDay() {
    System.runAs(TestData.scheduler()) {
      Small camp = new Small();
      // Week 2's first day is blank (a special day, say), a later day is placed: it still counts.
      Id generated = camp.draft('Week 2', 'Generated', camp.gridHolding(null));
      camp.save(generated, WEEK_2_MONDAY.addDays(2), camp.gridHolding('A'));
      Id manual = camp.draft('Week 2', 'Manual', camp.gridHolding(null));
      Id season = camp.ids.get('Season');
      Assert.isTrue(RootsController.getTable(season).generatedLeads);
      // Manual Build holds one too: it stays in front.
      camp.save(manual, WEEK_2_MONDAY.addDays(1), camp.gridHolding('T'));
      Assert.isFalse(RootsController.getTable(season).generatedLeads);
    }
  }

  @IsTest
  static void aDayThatCannotBeReadCountsAsSomethingSaved() {
    Assert.isTrue(RootsPlaced.holds('not a grid'));
  }

  /** A new kind of item is a decision: placed by someone, or laid down from setup. */
  @IsTest
  static void everyKindOfItemIsEitherPlacedOrFromSetup() {
    Set<String> known = new Set<String>();
    known.addAll(ScheduleGridRules.SET_UP_KINDS);
    known.addAll(ScheduleGridRules.NOT_SET_UP_KINDS);
    Set<String> decided = new Set<String>();
    decided.addAll(RootsPlaced.PLACED);
    decided.addAll(RootsPlaced.FROM_SETUP);
    Assert.areEqual(known, decided);
    for (String kind : RootsPlaced.PLACED) {
      Assert.isFalse(RootsPlaced.FROM_SETUP.contains(kind));
    }
  }

  @IsTest
  static void aDayHoldsAPlacedCellOnlyForAPlacedKind() {
    System.runAs(TestData.scheduler()) {
      Small camp = new Small();
      for (String kind : RootsPlaced.PLACED) {
        Assert.isTrue(
          RootsPlaced.holds(camp.gridHolding(kind).toText()),
          kind + ' is placed'
        );
      }
      for (String kind : RootsPlaced.FROM_SETUP) {
        Assert.isFalse(
          RootsPlaced.holds(camp.gridHolding(kind).toText()),
          kind + ' is laid down from setup'
        );
      }
    }
  }

  @IsTest
  static void aBlankDayHoldsNothing() {
    Assert.isFalse(RootsPlaced.holds(null));
    Assert.isFalse(RootsPlaced.holds(''));
    Assert.isFalse(RootsPlaced.holds('   '));
  }

  /**
   * Nothing placed anywhere, at a big camp's number of schedules: one program and its six weeks,
   * 120 schedules (60 Generated drafts and 60 published), six days each: 720 days of 28 bunks by
   * eight time blocks holding only Lunch, which setup lays down. Every day gets read, and none
   * counts. The measure is the whole table's read, with the limits as the bound (94 ms of CPU and
   * 849 rows on the test org).
   */
  @IsTest
  static void aBigCampWithNothingPlacedIsReadWithinTheLimits() {
    System.runAs(TestData.scheduler()) {
      Small camp = new Small();
      List<Schedule__c> schedules = bigSchedules(camp);
      insertAllowed(schedules);
      String text = camp.gridOfBunks(28).toText();
      List<ScheduleDay__c> days = new List<ScheduleDay__c>();
      for (Schedule__c schedule : schedules) {
        for (Integer d = 0; d < 6; d++) {
          days.add(
            new ScheduleDay__c(
              Schedule__c = schedule.Id,
              Date__c = WEEK_2_MONDAY.addDays(d),
              Part__c = 1,
              Grid__c = text,
              GridFormatVersion__c = 1,
              Revision__c = 1
            )
          );
        }
      }
      insertAllowed(days);
      Test.startTest();
      Integer cpu = Limits.getCpuTime();
      Integer rows = Limits.getQueryRows();
      RootsTable.Table table = RootsController.getTable(camp.ids.get('Season'));
      cpu = Limits.getCpuTime() - cpu;
      rows = Limits.getQueryRows() - rows;
      Test.stopTest();
      Assert.isTrue(table.builtWeekIds.isEmpty());
      Assert.isTrue(cpu < 3000, 'Roots read with ' + cpu + ' ms of CPU');
      Assert.isTrue(rows < 10000, 'Roots read ' + rows + ' rows');
    }
  }

  private static List<Schedule__c> bigSchedules(Small camp) {
    List<Schedule__c> schedules = new List<Schedule__c>();
    for (Integer n = 0; n < 120; n++) {
      Boolean draft = n < 60;
      schedules.add(
        new Schedule__c(
          Program__c = camp.ids.get('Main'),
          Week__c = camp.ids.get('Week ' + String.valueOf(Math.mod(n, 6) + 1)),
          Name = 'Big ' + n,
          Status__c = draft ? 'Draft' : 'Published',
          Origin__c = draft ? 'Generated' : 'Manual'
        )
      );
    }
    return schedules;
  }

  /** Written directly, as Publish would (PublishedGuard). */
  private static void insertAllowed(List<SObject> records) {
    PublishedGuard.allow();
    try {
      Database.insert(records, AccessLevel.SYSTEM_MODE);
    } finally {
      PublishedGuard.done();
    }
  }
}
