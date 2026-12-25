/**
 * Special days and events on Publish and the Schedules page (ADR 0014 slice 5): Publish carries the
 * day a special day replaces and each placed event's own schedule; the published copy shows them
 * as published, whatever changes later, while any other schedule shows the week's as they are now;
 * what changes in them is part of a preview and of "already published as it is"; only Publish
 * writes what a published copy carries. As a scheduler, records made inside the same
 * System.runAs; each request's queries are bounded.
 */
@IsTest
private class ScheduleSpecialsTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);
  private static final Date TUESDAY = Date.newInstance(2026, 6, 30);

  /**
   * Field Day (on Week 1 · Tuesday, starting from the regular day), Color War (one time block,
   * Blue and Gold), and Week 1's Manual Build draft with Color War over Group A's Monday Period 1
   * and 2, made by the scheduler; kept for each test. The draft is written as Manual Build saves
   * one (its days, Monday to Thursday), without the screen's start, which costs more queries than
   * one test may spend with the rest.
   */
  @TestSetup
  static void setup() {
    User scheduler = TestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      ids = SpecialScheduleTestData.campWithFieldDay();
      Id colorWar = SpecialScheduleTestData.addEvent(
        ids.get('Season'),
        'Color War'
      );
      buildColorWarsSchedule(colorWar);
      ids.put('Color War', colorWar);
      SpecialDates.place(ids.get('Field Day'), ids.get('Week 1'), 'Tuesday');
      ids.put('Draft', draftWithColorWar(ids));
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  /** Color War's own schedule: one time block (Relays), Blue and Gold. */
  private static void buildColorWarsSchedule(Id colorWar) {
    ScheduleGrid plan = new ScheduleGrid();
    plan.blocks.add(
      new ScheduleGrid.Block('b1', 'Relays').at('09:00', '10:00')
    );
    plan.groups.add(new ScheduleGrid.GroupRef('s1', 'Blue'));
    plan.groups.add(new ScheduleGrid.GroupRef('s2', 'Gold'));
    plan.rows.add(new List<String>{ '' });
    plan.rows.add(new List<String>{ '' });
    SpecialPlans.write(colorWar, plan, null);
  }

  private static Id draftWithColorWar(Map<String, Id> ids) {
    Schedule__c draft = new Schedule__c(
      Program__c = ids.get('Main'),
      Week__c = ids.get('Week 1'),
      Name = ManualDrafts.NAME,
      Status__c = ManualDrafts.DRAFT,
      Origin__c = ManualDrafts.MANUAL
    );
    Database.insert(draft, AccessLevel.USER_MODE);
    List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
    List<ScheduleGrid.Block> blocks = new List<ScheduleGrid.Block>();
    for (TimeBlock__c block : [
      SELECT Id, Name, StartTime__c, EndTime__c
      FROM TimeBlock__c
      WHERE Program__c = :ids.get('Main')
      WITH USER_MODE
      ORDER BY StartTime__c
    ]) {
      blocks.add(
        new ScheduleGrid.Block(block.Id, block.Name)
          .at(
            String.valueOf(block.StartTime__c).left(5),
            String.valueOf(block.EndTime__c).left(5)
          )
      );
    }
    for (Integer d = 0; d < 4; d++) {
      ScheduleGrid grid = new ScheduleGrid();
      grid.blocks.addAll(blocks);
      for (String name : new List<String>{ 'Group A', 'Group B', 'Group C' }) {
        grid.groups.add(new ScheduleGrid.GroupRef(ids.get(name), name));
        grid.rows.add(new List<String>{ '', '', '' });
      }
      if (d == 0) {
        grid.items.add(
          new ScheduleGrid.Item('S', ids.get('Color War'), 'Color War')
        );
        grid.rows[0] = new List<String>{ '1', ScheduleGrid.CARRIES_ON, '' };
      }
      saves.add(new ScheduleDaySaves.DaySave(MONDAY.addDays(d), grid, null));
    }
    ScheduleDaySaves.write(draft.Id, saves);
    return draft.Id;
  }

  // A special day's lines name the day it is on: put on two days, each is said for its own.
  @IsTest
  static void aSpecialDaySavedWithOneTwiceNamesTheDayItIsOn() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      Id fieldDay = ids.get('Field Day');
      SpecialDates.place(fieldDay, ids.get('Week 1'), 'Wednesday');
      PlanPart__c plan = [
        SELECT Id
        FROM PlanPart__c
        WHERE SpecialDay__c = :fieldDay
        WITH SYSTEM_MODE
        LIMIT 1
      ];
      update new PlanPart__c(
        Id = plan.Id,
        Plan__c = '{"b":[["b1","Relays","09:00","10:00"]],"g":[["s1","Blue"],["s1","Blue"]],"i":[["T","","Tug of war"],["T","","Sack race"]],"r":["1","2"]}'
      );
      Test.startTest();
      ScheduleViews.ScheduleView view = SchedulesController.openSchedule(
        ids.get('Draft')
      );
      Test.stopTest();
      Assert.areEqual(
        new List<String>{
          'Sack race · Blue · Tuesday · Relays',
          'Sack race · Blue · Wednesday · Relays'
        },
        view.specials.notPlaced
      );
    }
  }

  // A special day is the whole camp's: what another program's group had no room for is said on
  // that program's screens, never on this one's, and an AI publishing hears this one's too.
  @IsTest
  static void whatASpecialDayHadNoRoomForIsSaidForTheProgramsOwnGroups() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      PlanPart__c plan = [
        SELECT Id
        FROM PlanPart__c
        WHERE SpecialDay__c = :ids.get('Field Day')
        WITH SYSTEM_MODE
        LIMIT 1
      ];
      String ours = '["' + ids.get('Group A') + '","Group A"]';
      String theirs = '["other","Other program"]';
      update new PlanPart__c(
        Id = plan.Id,
        Plan__c = '{"b":[["b1","Relays","09:00","10:00"]],"g":[' +
          String.join(new List<String>{ ours, ours, theirs, theirs }, ',') +
          '],"i":[["T","","Tug of war"],["T","","Sack race"]],"r":["1","2","1","2"]}'
      );
      Schedule__c draft = [
        SELECT Week__r.Name, Program__r.Name, Program__r.Season__r.Name
        FROM Schedule__c
        WHERE Id = :ids.get('Draft')
        WITH SYSTEM_MODE
      ];
      String line = 'Sack race · Group A · Tuesday · Relays';
      Test.startTest();
      List<String> onThePage = SchedulesController.openSchedule(draft.Id)
        .specials.notPlaced;
      List<String> onTheWeek = ManualBuildViews.open(draft.Id)
        .specials.notPlaced;
      String published = new AgentPublish()
        .run(
          new Map<String, Object>{
            'season' => draft.Program__r.Season__r.Name,
            'week' => draft.Week__r.Name,
            'program' => draft.Program__r.Name
          }
        );
      Test.stopTest();
      Assert.areEqual(new List<String>{ line }, onThePage);
      Assert.areEqual(new List<String>{ line }, onTheWeek);
      Assert.areEqual(
        'Published ' +
          draft.Week__r.Name +
          '. Not placed, the cell was taken: ' +
          line +
          '.',
        published
      );
    }
  }

  // CORE-6.1: Color War's own schedule saved with Blue twice (before INGEST-4.20) is shown joined,
  // as it is now and as it was published, saying what had no room; what is stored stays.
  @IsTest
  static void aSpecialsScheduleSavedWithOneTwiceSaysWhatHadNoRoom() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      String twice = '{"b":[["b1","Relays","09:00","10:00"]],"g":[["s1","Blue"],["s1","Blue"]],"i":[["T","","Tug of war"],["T","","Sack race"]],"r":["1","2"]}';
      Id eventId = ids.get('Color War');
      publishNow(ids.get('Draft'));
      Id publishedId = [
        SELECT Id
        FROM Schedule__c
        WHERE Status__c = 'Published'
        WITH SYSTEM_MODE
      ]
      .Id;
      PlanPart__c plan = [
        SELECT Id
        FROM PlanPart__c
        WHERE SpecialEvent__c = :eventId
        WITH SYSTEM_MODE
      ];
      update new PlanPart__c(Id = plan.Id, Plan__c = twice);
      // A copy published then, beside what this one carried (a copy is never changed).
      PublishedGuard.allow();
      insert new PublishedPlan__c(
        Schedule__c = publishedId,
        Kind__c = ScheduleSpecials.EVENT,
        Item__c = ids.get('Field Day'),
        Name = 'An older war',
        Part__c = 1,
        Revision__c = 1,
        GridFormatVersion__c = 1,
        Plan__c = twice
      );
      PublishedGuard.done();
      Test.startTest();
      List<ScheduleViews.ScheduleView> views = SchedulesController.openSchedules(
        new List<Id>{ ids.get('Draft'), publishedId }
      );
      Test.stopTest();
      for (ScheduleViews.ScheduleView view : views) {
        Assert.areEqual(
          new List<String>{ 'Sack race · Blue · Relays' },
          view.specials.notPlaced
        );
        // The older war comes first by name; the draft has only Color War.
        Assert.areEqual(1, view.specials.events[0].plan.groups.size());
      }
      Assert.areEqual(
        twice,
        [SELECT Plan__c FROM PlanPart__c WHERE Id = :plan.Id WITH SYSTEM_MODE]
        .Plan__c
      );
    }
  }

  // API-6.5: on a day a special day replaced, what goes out is its own schedule as published,
  // never the regular cells kept under it, and a group with no line in it goes out naming the
  // special day. A key reads it, in the bound a request must keep (one query for what's carried).
  @IsTest
  static void whatGoesOutOnAReplacedDayIsTheSpecialDaysOwnSchedule() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      swimInFieldDay(ids);
      // Under Field Day, Group A has something of its own, and a group the plan never had.
      ScheduleDays.DayGrid regular;
      for (ScheduleDays.DayGrid day : ScheduleDays.read(ids.get('Draft'))) {
        if (day.day == TUESDAY) {
          regular = day;
        }
      }
      regular.grid.items.add(
        new ScheduleGrid.Item('A', ids.get('Swim'), 'Regular cell')
      );
      regular.grid.rows[0] = new List<String>{ '1', '', '' };
      regular.grid.groups.add(new ScheduleGrid.GroupRef('late', 'Late group'));
      regular.grid.rows.add(new List<String>{ '', '', '' });
      ScheduleDaySaves.write(
        ids.get('Draft'),
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(TUESDAY, regular.grid, regular.revision)
        }
      );
    }
    Test.startTest();
    System.runAs(KeptCamp.scheduler(ids)) {
      publishNow(ids.get('Draft'));
    }
    Test.stopTest();
    Season__c season = [
      SELECT Name
      FROM Season__c
      WHERE Id = :ids.get('Season')
      WITH SYSTEM_MODE
    ];
    User key = TestData.userWith('Read_Group_Schedules');
    Database.insert(
      new Season__Share(
        ParentId = season.Id,
        UserOrGroupId = key.Id,
        AccessLevel = 'Read'
      ),
      AccessLevel.SYSTEM_MODE
    );
    List<OutgoingPublished.Thing> things;
    Integer queries;
    System.runAs(key) {
      Integer before = Limits.getQueries();
      things = OutgoingPublished.of(season, 'Week 1');
      queries = Limits.getQueries() - before;
    }
    Map<String, List<String>> onTheDay = new Map<String, List<String>>();
    for (OutgoingPublished.Thing thing : things) {
      if (thing.day == TUESDAY) {
        if (!onTheDay.containsKey(thing.groupName)) {
          onTheDay.put(thing.groupName, new List<String>());
        }
        onTheDay.get(thing.groupName).add(thing.activity);
      }
    }
    Assert.isTrue(
      onTheDay.get('Group A').contains('Swim'),
      'Field Day\'s own Swim goes out: ' + onTheDay
    );
    Assert.isFalse(
      onTheDay.get('Group A').contains('Regular cell'),
      'The regular cell stays under it: ' + onTheDay
    );
    Assert.areEqual(
      new List<String>{ 'Field Day' },
      onTheDay.get('Late group'),
      'A group with no line names the day: ' + onTheDay
    );
    Assert.isTrue(queries <= 6, 'Reading what goes out used ' + queries);
  }

  private static SchedulePublish.Result publishNow(Id draftId) {
    SchedulePublish.Preview preview = ManualBuildController.previewPublish(
      draftId
    );
    return ManualBuildController.publish(
      draftId,
      preview.revisions,
      preview.published == null ? null : preview.published.id
    );
  }

  /** Swim typed into Field Day's Group A, first time block. */
  private static void swimInFieldDay(Map<String, Id> ids) {
    SlotEdits.Result saved = SpecialScheduleController.saveCells(
      ids.get('Field Day'),
      SpecialScheduleTestData.edits(
        SpecialScheduleTestData.run(
          ids.get('Group A'),
          new List<String>{ 'b1' },
          new List<String>{ 'A:' + ids.get('Swim') }
        )
      )
    );
    Assert.isTrue(saved.conflicts.isEmpty(), 'Swim typed into Field Day');
  }

  /**
   * The same, written straight into Field Day's plan as the save writes it, without the screen's
   * answer: for a test whose set-up also publishes.
   */
  private static void swimWrittenInFieldDay(Map<String, Id> ids) {
    SpecialPlans.Plan plan = SpecialPlans.read(ids.get('Field Day'));
    ScheduleGrid grid = plan.grid;
    grid.items.add(
      new ScheduleGrid.Item('A', String.valueOf(ids.get('Swim')), 'Swim')
    );
    Integer g = grid.groupIds().indexOf(String.valueOf(ids.get('Group A')));
    grid.rows[g][0] = String.valueOf(grid.items.size());
    SpecialPlans.write(ids.get('Field Day'), grid, plan.revision);
  }

  private static List<PublishedPlan__c> carried(Id scheduleId) {
    return [
      SELECT Id, Name, Kind__c, Item__c, Date__c, Notes__c, Part__c, Plan__c
      FROM PublishedPlan__c
      WHERE Schedule__c = :scheduleId
      WITH USER_MODE
      ORDER BY Kind__c, Date__c
    ];
  }

  // SPECIAL-6.3
  @IsTest
  static void publishCarriesTheSpecialDayAndTheEventsOwnSchedules() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      Database.update(
        new SpecialDay__c(Id = ids.get('Field Day'), Notes__c = 'Wear blue'),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      Integer before = Limits.getQueries();
      SchedulePublish.Preview preview = ManualBuildController.previewPublish(
        ids.get('Draft')
      );
      Integer previewQueries = Limits.getQueries() - before;
      // The screen's Publish, a request of its own: handed its stamp, not the preview.
      String revisions = WeekTickets.stamp(ScheduleDays.read(ids.get('Draft')));
      Assert.areEqual(preview.revisions, revisions);
      before = Limits.getQueries();
      SchedulePublish.Result result = ManualBuildController.publish(
        ids.get('Draft'),
        revisions,
        null
      );
      Integer publishQueries = Limits.getQueries() - before;
      Test.stopTest();

      Assert.isTrue(previewQueries <= 10, 'Preview used ' + previewQueries);
      Assert.isTrue(publishQueries <= 25, 'Publish used ' + publishQueries);
      List<PublishedPlan__c> rows = carried(result.published.id);
      Assert.areEqual(2, rows.size(), 'Field Day and Color War: ' + rows);
      Assert.areEqual('D', rows[0].Kind__c);
      Assert.areEqual(String.valueOf(ids.get('Field Day')), rows[0].Item__c);
      Assert.areEqual('Field Day', rows[0].Name);
      Assert.areEqual(TUESDAY, rows[0].Date__c);
      Assert.areEqual('Wear blue', rows[0].Notes__c);
      Assert.isNotNull(rows[0].Plan__c);
      Assert.areEqual('S', rows[1].Kind__c);
      Assert.areEqual(String.valueOf(ids.get('Color War')), rows[1].Item__c);
      Assert.areEqual('Color War', rows[1].Name);
      Assert.isNull(rows[1].Date__c);
    }
  }

  @IsTest
  static void thePublishedCopyShowsThemAsPublishedWhileTheDraftShowsThemNow() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;

      Test.startTest();
      Id publishedId = publishNow(ids.get('Draft')).published.id;
      // Changed after publishing: Field Day's schedule.
      swimInFieldDay(ids);
      Integer before = Limits.getQueries();
      ScheduleViews.ScheduleView published = SchedulesController.openSchedule(
        publishedId
      );
      Integer used = Limits.getQueries() - before;
      ScheduleViews.ScheduleView draft = SchedulesController.openSchedule(
        ids.get('Draft')
      );
      Test.stopTest();

      Assert.isTrue(used <= 20, 'Opening a published schedule used ' + used);
      Assert.isTrue(published.specials.asPublished);
      Assert.areEqual(1, published.specials.days.size());
      WeekSpecials.ReplacedDay day = published.specials.days[0];
      Assert.areEqual(TUESDAY, day.dateValue);
      Assert.areEqual('Tuesday', day.day);
      Assert.areEqual('Field Day', day.name);
      Assert.areEqual(ids.get('Field Day'), day.specialDayId);
      // As published: Group A's first time block was still Open.
      Assert.areEqual(
        'Group A: ,,Lunch break',
        SpecialScheduleTestData.cells(day.plan)[0]
      );
      // Its own time blocks, never "removed"; its groups the program's.
      Assert.areEqual('b1', day.plan.blocks[0].id);
      Assert.isFalse(day.plan.blocks[0].gone);
      Assert.areEqual(3, day.plan.groups.size());
      Assert.areEqual(1, published.specials.events.size());
      ScheduleSpecials.EventPlan event = published.specials.events[0];
      Assert.areEqual(String.valueOf(ids.get('Color War')), event.eventId);
      Assert.areEqual('Color War', event.name);
      Assert.areEqual(1, event.plan.blocks.size());
      Assert.areEqual(2, event.plan.groups.size());
      Assert.isFalse(event.plan.groups[0].gone, 'A station is never gone');

      // The draft (any schedule never published) shows the week's as they are now.
      Assert.isFalse(draft.specials.asPublished);
      Assert.areEqual(
        'Group A: Swim,,Lunch break',
        SpecialScheduleTestData.cells(draft.specials.days[0].plan)[0]
      );
      Assert.areEqual(1, draft.specials.events.size());
    }
  }

  @IsTest
  static void whatChangesInThemIsShownBeforePublishingAgain() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;

      Test.startTest();
      Id firstId = publishNow(ids.get('Draft')).published.id;
      swimInFieldDay(ids);
      SpecialScheduleController.changeFrame(
        ids.get('Color War'),
        SpecialPlans.read(ids.get('Color War')).revision,
        SpecialScheduleTestData.change('addStation', null, 'Green')
      );
      Integer before = Limits.getQueries();
      SchedulePublish.Preview preview = ManualBuildController.previewPublish(
        ids.get('Draft')
      );
      Integer used = Limits.getQueries() - before;
      Test.stopTest();

      Assert.isTrue(used <= 12, 'Preview used ' + used);
      Assert.areEqual(firstId, preview.published.id);
      Assert.isTrue(preview.published.changedSince);
      Assert.areEqual(1, preview.eventCount, String.valueOf(preview.changes));
      Assert.areEqual(0, preview.specialDayCount);
      Assert.isTrue(
        preview.changes.contains('Color War: stations changed'),
        String.valueOf(preview.changes)
      );
      Assert.isTrue(
        preview.changes.contains(
          'Group A · Tuesday · Field Day · Period 1: Open → Swim'
        ),
        String.valueOf(preview.changes)
      );
    }
  }

  // SPECIAL-6.3
  @IsTest
  static void aDayReplacedOrNoLongerReplacedIsAChangeToPublish() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      // Published with nothing on Tuesday.
      for (SpecialDate__c placed : [
        SELECT Id
        FROM SpecialDate__c
        WHERE SpecialDay__c = :ids.get('Field Day')
        WITH USER_MODE
      ]) {
        SpecialDates.takeOff(placed.Id);
      }

      Test.startTest();
      publishNow(ids.get('Draft'));
      SpecialDates.place(ids.get('Field Day'), ids.get('Week 1'), 'Tuesday');
      SchedulePublish.Preview preview = ManualBuildController.previewPublish(
        ids.get('Draft')
      );
      ManualBuildViews.DraftView view = ManualBuildController.getDraft(
        ids.get('Main'),
        ids.get('Week 1')
      );
      Test.stopTest();

      Assert.areEqual(1, preview.specialDayCount);
      Assert.areEqual(1, preview.changeCount, String.valueOf(preview.changes));
      Assert.areEqual(
        'Tuesday: the regular day → Field Day',
        preview.changes[0]
      );
      Assert.isTrue(view.published.changedSince, 'Manual Build says so');
    }
  }

  /** Takes Color War's own schedule away (as before its stations were built). */
  private static void clearColorWarsSchedule(Map<String, Id> ids) {
    Database.delete(
      [
        SELECT Id
        FROM PlanPart__c
        WHERE SpecialEvent__c = :ids.get('Color War')
        WITH USER_MODE
      ],
      true,
      AccessLevel.USER_MODE
    );
  }

  @IsTest
  static void anEventsScheduleBuiltAfterPublishingIsSomethingToPublish() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      // Color War placed on Monday before its stations are built.
      clearColorWarsSchedule(ids);

      Test.startTest();
      Id firstId = publishNow(ids.get('Draft')).published.id;
      Assert.areEqual(1, carried(firstId).size(), 'Field Day only');
      buildColorWarsSchedule(ids.get('Color War'));
      SchedulePublish.Preview preview = ManualBuildController.previewPublish(
        ids.get('Draft')
      );
      SchedulePublish.Result result = ManualBuildController.publish(
        ids.get('Draft'),
        preview.revisions,
        preview.published.id
      );
      Test.stopTest();

      Assert.isTrue(preview.published.changedSince);
      Assert.areEqual(1, preview.eventCount, String.valueOf(preview.changes));
      Assert.areEqual(1, preview.changeCount, String.valueOf(preview.changes));
      Assert.areEqual('Color War: schedule added', preview.changes[0]);
      Assert.isFalse(result.unchanged, 'Published again');
      Assert.areNotEqual(firstId, result.published.id);
      Assert.areEqual(2, carried(result.published.id).size());
    }
  }

  @IsTest
  static void anEventsScheduleRemovedAfterPublishingIsSomethingToPublish() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;

      Test.startTest();
      publishNow(ids.get('Draft'));
      clearColorWarsSchedule(ids);
      SchedulePublish.Preview preview = ManualBuildController.previewPublish(
        ids.get('Draft')
      );
      Test.stopTest();

      Assert.isTrue(preview.published.changedSince);
      Assert.areEqual(1, preview.eventCount, String.valueOf(preview.changes));
      Assert.areEqual(1, preview.changeCount, String.valueOf(preview.changes));
      Assert.areEqual('Color War: schedule removed', preview.changes[0]);
    }
  }

  @IsTest
  static void onlyPublishWritesWhatAPublishedCopyCarries() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      Test.startTest();
      Id publishedId = publishNow(ids.get('Draft')).published.id;
      // Publishing the week as it is again changes nothing.
      Assert.isTrue(publishNow(ids.get('Draft')).unchanged);
      List<PublishedPlan__c> rows = carried(publishedId);

      Database.SaveResult added = Database.insert(
        new PublishedPlan__c(
          Schedule__c = publishedId,
          Name = 'Extra',
          Kind__c = 'S'
        ),
        false,
        AccessLevel.SYSTEM_MODE
      );
      Database.DeleteResult removed = Database.delete(
        new PublishedPlan__c(Id = rows[0].Id),
        false,
        AccessLevel.SYSTEM_MODE
      );

      Assert.isFalse(added.isSuccess());
      Assert.isTrue(
        added.getErrors()[0].getMessage().contains('kept as history'),
        added.getErrors()[0].getMessage()
      );
      Test.stopTest();
      Assert.isFalse(removed.isSuccess());
      Assert.areEqual(rows.size(), carried(publishedId).size());
    }
  }

  // SPECIAL-1.8: what is renamed in setup after a special day's own schedule was made shows its
  // new name there as in the rest of the week: on its page, on the build screens, and in what
  // Publish puts out. What is saved keeps its names.
  @IsTest
  static void aSpecialDaysScheduleShowsSetupsNamesNow() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      swimInFieldDay(ids);
      Database.update(
        new List<SObject>{
          new Group__c(Id = ids.get('Group A'), Name = 'Bunk Nine'),
          new Activity__c(Id = ids.get('Swim'), Name = 'Splash')
        },
        AccessLevel.SYSTEM_MODE
      );

      SpecialSchedule.PlanView page = SpecialScheduleController.openPlan(
        ids.get('Field Day')
      );
      Test.startTest();
      ManualBuildViews.DraftView build = ManualBuildController.getDraft(
        ids.get('Main'),
        ids.get('Week 1')
      );
      ScheduleViews.ScheduleView published = SchedulesController.openSchedule(
        publishNow(ids.get('Draft')).published.id
      );
      Test.stopTest();

      String row = 'Bunk Nine: Splash,,Lunch break';
      Assert.areEqual(
        row,
        SpecialScheduleTestData.cells(page.schedule.days[0])[0]
      );
      Assert.areEqual(
        row,
        SpecialScheduleTestData.cells(build.specials.days[0].plan)[0]
      );
      Assert.areEqual(
        row,
        SpecialScheduleTestData.cells(published.specials.days[0].plan)[0]
      );
      // The rest of the week says the same.
      Assert.areEqual('Bunk Nine', published.days[0].groups[0].name);
      // An event's stations are its own, never looked up.
      Assert.areEqual('Blue', published.specials.events[0].plan.groups[0].name);
      ScheduleGrid saved = SpecialPlans.read(ids.get('Field Day')).grid;
      Assert.areEqual('Group A', saved.groups[0].name);
    }
  }

  /**
   * Swim in Field Day, the week published (by the screen's Publish, handed its stamp: no preview
   * first), then Swim renamed Splash: only Field Day has Swim, never the week's regular days.
   * The published schedule's Id.
   */
  private static Id publishedThenSwimRenamed(Map<String, Id> ids) {
    swimWrittenInFieldDay(ids);
    SchedulePublish.Result first = ManualBuildController.publish(
      ids.get('Draft'),
      WeekTickets.stamp(ScheduleDays.read(ids.get('Draft'))),
      null
    );
    Assert.isFalse(first.draftChanged || first.publishedChanged);
    Database.update(
      new Activity__c(Id = ids.get('Swim'), Name = 'Splash'),
      AccessLevel.SYSTEM_MODE
    );
    return first.published.id;
  }

  // SPECIAL-1.8, PUB-4.2: the published copy stays as it was until it is published again
  // (aRenameOnlyASpecialDayShowsIsSomethingToPublish: it is).
  @IsTest
  static void aRenameLeavesAPublishedSpecialDayAsItWasPublished() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Id publishedId = publishedThenSwimRenamed(kept);
      Test.startTest();
      ScheduleViews.ScheduleView was = SchedulesController.openSchedule(
        publishedId
      );
      Test.stopTest();
      Assert.areEqual(
        'Group A: Swim,,Lunch break',
        SpecialScheduleTestData.cells(was.specials.days[0].plan)[0]
      );
    }
  }

  // SPECIAL-1.8, PUB-4.2: a rename only a special day's schedule shows is something to publish,
  // said there, and publishing again carries it.
  @IsTest
  static void aRenameOnlyASpecialDayShowsIsSomethingToPublish() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      Id publishedId = publishedThenSwimRenamed(ids);
      Test.startTest();
      SchedulePublish.Preview preview = ManualBuildController.previewPublish(
        ids.get('Draft')
      );
      SchedulePublish.Result again = ManualBuildController.publish(
        ids.get('Draft'),
        preview.revisions,
        publishedId
      );
      Test.stopTest();
      Assert.areEqual(
        new List<String>{
          'Group A · Tuesday · Field Day · Period 1: Swim → Splash'
        },
        preview.changes
      );
      Assert.areEqual(1, preview.changeCount);
      Assert.isFalse(again.unchanged);
      for (PublishedPlan__c row : carried(again.published.id)) {
        if (row.Kind__c == ScheduleSpecials.DAY) {
          Assert.isTrue(row.Plan__c.contains('Splash'), row.Plan__c);
        }
      }
    }
  }

  // SPECIAL-1.8: a special day on Generated Schedule: by setup's names now on its screen and in
  // what Publish puts out.
  @IsTest
  static void aSpecialDayOnAGeneratedWeekShowsSetupsNamesNow() {
    // Read outside System.runAs: the kept record is the test runner's (KeptCamp).
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      Map<String, Id> ids = kept;
      GeneratedTestData.ids = ids;
      swimWrittenInFieldDay(ids);
      GeneratedSetup setup = new GeneratedSetup(
        ids.get('Main'),
        ids.get('Week 1')
      );
      Id draftId = GeneratedDrafts.startBlank(setup, setup.blankWeek());
      Database.update(
        new List<SObject>{
          new Group__c(Id = ids.get('Group A'), Name = 'Bunk Nine'),
          new Activity__c(Id = ids.get('Swim'), Name = 'Splash')
        },
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      GeneratedInputs.Inputs opened = GeneratedTestData.inputs();
      SchedulePublish.Preview preview = GeneratedScheduleController.previewPublish(
        draftId
      );
      Id publishedId = GeneratedScheduleController.publish(
          draftId,
          preview.revisions,
          null
        )
        .published.id;
      Test.stopTest();
      Assert.areEqual(
        'Bunk Nine: Splash,,Lunch break',
        SpecialScheduleTestData.cells(opened.specials.days[0].plan)[0]
      );
      List<PublishedPlan__c> rows = carried(publishedId);
      Assert.areEqual(1, rows.size(), 'Field Day alone: ' + rows);
      String plan = rows[0].Plan__c;
      Assert.isTrue(plan.contains('Bunk Nine'), plan);
      Assert.isTrue(plan.contains('Splash'), plan);
      Assert.isFalse(plan.contains('Swim'), plan);
    }
  }

  // SPECIAL-1.8: an elective set has only a saved name, so a special day's schedule keeps the one
  // its screens show, never an older one saved on the week's days.
  @IsTest
  static void anElectiveSetOnASpecialDayKeepsTheNameItsScreensShow() {
    String setId = String.valueOf(KeptCamp.keptIds().get('Color War'));
    ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
    day.day = MONDAY;
    day.grid = new ScheduleGrid();
    day.grid.items.add(new ScheduleGrid.Item('E', setId, 'Chugim'));
    ScheduleSpecials.Special special = new ScheduleSpecials.Special();
    special.grid = new ScheduleGrid();
    special.grid.items.add(
      new ScheduleGrid.Item('E', setId, 'Afternoon electives')
    );
    SpecialNamesNow.besideDays(
      new List<ScheduleSpecials.Special>{ special },
      new List<ScheduleDays.DayGrid>{ day }
    );
    Assert.areEqual('Afternoon electives', special.grid.items[0].name);
  }
}
