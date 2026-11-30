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
  // Seasons looked at in one go (the most whose edit access one read can ask).
  private static final Integer MOST_SEASONS = 200;

  /**
   * As new sends are kept (SendLog's job, never its finalizer): sends older than 90 days cleared
   * in every season the sender may edit, except each season's newest SendLog.MOST_SHOWN (all
   * Settings reads, so it shows the same) and each destination's last of each thing (API-6.10).
   * At most mostCleared in one go; the rest go with the next send. In system mode, as the sends
   * are kept (Shoresh's own log: nobody is granted delete on it, so no person can remove one); the
   * class's sharing still applies. A problem clearing is kept for support and never undoes or
   * hides the sends just kept; with too little of this go's reading allowance left, nothing is
   * cleared this time.
   */
  public static void clear() {
    try {
      if (
        Limits.getLimitQueryRows() - Limits.getQueryRows() <
        MOST_RECENT_READ + MOST_OLD_READ + 2 * MOST_SEASONS ||
        Limits.getLimitQueries() - Limits.getQueries() < 4
      ) {
        return;
      }
      Set<Id> seasons = editableSeasons();
      if (!seasons.isEmpty()) {
        remove(oldOf(seasons));
      }
    } catch (Exception e) {
      ErrorCodes.keep(ErrorCodes.detailOf(e));
    }
  }

  /** The seasons the sender sees and may edit (the platform's own answer, as ImportLog asks). */
  private static Set<Id> editableSeasons() {
    Map<Id, Season__c> seen = new Map<Id, Season__c>(
      [
        SELECT Id
        FROM Season__c
        WITH USER_MODE
        ORDER BY CreatedDate, Id
        LIMIT :MOST_SEASONS
      ]
    );
    Set<Id> editable = new Set<Id>();
    if (seen.isEmpty()) {
      return editable;
    }
    for (UserRecordAccess access : [
      SELECT RecordId, HasEditAccess
      FROM UserRecordAccess
      WHERE UserId = :UserInfo.getUserId() AND RecordId IN :seen.keySet()
      WITH SYSTEM_MODE
    ]) {
      if (access.HasEditAccess) {
        editable.add(access.RecordId);
      }
    }
    return editable;
  }

  /** Each season's sends since the cutoff: how many, and each destination and thing among them. */
  private class RecentSends {
    public Map<Id, Integer> ahead = new Map<Id, Integer>();
    public Set<String> later = new Set<String>();
    public Boolean whole = true;
  }

  /** The seasons' sends since the cutoff, read whole if they fit. */
  private static RecentSends recentOf(Set<Id> seasons, Datetime cutoff) {
    RecentSends recent = new RecentSends();
    Integer read = 0;
    for (Send__c send : [
      SELECT Season__c, System__c, What__c
      FROM Send__c
      WHERE Season__c IN :seasons AND CreatedDate >= :cutoff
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
   * The seasons' sends older than 90 days, at most mostCleared, that are past their season's
   * newest SendLog.MOST_SHOWN and that a later send of the same thing to the same place replaces:
   * read newest first, in Settings' own order (failedLast), so the first of each is its last,
   * kept. None when the recent sends were too many to read whole (which are last can't be told).
   */
  private static List<Send__c> oldOf(Set<Id> seasons) {
    Datetime cutoff = Datetime.now().addDays(-DAYS_KEPT);
    RecentSends recent = recentOf(seasons, cutoff);
    List<Send__c> cleared = new List<Send__c>();
    if (!recent.whole) {
      return cleared;
    }
    for (Send__c send : [
      SELECT Id, Season__c, System__c, What__c
      FROM Send__c
      WHERE Season__c IN :seasons AND CreatedDate < :cutoff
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
   * Deletes the old sends. One another send's job cleared first (two sends from one Flow) is no
   * problem; any other refusal is kept for support (one Error Log record a go).
   */
  @TestVisible
  private static void remove(List<Send__c> cleared) {
    if (cleared.isEmpty()) {
      return;
    }
    List<Database.DeleteResult> failed = new List<Database.DeleteResult>();
    for (
      Database.DeleteResult result : Database.delete(
        cleared,
        false,
        AccessLevel.SYSTEM_MODE
      )
    ) {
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
