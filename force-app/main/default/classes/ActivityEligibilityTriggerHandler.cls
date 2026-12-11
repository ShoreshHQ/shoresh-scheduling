/** Who can do an activity: the division or group must belong to the activity's season. */
public with sharing class ActivityEligibilityTriggerHandler {
  // The season of each activity, division and group already read in this request: a large save
  // (Copy season's who-can-do-it rows) comes 200 rows at a time, and each record's season never
  // changes, so each is read once, not once per 200 (CORE-6.22).
  private static Map<Id, Id> seasonOf = new Map<Id, Id>();

  /** Before insert, update and delete: the season check, and who can do it changed (MEMO-8.2). */
  public static void handle(
    List<ActivityEligibility__c> rows,
    List<ActivityEligibility__c> before
  ) {
    beforeSave(rows);
    // Who can do an activity changed is no longer a guess, whoever changed it.
    SetupGuessTriggers.eligibilitiesSaved(rows, before);
  }

  public static void beforeSave(List<ActivityEligibility__c> rows) {
    // A delete (no new rows) is only checked for an archived season (ArchivedSeasons).
    if (rows != null) {
      checkSeasons(rows);
    }
  }

  private static void checkSeasons(List<ActivityEligibility__c> rows) {
    readActivitySeasons(rows);
    readTargetSeasons(rows);
    Set<Id> seasonIds = new Set<Id>();
    for (ActivityEligibility__c row : rows) {
      seasonIds.add(seasonOf.get(row.Activity__c));
    }
    seasonIds.remove(null);
    SetupSeasons.LazyLabels labelsBySeason = SetupSeasons.labelsWhenNeeded(
      seasonIds
    );
    for (ActivityEligibility__c row : rows) {
      Id activitySeason = seasonOf.get(row.Activity__c);
      Id target = row.Division__c != null ? row.Division__c : row.Group__c;
      Id targetSeason = seasonOf.get(target);
      if (
        activitySeason != null &&
        targetSeason != null &&
        targetSeason != activitySeason
      ) {
        row.addError(
          SetupSeasons.otherSeason(
            labelsBySeason.get(activitySeason),
            row.Division__c != null ? 'Division' : 'Group',
            'Activity'
          )
        );
      }
    }
  }

  /** The season of each activity these rows name that isn't read yet. */
  private static void readActivitySeasons(List<ActivityEligibility__c> rows) {
    Set<Id> activityIds = new Set<Id>();
    for (ActivityEligibility__c row : rows) {
      activityIds.add(row.Activity__c);
    }
    activityIds.removeAll(seasonOf.keySet());
    activityIds.remove(null);
    if (activityIds.isEmpty()) {
      return;
    }
    for (Activity__c activity : [
      SELECT Id, Season__c
      FROM Activity__c
      WHERE Id IN :activityIds
      WITH SYSTEM_MODE
    ]) {
      seasonOf.put(activity.Id, activity.Season__c);
    }
  }

  /** The season of each division or group these rows name that isn't read yet. */
  private static void readTargetSeasons(List<ActivityEligibility__c> rows) {
    Set<Id> divisionIds = new Set<Id>();
    Set<Id> groupIds = new Set<Id>();
    for (ActivityEligibility__c row : rows) {
      divisionIds.add(row.Division__c);
      groupIds.add(row.Group__c);
    }
    divisionIds.removeAll(seasonOf.keySet());
    divisionIds.remove(null);
    groupIds.removeAll(seasonOf.keySet());
    groupIds.remove(null);
    if (!divisionIds.isEmpty()) {
      for (Division__c division : [
        SELECT Id, Program__r.Season__c
        FROM Division__c
        WHERE Id IN :divisionIds
        WITH SYSTEM_MODE
      ]) {
        seasonOf.put(division.Id, division.Program__r.Season__c);
      }
    }
    if (!groupIds.isEmpty()) {
      for (Group__c grp : [
        SELECT Id, Division__r.Program__r.Season__c
        FROM Group__c
        WHERE Id IN :groupIds
        WITH SYSTEM_MODE
      ]) {
        seasonOf.put(grp.Id, grp.Division__r.Program__r.Season__c);
      }
    }
  }
}
