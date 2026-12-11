/**
 * Undo of the weeks following a program's days (SeasonWeeksFollow, repo ADR 0028): each week back
 * on the dates it had, only while it still has the dates the following gave it, which is what the
 * person saw when they pressed Undo (CORE-6.26). With the weeks locked, a week someone else moved
 * or deleted since is refused, nothing put back, saying what it is now.
 */
public with sharing class WeeksPutBack {
  public static void putBack(List<SeasonWeeksFollow.Moved> moved) {
    Map<Id, SeasonWeeksFollow.Moved> byWeek = new Map<Id, SeasonWeeksFollow.Moved>();
    for (
      SeasonWeeksFollow.Moved week : moved == null
        ? new List<SeasonWeeksFollow.Moved>()
        : moved
    ) {
      byWeek.put(week.weekId, week);
    }
    Map<Id, Week__c> now = new Map<Id, Week__c>(
      [
        SELECT Id, Name, StartDate__c, EndDate__c
        FROM Week__c
        WHERE Id IN :byWeek.keySet()
        WITH USER_MODE
        FOR UPDATE
      ]
    );
    List<String> changed = new List<String>();
    List<Week__c> back = new List<Week__c>();
    for (SeasonWeeksFollow.Moved week : byWeek.values()) {
      Week__c held = now.get(week.weekId);
      if (held == null) {
        changed.add('"' + week.name + '" was deleted');
      } else if (!asFollowed(held, week)) {
        changed.add('"' + held.Name + '" now runs ' + runs(held));
      } else {
        back.add(
          new Week__c(
            Id = week.weekId,
            StartDate__c = week.wasStart,
            EndDate__c = week.wasEnd
          )
        );
      }
    }
    if (!changed.isEmpty()) {
      throw new ChangedSinceException(
        'Changed by someone else since you opened it: ' +
          String.join(changed, '; ') +
          '. Nothing was put back.'
      );
    }
    Database.update(back, AccessLevel.USER_MODE);
  }

  /** Still on the dates the following gave it, or already back where it was. */
  private static Boolean asFollowed(
    Week__c held,
    SeasonWeeksFollow.Moved week
  ) {
    Boolean followed =
      held.StartDate__c == week.startDate &&
      held.EndDate__c == week.endDate;
    Boolean back =
      held.StartDate__c == week.wasStart &&
      held.EndDate__c == week.wasEnd;
    return followed || back;
  }

  /** "Mon, Jul 6, 2026 to Fri, Jul 10, 2026". */
  private static String runs(Week__c week) {
    return dateSaid(week.StartDate__c) + ' to ' + dateSaid(week.EndDate__c);
  }

  private static String dateSaid(Date day) {
    return day == null
      ? 'no date'
      : Datetime.newInstance(day, Time.newInstance(12, 0, 0, 0))
          .format('EEE, MMM d, yyyy');
  }
}
