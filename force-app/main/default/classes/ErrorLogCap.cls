/**
 * The most Error Logs one person keeps in an hour (docs/protocol/api.md API-1.166, CORE-6.15), so a
 * loop of made-up support codes can't fill the camp's storage or use up its hourly event
 * allowance. Checked before an event is sent (ErrorCodes.kept: a request counts once) and again as
 * logs are written (ErrorCodes.write), for events one person sent at once.
 *
 * System mode: it counts only people's own logs and reads no record's contents, and the count must
 * hold for someone who can't read the log (a connection's own problems) and for the trigger, run
 * by the Automated Process user (reviewer notes, system mode row 3: Shoresh's own logs).
 */
public with sharing class ErrorLogCap {
  public static final Integer MOST_AN_HOUR = 50;
  // This person's logs in the last hour, read once a request, and those sent since in it (a
  // request is one person's; a test may act as several in turn).
  private static Id countedFor;
  private static Integer keptLastHour;
  private static Integer sentThisRequest = 0;

  /** Whether the running person may keep one more log this hour. */
  public static Boolean roomForOneMore() {
    Id person = UserInfo.getUserId();
    if (countedFor != person) {
      // A request with no query left can't count, so keeps nothing (never stops the request).
      if (Limits.getQueries() >= Limits.getLimitQueries()) {
        return false;
      }
      countedFor = person;
      sentThisRequest = 0;
      keptLastHour = lastHour(new Set<Id>{ person }).get(person);
    }
    return keptLastHour + sentThisRequest < MOST_AN_HOUR;
  }

  /** One more log sent to be kept for the running person in this request. */
  public static void sent() {
    sentThisRequest++;
  }

  /** How many more logs each of these people may keep this hour (none below zero). */
  public static Map<Id, Integer> roomFor(Set<Id> people) {
    Map<Id, Integer> room = new Map<Id, Integer>();
    Map<Id, Integer> kept = lastHour(people);
    for (Id person : people) {
      room.put(person, Math.max(0, MOST_AN_HOUR - kept.get(person)));
    }
    return room;
  }

  /** Each person's logs in the last hour, 0 for one with none. */
  private static Map<Id, Integer> lastHour(Set<Id> people) {
    Map<Id, Integer> kept = new Map<Id, Integer>();
    for (Id person : people) {
      kept.put(person, 0);
    }
    Datetime since = Datetime.now().addHours(-1);
    for (AggregateResult each : [
      SELECT Person__c person, COUNT(Id) logs
      FROM ErrorLog__c
      WHERE Person__c IN :people AND CreatedDate >= :since
      WITH SYSTEM_MODE
      GROUP BY Person__c
    ]) {
      kept.put((Id) each.get('person'), (Integer) each.get('logs'));
    }
    return kept;
  }
}
