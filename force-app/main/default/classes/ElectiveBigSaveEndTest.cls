/**
 * How a save in parts ends (ELECT-5.9): the run is finished by the part that writes its last row,
 * before Salesforce calls the job's finish() (the job already reads Completed there, so a run not yet finished would
 * be taken for one that stopped); and a save whose last part died is still stopped, and said.
 */
@IsTest
private class ElectiveBigSaveEndTest {
  private static ElectiveClear.Result started;
  private static final String PART_LOST = 'A part of it couldn\'t be saved, so the rest wasn\'t.';

  @IsTest
  static void anAssignIsFinishedBeforeTheJobsEnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);

      Test.startTest();
      ElectiveBigSave save = heldAssign(camp);
      runParts(save, 0);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.isNull(run.SaveTotal__c, 'The save is over');
      Assert.isNotNull(run.TimesFingerprint__c, 'Assigned');
    }
  }

  @IsTest
  static void aFinalizeIsFinalBeforeTheJobsEnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      runParts(save, 0);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.isNull(run.SaveTotal__c, 'The save is over');
      Assert.areEqual('Final', run.Status__c);
    }
  }

  @IsTest
  static void aClearIsDoneBeforeTheJobsEnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();

      Test.startTest();
      ElectiveBigSave save = heldClear(camp);
      runParts(save, 0);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :camp.runId]
      );
    }
  }

  @IsTest
  static void anAssignWhoseLastPartDiedIsStopped() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);

      Test.startTest();
      ElectiveBigSave save = heldAssign(camp);
      runParts(save, 1);
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.areEqual(PART_LOST, run.SaveProblem__c);
      Assert.isNull(run.TimesFingerprint__c, 'Never shown as assigned');
    }
  }

  @IsTest
  static void aFinalizeWhoseLastPartDiedIsStopped() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();
      Integer before = finalizedVersions();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      runParts(save, 1);
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.areEqual(PART_LOST, run.SaveProblem__c);
      Assert.areEqual('Committed', run.Status__c);
      Assert.areEqual(before, finalizedVersions(), 'Its version is taken away');
    }
  }

  @IsTest
  static void aClearWhoseLastPartDiedIsStopped() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();

      Test.startTest();
      ElectiveBigSave save = heldClear(camp);
      runParts(save, 1);
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(PART_LOST, runOf(camp).SaveProblem__c);
    }
  }

  // The job reads Completed while finish() runs, so another save may have marked the run by then,
  // one of the same size and still at 0 among them: its job says it isn't this one.
  @IsTest
  static void anOldSaveNeverStopsANewerOne() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();
      Integer before = finalizedVersions();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      markedByAnother(camp);
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.isNull(run.SaveProblem__c, 'Not this save\'s to stop');
      Assert.areEqual(0, run.SaveDone__c.intValue());
      Assert.areEqual(before, finalizedVersions(), 'Its version is taken away');
    }
  }

  @IsTest
  static void anOldSaveWritesNothingForANewerOne() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);

      Test.startTest();
      ElectiveBigSave save = heldAssign(camp);
      markedByAnother(camp);
      save.execute(null, new List<Object>{ 0 });
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.isNull(run.SaveProblem__c);
      Assert.areEqual(0, run.SaveDone__c.intValue(), 'Nothing of it written');
    }
  }

  // ELECT-5.8: a Clear's last part also marks, deletes and empties every run, so a part takes fewer
  // rows the more runs there are, and always stays within what one transaction may write.
  @IsTest
  static void aClearsLastPartHasRoomForItsRuns() {
    ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
    for (Integer runs : new List<Integer>{ 1, 166, 240, 1500 }) {
      List<ElectiveRun__c> going = new List<ElectiveRun__c>();
      for (Integer i = 0; i < runs; i++) {
        going.add(new ElectiveRun__c(Id = camp.runId));
      }
      Integer most = ElectiveBigSave.mostOf(
        new ElectiveClearRows(going, new List<Camper__c>(), 1)
      );
      // The rows twice (deleted, emptied), the last camper's choices (one a run) twice, then
      // each run marked, deleted and emptied.
      Assert.isTrue(2 * (most + runs) + 4 * runs <= 10000, runs + ' runs');
      if (runs <= 166) {
        Assert.areEqual(4500, most, 'A usual season\'s parts are as before');
      }
    }
  }

  // ELECT-5.9: a last step that fails takes its part's rows back with it, and they aren't counted.
  @IsTest
  static void aFinishingStepThatFailsCountsNothingOfItsPart() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      runParts(save, 1);
      // The version the last step needs is gone.
      Database.delete(
        [
          SELECT Id
          FROM Schedule__c
          WHERE VersionReason__c = :ElectiveFinalize.ELECTIVES_FINALIZED
        ],
        AccessLevel.USER_MODE
      );
      save.execute(null, new List<Object>{ 2 });
      save.finish(null);
      Test.stopTest();

      ElectiveRun__c run = runOf(camp);
      Assert.areEqual('Committed', run.Status__c);
      Assert.isNotNull(run.SaveProblem__c);
      Assert.areEqual(10, run.SaveDone__c.intValue(), 'As before that part');
      Assert.areEqual(
        10,
        [
          SELECT COUNT()
          FROM Assignment__c
          WHERE ElectiveRun__c = :camp.runId AND ActivityName__c = 'Drama'
        ],
        'No names from that part'
      );
    }
  }

  // ELECT-5.9: a run removed while it is saved leaves no "finalized" version behind.
  @IsTest
  static void aRunGoneBeforeAPartLeavesNoVersion() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();
      Integer before = finalizedVersions();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      Database.delete(
        new ElectiveRun__c(Id = camp.runId),
        AccessLevel.USER_MODE
      );
      save.execute(null, new List<Object>{ 0 });
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(before, finalizedVersions());
    }
  }

  @IsTest
  static void aRunGoneBeforeTheEndLeavesNoVersion() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();
      Integer before = finalizedVersions();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      runParts(save, 1);
      Database.delete(
        new ElectiveRun__c(Id = camp.runId),
        AccessLevel.USER_MODE
      );
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(before, finalizedVersions());
    }
  }

  // ELECT-5.17: a background Clear says from its start how many campers it removes, for its ending.
  @IsTest
  static void aBackgroundClearSaysHowManyCampersItRemoves() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();

      Test.startTest();
      heldClear(camp);
      Test.stopTest();

      Assert.areEqual(6, started.campers);
    }
  }

  /** The run marked as another save's, the same size and nothing written yet. */
  private static void markedByAnother(ElectiveSeatsCamp camp) {
    // An Id that is not this save's job.
    Database.update(
      new ElectiveRun__c(
        Id = camp.runId,
        SaveDone__c = 0,
        SaveJob__c = camp.runId
      ),
      AccessLevel.USER_MODE
    );
  }

  /** A committed run whose seats are assigned, in one request. */
  private static ElectiveSeatsCamp assigned() {
    ElectiveSeatsCamp camp = new ElectiveSeatsCamp(6);
    camp.assign(camp.everyoneInDrama(1));
    return camp;
  }

  private static void holdInParts(Integer part) {
    ElectiveSeatSaves.rowBound = 5;
    ElectiveBigSave.part = part;
    ElectiveBigSave.holdInTest = true;
  }

  private static ElectiveBigSave heldAssign(ElectiveSeatsCamp camp) {
    holdInParts(3);
    camp.assign(camp.everyoneInDrama(1));
    return ElectiveBigSave.held;
  }

  private static ElectiveBigSave heldFinalize(ElectiveSeatsCamp camp) {
    Decimal revision = runOf(camp).Revision__c;
    holdInParts(5);
    ElectiveSeatsController.finalizeRun(camp.runId, revision);
    return ElectiveBigSave.held;
  }

  private static ElectiveBigSave heldClear(ElectiveSeatsCamp camp) {
    // Only final seats can be cleared.
    ElectiveSeatsController.finalizeRun(camp.runId, runOf(camp).Revision__c);
    ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
    request.seasonId = camp.ids.get('Season');
    request.stamp = ElectiveSeatsController.clearPicture(request.seasonId)
      .stamp;
    holdInParts(10);
    started = ElectiveSeatsController.clearElectives(JSON.serialize(request));
    return ElectiveBigSave.held;
  }

  /** The job's parts, all but the last few given: those died. */
  private static void runParts(ElectiveBigSave save, Integer lost) {
    List<Object> items = (List<Object>) save.start(null);
    for (Integer i = 0; i < items.size() - lost; i++) {
      save.execute(null, new List<Object>{ items[i] });
    }
  }

  private static ElectiveRun__c runOf(ElectiveSeatsCamp camp) {
    return [
      SELECT
        Revision__c,
        Status__c,
        TimesFingerprint__c,
        SaveDone__c,
        SaveTotal__c,
        SaveProblem__c
      FROM ElectiveRun__c
      WHERE Id = :camp.runId
    ];
  }

  private static Integer finalizedVersions() {
    return [
      SELECT COUNT()
      FROM Schedule__c
      WHERE VersionReason__c = :ElectiveFinalize.ELECTIVES_FINALIZED
    ];
  }
}
