/**
 * Saves a schedule's days (ScheduleDay__c), each one grid in one or more parts. A save names the
 * revision each day was opened at; if a day was saved since, the whole save is refused, so two
 * schedulers never overwrite each other unseen. A save across several days and parts writes all
 * of them or none. Runs in user mode.
 */
public with sharing class ScheduleDaySaves {
  // While a version is written from days already saved (writeAsItWas).
  private static Boolean keepingAsItWas = false;
  public static final String CHANGED_SINCE = 'Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours.';

  /** One day to save. expectedRevision: the revision it was opened at, or null for a new day. */
  public class DaySave {
    public Date day;
    public ScheduleGrid grid;
    public Integer expectedRevision;
    // The day's rainy-day marks (RainMarks) to leave; none clears them. Null keeps the
    // ones it has. Either way only the marks whose cell still holds that activity are kept.
    public List<String> rain;

    public DaySave(Date day, ScheduleGrid grid, Integer expectedRevision) {
      this.day = day;
      this.grid = grid;
      this.expectedRevision = expectedRevision;
    }
  }

  /**
   * Saves the days, all or none. Refuses a day saved by someone else since it was opened.
   * Returns each saved day's new revision (WeekTickets.afterWrite), so nothing is read again.
   */
  public static Map<Date, Integer> write(Id scheduleId, List<DaySave> saves) {
    return writeAll(new Map<Id, List<DaySave>>{ scheduleId => saves })
      .get(scheduleId);
  }

  /**
   * Days already saved, written again as they are (ManualVersions: into a new version, or a
   * version's days restored into the week): a day its week has since lost (a shortened week) is
   * kept too (WEEK-6.6). Each day's revision is still checked as write checks it.
   */
  public static void writeAsItWas(Id versionId, List<DaySave> saves) {
    keepingAsItWas = true;
    try {
      write(versionId, saves);
    } finally {
      keepingAsItWas = false;
    }
  }

  /**
   * Saves several schedules' days at once (an import's versions), all or none: one lock, one
   * read of the days already saved, one write. Returns each schedule's new day revisions.
   */
  public static Map<Id, Map<Date, Integer>> writeAll(
    Map<Id, List<DaySave>> savesBySchedule
  ) {
    Map<Id, Schedule__c> schedules = new Map<Id, Schedule__c>(
      [
        SELECT
          Id,
          Week__r.Name,
          Week__r.StartDate__c,
          Week__r.EndDate__c,
          Program__r.Season__r.Camp__c
        FROM Schedule__c
        WHERE Id IN :savesBySchedule.keySet()
        WITH USER_MODE
        FOR UPDATE
      ]
    );
    // Each schedule is locked until this save ends, so two saves of the same schedule (even of
    // a day that has no records yet) run one after the other and the second sees the first.
    Set<Date> days = new Set<Date>();
    for (Id scheduleId : savesBySchedule.keySet()) {
      days.addAll(
        keepingAsItWas
          ? ScheduleDayReads.keptDays(savesBySchedule.get(scheduleId))
          : ScheduleDayReads.checkedDays(
              schedules.get(scheduleId),
              savesBySchedule.get(scheduleId)
            )
      );
    }
    Map<Id, Map<Date, List<ScheduleDay__c>>> existing = ScheduleDayReads.existingParts(
      savesBySchedule.keySet(),
      days
    );
    List<ScheduleDay__c> toSave = new List<ScheduleDay__c>();
    List<ScheduleDay__c> toDelete = new List<ScheduleDay__c>();
    Map<Id, Map<Date, Integer>> revisions = new Map<Id, Map<Date, Integer>>();
    for (Id scheduleId : savesBySchedule.keySet()) {
      Batch batch = new Batch(
        scheduleId,
        existing.containsKey(scheduleId)
          ? existing.get(scheduleId)
          : new Map<Date, List<ScheduleDay__c>>()
      );
      for (DaySave save : savesBySchedule.get(scheduleId)) {
        batch.add(save);
        NotPlacedUnsaid.isGone(scheduleId, save.day);
      }
      toSave.addAll(batch.toSave);
      toDelete.addAll(batch.toDelete);
      revisions.put(scheduleId, batch.revisions);
    }
    Savepoint beforeSave = Database.setSavepoint();
    try {
      Database.upsert(toSave, true, AccessLevel.USER_MODE);
      Database.delete(toDelete, true, AccessLevel.USER_MODE);
    } catch (Exception e) {
      Database.rollback(beforeSave);
      throw e;
    }
    return revisions;
  }

  private static Integer nextRevision(
    List<ScheduleDay__c> before,
    Integer expectedRevision
  ) {
    Integer current = before.isEmpty() || before[0].Revision__c == null
      ? null
      : before[0].Revision__c.intValue();
    if (current != expectedRevision) {
      throw new ChangedSinceException(CHANGED_SINCE);
    }
    return current == null ? 1 : current + 1;
  }

  /** The parts a save writes and the parts it no longer needs. */
  private class Batch {
    private Id scheduleId;
    private Map<Date, List<ScheduleDay__c>> existing;
    private List<ScheduleDay__c> toSave = new List<ScheduleDay__c>();
    private List<ScheduleDay__c> toDelete = new List<ScheduleDay__c>();
    private Map<Date, Integer> revisions = new Map<Date, Integer>();

    private Batch(Id scheduleId, Map<Date, List<ScheduleDay__c>> existing) {
      this.scheduleId = scheduleId;
      this.existing = existing;
    }

    private void add(DaySave save) {
      List<ScheduleDay__c> before = existing.containsKey(save.day)
        ? existing.get(save.day)
        : new List<ScheduleDay__c>();
      Integer revision = nextRevision(before, save.expectedRevision);
      revisions.put(save.day, revision);
      ScheduleGridJoins.check(save.grid);
      List<String> texts = ScheduleGridParts.split(save.grid);
      Integer first = toSave.size();
      for (Integer i = 0; i < texts.size(); i++) {
        ScheduleDay__c part = i < before.size()
          ? new ScheduleDay__c(Id = before[i].Id)
          : new ScheduleDay__c(Schedule__c = scheduleId, Date__c = save.day);
        part.Part__c = i + 1;
        part.Grid__c = texts[i];
        part.GridFormatVersion__c = ScheduleGridLocks.formatOf(save.grid);
        part.Revision__c = revision;
        toSave.add(part);
      }
      // The marks are kept on the first part, and only where their cell still holds them.
      toSave[first].RainyDay__c = RainMarks.forSave(
        save.grid,
        save.rain,
        before
      );
      for (Integer i = texts.size(); i < before.size(); i++) {
        toDelete.add(before[i]);
      }
    }
  }
}
