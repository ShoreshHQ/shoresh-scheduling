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
    if (weekId == null || offerings == null || offerings.isEmpty()) {
      return result;
    }
    Set<Id> activityIds = new Set<Id>();
    Set<Id> placeIds = new Set<Id>();
    for (Offering__c offering : offerings) {
      activityIds.add(offering.Activity__c);
      if (offering.Activity__r?.Location__c != null) {
        placeIds.add(offering.Activity__r.Location__c);
      }
    }
    Set<Id> closedActivities = new Set<Id>();
    Set<Id> closedPlaces = new Set<Id>();
    for (WeekException__c mark : [
      SELECT Activity__c, Location__c
      FROM WeekException__c
      WHERE
        Week__c = :weekId
        AND (Activity__c IN :activityIds
        OR Location__c IN :placeIds)
      WITH USER_MODE
    ]) {
      if (mark.Activity__c != null) {
        closedActivities.add(mark.Activity__c);
      }
      if (mark.Location__c != null) {
        closedPlaces.add(mark.Location__c);
      }
    }
    for (Offering__c offering : offerings) {
      if (
        closedActivities.contains(offering.Activity__c) ||
        closedPlaces.contains(offering.Activity__r?.Location__c)
      ) {
        result.add(offering.Activity__c);
      }
    }
    return result;
  }
}
