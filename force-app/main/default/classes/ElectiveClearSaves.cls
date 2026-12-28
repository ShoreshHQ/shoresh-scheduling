/**
 * What a Clear in the background says of each week (ELECT-5.17): kept for the week, from that week's
 * own final runs, never taken from another's. A Clear marks only the runs it clears, so a Clear
 * left stopped stays on its own week's runs until they are cleared again, and another week's Clear
 * must neither read it as its own nor be refused for it. For ElectiveClear and
 * ElectiveClearReading, in user mode.
 */
public with sharing class ElectiveClearSaves {
  // Each background job's progress, read once for every run that carries it: a season's Clear marks
  // every week's runs with one job, and reading it a week at a time would query it a week at a time.
  private Map<Id, ElectiveBigSave.Progress> ofJob = new Map<Id, ElectiveBigSave.Progress>();

  /**
   * A final run's Clear in parts, under way or stopped (null when none; a run marked before this
   * kept no total reads as none). Only Clear saves a final run in parts: a committed run's is its
   * own Assign or Finalize, and is not read here.
   */
  public ElectiveBigSave.Progress of(ElectiveRun__c run) {
    if (run.SaveJob__c == null) {
      return ElectiveBigSave.progressOf(run);
    }
    if (!ofJob.containsKey(run.SaveJob__c)) {
      ofJob.put(run.SaveJob__c, ElectiveBigSave.progressOf(run));
    }
    return ofJob.get(run.SaveJob__c);
  }

  /**
   * The Clear in parts that a scope has: the week's own (weekId), or for the whole season (weekId
   * blank) one still going in any week, else one that stopped. Null when there is none.
   */
  public static ElectiveBigSave.Progress saveFor(
    ElectiveClear.Picture picture,
    Id weekId
  ) {
    if (weekId == null) {
      return picture.save;
    }
    for (ElectiveClear.WeekCounts week : picture.weeks) {
      if (week.weekId == weekId) {
        return week.save;
      }
    }
    return null;
  }

  /** One still going in any of the weeks, else the first that stopped (weeks in their order). */
  public static ElectiveBigSave.Progress firstOf(
    List<ElectiveClear.WeekCounts> weeks
  ) {
    ElectiveBigSave.Progress stopped;
    for (ElectiveClear.WeekCounts week : weeks) {
      if (week.save != null && week.save.isSaving()) {
        return week.save;
      }
      stopped = stopped ?? week.save;
    }
    return stopped;
  }

  /** Refused while any week's Clear is still going; one that stopped doesn't refuse. */
  public static void refuseWhileGoing(ElectiveClear.Picture picture) {
    for (ElectiveClear.WeekCounts week : picture.weeks) {
      if (week.save != null && week.save.isSaving()) {
        throw new SchedulingException(
          AgentRefusal.withFix(
            'Clearing is still going (' + week.save.count() + ').',
            'Look again when it\'s done.'
          )
        );
      }
    }
  }
}
