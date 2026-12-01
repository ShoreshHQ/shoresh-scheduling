/**
 * One setup write, and the checks that go with it. A caller says what it is writing (Kind) and
 * hands over its steps; this holds the fixed and recurring activity clash check (SetTimeGuard)
 * until every step is done, runs it, and undoes the whole write if a step or the check refuses.
 * No caller defers, checks, or turns off a trigger's rule itself.
 *
 *   1. SAVE: a screen, import, or merge save. Checked once, at the end.
 *   2. COPY: a season copied. Checked at the end; rain plans are kept as the season had them,
 *      even one made outdoors since (ActivityTriggerHandler).
 *   3. RESTORE: an Undo putting records back. Checked at the end; rain plans are put back as
 *      they were (ADR 0006 §18), and so is a fixed or recurring activity's last time block, so a
 *      "changed blocks" note it had comes back with it (SetTimeItemTriggerHandler). A record it
 *      deletes keeps its week-off marks: one marked since is kept as in use (ImportUndoDeletes).
 *   4. OWN_ROWS: a season's or a record's own rows going with it as it is deleted, however it is
 *      deleted (a screen, a record page, a Flow, Data Loader): a season's setup, or a group's,
 *      activity's, location's, or fixed or recurring activity's week-off marks and a recurring
 *      activity's who-it-covers rows (WeekExceptions.goWith). Nothing left behind can clash, so
 *      nothing is checked, and the delete itself is the platform's, all or none. Not inside a
 *      RESTORE (rule 3), nor inside a season's delete, which has cleared them already.
 *   5. A SAVE that changes a program's days (a screen's row, an AI's change, Import a list, Import
 *      last year) ends with the season's weeks following the days its programs run, as Fill in
 *      weeks lays them (SeasonWeeksFollow; WEEK-2.7, repo ADR 0028), inside the same write: the
 *      days and the weeks are saved together or not at all. Not when the save wrote that season's
 *      weeks itself (a worksheet's Weeks), which are as it wrote them. A write whose steps keep
 *      what they change for Undo (WeekSaves: an import) saves the weeks through that, so its Undo
 *      puts them back too. What followed is the write's answer (weeksFollowed).
 *
 * Writes inside another take part in the outer one: it checks once, when it is done.
 */
public with sharing class SetupWrite {
  public enum Kind {
    SAVE,
    COPY,
    RESTORE,
    OWN_ROWS
  }

  /** What a caller writes. */
  public interface Steps {
    void write();
  }

  /** Rule 5: steps that save the weeks that follow themselves, kept for their Undo. */
  public interface WeekSaves {
    void saveWeeks(List<Week__c> weeks);
  }

  private static List<Kind> open = new List<Kind>();
  // Rule 5, for the outermost write under way: seasons whose programs' days changed, seasons whose
  // weeks it wrote itself, and what followed (by season) once it is done.
  private static Set<Id> daysChanged = new Set<Id>();
  private static Set<Id> weeksSet = new Set<Id>();
  private static Boolean following = false;
  // For tests: how rule 5 saves a screen's weeks, as a week that can't be saved would.
  @TestVisible
  private static WeekSaves weekSavesForTest;
  private static Map<Id, SeasonWeeksFollow.Followed> followed = new Map<Id, SeasonWeeksFollow.Followed>();

  public static void run(Kind writing, Steps steps) {
    SetTimeGuard.defer();
    Boolean outermost = open.isEmpty();
    if (outermost) {
      startRule5();
    }
    open.add(writing);
    Savepoint before = writing == Kind.OWN_ROWS
      ? null
      : Database.setSavepoint();
    try {
      steps.write();
      finish(writing, steps, outermost);
    } catch (Exception e) {
      if (before != null) {
        Database.rollback(before);
      }
      if (outermost) {
        // Undone with the rest: nothing followed.
        startRule5();
      }
      throw e;
    } finally {
      open.remove(open.size() - 1);
      SetTimeGuard.resume();
    }
  }

  /** Once every step is done: rule 5 for an outermost save, then the clash check (rule 1). */
  private static void finish(Kind writing, Steps steps, Boolean outermost) {
    if (outermost && writing == Kind.SAVE) {
      followDays(steps);
    }
    if (writing != Kind.OWN_ROWS) {
      SetTimeGuard.checkPending();
    }
  }

  /** Rule 5: nothing changed, written or followed yet in this write. */
  private static void startRule5() {
    daysChanged = new Set<Id>();
    weeksSet = new Set<Id>();
    followed = new Map<Id, SeasonWeeksFollow.Followed>();
  }

  /** Rule 5: the seasons whose programs' days changed follow them, each as one more step. */
  private static void followDays(Steps steps) {
    followProgramDays(steps instanceof WeekSaves ? (WeekSaves) steps : null);
  }

  /**
   * Rule 5, now, inside the write: for steps that keep what they changed before they end (an
   * import's record of what it did, for its Undo), so the weeks are kept with the rest. A season
   * already followed in this write isn't followed again. saves: how the weeks are saved (null:
   * in user mode, as they are). Returns what followed now (a save is in one season), or null.
   */
  public static SeasonWeeksFollow.Followed followProgramDays(WeekSaves saves) {
    SeasonWeeksFollow.Followed now;
    following = true;
    try {
      // A copy: a subscriber's automation on weeks may change days again meanwhile.
      for (Id seasonId : new Set<Id>(daysChanged)) {
        if (!weeksSet.contains(seasonId) && !followed.containsKey(seasonId)) {
          now = SeasonWeeksFollow.followProgramDays(
            seasonId,
            saves ?? weekSavesForTest ?? SeasonWeeksFollow.IN_USER_MODE
          );
          followed.put(seasonId, now);
        }
      }
    } finally {
      following = false;
    }
    return now;
  }

  /** Rule 5: a save changed these seasons' programs' days (ProgramTriggerHandler). */
  public static void programDaysChanged(Set<Id> seasonIds) {
    if (open.contains(Kind.SAVE)) {
      daysChanged.addAll(seasonIds);
    }
  }

  /** Rule 5: a save wrote these seasons' weeks itself (WeekTriggerHandler). */
  public static void weeksWritten(Set<Id> seasonIds) {
    if (!following && !open.isEmpty()) {
      weeksSet.addAll(seasonIds);
    }
  }

  /**
   * Rule 5: what the last write's weeks did following its season's program days (moved, and the
   * sentence saying so or why not); null when nothing needed to follow. A save is in one season.
   */
  public static SeasonWeeksFollow.Followed weeksFollowed() {
    // Inside another write the weeks follow only once it is done: nothing to say yet.
    return followed.isEmpty() || !open.isEmpty() ? null : followed.values()[0];
  }

  /** Rules 2 and 3: rain plans are put back as they were, not checked again. */
  public static Boolean keepsRainPlans() {
    return open.contains(Kind.COPY) || open.contains(Kind.RESTORE);
  }

  /** Rule 4: a deleted record's own rows go with it, unless rule 3 or a season's delete has them. */
  public static Boolean clearsOwnRows() {
    return !open.contains(Kind.RESTORE) && !open.contains(Kind.OWN_ROWS);
  }

  /** Rule 3: a fixed or recurring activity's last time block is put back as it was. */
  public static Boolean keepsLastTimeBlocks() {
    return open.contains(Kind.RESTORE);
  }
}
