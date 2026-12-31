/**
 * What a save in parts (ElectiveBigSave) keeps on its runs as it goes: how far it has got, why it
 * stopped, and whose job it is, so a save never writes or stops a run another has marked since
 * (ELECT-5.9). In user mode.
 */
public with sharing class ElectiveSaveMarks {
  /** The runs as marked now, held. */
  public static List<ElectiveRun__c> read(List<Id> runIds) {
    return [
      SELECT
        Id,
        SaveDone__c,
        SaveTotal__c,
        SaveProblem__c,
        SaveJob__c,
        Revision__c
      FROM ElectiveRun__c
      WHERE Id IN :runIds
      WITH USER_MODE
      FOR UPDATE
    ];
  }

  /** Whether the run still reads as this save left it: its job, its total and its count. */
  public static Boolean asLeft(ElectiveRun__c run, ElectiveRun__c left) {
    return run.SaveJob__c == left.SaveJob__c &&
      run.SaveTotal__c == left.SaveTotal__c &&
      run.SaveDone__c == left.SaveDone__c &&
      run.SaveProblem__c == null;
  }

  /** How many rows are written now. */
  public static void count(List<ElectiveRun__c> runs, Integer done) {
    List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
      marks.add(
        new ElectiveRun__c(
          Id = run.Id,
          SaveDone__c = done,
          SaveProblem__c = null
        )
      );
    }
    Database.update(marks, AccessLevel.USER_MODE);
  }

  /** Why a save stopped, on the runs that are still its job's, and how far it got. */
  public static void stop(List<Id> runIds, ElectiveRun__c left, String why) {
    List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : read(runIds)) {
      // Marked by another save since (finish() runs after the job reads Completed): not this one's.
      if (run.SaveJob__c != left.SaveJob__c) {
        continue;
      }
      // The rows written so far stay: the revision moves on, so a screen opened before can't
      // save over them unseen (SeenSaves).
      marks.add(
        new ElectiveRun__c(
          Id = run.Id,
          SaveDone__c = left.SaveDone__c,
          // Cut in the middle, so the support code at its end is kept (CORE-6.24).
          SaveProblem__c = SupportCodeSentence.shortened(why, 255),
          Revision__c = after(run.Revision__c)
        )
      );
    }
    Database.update(marks, AccessLevel.USER_MODE);
  }

  /** The revision one past the one read. */
  public static Decimal after(Decimal revision) {
    return (revision ?? 0) + 1;
  }
}
