/**
 * A large camp's elective seats (repo ADR 0018 choice 59): a save past the 10,000 rows one
 * Salesforce request may write (Assign, Assign again, Finalize, end-of-season Clear) is checked in
 * the request as any save is, then written in the background a part at a time (ElectiveBigSave),
 * the run carrying how far it got; every other save of the run waits; a part that fails, or dies
 * without a word, stops it with why, shown to the person. The first test is full size: 600 campers
 * at 20 times, 12,000 seats in one week. The rest make the parts small so a test can hold them.
 * Every test acts as a scheduler and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class ElectiveLargeCampTest {
  // Half of Salesforce's limits for one request (CORE-6.22): queries under 50 of 100, CPU under 5
  // of 10 s, heap under 3 of 6 MB, read where the save holds the most (HeapPeak.most)
  // and after the request.
  private static final Integer HALF_QUERIES = 50;
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;
  // What the request a test measures used (Test.startTest to its end).
  private static Integer measuredQueries;
  private static Integer measuredCpu;
  private static Integer measuredHeap;

  /** Runs a save the test held, part by part, then its end (a test can run one batch part only). */
  private static void runHeldSave() {
    ElectiveBigSave save = ElectiveBigSave.held;
    ElectiveBigSave.held = null;
    for (Object i : (List<Object>) save.start(null)) {
      save.execute(null, new List<Object>{ i });
    }
    save.finish(null);
  }

  private static String refusalOf(Callable call) {
    try {
      call.call('run', null);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Refused');
    return null;
  }

  private class Moving implements Callable {
    ElectiveSeatsCamp camp;
    Decimal revision;
    Moving(ElectiveSeatsCamp camp, Decimal revision) {
      this.camp = camp;
      this.revision = revision;
    }
    public Object call(String action, Map<String, Object> args) {
      return camp.move(revision, 0, 'Pottery');
    }
  }

  private static ElectiveRun__c runOf(Id runId) {
    return [
      SELECT
        Revision__c,
        Status__c,
        TimesFingerprint__c,
        FinalSchedule__c,
        SaveDone__c,
        SaveTotal__c,
        SaveProblem__c,
        SaveJob__c,
        SeatCount__c
      FROM ElectiveRun__c
      WHERE Id = :runId
    ];
  }

  private static Integer seatsOf(Id runId) {
    return [SELECT COUNT() FROM Assignment__c WHERE ElectiveRun__c = :runId];
  }

  // ---------------------------------------------------------------- full size

  // ELECT-5.8: a full-size week is written in parts, its progress shown, other saves refused meanwhile.
  @IsTest
  static void aWeekOfTwelveThousandSeatsIsAssignedInParts() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(600).wholeWeek();
      String sent = JSON.serialize(camp.everyoneInDramaAllWeek(1));
      ElectiveBigSave.holdInTest = true;

      Test.startTest();
      ElectiveSeats.RunView view = ElectiveSeatsController.assignSeats(sent);
      Assert.areEqual(0, view.save.done.intValue(), 'Checked, then saving');
      Assert.areEqual(12000, view.save.total.intValue());
      // The first part, as Salesforce runs it, with a request's own limits.
      ElectiveBigSave save = ElectiveBigSave.held;
      save.execute(null, new List<Object>{ 0 });
      Test.stopTest();

      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual(9000, run.SaveDone__c.intValue());
      Assert.areEqual(9000, seatsOf(camp.runId));
      Assert.isNull(
        run.TimesFingerprint__c,
        'Not assigned until every seat is'
      );
      String refusal = refusalOf(new Moving(camp, run.Revision__c));
      Assert.areEqual(
        'Seats are still being saved (9,000 of 12,000). Try again when that\'s done.',
        refusal
      );

      save.execute(null, new List<Object>{ 1 });
      save.finish(null);
      run = runOf(camp.runId);
      Assert.areEqual(12000, seatsOf(camp.runId));
      Assert.areEqual(12000, run.SeatCount__c.intValue());
      Assert.areEqual(2, run.Revision__c.intValue());
      Assert.areEqual(64, run.TimesFingerprint__c.length());
      Assert.isNull(run.SaveTotal__c, 'The save is over');
      Assert.isNull(run.SaveDone__c);
    }
  }

  // CORE-6.22, ELECT-5.8, API-1.67: an AI's Assign of a full-size week (600 campers, 12,000 seats)
  // through its web address, confirmed, stays under half the limits and starts the save in parts.
  @IsTest
  static void anAiAssignOfTwelveThousandSeatsIsUnderHalfTheLimits() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(600).wholeWeek();
      ElectiveBigSave.holdInTest = true;
      Map<String, Object> asked = ElectiveSeatsCampKept.assignThroughAnAi(
        new List<Blob>{
          ElectiveSeatsCampKept.everyoneInDramaFromAnAi(camp, null)
        }
      );
      Assert.areEqual(200, asked.get('status'), String.valueOf(asked));
      Assert.isTrue(
        ((String) asked.get('preview'))
          .contains('12000 seats placed from the campers\' choices'),
        (String) asked.get('preview')
      );
      List<Blob> yes = new List<Blob>{
        ElectiveSeatsCampKept.everyoneInDramaFromAnAi(
          camp,
          (String) asked.get('confirm')
        )
      };
      asked = null;
      CampLabels.forget();
      HeapPeak.most = 0;

      Test.startTest();
      Map<String, Object> done = ElectiveSeatsCampKept.assignThroughAnAi(yes);
      Integer queries = Limits.getQueries();
      Integer cpu = Limits.getCpuTime();
      Integer heap = Limits.getHeapSize();
      Test.stopTest();

      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.isTrue(
        ((String) done.get('message')).contains('are being saved'),
        (String) done.get('message')
      );
      Assert.areEqual(12000, runOf(camp.runId).SaveTotal__c.intValue());
      Assert.isTrue(
        queries < HALF_QUERIES,
        'Assign used ' + queries + ' queries'
      );
      Assert.isTrue(cpu < HALF_CPU_MS, 'Assign used ' + cpu + ' ms of CPU');
      Assert.isTrue(heap < HALF_HEAP, 'Assign held ' + heap + ' bytes of heap');
      Assert.isTrue(
        HeapPeak.most > 0 && HeapPeak.most < HALF_HEAP,
        'Assign held at most ' +
          HeapPeak.most +
          ' bytes of heap, at ' +
          HeapPeak.mostAt
      );
    }
  }

  /**
   * An AI's Assign of every camper in Drama all week, asked then confirmed through its web address;
   * the confirmed request alone measured (between Test.startTest and Test.stopTest).
   */
  private static Map<String, Object> assignMeasured(ElectiveSeatsCamp camp) {
    Map<String, Object> asked = ElectiveSeatsCampKept.assignThroughAnAi(
      new List<Blob>{
        ElectiveSeatsCampKept.everyoneInDramaFromAnAi(camp, null)
      }
    );
    Assert.areEqual(200, asked.get('status'), String.valueOf(asked));
    List<Blob> yes = new List<Blob>{
      ElectiveSeatsCampKept.everyoneInDramaFromAnAi(
        camp,
        (String) asked.get('confirm')
      )
    };
    asked = null;
    CampLabels.forget();
    HeapPeak.most = 0;

    Test.startTest();
    Map<String, Object> done = ElectiveSeatsCampKept.assignThroughAnAi(yes);
    measuredQueries = Limits.getQueries();
    measuredCpu = Limits.getCpuTime();
    measuredHeap = Limits.getHeapSize();
    Test.stopTest();
    Assert.areEqual(200, done.get('status'), String.valueOf(done));
    Assert.isNull(runOf(camp.runId).SaveTotal__c, 'Saved in the request');
    return done;
  }

  // CORE-6.22: an AI's Assign at the largest size one request saves itself (campers at 20 times:
  // as many seats as fit ElectiveSeatSaves.fitsOneSave with the run's own row, 5,980 at its 6,000),
  // confirmed, stays under half the limits, its rows written in the request.
  @IsTest
  static void anAiAssignOfTheLargestOneRequestSaveIsUnderHalfTheLimits() {
    System.runAs(TestData.scheduler()) {
      Integer campers = (ElectiveSeatSaves.ONE_SAVE_ROWS - 1) / 20;
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(campers).wholeWeek();
      assignMeasured(camp);
      Assert.areEqual(campers * 20, seatsOf(camp.runId));
      assertUnderHalf('Assign');
    }
  }

  // CORE-6.22: an AI's Assign again at the largest size one request saves itself, every seat there
  // moved to another elective (2,980 at 6,000, each counting twice), stays under half the limits,
  // its rows written in the request.
  @IsTest
  static void anAiAssignAgainOfTheLargestOneRequestSaveIsUnderHalfTheLimits() {
    System.runAs(TestData.scheduler()) {
      // 20 seats a camper, each moved counting as ElectiveSeatSaves.CHANGED_SEAT_ROWS.
      Integer campers =
        (ElectiveSeatSaves.ONE_SAVE_ROWS - 1) /
        (20 * ElectiveSeatSaves.CHANGED_SEAT_ROWS);
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(campers).wholeWeek();
      Database.insert(
        ElectiveSeatsCampKept.weekSeatsInPottery(camp, 0, campers * 20),
        AccessLevel.SYSTEM_MODE
      );
      assignMeasured(camp);
      Assert.areEqual(
        campers * 20,
        [
          SELECT COUNT()
          FROM Assignment__c
          WHERE
            ElectiveRun__c = :camp.runId
            AND Offering__c = :camp.ids.get('o:Drama')
        ],
        'Every seat moved'
      );
      assertUnderHalf('Assign again');
    }
  }

  /** The request measured used under half of the limits (its peak read by HeapPeak). */
  private static void assertUnderHalf(String what) {
    Integer queries = measuredQueries;
    Integer cpu = measuredCpu;
    Integer heap = measuredHeap;
    Assert.isTrue(
      queries < HALF_QUERIES,
      what + ' used ' + queries + ' queries'
    );
    Assert.isTrue(cpu < HALF_CPU_MS, what + ' used ' + cpu + ' ms of CPU');
    Assert.isTrue(heap < HALF_HEAP, what + ' held ' + heap + ' bytes of heap');
    Assert.isTrue(
      HeapPeak.most > 0 && HeapPeak.most < HALF_HEAP,
      what +
        ' held at most ' +
        HeapPeak.most +
        ' bytes of heap, at ' +
        HeapPeak.mostAt
    );
  }

  // CORE-6.22: Finalize at the largest size one request saves itself (each seat named counting
  // three rows, with its version's days and the run, within ElectiveSeatSaves.fitsOneSave: 1,980
  // seats at its 6,000) stays under half the limits, the run Final in the request.
  @IsTest
  static void finalizeOfTheLargestOneRequestSaveIsUnderHalfTheLimits() {
    System.runAs(TestData.scheduler()) {
      // 20 seats a camper, each counting as ElectiveFinalize.NAMED_SEAT_ROWS; room for the rest.
      Integer campers =
        (ElectiveSeatSaves.ONE_SAVE_ROWS - 20) /
        (20 * ElectiveFinalize.NAMED_SEAT_ROWS);
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(campers).wholeWeek();
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDramaAllWeek(1));
      CampLabels.forget();
      HeapPeak.most = 0;

      Test.startTest();
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      measuredQueries = Limits.getQueries();
      measuredCpu = Limits.getCpuTime();
      measuredHeap = Limits.getHeapSize();
      Test.stopTest();

      Assert.areEqual('Final', view.run.status, 'Final in the request');
      Assert.areEqual(campers * 20, view.seats.size());
      assertUnderHalf('Finalize');
    }
  }

  // CORE-6.22: end-of-season Clear at the largest size one request clears itself (each row counted
  // twice, deleted then emptied from the Recycle Bin: the run, its seats and choices, and the
  // campers within ElectiveSeatSaves.fitsOneSave) stays under half the limits, done in the request.
  @IsTest
  static void clearOfTheLargestOneRequestSaveIsUnderHalfTheLimits() {
    System.runAs(TestData.scheduler()) {
      // A camper's 20 seats, choice and camper: 22 rows, counted twice; and the run.
      Integer campers = (ElectiveSeatSaves.ONE_SAVE_ROWS / 2 - 1) / 22;
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(campers).wholeWeek();
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDramaAllWeek(1));
      // Finalized first (its names more than one request saves: written here, part by part).
      ElectiveBigSave.holdInTest = true;
      ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      runHeldSave();
      ElectiveBigSave.holdInTest = false;
      Id seasonId = camp.ids.get('Season');
      ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
      request.seasonId = seasonId;
      request.stamp = ElectiveSeatsController.clearPicture(seasonId).stamp;
      CampLabels.forget();
      HeapPeak.most = 0;

      Test.startTest();
      ElectiveClear.Result result = ElectiveSeatsController.clearElectives(
        JSON.serialize(request)
      );
      measuredQueries = Limits.getQueries();
      measuredCpu = Limits.getCpuTime();
      measuredHeap = Limits.getHeapSize();
      Test.stopTest();

      Assert.areEqual(1, result.runs, 'Cleared in the request');
      Assert.isNull(result.picture.save, 'Not in the background');
      Assert.areEqual(0, seatsOf(camp.runId));
      assertUnderHalf('Clear');
    }
  }

  // ---------------------------------------------------------------- as Salesforce runs it

  // ELECT-5.8, CORE-6.22: a save in parts started as Salesforce starts it (Database.executeBatch),
  // its state carried from part to end, its job kept on the run while it saves and cleared after.
  @IsTest
  static void aSaveInPartsRunsAsSalesforceRunsIt() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      // Past a bound of 5 rows, so it is saved in the background; one part holds all 8.
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 100;

      Test.startTest();
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      ElectiveRun__c saving = runOf(camp.runId);
      Test.stopTest();

      Assert.areEqual(8, view.save.total.intValue());
      Assert.areEqual(0, view.save.done.intValue(), 'Checked, then saving');
      Assert.isNotNull(saving.SaveJob__c, 'The job is kept while it saves');
      Assert.areEqual(
        'Completed',
        [SELECT Status FROM AsyncApexJob WHERE Id = :saving.SaveJob__c].Status
      );
      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual(8, seatsOf(camp.runId));
      Assert.isNull(run.SaveProblem__c, 'Its count carried to the end');
      Assert.isNull(run.SaveTotal__c, 'The save is over');
      Assert.isNull(run.SaveJob__c);
      Assert.areEqual(2, run.Revision__c.intValue());
      Assert.areEqual(64, run.TimesFingerprint__c.length());
      Assert.isNull(ElectiveSeatsController.openRun(camp.runId).save);
    }
  }

  // ---------------------------------------------------------------- in small parts

  // ELECT-5.8, ELECT-5.10: Assign again in parts writes the same seats, and empties what goes.
  @IsTest
  static void assignAgainInPartsWritesTheSameSeatsAndEmptiesWhatGoes() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assert.areEqual(8, view.seats.size());
      // Assign again with half the campers' Monday seats gone (the engine placed them nowhere)
      // and two moved: past a bound of 5 rows, in parts of 3.
      ElectiveSeatSaves.AssignRequest again = camp.everyoneInDrama(
        view.revision
      );
      again.seats[2].offeringId = camp.ids.get('o:Pottery');
      again.seats[4].offeringId = camp.ids.get('o:Pottery');
      again.seats.remove(6);
      again.seats.remove(0);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 6;
      ElectiveBigSave.holdInTest = true;

      Test.startTest();
      view = camp.assign(again);
      Assert.areEqual(
        4,
        view.save.total.intValue(),
        'Two deletes, two changes'
      );
      Assert.areEqual(8, view.seats.size(), 'Nothing written yet');
      runHeldSave();
      Test.stopTest();

      Assert.areEqual(6, seatsOf(camp.runId));
      Assert.areEqual(
        camp.ids.get('o:Pottery'),
        camp.mondaySeat(1).Offering__c
      );
      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual(view.revision + 1, run.Revision__c);
      Assert.isNull(run.SaveTotal__c);
      // Emptied from the Recycle Bin can't be seen in a test (emptied rows still read as
      // deleted); that the rows were deleted for good is checked in the test org.
    }
  }

  // ELECT-5.9: a part that fails stops the save, keeping how far it got and why.
  @IsTest
  static void aPartThatFailsStopsTheSaveWithWhy() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 3;
      ElectiveBigSave.holdInTest = true;
      camp.assign(camp.everyoneInDrama(1));
      ElectiveBigSave save = ElectiveBigSave.held;

      Test.startTest();
      save.execute(null, new List<Object>{ 0 });
      // The last camper's seats (the third part) can't be written: the camper was removed.
      Database.delete(
        [SELECT Id FROM Preference__c WHERE Camper__c = :camp.campers[3]],
        AccessLevel.USER_MODE
      );
      Database.delete(
        new Camper__c(Id = camp.campers[3]),
        AccessLevel.USER_MODE
      );
      save.execute(null, new List<Object>{ 1 });
      save.execute(null, new List<Object>{ 2 });
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual(6, run.SaveDone__c.intValue(), 'How far it got');
      Assert.areEqual(8, run.SaveTotal__c.intValue());
      Assert.areEqual('That was removed. Reload the page.', run.SaveProblem__c);
      Assert.areEqual(
        6,
        seatsOf(camp.runId),
        'Nothing from the part that failed'
      );
      Assert.isNull(run.TimesFingerprint__c, 'Never shown as assigned');
      Assert.areEqual(
        2,
        run.Revision__c.intValue(),
        'A screen opened before is stale'
      );
      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(camp.runId);
      Assert.areEqual(run.SaveProblem__c, view.save.problem);
      Assert.isNull(
        ElectiveSeatsController.clearPicture(camp.ids.get('Season')).save,
        'An Assign is never taken for a Clear'
      );
      // Assign again goes ahead, and puts the stop behind it.
      ElectiveSeatSaves.rowBound = ElectiveSeatSaves.ONE_SAVE_ROWS;
      ElectiveSeatSaves.AssignRequest again = camp.everyoneInDrama(
        view.revision
      );
      again.seats.remove(7);
      again.seats.remove(6);
      view = camp.assign(again);
      Assert.areEqual(6, view.seats.size());
      Assert.isNull(view.save, 'The stop is behind it');
    }
  }

  @IsTest
  static void aPartThatDiedWithoutAWordStopsTheSaveAtTheEnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 3;
      ElectiveBigSave.holdInTest = true;
      camp.assign(camp.everyoneInDrama(1));
      ElectiveBigSave save = ElectiveBigSave.held;

      Test.startTest();
      save.execute(null, new List<Object>{ 0 });
      // The second part ran out of time: Salesforce undid it whole, its rows and its count.
      save.execute(null, new List<Object>{ 2 });
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual(
        'A part of it couldn\'t be saved, so the rest wasn\'t.',
        run.SaveProblem__c
      );
      Assert.areEqual(6, run.SaveDone__c.intValue());
      Assert.areEqual(6, seatsOf(camp.runId));
      Assert.isNull(run.TimesFingerprint__c, 'Never shown as assigned');
    }
  }

  @IsTest
  static void aCountThatIsNotThisSavesStopsIt() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 3;
      ElectiveBigSave.holdInTest = true;
      camp.assign(camp.everyoneInDrama(1));
      ElectiveBigSave save = ElectiveBigSave.held;

      Test.startTest();
      save.execute(null, new List<Object>{ 0 });
      // Another save took over the run meanwhile: this one writes nothing more.
      Database.update(
        new ElectiveRun__c(Id = camp.runId, SaveDone__c = 2),
        AccessLevel.USER_MODE
      );
      save.execute(null, new List<Object>{ 1 });
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(3, seatsOf(camp.runId));
      Assert.isNotNull(runOf(camp.runId).SaveProblem__c);
    }
  }

  @IsTest
  static void finalizeInPartsIsFinalOnceEverySeatHasItsNames() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(6);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 5;
      ElectiveBigSave.holdInTest = true;

      Test.startTest();
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Assert.areEqual('Committed', view.run.status, 'Not final yet');
      Assert.areEqual(12, view.save.total.intValue());
      runHeldSave();
      Test.stopTest();

      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual('Final', run.Status__c);
      Assert.isNotNull(run.FinalSchedule__c);
      Assert.isNull(run.SaveTotal__c);
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Assignment__c
          WHERE ElectiveRun__c = :camp.runId AND ActivityName__c != 'Drama'
        ],
        'Every seat has its names'
      );
    }
  }

  @IsTest
  static void finalizeStoppedTakesItsVersionAwayAgain() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(6);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 5;
      ElectiveBigSave.holdInTest = true;
      Integer versions = [
        SELECT COUNT()
        FROM Schedule__c
        WHERE VersionReason__c = :ElectiveFinalize.ELECTIVES_FINALIZED
      ];

      Test.startTest();
      ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      ElectiveBigSave save = ElectiveBigSave.held;
      // Its later parts were lost: the end comes up short and stops it.
      save.execute(null, new List<Object>{ 0 });
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp.runId);
      Assert.areEqual('Committed', run.Status__c);
      Assert.isNotNull(run.SaveProblem__c);
      Assert.areEqual(
        versions,
        [
          SELECT COUNT()
          FROM Schedule__c
          WHERE VersionReason__c = :ElectiveFinalize.ELECTIVES_FINALIZED
        ],
        'No "finalized" version stands for a run that isn\'t'
      );
    }
  }

  @IsTest
  static void clearInPartsTakesTheSeatsThenTheRunAndCampers() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(6);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Id seasonId = camp.ids.get('Season');
      ElectiveClear.Picture picture = ElectiveSeatsController.clearPicture(
        seasonId
      );
      Assert.areEqual(12, picture.weeks[0].seats, 'Counted by the run');
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 10;
      ElectiveBigSave.holdInTest = true;
      ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
      request.seasonId = seasonId;
      request.stamp = picture.stamp;

      Test.startTest();
      ElectiveClear.Result result = ElectiveSeatsController.clearElectives(
        JSON.serialize(request)
      );
      Assert.areEqual(0, result.picture.save.done.intValue());
      Assert.areEqual(
        24,
        result.picture.save.total.intValue(),
        '12 seats, 6 choices, 6 campers'
      );
      ElectiveBigSave save = ElectiveBigSave.held;
      save.execute(null, new List<Object>{ 0 });
      picture = ElectiveSeatsController.clearPicture(seasonId);
      Assert.areEqual(5, picture.save.done.intValue(), 'Five gone: ten rows');
      try {
        request.stamp = picture.stamp;
        ElectiveSeatsController.clearElectives(JSON.serialize(request));
        Assert.fail('A second Clear waits');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'Week 1: Clearing is still going (5 of 24). Look again when it\'s done.',
          e.getMessage()
        );
      }
      for (Integer i = 1; i < 5; i++) {
        save.execute(null, new List<Object>{ i });
      }
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.runId]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveSet__c WHERE Id = :camp.setId],
        'The set stays'
      );
    }
  }

  // ELECT-5.8: a part that takes the last seats and then the choices, and the end that takes the
  // run and a large camp's campers, each delete one kind at a time. Salesforce refuses one delete
  // whose rows switch kind more than ten times, 200 rows at a time; the test org's large-camp run
  // stopped there (900 seats and 3,600 choices in one part).
  @IsTest
  static void aClearPartOfSeatsAndChoicesTogetherTakesThemAll() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2100);
      ElectiveSeatSaves.AssignRequest one = new ElectiveSeatSaves.AssignRequest();
      one.runId = camp.runId;
      one.revision = 1;
      one.seats.add(camp.seat(0, Date.newInstance(2026, 6, 29), 'Drama'));
      camp.assign(one);
      List<Camper__c> campers = new List<Camper__c>();
      for (Id camperId : camp.campers) {
        campers.add(new Camper__c(Id = camperId));
      }
      ElectiveClear.ClearRows rows = new ElectiveClear.ClearRows(
        new List<ElectiveRun__c>{ new ElectiveRun__c(Id = camp.runId) },
        campers,
        2101
      );

      Test.startTest();
      Integer written = rows.write(4500);
      rows.finish();
      Test.stopTest();

      Assert.areEqual(4201, written, 'One seat, 2,100 choices, 2,100 campers');
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Preference__c WHERE ElectiveRun__c = :camp.runId]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.runId]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
    }
  }

  // ELECT-5.9: a job Salesforce ended is shown stopped, never saving for ever.
  @IsTest
  static void aSaveSalesforceStoppedWithoutAWordIsShownStoppedNotSavingForEver() {
    User scheduler = TestData.scheduler();
    ElectiveSeatsCamp camp;
    Id jobId;
    System.runAs(scheduler) {
      camp = new ElectiveSeatsCamp(4);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 3;

      Test.startTest();
      camp.assign(camp.everyoneInDrama(1));
      jobId = runOf(camp.runId).SaveJob__c;
      Assert.isNotNull(jobId, 'The background job is kept with the run');
    }
    // Cancelled in Setup, by an admin, before any part ran.
    System.abortJob(jobId);
    Test.stopTest();

    System.runAs(scheduler) {
      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(camp.runId);
      Assert.areEqual(
        'Salesforce stopped it before the end.',
        view.save.problem
      );
      // Not "still being saved": the next save goes ahead and puts the stop behind it.
      ElectiveSeatSaves.rowBound = ElectiveSeatSaves.ONE_SAVE_ROWS;
      view = camp.assign(camp.everyoneInDrama(view.revision));
      Assert.areEqual(8, view.seats.size());
      Assert.isNull(view.save);
    }
  }
}
