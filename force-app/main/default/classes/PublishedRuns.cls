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
 * they would go keeps its own where they are, Unpublish says so (CORE-6.1), and the next Publish
 * takes them along.
 *
 * In system mode on purpose (reviewer-notes.md, the register's row 16): the seats follow the
 * schedule whoever publishes it, so someone who can publish but can't see or change elective
 * runs neither leaves them behind nor is refused. Sharing still applies. It writes only the
 * schedule, name and revision of runs on the week's own published schedules, and gives back only
 * the names of sets the person can read themself.
 */
public with sharing class PublishedRuns {
  // What hold found in this request, and the draft it was for, until the publish reads them (of).
  private static PublishedRuns held;
  private static Id heldFor;

  private List<ElectiveRun__c> runs;

  private PublishedRuns(List<ElectiveRun__c> runs) {
    this.runs = runs;
  }

  /**
   * First in a Publish or Unpublish of this draft, before the draft is locked: the runs on the
   * week's published schedules, then their elective sets, held until the request ends. That is the
   * order an import takes (ChoicesImport.holdPlace: runs, set, then the schedule its run goes on)
   * and a Finalize (run, then schedule), so none of them waits for another in a circle, and an
   * import into the draft can't make a set's second run there meanwhile (ELECT-2.8). How many
   * rows were held.
   */
  public static Integer hold(Id draftId) {
    held = new PublishedRuns(
      [
        SELECT
          Id,
          Name,
          Status__c,
          Revision__c,
          ElectiveSet__c,
          Schedule__c,
          Schedule__r.Id,
          Schedule__r.Program__c,
          Schedule__r.Origin__c,
          Schedule__r.CreatedDate
        FROM ElectiveRun__c
        WHERE
          Week__c IN (SELECT Week__c FROM Schedule__c WHERE Id = :draftId)
          AND (Schedule__r.Status__c = :SchedulePublish.PUBLISHED
          OR Schedule__r.PublishedAt__c != NULL)
        WITH SYSTEM_MODE
        FOR UPDATE
      ]
    );
    heldFor = draftId;
    Set<Id> setIds = new Set<Id>();
    for (ElectiveRun__c run : held.runs) {
      setIds.add(run.ElectiveSet__c);
    }
    return setIds.isEmpty()
      ? 0
      : held.runs.size() +
        [
          SELECT Id
          FROM ElectiveSet__c
          WHERE Id IN :setIds
          WITH SYSTEM_MODE
          FOR UPDATE
        ]
        .size();
  }

  /**
   * The runs on the week's published schedule, or left on one it had before. Read once the
   * published schedules are locked (published), so a run made on it while this
   * publish waited goes too. With none, nothing can have been made on it: what hold found.
   */
  public static PublishedRuns of(
    Schedule__c draft,
    List<Schedule__c> published
  ) {
    PublishedRuns found = published.isEmpty() && heldFor == draft.Id
      ? held.ofProgram(draft.Program__c)
      : new PublishedRuns(read(draft));
    heldFor = null;
    return found;
  }

  private static List<ElectiveRun__c> read(Schedule__c draft) {
    return [
      SELECT
        Id,
        Name,
        Status__c,
        Revision__c,
        ElectiveSet__c,
        Schedule__c,
        Schedule__r.Id,
        Schedule__r.Origin__c,
        Schedule__r.CreatedDate
      FROM ElectiveRun__c
      WHERE
        Week__c = :draft.Week__c
        AND Schedule__r.Program__c = :draft.Program__c
        AND (Schedule__r.Status__c = :SchedulePublish.PUBLISHED
        OR Schedule__r.PublishedAt__c != NULL)
      WITH SYSTEM_MODE
      FOR UPDATE
    ];
  }

  private PublishedRuns ofProgram(Id programId) {
    List<ElectiveRun__c> its = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
      if (run.Schedule__r.Program__c == programId) {
        its.add(run);
      }
    }
    return new PublishedRuns(its);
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

  /**
   * The runs moved to this schedule (its Id, Origin__c): each set's from the newest schedule with
   * any, its Committed and its Final each, so a Change made of a Final one as it moved is picked
   * up by a later publish and two Committed never meet. A set with runs there already keeps its
   * own where they are: the sets so left.
   */
  public Set<Id> moveTo(Schedule__c target) {
    Set<Id> left = new Set<Id>();
    if (runs.isEmpty()) {
      return left;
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
    Map<String, Id> newest = newestOfEach();
    List<ElectiveRun__c> going = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
      if (setsThere.contains(run.ElectiveSet__c)) {
        left.add(run.ElectiveSet__c);
      } else if (newest.get(keyOf(run)) == run.Schedule__c) {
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
    return left;
  }

  /**
   * "Published seats for Chugim come back when you publish again.": said of the sets Unpublish
   * left (moveTo), in the camp's words; null for none. Names only the sets the person can read.
   */
  public static String leftWords(Set<Id> setIds, Id campId) {
    if (setIds.isEmpty()) {
      return null;
    }
    List<String> names = new List<String>();
    if (Schema.sObjectType.ElectiveSet__c.isAccessible()) {
      for (ElectiveSet__c item : [
        SELECT Name
        FROM ElectiveSet__c
        WHERE Id IN :setIds
        WITH USER_MODE
        ORDER BY Name, Id
      ]) {
        names.add(item.Name);
      }
    }
    return 'Published ' +
      CampLabels.forCamp(campId).pluralInSentence('Seats') +
      (names.isEmpty()
        ? ''
        : ' for ' + String.join(names, names.size() == 2 ? ' and ' : ', ')) +
      ' come back when you publish again.';
  }

  /** The newest schedule with runs of each set and status (keyOf). */
  private Map<String, Id> newestOfEach() {
    Map<String, List<Schedule__c>> schedules = new Map<String, List<Schedule__c>>();
    for (ElectiveRun__c run : runs) {
      if (!schedules.containsKey(keyOf(run))) {
        schedules.put(keyOf(run), new List<Schedule__c>());
      }
      schedules.get(keyOf(run)).add(run.Schedule__r);
    }
    Map<String, Id> result = new Map<String, Id>();
    for (String key : schedules.keySet()) {
      result.put(key, PublishedRows.newest(schedules.get(key)).Id);
    }
    return result;
  }

  private static String keyOf(ElectiveRun__c run) {
    return run.ElectiveSet__c + ':' + run.Status__c;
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
