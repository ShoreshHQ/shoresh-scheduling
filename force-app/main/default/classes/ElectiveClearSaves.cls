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

  /** Puts a Clear's marks into the weeks read: each marked run's week says that Clear's progress. */
  public void marked(
    List<ElectiveRun__c> marks,
    Map<Id, Id> weekOfRun,
    Map<Id, ElectiveClear.WeekCounts> weeks
  ) {
    for (ElectiveRun__c mark : marks) {
      weeks.get(weekOfRun.get(mark.Id)).save = of(mark);
    }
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

  /** One Clear, and the weeks it is on. */
  public class Clearing {
    public ElectiveBigSave.Progress save;
    public List<String> weeks = new List<String>();

    /** "Week 1: " when exactly one week has it; none when several do (a season's Clear is one). */
    public String named() {
      return weeks.size() == 1 ? weeks[0] + ': ' : '';
    }
  }

  /**
   * The Clears the weeks have, each once: weeks that carry one job are one Clear (else the same
   * count, total and reason), so a season's Clear is not told week by week.
   */
  public static List<Clearing> clearings(List<ElectiveClear.WeekCounts> weeks) {
    Map<String, Clearing> byKey = new Map<String, Clearing>();
    List<Clearing> inOrder = new List<Clearing>();
    for (ElectiveClear.WeekCounts week : weeks) {
      ElectiveBigSave.Progress save = week.save;
      if (save == null) {
        continue;
      }
      String key = save.job != null
        ? String.valueOf(save.job)
        : save.done + '|' + save.total + '|' + save.problem;
      if (!byKey.containsKey(key)) {
        Clearing made = new Clearing();
        made.save = save;
        byKey.put(key, made);
        inOrder.add(made);
      }
      byKey.get(key).weeks.add(week.name);
    }
    return inOrder;
  }

  /**
   * Refused while any week's Clear is still going; one that stopped doesn't refuse. Names its week
   * only when one week has it ("Week 1: Clearing is still going (4,500 of 9,000)."). Weeks are read
   * under the season's runs held for this Clear, so two can't start at once (ElectiveClear.clear).
   */
  public static void refuseWhileGoing(ElectiveClear.Picture picture) {
    for (Clearing each : clearings(picture.weeks)) {
      if (each.save.isSaving()) {
        throw new SchedulingException(
          AgentRefusal.withFix(
            each.named() +
              'Clearing is still going (' +
              each.save.count() +
              ').',
            'Look again when it\'s done.'
          )
        );
      }
    }
  }

  /**
   * The campers one request removes when there are no runs to carry a Clear in the background: the
   * first that fit, in Id order, so the same camp loses the same ones and pressing Clear again
   * carries on. Nothing with seats is among them: seats are under runs, and there are none.
   */
  public static List<Camper__c> thatFit(List<Camper__c> campers) {
    List<Id> ids = new List<Id>();
    for (Camper__c camper : campers) {
      ids.add(camper.Id);
    }
    ids.sort();
    List<Camper__c> chosen = new List<Camper__c>();
    for (
      Integer i = 0;
      i < ids.size() &&
      i < ElectiveSeatSaves.campersAtOnce();
      i++
    ) {
      chosen.add(new Camper__c(Id = ids[i]));
    }
    return chosen;
  }
}
