/**
 * A week's elective runs worked against its published schedule, which go where that schedule goes
 * (ELECT-2.12; repo ADR 0018 choice 64; SchedulePublish). Publishing again keeps the replaced
 * schedule as a version, and a version is never the week's schedule (ELECT-2.5): a run left on
 * it would drop out of sight with its choices and seats. So in the same save its runs, the
 * Committed and the Final, move to the schedule published in its place; Unpublish moves them to
 * the draft it was published from. Only the schedule a run is worked against moves (and the
 * schedule's word in its name): its choices, seats, locks, hand moves and the version a Final one
 * was finalized with (FinalSchedule__c) stay. Its revision goes up by one, so seats someone has
 * open are read again before they are saved.
 *
 * One elective set's runs are never mixed with others of it: a set that already has a run where
 * they would go keeps its own where they are, and the next Publish takes them along.
 *
 * In system mode on purpose (reviewer-notes.md, the register's row 16): the seats follow the
 * schedule whoever publishes it, so someone who can publish but can't see or change elective
 * runs neither leaves them behind nor is refused. Sharing still applies. It writes only the
 * schedule, name and revision of runs on the week's own published schedules, and returns nothing.
 */
public with sharing class PublishedRuns {
  private List<ElectiveRun__c> runs;

  private PublishedRuns(List<ElectiveRun__c> runs) {
    this.runs = runs;
  }

  /**
   * The runs on the week's published schedule, or left on one it had before (Unpublish left
   * them), held until the save ends. Held before the published schedules themselves
   * (PublishedRows.locked), the order a Finalize takes: its run, then its schedule.
   */
  public static PublishedRuns held(Id programId, Id weekId) {
    return new PublishedRuns(
      [
        SELECT
          Id,
          Name,
          Revision__c,
          ElectiveSet__c,
          Schedule__c,
          Schedule__r.Id,
          Schedule__r.Origin__c,
          Schedule__r.CreatedDate
        FROM ElectiveRun__c
        WHERE
          Week__c = :weekId
          AND Schedule__r.Program__c = :programId
          AND (Schedule__r.Status__c = :SchedulePublish.PUBLISHED
          OR Schedule__r.PublishedAt__c != NULL)
        WITH SYSTEM_MODE
        FOR UPDATE
      ]
    );
  }

  /**
   * Where an unpublished schedule's runs go: the draft it was published from, or, with that one
   * gone, the draft on screen. published: read by PublishedRows.locked.
   */
  public static Schedule__c draftOf(
    Schedule__c published,
    Schedule__c onScreen
  ) {
    return published.SourceSchedule__r?.Status__c == ManualDrafts.DRAFT
      ? published.SourceSchedule__r
      : onScreen;
  }

  /** The runs, each set's from the newest schedule that has any, moved to this one (its Id, Origin__c). */
  public void moveTo(Schedule__c target) {
    if (runs.isEmpty()) {
      return;
    }
    Set<Id> setsThere = new Set<Id>();
    for (ElectiveRun__c run : [
      SELECT ElectiveSet__c
      FROM ElectiveRun__c
      WHERE Schedule__c = :target.Id
      WITH SYSTEM_MODE
    ]) {
      setsThere.add(run.ElectiveSet__c);
    }
    Map<Id, Id> newest = newestBySet();
    List<ElectiveRun__c> going = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
      if (
        !setsThere.contains(run.ElectiveSet__c) &&
        newest.get(run.ElectiveSet__c) == run.Schedule__c
      ) {
        // Never its save's progress: one in the background goes on and ends there (ElectiveBigSave).
        going.add(
          new ElectiveRun__c(
            Id = run.Id,
            Schedule__c = target.Id,
            Revision__c = (run.Revision__c ?? 0) + 1,
            Name = nameOn(run.Name, run.Schedule__r.Origin__c, target.Origin__c)
          )
        );
      }
    }
    Database.update(going, AccessLevel.SYSTEM_MODE);
  }

  /** Each elective set's newest schedule among those its runs are on. */
  private Map<Id, Id> newestBySet() {
    Map<Id, List<Schedule__c>> schedules = new Map<Id, List<Schedule__c>>();
    for (ElectiveRun__c run : runs) {
      if (!schedules.containsKey(run.ElectiveSet__c)) {
        schedules.put(run.ElectiveSet__c, new List<Schedule__c>());
      }
      schedules.get(run.ElectiveSet__c).add(run.Schedule__r);
    }
    Map<Id, Id> result = new Map<Id, Id>();
    for (Id setId : schedules.keySet()) {
      result.put(setId, PublishedRows.newest(schedules.get(setId)).Id);
    }
    return result;
  }

  /**
   * A run's name once its week is published from the other screen: the schedule's word it was
   * given (ChoicesImportPlace.runName) says the new one. Any other name stays.
   */
  private static String nameOn(
    String name,
    String fromOrigin,
    String toOrigin
  ) {
    Map<String, String> words = ChoicesImportPlace.SCHEDULE_WORDS;
    if (!words.containsKey(fromOrigin) || !words.containsKey(toOrigin)) {
      return name;
    }
    String ending = ' · ' + words.get(fromOrigin);
    return name.endsWith(ending)
      ? (name.removeEnd(ending) + ' · ' + words.get(toOrigin)).left(80)
      : name;
  }
}
