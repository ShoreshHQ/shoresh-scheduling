/**
 * One elective run as it is now (electives slice E7; repo ADR 0018 choices 28 to 37): the run, its
 * set's offerings and who can take them, its linked choices (slice E8), the program's bunks, where the set sits on the run's
 * schedule (ElectiveTimes), the campers' choices and the seats. Read once per request, in user
 * mode, in a fixed number of queries whatever the number of campers: the seats screen's read, and
 * every save's checks, start here.
 *
 * A final run is shown as it was finalized: its elective times come from the version of the
 * schedule saved then (FinalSchedule__c); the run's live schedule is still read, to say whether
 * it has changed since ("Out of date").
 */
public with sharing class ElectiveRunState {
  public static final String COMMITTED = 'Committed';
  public static final String FINAL_STATUS = 'Final';

  public ElectiveRun__c run;
  // A save too big for one request, being written or stopped (ElectiveBigSave); null when none.
  public ElectiveBigSave.Progress save;
  // The program's bunks, with their division and its order.
  public Map<Id, Group__c> groups = new Map<Id, Group__c>();
  // The set's offerings, by activity name; and by Id.
  public List<Offering__c> offerings = new List<Offering__c>();
  public Map<Id, Offering__c> offeringsById = new Map<Id, Offering__c>();
  private ElectiveOpenness openness;
  // The set's confirmed offerings closed in the run's week (ELECT-4.13); none on a final run.
  public Set<Id> closedOfferings = new Set<Id>();
  // A final run whose set has something closed now: shown as out of date.
  public Boolean closedSinceFinal = false;
  // As it was before the week's closures: a final run's rosters are as it was finalized (ELECT-4.13).
  private ElectiveOpenness openAsFinalized;
  // The set's linked choices (slice E8), with their periods and divisions.
  public List<LinkedChoice__c> linkedChoices = new List<LinkedChoice__c>();
  // The run's schedule's days, with the special days replacing some of them (ELECT-4.8).
  public ElectiveDays.Read days;
  public ElectiveTimes live;
  public ElectiveTimes shown;
  // The campers' choices, by camper.
  public List<Preference__c> preferences = new List<Preference__c>();
  public Map<Id, Preference__c> byCamper = new Map<Id, Preference__c>();
  public List<Assignment__c> seats = new List<Assignment__c>();
  // The camp's words, read once and only when a message needs them.
  private CampLabels words;

  /** The run as it is now, or refused when it is not there. */
  public ElectiveRunState(Id runId) {
    this(runId, true);
  }

  /**
   * The run as it is now, its seats not kept but each given to the reader as it is read (eachSeat),
   * for a read that never needs them all at once (ElectiveSeats.openForAssign; CORE-6.22).
   */
  public class SeatsGiven {
    public final ElectiveRunState state;

    public SeatsGiven(Id runId, ElectiveSeats.SeatReader reader) {
      state = new ElectiveRunState(runId, false);
      state.eachSeat(reader);
    }
  }

  /**
   * The run as it is now, with one day's seats only, read once the day is known
   * (readDay): a change of one seat counts and changes nothing on another day (ElectiveRunSeats
   * .forOneSeat), so a large camp's 12,000 seats are never all held for it (CORE-6.22).
   */
  public with sharing class OneDay {
    public final ElectiveRunState state;

    /**
     * Held first, so two saves of one run take turns and the second sees the first's revision;
     * refused when it is not there. Every save of a run is held here (held too).
     */
    public OneDay(Id runId) {
      if (
        [
            SELECT Id
            FROM ElectiveRun__c
            WHERE Id = :runId
            WITH USER_MODE
            FOR UPDATE
          ]
          .isEmpty()
      ) {
        throw notThere();
      }
      state = new ElectiveRunState(runId, false);
    }

    /** The day's seats, as readSeats reads them (the same fields and order). */
    public void readDay(Date day) {
      state.readSeatsOn(day);
    }
  }

  private ElectiveRunState(Id runId, Boolean withSeats) {
    run = readRun(runId);
    save = ElectiveBigSave.progressOf(run);
    readGroups();
    readOfferings();
    readLinkedChoices();
    days = ElectiveDays.ofRun(run);
    live = new ElectiveTimes(days.live, run.ElectiveSet__c, groups);
    live.offer(offerings, openness);
    shown = live;
    if (days.shown != days.live || isFinal()) {
      shown = new ElectiveTimes(days.shown, run.ElectiveSet__c, groups);
      shown.offer(offerings, isFinal() ? openAsFinalized : openness);
    }
    readChoices();
    if (withSeats) {
      readSeats();
    }
  }

  /**
   * The same, for a save: the run is held first, so two saves of one run take turns and the
   * second sees the first's revision.
   */
  public static ElectiveRunState held(Id runId) {
    // Held as a change of one seat holds it (OneDay), then with all its seats.
    ElectiveRunState state = new OneDay(runId).state;
    state.readSeats();
    return state;
  }

  /** The camp's words for this run's messages ("spots"), read on first use (word walk W1). */
  public CampLabels labels() {
    if (words == null) {
      words = CampLabels.forCamp(run.Season__r.Camp__c);
    }
    return words;
  }

  public Boolean isFinal() {
    return run.Status__c == FINAL_STATUS;
  }

  private static ElectiveRun__c readRun(Id runId) {
    List<ElectiveRun__c> found = [
      SELECT
        Id,
        Name,
        Season__c,
        Season__r.Camp__c,
        ElectiveSet__c,
        ElectiveSet__r.Name,
        Week__c,
        Week__r.Name,
        Schedule__c,
        Schedule__r.Name,
        Schedule__r.Program__c,
        Schedule__r.Week__c,
        Schedule__r.Origin__c,
        Schedule__r.EngineOption__c,
        Schedule__r.Status__c,
        Status__c,
        Revision__c,
        TimesFingerprint__c,
        EngineVersion__c,
        Dropped__c,
        FinalSchedule__c,
        FinalizedAt__c,
        FinalizedBy__r.Name,
        NewVersionOf__c,
        SourceFile__c,
        SourceFingerprint__c,
        SaveDone__c,
        SaveTotal__c,
        SaveProblem__c,
        SaveJob__c,
        CreatedDate
      FROM ElectiveRun__c
      WHERE Id = :runId
      WITH USER_MODE
    ];
    if (found.isEmpty()) {
      throw notThere();
    }
    return found[0];
  }

  private static SchedulingException notThere() {
    return new SchedulingException(
      // Word-free: with the run gone, Shoresh no longer knows whose camp words to use.
      AgentRefusal.reload('These seats are no longer there.')
    );
  }

  private void readGroups() {
    for (Group__c grp : [
      SELECT
        Id,
        Name,
        SortOrder__c,
        Division__c,
        Division__r.Name,
        Division__r.NoDivision__c,
        Division__r.SortOrder__c
      FROM Group__c
      WHERE Division__r.Program__c = :run.Schedule__r.Program__c
      WITH USER_MODE
      ORDER BY Division__r.SortOrder__c, SortOrder__c, Name, Id
    ]) {
      groups.put(grp.Id, grp);
    }
  }

  /**
   * The set's offerings and who can take them, in one query rooted at the activities (their
   * offerings in this set, and their eligibility rows below), so the week's closures (ELECT-4.13),
   * one more query, cost the request no more than it did.
   */
  private void readOfferings() {
    offerings = new List<Offering__c>();
    List<ActivityEligibility__c> eligibility = new List<ActivityEligibility__c>();
    for (Activity__c activity : [
      SELECT
        Id,
        Name,
        Location__c,
        Location__r.Name,
        (
          SELECT
            Id,
            Activity__c,
            Seats__c,
            NoSeatLimit__c,
            MinimumToRun__c,
            Proposed__c
          FROM Offerings__r
          WHERE ElectiveSet__c = :run.ElectiveSet__c
          ORDER BY Id
        ),
        (SELECT Activity__c, Division__c, Group__c FROM Eligibilities__r)
      FROM Activity__c
      WHERE
        Id IN (
          SELECT Activity__c
          FROM Offering__c
          WHERE ElectiveSet__c = :run.ElectiveSet__c
        )
      WITH USER_MODE
      ORDER BY Name, Id
    ]) {
      for (Offering__c offering : activity.Offerings__r) {
        offering.Activity__r = activity;
        offerings.add(offering);
        offeringsById.put(offering.Id, offering);
      }
      for (ActivityEligibility__c row : activity.Eligibilities__r) {
        eligibility.add(row);
      }
    }
    openAsFinalized = new ElectiveOpenness(eligibility);
    Set<Id> closedActivities = ElectiveClosures.activitiesClosed(
      run.Week__c,
      offerings
    );
    // A final run keeps its rosters as finalized: what is closed afterwards is not looked at, so its
    // times are as they were unless the schedule changed (ELECT-4.13).
    openness = isFinal()
      ? openAsFinalized
      : new ElectiveOpenness(eligibility, closedActivities);
    Set<Id> closedNow = new Set<Id>();
    for (Offering__c offering : offerings) {
      if (
        offering.Proposed__c != true &&
        closedActivities.contains(offering.Activity__c)
      ) {
        closedNow.add(offering.Id);
      }
    }
    // A final run keeps its rosters as finalized, and only says it is out of date (ELECT-4.13).
    // Only when a final seat is in something closed: closing what nobody sits in changes nothing.
    closedSinceFinal =
      isFinal() &&
      !closedNow.isEmpty() &&
      [
        SELECT COUNT()
        FROM Assignment__c
        WHERE ElectiveRun__c = :run.Id AND Offering__c IN :closedNow
        WITH USER_MODE
        LIMIT 1
      ] > 0;
    if (!isFinal()) {
      closedOfferings = closedNow;
    }
  }

  /** The set's linked choices: one query, their periods and divisions with them. */
  private void readLinkedChoices() {
    linkedChoices = [
      SELECT
        Id,
        Name,
        Offering__c,
        AppliesTo__c,
        (SELECT Weekday__c, TimeBlock__c FROM Times__r ORDER BY Id),
        (SELECT Division__c FROM Coverages__r ORDER BY Id)
      FROM LinkedChoice__c
      WHERE ElectiveSet__c = :run.ElectiveSet__c
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ];
  }

  private void readChoices() {
    preferences = [
      SELECT
        Id,
        Camper__c,
        Camper__r.Name,
        Camper__r.CamperNumber__c,
        Camper__r.ParentComments__c,
        Group__c,
        Choices__c,
        ImportedChoices__c,
        ManualChange__c
      FROM Preference__c
      // A camper withdrawn in the camp's other system is kept, but not seated (API-4.3).
      WHERE ElectiveRun__c = :run.Id AND Camper__r.Withdrawn__c = FALSE
      WITH USER_MODE
      ORDER BY Camper__c
    ];
    for (Preference__c pref : preferences) {
      byCamper.put(pref.Camper__c, pref);
    }
  }

  private void readSeats() {
    seats = [
      SELECT
        Id,
        Camper__c,
        Group__c,
        Date__c,
        TimeBlock__c,
        SpecialBlock__c,
        Offering__c,
        LinkedChoice__c,
        Locked__c,
        ByHand__c,
        ActivityName__c,
        LocationName__c,
        GroupName__c
      FROM Assignment__c
      WHERE ElectiveRun__c = :run.Id
      WITH USER_MODE
      ORDER BY Date__c, TimeBlock__c, SpecialBlock__c, Camper__c
    ];
  }

  private void readSeatsOn(Date day) {
    seats = [
      SELECT
        Id,
        Camper__c,
        Group__c,
        Date__c,
        TimeBlock__c,
        SpecialBlock__c,
        Offering__c,
        LinkedChoice__c,
        Locked__c,
        ByHand__c,
        ActivityName__c,
        LocationName__c,
        GroupName__c
      FROM Assignment__c
      WHERE ElectiveRun__c = :run.Id AND Date__c = :day
      WITH USER_MODE
      ORDER BY Date__c, TimeBlock__c, SpecialBlock__c, Camper__c
    ];
  }

  /**
   * The run's seats as readSeats reads them (the same fields and order), each given to the reader
   * as it is read, 200 at a time, so a large camp's 12,000 are never all held as records: each
   * record holds its fields' names, 14 characters longer each with the namespace (CORE-6.22). A
   * read this way takes longer, so only a read that doesn't need them all at once uses it.
   */
  private void eachSeat(ElectiveSeats.SeatReader reader) {
    for (List<Assignment__c> part : [
      SELECT
        Id,
        Camper__c,
        Group__c,
        Date__c,
        TimeBlock__c,
        SpecialBlock__c,
        Offering__c,
        LinkedChoice__c,
        Locked__c,
        ByHand__c,
        ActivityName__c,
        LocationName__c,
        GroupName__c
      FROM Assignment__c
      WHERE ElectiveRun__c = :run.Id
      WITH USER_MODE
      ORDER BY Date__c, TimeBlock__c, SpecialBlock__c, Camper__c
    ]) {
      for (Assignment__c seat : part) {
        reader.read(seat);
      }
    }
  }

  // ---------------------------------------------------------------- shared checks

  /** A save to a final run, or one whose screen saw another revision, is refused. */
  public void refuseUnlessCurrent(Decimal seenRevision) {
    if (isFinal()) {
      throw new SchedulingException(
        '"' +
          run.Name +
          AgentRefusal.withFix(
            '" is final, so its ' +
              labels().pluralInSentence('Seats') +
              ' can\'t change.',
            'Choose Change ' + labels().pluralInSentence('Seats') + ' first.'
          )
      );
    }
    if (save != null && save.isSaving()) {
      throw new SchedulingException(
        AgentRefusal.withFix(
          labels().plural('Seats') +
            ' are still being saved (' +
            save.count() +
            ').',
          'Try again when that\'s done.'
        )
      );
    }
    if (!SeenSaves.revision(run.Revision__c, seenRevision)) {
      throw new ChangedSinceException(
        AgentRefusal.reload(
          'These ' +
            labels().pluralInSentence('Seats') +
            ' have changed since you opened them.',
          'to see them'
        )
      );
    }
  }

  /** The camper's bunk this week (null: the sheet gave none), or refused if not in the run. */
  public Id groupOf(Id camperId) {
    Preference__c pref = byCamper.get(camperId);
    if (pref == null) {
      throw new SchedulingException(
        AgentRefusal.reload('That camper is not in these seats.')
      );
    }
    return pref.Group__c;
  }

  /**
   * The run moved on: its revision goes up by one, with whatever else the save sets; a big save's
   * progress, or why it stopped, is cleared with it.
   */
  public void bump(ElectiveRun__c changes) {
    changes.Id = run.Id;
    ElectiveBigSave.endOn(changes, run.Revision__c);
    run.Revision__c = changes.Revision__c;
    save = null;
  }
}
