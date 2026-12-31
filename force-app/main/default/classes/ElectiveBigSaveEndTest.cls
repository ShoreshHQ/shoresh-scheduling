/**
 * How a save in parts ends (ELECT-5.9): the run is finished by the part that writes its last row,
 * before Salesforce calls the job's finish() (the job already reads Completed there, so a run not yet finished would
 * be taken for one that stopped); and a save whose last part died is still stopped, and said.
 */
@IsTest
private class ElectiveBigSaveEndTest {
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

  // The job reads Completed while finish() runs, so another save may have marked the run by then.
  @IsTest
  static void aRunAnotherSaveHasMarkedSinceIsLeftAlone() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = assigned();
      Integer before = finalizedVersions();

      Test.startTest();
      ElectiveBigSave save = heldFinalize(camp);
      runParts(save, 1);
      Database.update(
        new ElectiveRun__c(Id = camp.runId, SaveDone__c = 0),
        AccessLevel.USER_MODE
      );
      save.finish(null);
      Test.stopTest();

      Assert.isNull(runOf(camp).SaveProblem__c, 'Not this save\'s to stop');
      Assert.areEqual(before, finalizedVersions(), 'Its version is taken away');
    }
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
    ElectiveSeatsController.clearElectives(JSON.serialize(request));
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
