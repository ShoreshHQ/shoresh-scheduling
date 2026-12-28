/**
 * Whether a save read as going has in fact ended (ELECT-5.9), for ElectiveBigSave.progressOf: its
 * background job was cancelled in Setup or stopped by a limit before it could say so, or it has no
 * job at all. Shown as stopped, so a run is never "still saving" for ever and the next save goes
 * ahead and clears it.
 */
public with sharing class ElectiveSaveEnded {
  // Salesforce's own word for a background job that is over, however it ended.
  private static final Set<String> JOB_OVER = new Set<String>{
    'Completed',
    'Failed',
    'Aborted'
  };

  /**
   * A save marked as going with no job to say so is one whose job never started or is lost: marked
   * at the start together with its job's id, so there is no moment when one is going without it.
   * Only a test that holds the job back (ElectiveBigSave.holdInTest) has none.
   */
  public static Boolean lost(ElectiveRun__c run) {
    return run.SaveJob__c == null
      ? !ElectiveBigSave.heldInTest()
      : jobOver(run);
  }

  /**
   * The run's background job is over. The run is read again first, so a save that just finished
   * (its job cleared) is never taken for one that stopped.
   */
  private static Boolean jobOver(ElectiveRun__c run) {
    // System mode: a job's status only, by the Id this save kept; AsyncApexJob has no user-mode
    // access a scheduler is granted.
    if (
      [
          SELECT Id
          FROM AsyncApexJob
          WHERE Id = :run.SaveJob__c AND Status IN :JOB_OVER
          WITH SYSTEM_MODE
        ]
        .isEmpty()
    ) {
      return false;
    }
    List<ElectiveRun__c> now = [
      SELECT SaveProblem__c
      FROM ElectiveRun__c
      WHERE Id = :run.Id AND SaveJob__c = :run.SaveJob__c
      WITH USER_MODE
    ];
    return !now.isEmpty() && now[0].SaveProblem__c == null;
  }
}
