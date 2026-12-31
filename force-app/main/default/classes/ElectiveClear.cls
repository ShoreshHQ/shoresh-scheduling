/**
 * End-of-season Clear (electives slice E10; repo ADR 0018 choices 55 to 58; Greg's decisions
 * 48.4 and 59; desktop purgeElectiveSeason.js and the Director Guide §11): the season's elective
 * runs go, with their choices and seats, and so does every camper no remaining run uses. Elective
 * sets, offerings and linked choices stay for next summer. The whole season, or one week.
 *
 * The screen draws the summer from picture(): each week's campers, choices, seats and runs, and
 * what stays. Clear is exact: it removes only what that picture showed. The picture carries a
 * stamp of every run's revision and the season's camper count; Clear holds the season's runs,
 * draws the picture again, and refuses if the stamp moved ("Something changed …"), so a save made
 * since is never cleared unseen. It also refuses while a run in what it would clear is still
 * Committed (being worked on, not final), naming it.
 *
 * In user mode. Deleted for good, out of the Recycle Bin too (plan §3, "Real deletion"; the
 * desktop's "Can't be undone"). A run's choices and seats go with it (master-detail), so the
 * rows written are the runs and the campers, whatever the number of seats.
 */
public with sharing class ElectiveClear {
  public static final String COMMITTED = 'Committed';

  public class Picture {
    @AuraEnabled
    public String seasonName;
    // Every camper in the season: what the whole season's Clear removes.
    @AuraEnabled
    public Integer campers = 0;
    @AuraEnabled
    public List<WeekCounts> weeks = new List<WeekCounts>();
    // What stays: the sets, offerings and linked choices, by name.
    @AuraEnabled
    public List<String> sets = new List<String>();
    @AuraEnabled
    public List<String> offerings = new List<String>();
    @AuraEnabled
    public List<String> linked = new List<String>();
    // Every run's revision and the season's camper count: Clear checks nothing moved since.
    @AuraEnabled
    public String stamp;
    // A Clear too big for one request, going on in the background or stopped (ElectiveBigSave), of
    // any week: one still going, else one that stopped. Blank when there is none. What a screen or
    // an AI says of one week's Clear is that week's own (WeekCounts.save, ElectiveClearSaves.saveFor), never this.
    @AuraEnabled
    public ElectiveBigSave.Progress save;
  }

  public class WeekCounts {
    @AuraEnabled
    public Id weekId;
    @AuraEnabled
    public String name;
    // Campers with choices this week; and those in no other week's run (what this week's Clear
    // removes).
    @AuraEnabled
    public Integer campers = 0;
    @AuraEnabled
    public Integer campersOnlyHere = 0;
    // One camper's name, for the picture ("Eli K. …").
    @AuraEnabled
    public String camperName;
    @AuraEnabled
    public Integer choices = 0;
    @AuraEnabled
    public Integer seats = 0;
    @AuraEnabled
    public Integer runs = 0;
    @AuraEnabled
    public Integer finals = 0;
    @AuraEnabled
    public Datetime lastFinalized;
    // This week's Clear in parts, under way or stopped, from its own final runs; blank when none.
    @AuraEnabled
    public ElectiveBigSave.Progress save;
    // Runs still Committed (being worked on): Clear refuses while one is in what it removes.
    @AuraEnabled
    public List<String> working = new List<String>();
    // The same, left on a schedule the week had published before (ELECT-2.12): no screen opens them.
    @AuraEnabled
    public List<String> workingEarlier = new List<String>();
    // What Clear says of them, each with the steps that reach it (ElectiveClearEarlier).
    @AuraEnabled
    public List<String> workingEarlierWhy = new List<String>();
    // Each of them as an AI reads it, its program named in a season of several, as the steps name
    // it ("Chugim · Week 1 (Teens, on an earlier published schedule)"; ElectiveClearEarlier).
    public List<String> workingEarlierRead = new List<String>();

    /** A final run of the week: counted, and the latest day any was finalized kept. */
    public void addFinal(ElectiveRun__c run) {
      finals++;
      Datetime at = run.FinalizedAt__c;
      if (lastFinalized == null || (at != null && at > lastFinalized)) {
        lastFinalized = at;
      }
    }

    /** A Committed run of the week (its Name and schedule). */
    public void addWorking(ElectiveRun__c run) {
      (PublishedRuns.onEarlier(run.Schedule__r) ? workingEarlier : working)
        .add(run.Name);
    }

    /** Every Committed run, as an AI reads them. */
    public List<String> unfinished() {
      List<String> result = working.clone();
      result.addAll(workingEarlierRead);
      return result;
    }
  }

  public class ClearRequest {
    public Id seasonId;
    // Blank: the whole season.
    public Id weekId;
    public String stamp;
  }

  public class Result {
    @AuraEnabled
    public Integer runs = 0;
    @AuraEnabled
    public Integer campers = 0;
    // Campers still to go when there were too many for one request and no run to carry a Clear in
    // the background: Clear is pressed again for them.
    @AuraEnabled
    public Integer campersLeft = 0;
    // A Clear going on in the background: the season as it was read to clear it, with that Clear's
    // progress. Blank when it was done in the request: a screen asks for the picture again, in a
    // request of its own, since a second read here could pass what one request may read.
    @AuraEnabled
    public Picture picture;
  }

  /**
   * The season's runs held for a Clear, and the one reading of it that the Clear is checked
   * against and made from: a large season's is most of what one request may read, so a Clear
   * reads it once (CORE-6.22).
   */
  public class Held {
    private Id seasonId;
    private Integer runs;
    private ElectiveClearReading now;

    public Picture picture() {
      return now.picture;
    }

    /** The runs held. */
    public Integer runs() {
      return runs;
    }
  }

  /**
   * What the season holds now, week by week, and what stays. Eight queries, any size; two more with
   * seats left on an earlier published schedule (ElectiveClearEarlier), and one or two for each
   * background Clear still going on (ElectiveBigSave.progressOf), however many weeks it clears.
   */
  public static Picture picture(Id seasonId) {
    Picture result = new ElectiveClearReading(seasonId).picture;
    readStays(result, seasonId);
    return result;
  }

  /** Hold the season's runs (a save to one of them waits, and sees them gone), then read it. */
  public static Held hold(Id seasonId) {
    Held result = new Held();
    result.seasonId = seasonId;
    result.runs = [
        SELECT Id
        FROM ElectiveRun__c
        WHERE Season__c = :seasonId
        WITH USER_MODE
        FOR UPDATE
      ]
      .size();
    result.now = new ElectiveClearReading(seasonId);
    readStays(result.picture(), seasonId);
    return result;
  }

  /** Clear the whole season, or one week: exactly what the picture with this stamp showed. */
  public static Result clear(ClearRequest request) {
    if (request == null || request.seasonId == null) {
      throw new SchedulingException('Nothing to clear.');
    }
    return clear(hold(request.seasonId), request);
  }

  /** The same, for a caller that holds and has read the request's season (AgentClearElectives). */
  public static Result clear(Held held, ClearRequest request) {
    ElectiveClearRefusals.refuseAnotherSeason(held.seasonId, request.seasonId);
    ElectiveClearReading now = held.now;
    ElectiveClearRefusals.refuseIfMoved(now, held.runs, request.stamp);
    List<ElectiveRun__c> going = now.runsIn(request.weekId);
    List<Camper__c> campers = now.campersGoing(request.weekId);
    if (going.isEmpty() && campers.isEmpty()) {
      throw new SchedulingException('Nothing to clear.');
    }
    ElectiveClearRefusals.refuseWorking(now.picture, request.weekId);
    ElectiveClearSaves.refuseWhileGoing(now.picture);
    Integer under = now.rowsUnder(going);
    Integer left = 0;
    // Every row counts twice: deleted, then emptied from the Recycle Bin.
    if (
      !ElectiveSeatSaves.fitsOneSave(
        2 * (under + going.size() + campers.size())
      )
    ) {
      if (!going.isEmpty()) {
        // ADR 0018 choice 63: the seats, then the campers with their choices, go in the background, then the runs.
        now.marked(
          ElectiveBigSave.begin(new ElectiveClearRows(going, campers, under))
        );
        Result started = new Result();
        started.picture = now.picture;
        // Those the job removes: it ends well only once every one has gone.
        started.campers = campers.size();
        return started;
      }
      // No run to carry a Clear in the background: as many campers as one request removes go now,
      // and the rest wait for Clear to be pressed again.
      left = campers.size();
      campers = ElectiveClearSaves.thatFit(campers);
      left -= campers.size();
    }
    deleteForGood(going, campers);
    // What was cleared in the request, as read to clear it.
    HeapPeak.note('the rows cleared');
    Result result = new Result();
    result.runs = going.size();
    result.campers = campers.size();
    result.campersLeft = left;
    return result;
  }

  /** The runs (their choices and seats with them) and the campers, out of the Recycle Bin too. */
  private static void deleteForGood(
    List<ElectiveRun__c> going,
    List<Camper__c> campers
  ) {
    // Runs first: their seats and choices point at the campers.
    Savepoint before = Database.setSavepoint();
    try {
      ElectiveSeatSaves.deleteForGood(going);
      ElectiveSeatSaves.deleteForGood(campers);
    } catch (Exception e) {
      Database.rollback(before);
      throw e;
    }
  }

  /** What stays: the sets, the offerings (by activity) and the linked choices. */
  private static void readStays(Picture picture, Id seasonId) {
    for (ElectiveSet__c item : [
      SELECT Name
      FROM ElectiveSet__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY Name, Id
    ]) {
      picture.sets.add(item.Name);
    }
    for (Offering__c offering : [
      SELECT Activity__r.Name
      FROM Offering__c
      WHERE ElectiveSet__r.Season__c = :seasonId
      WITH USER_MODE
      ORDER BY Activity__r.Name, Id
    ]) {
      picture.offerings.add(offering.Activity__r.Name);
    }
    for (LinkedChoice__c choice : [
      SELECT Name
      FROM LinkedChoice__c
      WHERE ElectiveSet__r.Season__c = :seasonId
      WITH USER_MODE
      ORDER BY Name, Id
    ]) {
      picture.linked.add(choice.Name);
    }
  }
}
