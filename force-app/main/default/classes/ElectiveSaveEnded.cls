/**
 * Whether a save read as going has in fact ended (ELECT-5.9), for ElectiveBigSave.progressOf: its
 * background job was cancelled in Setup or stopped by a limit before it could say so, or it has no
 * job at all. Shown as stopped, so a run is never "still saving" for ever and the next save goes
 * ahead and clears it. A save finishes inside its job (the part that writes its last row), never after
 * it, so a job that is over with its save still marked as going did not finish it.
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
   * The run's background job is over, or gone: Salesforce keeps a job's record for days after it
   * ends, and a job still going always has one (read in system mode, whoever asks), so none means
   * the save is dead and must not refuse every Clear for ever. The run is read again first, so a
   * save that just finished (its job cleared) is never taken for one that stopped.
   */
  private static Boolean jobOver(ElectiveRun__c run) {
    // System mode: a job's status only, by the Id this save kept; AsyncApexJob has no user-mode
    // access a scheduler is granted.
    List<AsyncApexJob> jobs = [
      SELECT Status
      FROM AsyncApexJob
      WHERE Id = :run.SaveJob__c
      WITH SYSTEM_MODE
    ];
    if (!jobs.isEmpty() && !JOB_OVER.contains(jobs[0].Status)) {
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
