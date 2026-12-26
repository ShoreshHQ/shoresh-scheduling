/**
 * Which of an elective set's activities are closed in a week (ELECT-4.13; CLOSE-4.2, 4.4): the
 * activity's own week mark, or its place's. A closed offering is offered at no time, so Assign never
 * seats there, Move to doesn't list it, and a seat saved in it is refused (ElectiveOpenness).
 * One query for any number of offerings.
 */
public with sharing class ElectiveClosures {
  /** The activities of these offerings (Activity__c, Activity__r.Location__c) closed in the week. */
  public static Set<Id> activitiesClosed(
    Id weekId,
    List<Offering__c> offerings
  ) {
    Set<Id> result = new Set<Id>();
    if (weekId == null || offerings.isEmpty()) {
      return result;
    }
    Set<Id> activityIds = new Set<Id>();
    Set<Id> placeIds = new Set<Id>();
    for (Offering__c offering : offerings) {
      activityIds.add(offering.Activity__c);
      placeIds.add(placeOf(offering));
    }
    placeIds.remove(null);
    Marks marks = new Marks(weekId, activityIds, placeIds);
    for (Offering__c offering : offerings) {
      if (marks.closes(offering)) {
        result.add(offering.Activity__c);
      }
    }
    return result;
  }

  /** The confirmed offerings (not proposed ones) whose activity is in the closed set. */
  public static Set<Id> offeringsClosed(
    List<Offering__c> offerings,
    Set<Id> closedActivities
  ) {
    Set<Id> result = new Set<Id>();
    for (Offering__c offering : offerings) {
      if (
        offering.Proposed__c != true &&
        closedActivities.contains(offering.Activity__c)
      ) {
        result.add(offering.Id);
      }
    }
    return result;
  }

  /** Whether any seat of the run is in one of these offerings. */
  public static Boolean seatedIn(Id runId, Set<Id> offeringIds) {
    return !offeringIds.isEmpty() &&
      [
        SELECT COUNT()
        FROM Assignment__c
        WHERE ElectiveRun__c = :runId AND Offering__c IN :offeringIds
        WITH USER_MODE
        LIMIT 1
      ] > 0;
  }

  private static Id placeOf(Offering__c offering) {
    return offering.Activity__r?.Location__c;
  }

  /** The week's marks that close an activity or a place, one query for any number of offerings. */
  private with sharing class Marks {
    private Set<Id> activities = new Set<Id>();
    private Set<Id> places = new Set<Id>();

    public Marks(Id weekId, Set<Id> activityIds, Set<Id> placeIds) {
      for (WeekException__c mark : [
        SELECT Activity__c, Location__c
        FROM WeekException__c
        WHERE
          Week__c = :weekId
          AND (Activity__c IN :activityIds
          OR Location__c IN :placeIds)
        WITH USER_MODE
      ]) {
        activities.add(mark.Activity__c);
        places.add(mark.Location__c);
      }
      activities.remove(null);
      places.remove(null);
    }

    private Boolean closes(Offering__c offering) {
      return activities.contains(offering.Activity__c) ||
        places.contains(placeOf(offering));
    }
  }
}
