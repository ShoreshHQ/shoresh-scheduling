/**
 * End-of-season Clear and the downloads' read (electives slice E10; repo ADR 0018 choices 38 to
 * 45). Clear removes exactly what its picture showed: the runs with their choices and seats, and
 * the campers no remaining run uses; elective sets, offerings and linked choices stay. The whole
 * season and one week, a picture gone stale, a run still being worked on, and nothing to clear.
 * Every test acts as a scheduler with only the Shoresh Scheduler permission set and makes its
 * records inside the same runAs; requests are bounded in queries and rows for 270 campers. Names
 * and numbers are made up.
 */
@IsTest
private class ElectiveClearTest {
  private static final Date WEEK_1_MONDAY = Date.newInstance(2026, 6, 29);
  private static final Date WEEK_2_MONDAY = WEEK_1_MONDAY.addDays(7);
  // Week 1: campers 0 to 259. Week 2: campers 0 to 129 again, and 260 to 269 new.
  private static final Integer CAMPER_COUNT = 270;
  private static final Integer WEEK_1 = 260;
  private static final Integer SHARED = 130;

  /**
   * A season with "Chugim" (Archery and Drama, and "Archery double" linked across Monday and
   * Wednesday) and a final run in Week 1 and in Week 2, each camper choosing Drama then Archery
   * and seated in Drama on the week's Monday, Period 1.
   */
  private class ClearCamp {
    Map<String, Id> ids;
    Id setId;
    List<Id> campers = new List<Id>();
    Id week1Run;
    Id week2Run;

    ClearCamp() {
      Camp__c camp = TestData.camp('Camp Willow');
      TestData.fullSeason(camp.Id);
      ids = TestData.lastSeasonIds.clone();
      makeMenu();
      List<Camper__c> made = new List<Camper__c>();
      for (Integer i = 0; i < CAMPER_COUNT; i++) {
        made.add(
          new Camper__c(
            Season__c = ids.get('Season'),
            Name = 'Synthetic Camper ' + i,
            CamperNumber__c = 'SYN-' + String.valueOf(i).leftPad(4, '0')
          )
        );
      }
      Database.insert(made, AccessLevel.USER_MODE);
      for (Camper__c camper : made) {
        campers.add(camper.Id);
      }
      week1Run = makeRun('Week 1', WEEK_1_MONDAY, WEEK_1);
      week2Run = makeRun('Week 2', WEEK_2_MONDAY, SHARED);
      addToRun(
        week2Run,
        WEEK_2_MONDAY,
        new List<Integer>{ WEEK_1, CAMPER_COUNT }
      );
    }

    void makeMenu() {
      List<Activity__c> activities = new List<Activity__c>{
        TestData.activity(ids.get('Season'), 'Archery', null),
        TestData.activity(ids.get('Season'), 'Drama', null)
      };
      Database.insert(activities, AccessLevel.USER_MODE);
      ElectiveSet__c chugim = new ElectiveSet__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim'
      );
      Database.insert(chugim, AccessLevel.USER_MODE);
      setId = chugim.Id;
      List<Offering__c> offerings = new List<Offering__c>{
        new Offering__c(
          ElectiveSet__c = setId,
          Activity__c = activities[0].Id,
          Seats__c = 12
        ),
        new Offering__c(
          ElectiveSet__c = setId,
          Activity__c = activities[1].Id,
          NoSeatLimit__c = true
        )
      };
      Database.insert(offerings, AccessLevel.USER_MODE);
      ids.put('Archery', activities[0].Id);
      ids.put('Drama', activities[1].Id);
      ids.put('o:Archery', offerings[0].Id);
      ids.put('o:Drama', offerings[1].Id);
      LinkedChoice__c linked = new LinkedChoice__c(
        ElectiveSet__c = setId,
        Name = 'Archery double',
        Offering__c = offerings[0].Id,
        AppliesTo__c = 'All',
        SortOrder__c = 1
      );
      Database.insert(linked, AccessLevel.USER_MODE);
      Database.insert(
        new List<LinkedChoiceTime__c>{
          new LinkedChoiceTime__c(
            LinkedChoice__c = linked.Id,
            Weekday__c = 'Monday',
            TimeBlock__c = ids.get('Period 1')
          ),
          new LinkedChoiceTime__c(
            LinkedChoice__c = linked.Id,
            Weekday__c = 'Wednesday',
            TimeBlock__c = ids.get('Period 1')
          )
        },
        AccessLevel.USER_MODE
      );
    }

    /** A final run of the week with campers [0, last), and its schedule. */
    Id makeRun(String week, Date monday, Integer last) {
      Id runId = makeBareRun(week, monday);
      addToRun(runId, monday, new List<Integer>{ 0, last });
      return runId;
    }

    /** A final run of the week with its schedule, and nobody in it. */
    Id makeBareRun(String week, Date monday) {
      Schedule__c schedule = new Schedule__c(
        Program__c = ids.get('Main'),
        Week__c = ids.get(week),
        Name = week,
        Status__c = 'Draft',
        Origin__c = 'Manual'
      );
      Database.insert(schedule, AccessLevel.USER_MODE);
      ElectiveRun__c run = new ElectiveRun__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim · ' + week,
        ElectiveSet__c = setId,
        Week__c = ids.get(week),
        Schedule__c = schedule.Id,
        Status__c = 'Final',
        FinalizedAt__c = Datetime.newInstance(
          monday,
          Time.newInstance(9, 0, 0, 0)
        ),
        Revision__c = 3
      );
      Database.insert(run, AccessLevel.USER_MODE);
      return run.Id;
    }

    void addToRun(Id runId, Date monday, List<Integer> range) {
      List<Preference__c> prefs = new List<Preference__c>();
      List<Assignment__c> seats = new List<Assignment__c>();
      for (Integer i = range[0]; i < range[1]; i++) {
        Id grp = Math.mod(i, 2) == 0 ? ids.get('Group A') : ids.get('Group B');
        prefs.add(
          new Preference__c(
            ElectiveRun__c = runId,
            Camper__c = campers[i],
            Group__c = grp,
            Choices__c = '[{"n":"Drama","a":"' +
              ids.get('Drama') +
              '","r":1,"k":"ranked"},{"n":"Archery","a":"' +
              ids.get('Archery') +
              '","r":2,"k":"ranked"}]'
          )
        );
        seats.add(
          new Assignment__c(
            ElectiveRun__c = runId,
            Camper__c = campers[i],
            Group__c = grp,
            Date__c = monday,
            TimeBlock__c = ids.get('Period 1'),
            Offering__c = ids.get('o:Drama')
          )
        );
      }
      Database.insert(prefs, AccessLevel.USER_MODE);
      Database.insert(seats, AccessLevel.USER_MODE);
    }

    ElectiveClear.Result clear(Id weekId, String stamp) {
      ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
      request.seasonId = ids.get('Season');
      request.weekId = weekId;
      request.stamp = stamp;
      return ElectiveSeatsController.clearElectives(JSON.serialize(request));
    }

    ElectiveClear.Picture look() {
      return ElectiveSeatsController.clearPicture(ids.get('Season'));
    }

    String stamp() {
      return look().stamp;
    }
  }

  private static ElectiveClear.WeekCounts weekNamed(
    ElectiveClear.Picture picture,
    String name
  ) {
    for (ElectiveClear.WeekCounts week : picture.weeks) {
      if (week.name == name) {
        return week;
      }
    }
    Assert.fail('No week named ' + name);
    return null;
  }

  /** What stays, whatever was cleared: the set, its two offerings and the linked choice. */
  private static void assertMenuStays(ClearCamp camp) {
    Assert.areEqual(
      1,
      [SELECT COUNT() FROM ElectiveSet__c WHERE Id = :camp.setId],
      'The set stays'
    );
    Assert.areEqual(
      2,
      [SELECT COUNT() FROM Offering__c WHERE ElectiveSet__c = :camp.setId],
      'The offerings stay'
    );
    Assert.areEqual(
      1,
      [SELECT COUNT() FROM LinkedChoice__c WHERE ElectiveSet__c = :camp.setId],
      'The linked choice stays'
    );
    Assert.areEqual(
      2,
      [
        SELECT COUNT()
        FROM LinkedChoiceTime__c
        WHERE LinkedChoice__r.ElectiveSet__c = :camp.setId
      ],
      'Its periods stay'
    );
    Assert.areEqual(
      2,
      [
        SELECT COUNT()
        FROM Activity__c
        WHERE
          Id IN :new List<Id>{ camp.ids.get('Archery'), camp.ids.get('Drama') }
      ],
      'The activities stay'
    );
  }

  private static String refusalOf(ClearCamp camp, Id weekId, String stamp) {
    try {
      camp.clear(weekId, stamp);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Refused');
    return null;
  }

  // ---------------------------------------------------------------- the picture

  @IsTest
  static void thePictureCountsEachWeekAndWhatStays() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();

      Test.startTest();
      Integer before = Limits.getQueries();
      ElectiveClear.Picture picture = ElectiveSeatsController.clearPicture(
        camp.ids.get('Season')
      );
      Integer used = Limits.getQueries() - before;
      Test.stopTest();

      Assert.isTrue(used <= 10, 'The picture is bounded: ' + used);
      Assert.areEqual('Summer 2026', picture.seasonName);
      Assert.areEqual(CAMPER_COUNT, picture.campers);
      Assert.areEqual(6, picture.weeks.size(), 'Every week is drawn');
      ElectiveClear.WeekCounts week1 = weekNamed(picture, 'Week 1');
      Assert.areEqual(WEEK_1, week1.campers);
      Assert.areEqual(WEEK_1 - SHARED, week1.campersOnlyHere);
      Assert.areEqual(WEEK_1 * 2, week1.choices, 'Two choices each');
      Assert.areEqual(WEEK_1, week1.seats);
      Assert.areEqual(1, week1.runs);
      Assert.areEqual(1, week1.finals);
      Assert.isTrue(week1.working.isEmpty());
      Assert.isTrue(week1.camperName.startsWith('Synthetic Camper '));
      ElectiveClear.WeekCounts week2 = weekNamed(picture, 'Week 2');
      Assert.areEqual(SHARED + CAMPER_COUNT - WEEK_1, week2.campers);
      Assert.areEqual(CAMPER_COUNT - WEEK_1, week2.campersOnlyHere);
      Assert.areEqual(0, weekNamed(picture, 'Week 3').runs);
      Assert.areEqual(new List<String>{ 'Chugim' }, picture.sets);
      Assert.areEqual(
        new List<String>{ 'Archery', 'Drama' },
        picture.offerings
      );
      Assert.areEqual(new List<String>{ 'Archery double' }, picture.linked);
      Assert.isTrue(String.isNotBlank(picture.stamp));
    }
  }

  @IsTest
  static void aWeeksChoicesImportedAgainstTwoSchedulesCountOnce() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      // The same sheet imported against Week 1's second schedule (word walk 2026-11-12).
      camp.makeRun('Week 1', WEEK_1_MONDAY, WEEK_1);

      Test.startTest();
      ElectiveClear.Picture picture = ElectiveSeatsController.clearPicture(
        camp.ids.get('Season')
      );
      Test.stopTest();

      ElectiveClear.WeekCounts week1 = weekNamed(picture, 'Week 1');
      Assert.areEqual(2, week1.runs);
      Assert.areEqual(WEEK_1 * 2, week1.choices, 'Each camper\'s two once');
    }
  }

  // ---------------------------------------------------------------- one Clear, one reading

  private enum ClearKind {
    SEASON,
    WEEK,
    BACKGROUND
  }

  /** The query rows one picture of the season costs, as it stands. */
  private static Integer rowsOfAPicture(ClearCamp camp) {
    Integer before = Limits.getQueryRows();
    ElectiveClear.picture(camp.ids.get('Season'));
    return Limits.getQueryRows() - before;
  }

  /** One reading, and the few rows around it: never a second read of the season. */
  private static void assertOneReading(Integer one, Integer used, String what) {
    Assert.isTrue(one > 600, 'A season big enough to tell: ' + one);
    Assert.isTrue(
      used < one + one / 10,
      what + ' read ' + used + ' rows; one reading is ' + one
    );
  }

  private static void clearByScreenReadsOnce(ClearKind path) {
    ClearCamp camp = new ClearCamp();
    Id weekId = path == ClearKind.WEEK ? camp.ids.get('Week 1') : null;
    Integer one = rowsOfAPicture(camp);
    String stamp = camp.stamp();
    if (path == ClearKind.BACKGROUND) {
      holdBigClears();
    }

    Test.startTest();
    Integer before = Limits.getQueryRows();
    camp.clear(weekId, stamp);
    Integer used = Limits.getQueryRows() - before;
    Test.stopTest();

    assertOneReading(one, used, 'Clear');
  }

  private static void clearByAiReadsOnce(ClearKind path) {
    ClearCamp camp = new ClearCamp();
    Integer one = rowsOfAPicture(camp);
    Map<String, Object> body = new Map<String, Object>{
      'season' => [
        SELECT Name
        FROM Season__c
        WHERE Id = :camp.ids.get('Season')
        WITH USER_MODE
      ]
      .Name,
      'seen' => camp.stamp()
    };
    if (path == ClearKind.WEEK) {
      body.put('week', 'Week 1');
    }
    if (path == ClearKind.BACKGROUND) {
      holdBigClears();
    }
    Integer before = Limits.getQueryRows();
    String confirm = AgentAskFirstTestCalls.confirmFor(
      new AgentClearElectives(),
      body
    );
    Integer asking = Limits.getQueryRows() - before;
    body.put(AgentAskFirst.FIELD, confirm);
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();

    Test.startTest();
    before = Limits.getQueryRows();
    AgentRequest.answer(new AgentClearElectives());
    Integer used = Limits.getQueryRows() - before;
    Test.stopTest();

    Assert.areEqual(
      200,
      RestContext.response.statusCode,
      RestContext.response.responseBody.toString()
    );
    assertOneReading(one, asking, 'The question');
    assertOneReading(one, used, 'The yes');
  }

  // CORE-6.22: a Clear reads the season once, so a large one doesn't run out of query rows.
  @IsTest
  static void aClearOfTheSeasonReadsItOnce() {
    System.runAs(TestData.scheduler()) {
      clearByScreenReadsOnce(ClearKind.SEASON);
    }
  }

  @IsTest
  static void aClearOfOneWeekReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      clearByScreenReadsOnce(ClearKind.WEEK);
    }
  }

  @IsTest
  static void aClearInTheBackgroundReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      clearByScreenReadsOnce(ClearKind.BACKGROUND);
    }
  }

  @IsTest
  static void anAIsClearOfTheSeasonReadsItOnce() {
    System.runAs(TestData.scheduler()) {
      clearByAiReadsOnce(ClearKind.SEASON);
    }
  }

  @IsTest
  static void anAIsClearOfOneWeekReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      clearByAiReadsOnce(ClearKind.WEEK);
    }
  }

  @IsTest
  static void anAIsClearInTheBackgroundReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      clearByAiReadsOnce(ClearKind.BACKGROUND);
    }
  }

  /** The picture a background Clear answers with is the season as a fresh look draws it. */
  private static void assertAnswersAsAFreshLook(Boolean oneWeek) {
    ClearCamp camp = new ClearCamp();
    stopWeekOne(camp);
    holdBigClears();
    Id weekId = oneWeek ? camp.ids.get('Week 2') : null;
    String stamp = camp.stamp();

    Test.startTest();
    ElectiveClear.Result result = camp.clear(weekId, stamp);
    ElectiveClear.Picture fresh = ElectiveSeatsController.clearPicture(
      camp.ids.get('Season')
    );
    Test.stopTest();

    Map<String, Object> answered = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(result.picture)
    );
    Map<String, Object> looked = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(fresh)
    );
    Assert.areEqual(looked.keySet(), answered.keySet());
    for (String field : looked.keySet()) {
      Assert.areEqual(looked.get(field), answered.get(field), field);
    }
  }

  @IsTest
  static void aBigClearOfTheSeasonAnswersAsAFreshLookWould() {
    System.runAs(TestData.scheduler()) {
      assertAnswersAsAFreshLook(false);
    }
  }

  @IsTest
  static void aBigClearOfOneWeekAnswersAsAFreshLookWould() {
    System.runAs(TestData.scheduler()) {
      assertAnswersAsAFreshLook(true);
    }
  }

  // ---------------------------------------------------------------- the whole season

  @IsTest
  static void theWholeSeasonGoesAndTheMenuStays() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      String stamp = camp.stamp();
      List<Id> runIds = new List<Id>{ camp.week1Run, camp.week2Run };

      Test.startTest();
      Integer queries = Limits.getQueries();
      Integer rows = Limits.getDmlRows();
      ElectiveClear.Result result = camp.clear(null, stamp);
      queries = Limits.getQueries() - queries;
      rows = Limits.getDmlRows() - rows;
      Test.stopTest();

      Assert.isTrue(queries <= 25, 'Clear is bounded in queries: ' + queries);
      // The runs and the campers, each deleted and then emptied from the Recycle Bin, and the
      // run held first; their choices and seats go with them.
      Assert.isTrue(
        rows <= 2 * (CAMPER_COUNT + 2),
        'Clear is bounded in rows: ' + rows
      );
      Assert.areEqual(2, result.runs);
      Assert.areEqual(CAMPER_COUNT, result.campers);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id IN :runIds],
        'The runs are gone'
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Preference__c WHERE ElectiveRun__c IN :runIds],
        'Their choices are gone'
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Assignment__c WHERE ElectiveRun__c IN :runIds],
        'Their seats are gone'
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers],
        'Every camper is gone'
      );
      // Emptying the Recycle Bin can't be seen inside a test: records emptied in the same
      // transaction still read as deleted rows, so it is not asserted here.
      assertMenuStays(camp);
      Assert.isNull(result.picture, 'Looked at again in a request of its own');
      ElectiveClear.Picture after = camp.look();
      Assert.areEqual(0, after.campers);
      Assert.areEqual(0, weekNamed(after, 'Week 1').runs);
      Assert.areEqual(new List<String>{ 'Chugim' }, after.sets);
    }
  }

  // ---------------------------------------------------------------- one week

  @IsTest
  static void oneWeekGoesWithTheCampersOnlyItHad() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      String stamp = camp.stamp();

      Test.startTest();
      Integer rows = Limits.getDmlRows();
      ElectiveClear.Result result = camp.clear(camp.ids.get('Week 1'), stamp);
      rows = Limits.getDmlRows() - rows;
      Test.stopTest();

      Assert.isTrue(
        rows <= 2 * (WEEK_1 - SHARED + 1) + 1,
        'Clear is bounded in rows: ' + rows
      );
      Assert.areEqual(1, result.runs);
      Assert.areEqual(WEEK_1 - SHARED, result.campers);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week1Run]
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Preference__c
          WHERE ElectiveRun__c = :camp.week1Run
        ]
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Assignment__c
          WHERE ElectiveRun__c = :camp.week1Run
        ]
      );
      // Week 2 is as it was: its run, every choice and seat, and every camper it has.
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week2Run]
      );
      Integer week2 = SHARED + CAMPER_COUNT - WEEK_1;
      Assert.areEqual(
        week2,
        [
          SELECT COUNT()
          FROM Preference__c
          WHERE ElectiveRun__c = :camp.week2Run
        ]
      );
      Assert.areEqual(
        week2,
        [
          SELECT COUNT()
          FROM Assignment__c
          WHERE ElectiveRun__c = :camp.week2Run
        ]
      );
      Assert.areEqual(
        week2,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers],
        'Only the campers no other week has went'
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM Camper__c WHERE Id = :camp.campers[0]],
        'A camper in both weeks stays'
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id = :camp.campers[WEEK_1 - 1]],
        'A camper only Week 1 had is gone'
      );
      assertMenuStays(camp);
    }
  }

  // ---------------------------------------------------------------- refusals

  @IsTest
  static void aPictureGoneStaleIsRefusedAndNothingGoes() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      String stamp = camp.stamp();
      // A save to a run since the picture was drawn.
      Database.update(
        new ElectiveRun__c(Id = camp.week2Run, Revision__c = 4),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      String refusal = refusalOf(camp, null, stamp);
      Test.stopTest();

      Assert.areEqual(
        'Something changed since this was drawn. Look again, then clear.',
        refusal
      );
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM ElectiveRun__c
          WHERE Id IN :new List<Id>{ camp.week1Run, camp.week2Run }
        ]
      );
      Assert.areEqual(
        CAMPER_COUNT,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
    }
  }

  @IsTest
  static void aRunStillBeingWorkedOnIsRefusedByName() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Database.update(
        new ElectiveRun__c(
          Id = camp.week2Run,
          Status__c = 'Committed',
          FinalizedAt__c = null
        ),
        AccessLevel.USER_MODE
      );
      String stamp = camp.stamp();

      Test.startTest();
      String refusal = refusalOf(camp, null, stamp);
      // Week 1 alone has nothing in progress: it clears.
      ElectiveClear.Result week1 = camp.clear(camp.ids.get('Week 1'), stamp);
      Test.stopTest();

      Assert.areEqual(
        '"Chugim · Week 2" is still being worked on. Finalize first, then clear.',
        refusal
      );
      Assert.areEqual(1, week1.runs);
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week2Run],
        'The run being worked on stays'
      );
      Assert.areEqual(
        new List<String>{ 'Chugim · Week 2' },
        weekNamed(camp.look(), 'Week 2').working
      );
    }
  }

  @IsTest
  static void aWeekWithNothingHasNothingToClear() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      String stamp = camp.stamp();

      Test.startTest();
      String refusal = refusalOf(camp, camp.ids.get('Week 3'), stamp);
      Test.stopTest();

      Assert.areEqual('Nothing to clear.', refusal);
      Assert.areEqual(
        CAMPER_COUNT,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
    }
  }

  // ---------------------------------------------------------------- a Clear left stopped in another week

  /** A Clear of the week's runs that stopped at 4,500 of 9,000 and was left (ElectiveBigSave marks). */
  private static void stopWeekOne(ClearCamp camp) {
    Database.update(
      new ElectiveRun__c(
        Id = camp.week1Run,
        SaveDone__c = 4500,
        SaveTotal__c = 9000,
        SaveProblem__c = 'A part of it couldn\'t be saved, so the rest wasn\'t.'
      ),
      AccessLevel.USER_MODE
    );
  }

  /** A big Clear: every part is held, for the test to run (ElectiveBigSave). */
  private static void holdBigClears() {
    ElectiveSeatSaves.rowBound = 5;
    ElectiveBigSave.part = 100;
    ElectiveBigSave.holdInTest = true;
  }

  // ELECT-5.17: a Clear reports its own progress, never another week's left stopped.
  @IsTest
  static void aBigClearOfWeekTwoReportsItsOwnCountWhileWeekOneStaysStopped() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Id week1 = camp.ids.get('Week 1');
      Id week2 = camp.ids.get('Week 2');
      stopWeekOne(camp);
      holdBigClears();

      Test.startTest();
      ElectiveClear.Result result = camp.clear(week2, camp.stamp());
      Test.stopTest();

      ElectiveClear.Picture picture = result.picture;
      ElectiveBigSave.Progress own = ElectiveClearSaves.saveFor(picture, week2);
      Assert.isTrue(own.isSaving(), 'Its own, still going');
      Assert.areEqual(0, own.done.intValue());
      Assert.areEqual(
        290,
        own.total.intValue(),
        'Week 2: 140 choices, 140 seats, 10 campers'
      );
      Assert.areEqual(290, weekNamed(picture, 'Week 2').save.total.intValue());
      Assert.areEqual(
        290,
        picture.save.total.intValue(),
        'Going, before a stopped one'
      );
      ElectiveBigSave.Progress left = ElectiveClearSaves.saveFor(
        picture,
        week1
      );
      Assert.areEqual(4500, left.done.intValue(), 'Week 1 stays as it stopped');
      Assert.isFalse(left.isSaving());
    }
  }

  // ELECT-5.17: it goes on past the first part, still its own, then its week is gone.
  @IsTest
  static void aBigClearOfWeekTwoKeepsItsOwnCountToTheEndAndWeekOneStaysStopped() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Id week2 = camp.ids.get('Week 2');
      stopWeekOne(camp);
      holdBigClears();
      camp.clear(week2, camp.stamp());

      Test.startTest();
      ElectiveBigSave save = ElectiveBigSave.held;
      save.execute(null, new List<Object>{ 0 });
      ElectiveClear.Picture picture = ElectiveSeatsController.clearPicture(
        camp.ids.get('Season')
      );
      Assert.areEqual(
        50,
        ElectiveClearSaves.saveFor(picture, week2).done.intValue(),
        'Fifty gone, its own'
      );
      for (Integer i = 1; i < 6; i++) {
        save.execute(null, new List<Object>{ i });
      }
      save.finish(null);
      Test.stopTest();

      picture = ElectiveSeatsController.clearPicture(camp.ids.get('Season'));
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week2Run]
      );
      Assert.areEqual(
        4500,
        picture.save.done.intValue(),
        'Only Week 1\'s stopped one is left'
      );
      Assert.isFalse(picture.save.isSaving());
    }
  }

  // ELECT-5.17: a week's big Clear that stops partway never leaves that week's own campers behind:
  // each goes with their own choices. Pressing again clears the rest, and no other week's camper goes.
  @IsTest
  static void aBigClearOfAWeekThatStoppedPartwayLeavesNoOfItsCampersBehind() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Id week2 = camp.ids.get('Week 2');
      holdBigClears();
      ElectiveBigSave.part = 40;
      Integer own = weekNamed(
          ElectiveSeatsController.clearPicture(camp.ids.get('Season')),
          'Week 2'
        )
        .campersOnlyHere;
      camp.clear(week2, camp.stamp());

      Test.startTest();
      ElectiveBigSave first = ElectiveBigSave.held;
      for (Integer i = 0; i < 14; i++) {
        first.execute(null, new List<Object>{ i });
      }
      // It stops here: a part is lost, and the Clear is left.
      Database.update(
        new ElectiveRun__c(
          Id = camp.week2Run,
          SaveProblem__c = 'A part of it couldn\'t be saved, so the rest wasn\'t.'
        ),
        AccessLevel.USER_MODE
      );
      Assert.areEqual(10, own, 'Week 2 has 10 campers of its own');
      ElectiveClear.Result again = camp.clear(week2, camp.stamp());
      ElectiveBigSave second = ElectiveBigSave.held;
      Integer parts = (Integer) Math.ceil(
        again.picture.save.total.intValue() / 20.0
      );
      for (Integer i = 0; i < parts; i++) {
        second.execute(null, new List<Object>{ i });
      }
      second.finish(null);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week2Run]
      );
      Assert.areEqual(
        270 - own,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers],
        'Only Week 2\'s own campers went, and every one of them'
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week1Run],
        'Week 1 is untouched'
      );
    }
  }

  // ELECT-5.17: a week's big Clear stopped in the middle of its campers, who each have choices in
  // several runs so a part goes over its share: pressing again leaves nobody of that week, and
  // nobody of another week goes. The first parts run before startTest, so each half has its own queries.
  @IsTest
  static void aBigClearStoppedInTheMiddleOfItsCampersLeavesNoneOfThatWeek() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Id week2 = camp.ids.get('Week 2');
      List<ElectiveRun__c> stopped = new List<ElectiveRun__c>{
        new ElectiveRun__c(Id = camp.week2Run)
      };
      for (Integer i = 0; i < 2; i++) {
        Id more = camp.makeBareRun('Week 2', WEEK_2_MONDAY);
        camp.addToRun(
          more,
          WEEK_2_MONDAY,
          new List<Integer>{ WEEK_1, CAMPER_COUNT }
        );
        stopped.add(new ElectiveRun__c(Id = more));
      }
      for (ElectiveRun__c run : stopped) {
        run.SaveProblem__c = 'A part of it couldn\'t be saved, so the rest wasn\'t.';
      }
      holdBigClears();
      // 55 rows a part: the seats end in the third, which takes two campers (four rows each) for its last 5.
      ElectiveBigSave.part = 110;
      camp.clear(week2, camp.stamp());
      ElectiveBigSave first = ElectiveBigSave.held;
      for (Integer i = 0; i < 3; i++) {
        first.execute(null, new List<Object>{ i });
      }
      Assert.areEqual(
        CAMPER_COUNT - 2,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers],
        'Two campers went, each with their three choices'
      );
      List<Id> ownWeek2 = new List<Id>();
      for (Integer i = WEEK_1; i < CAMPER_COUNT; i++) {
        ownWeek2.add(camp.campers[i]);
      }
      Assert.areEqual(
        24,
        [
          SELECT COUNT()
          FROM Preference__c
          WHERE Camper__c IN :ownWeek2 AND ElectiveRun__c IN :stopped
        ],
        'The eight still there have all three: no choice went ahead of its camper'
      );
      Database.update(stopped, AccessLevel.USER_MODE);

      Test.startTest();
      ElectiveClear.Result again = camp.clear(week2, camp.stamp());
      ElectiveBigSave second = ElectiveBigSave.held;
      Integer parts = (Integer) Math.ceil(
        again.picture.save.total.intValue() / 55.0
      );
      for (Integer i = 0; i < parts; i++) {
        second.execute(null, new List<Object>{ i });
      }
      second.finish(null);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Week__c = :week2]
      );
      Assert.areEqual(
        CAMPER_COUNT - 10,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers],
        'Week 2\'s ten campers are gone, and nobody else'
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.week1Run],
        'Week 1 is untouched'
      );
    }
  }

  // ELECT-5.17: a small Clear of Week 2 goes through while Week 1's stands stopped, and leaves it.
  @IsTest
  static void aSmallClearOfWeekTwoGoesThroughWhileWeekOneStandsStopped() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      stopWeekOne(camp);

      Test.startTest();
      ElectiveClear.Result result = camp.clear(
        camp.ids.get('Week 2'),
        camp.stamp()
      );
      Test.stopTest();

      Assert.areEqual(1, result.runs);
      ElectiveClear.Picture after = camp.look();
      Assert.isNull(
        ElectiveClearSaves.saveFor(after, camp.ids.get('Week 2')),
        'Week 2 was cleared at once: nothing of its own to follow'
      );
      Assert.areEqual(
        4500,
        weekNamed(after, 'Week 1').save.done.intValue(),
        'Week 1 is still half cleared, and says so'
      );
    }
  }

  // ELECT-5.17: a Clear of the whole season starts every week afresh, over the old stopped marks.
  @IsTest
  static void aBigClearOfTheWholeSeasonCountsEveryWeekFromItsOwnStart() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      stopWeekOne(camp);
      holdBigClears();

      Test.startTest();
      ElectiveClear.Result result = camp.clear(null, camp.stamp());
      Test.stopTest();

      Assert.isTrue(result.picture.save.isSaving());
      Assert.areEqual(0, result.picture.save.done.intValue());
      Assert.areEqual(
        result.picture.save.total,
        weekNamed(result.picture, 'Week 1').save.total,
        'Week 1 carries the season\'s count, not 9,000'
      );
      Assert.areNotEqual(9000, result.picture.save.total.intValue());
      Assert.areEqual(
        result.picture.save.total,
        weekNamed(result.picture, 'Week 2').save.total
      );
    }
  }

  // ELECT-5.17: a week with only drafts has no Clear of its own, whatever a draft's save says; and
  // marks that were never there read as none.
  @IsTest
  static void aWeekWithDraftsOnlyOrNoMarksHasNoClearOfItsOwn() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      // Week 2's only run is a draft with an Assign or Finalize in parts going on.
      Database.update(
        new ElectiveRun__c(
          Id = camp.week2Run,
          Status__c = 'Committed',
          SaveDone__c = 1,
          SaveTotal__c = 9,
          Revision__c = 4
        ),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      ElectiveClear.Picture picture = ElectiveSeatsController.clearPicture(
        camp.ids.get('Season')
      );
      Test.stopTest();

      Assert.isNull(
        weekNamed(picture, 'Week 2').save,
        'A draft\'s save is not Clear\'s'
      );
      Assert.isNull(weekNamed(picture, 'Week 1').save, 'No marks, no Clear');
      Assert.isNull(weekNamed(picture, 'Week 3').save, 'No run at all');
      Assert.isNull(picture.save);
      Assert.isNull(ElectiveClearSaves.saveFor(picture, null));
      Assert.isNull(
        ElectiveClearSaves.saveFor(picture, camp.ids.get('Week 3'))
      );
    }
  }

  // ---------------------------------------------------------------- the downloads' read

  @IsTest
  static void downloadsWaitForFinalize() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Database.update(
        new ElectiveRun__c(
          Id = camp.week2Run,
          Status__c = 'Committed',
          FinalizedAt__c = null
        ),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      String refusal;
      try {
        ElectiveSeatsController.runDownload(camp.week2Run);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();

      Assert.areEqual(ElectiveDownloads.NOT_FINAL, refusal);
    }
  }

  @IsTest
  static void aFinalRunsDownloadHasEachBunksWeek() {
    System.runAs(TestData.scheduler()) {
      ClearCamp camp = new ClearCamp();
      Id scheduleId = [
        SELECT Schedule__c
        FROM ElectiveRun__c
        WHERE Id = :camp.week1Run
      ]
      .Schedule__c;
      // Monday: Group A has Chugim in Period 1 and Lunch after; Group B has Swim across both.
      ScheduleGrid grid = new ScheduleGrid();
      grid.blocks.add(
        new ScheduleGrid.Block(camp.ids.get('Period 1'), 'Period 1')
          .at('09:00', '09:45')
      );
      grid.blocks.add(
        new ScheduleGrid.Block(camp.ids.get('Lunch'), 'Lunch')
          .at('12:00', '12:45')
      );
      grid.groups.add(
        new ScheduleGrid.GroupRef(camp.ids.get('Group A'), 'Group A')
      );
      grid.groups.add(
        new ScheduleGrid.GroupRef(camp.ids.get('Group B'), 'Group B')
      );
      grid.items.add(new ScheduleGrid.Item('E', camp.setId, 'Chugim'));
      grid.items.add(new ScheduleGrid.Item('T', null, 'Lunch'));
      grid.items.add(new ScheduleGrid.Item('A', camp.ids.get('Drama'), 'Swim'));
      grid.rows.add(new List<String>{ '1', '2' });
      grid.rows.add(new List<String>{ '3', '^' });
      ScheduleDaySaves.write(
        scheduleId,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(WEEK_1_MONDAY, grid, null)
        }
      );

      Test.startTest();
      Integer before = Limits.getQueries();
      ElectiveDownloads.Download download = ElectiveSeatsController.runDownload(
        camp.week1Run
      );
      Integer used = Limits.getQueries() - before;
      Test.stopTest();

      Assert.isTrue(used <= 12, 'The download read is bounded: ' + used);
      Assert.areEqual('Week 1', download.weekName);
      Assert.areEqual(WEEK_1, download.view.campers.size());
      Assert.areEqual(WEEK_1, download.view.seats.size());
      Assert.areEqual(1, download.days.size());
      ElectiveDownloads.BunkDay monday = download.days[0];
      Assert.areEqual(WEEK_1_MONDAY, monday.day);
      Assert.areEqual(2, monday.blocks.size());
      Assert.areEqual('09:00', monday.blocks[0].startTime);
      Assert.areEqual(2, monday.bunks.size());
      ElectiveDownloads.BunkCells groupA = monday.bunks[0];
      Assert.areEqual(camp.ids.get('Group A'), groupA.groupId);
      Assert.areEqual(2, groupA.cells.size());
      Assert.isTrue(groupA.cells[0].thisSet, 'Chugim is where the seat goes');
      Assert.areEqual('Lunch', groupA.cells[1].name);
      Assert.isFalse(groupA.cells[1].thisSet);
      ElectiveDownloads.BunkCells groupB = monday.bunks[1];
      Assert.areEqual(1, groupB.cells.size(), 'Swim across two blocks, once');
      Assert.areEqual('Swim', groupB.cells[0].name);
      Assert.areEqual(2, groupB.cells[0].blocks);
    }
  }
}
