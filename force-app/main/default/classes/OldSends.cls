/**
 * Clears old sends (Send__c) as SendLog's job keeps new ones, so a nightly Flow's sends don't pile
 * up (API-6.10): no scheduled job, nothing for an admin to set up. Settings reads the same sends as
 * before (API-6.3).
 */
public with sharing class OldSends {
  // A send older than this is cleared when a new one is kept, unless Settings reads it or it is
  // its destination's last of that thing (API-6.10).
  private static final Integer DAYS_KEPT = 90;
  // Old sends cleared in one go at most, so a long backlog can't reach Salesforce's limits; the
  // rest go with the next send (API-6.10).
  @TestVisible
  private static Integer mostCleared = 200;
  // Sends read in one go to find the old ones: past these, nothing is cleared (recent ones) or the
  // rest wait for the next send (old ones). Read a few at a time, never all held at once.
  private static final Integer MOST_RECENT_READ = 20000;
  private static final Integer MOST_OLD_READ = 10000;

  /**
   * As new sends are kept (SendLog's job, never its finalizer): sends older than 90 days cleared
   * in every season the sender can read, except each season's newest SendLog.MOST_SHOWN (all
   * Settings reads, so it shows the same) and each destination's last of each thing (API-6.10).
   * At most mostCleared in one go; the rest go with the next send. Read in system mode, as the
   * sends are kept, under this class's sharing, so only the seasons the sender can read (a camp's
   * connection reads its seasons and edits none). A problem clearing is kept for support and never
   * undoes or hides the sends just kept; with too little of this go's reading allowance left,
   * nothing is cleared this time.
   */
  public static void clear() {
    try {
      if (
        Limits.getLimitQueryRows() - Limits.getQueryRows() <
        MOST_RECENT_READ + MOST_OLD_READ ||
        Limits.getLimitQueries() - Limits.getQueries() < 2
      ) {
        return;
      }
      keepProblems(new Deleting().remove(oldOnes()));
    } catch (Exception e) {
      ErrorCodes.keep(ErrorCodes.detailOf(e));
    }
  }

  /** Each season's sends since the cutoff: how many, and each destination and thing among them. */
  private class RecentSends {
    public Map<Id, Integer> ahead = new Map<Id, Integer>();
    public Set<String> later = new Set<String>();
    public Boolean whole = true;
  }

  /** The sends since the cutoff the sender can read, read whole if they fit. */
  private static RecentSends recentOf(Datetime cutoff) {
    RecentSends recent = new RecentSends();
    Integer read = 0;
    for (Send__c send : [
      SELECT Season__c, System__c, What__c
      FROM Send__c
      WHERE CreatedDate >= :cutoff
      WITH SYSTEM_MODE
      LIMIT :MOST_RECENT_READ
    ]) {
      read++;
      recent.later.add(keyOf(send.Season__c, send.System__c, send.What__c));
      recent.ahead.put(
        send.Season__c,
        (recent.ahead.get(send.Season__c) ?? 0) + 1
      );
    }
    recent.whole = read < MOST_RECENT_READ;
    return recent;
  }

  /**
   * The sends older than 90 days the sender can read, at most mostCleared, that are past their
   * season's newest SendLog.MOST_SHOWN and that a later send of the same thing to the same place
   * replaces: read season by season, newest first, in Settings' own order (failedLast), so the
   * first of each is its last, kept. None when the recent sends were too many to read whole
   * (which are last can't then be told).
   */
  private static List<Send__c> oldOnes() {
    Datetime cutoff = Datetime.now().addDays(-DAYS_KEPT);
    RecentSends recent = recentOf(cutoff);
    List<Send__c> cleared = new List<Send__c>();
    if (!recent.whole) {
      return cleared;
    }
    for (Send__c send : [
      SELECT Id, Season__c, System__c, What__c
      FROM Send__c
      WHERE CreatedDate < :cutoff
      WITH SYSTEM_MODE
      ORDER BY Season__c, CreatedDate DESC, Name DESC
      LIMIT :MOST_OLD_READ
    ]) {
      Integer ahead = recent.ahead.get(send.Season__c) ?? 0;
      recent.ahead.put(send.Season__c, ahead + 1);
      Boolean replaced = !recent.later.add(
        keyOf(send.Season__c, send.System__c, send.What__c)
      );
      if (replaced && ahead >= SendLog.MOST_SHOWN) {
        cleared.add(send);
        if (cleared.size() == mostCleared) {
          break;
        }
      }
    }
    return cleared;
  }

  /**
   * Deletes the old sends found above, under the sharing they were read with. Without sharing:
   * a camp's connection can read its seasons but edit none, and these are Shoresh's own log
   * records (no permission set grants delete on them), cleared only by age, never a person's
   * choice (register row 3).
   */
  private without sharing class Deleting {
    public List<Database.DeleteResult> remove(List<Send__c> cleared) {
      return cleared.isEmpty()
        ? new List<Database.DeleteResult>()
        : Database.delete(cleared, false, AccessLevel.SYSTEM_MODE);
    }
  }

  /**
   * Each delete refused, kept for support (one Error Log record a go). One another send's job
   * cleared first (two sends from one Flow) is no problem.
   */
  @TestVisible
  private static void keepProblems(List<Database.DeleteResult> results) {
    List<Database.DeleteResult> failed = new List<Database.DeleteResult>();
    for (Database.DeleteResult result : results) {
      if (
        !result.isSuccess() &&
        result.getErrors()[0].getStatusCode() != StatusCode.ENTITY_IS_DELETED
      ) {
        failed.add(result);
      }
    }
    ErrorCodes.keepFailed('Clearing an old send', failed);
  }

  /** A destination's thing sent in a season, as failedLast tells them apart. */
  private static String keyOf(Id seasonId, String destination, String what) {
    return (seasonId + '|' + destination + '|' + what).toLowerCase();
  }
}
