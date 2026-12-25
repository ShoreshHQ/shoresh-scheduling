/**
 * Where what is placed on a schedule takes place (electives slice E7; repo ADR 0018 choice 33), for
 * Finalize's double-booking check (ElectivePlaceClashes): an activity, fixed or recurring activity
 * at its place; each elective set's confirmed, open offerings at theirs (as the week editor counts
 * them, ADR 0018 choice 24). Four queries for any number of items, five with a second set.
 */
public with sharing class ElectivePlaces {
  private Map<Id, Id> placeOf = new Map<Id, Id>();
  // The elective sets placed, in Id order, and each one's offerings.
  public List<Id> setIds = new List<Id>();
  private Map<Id, List<Offering__c>> offeringsOfSet = new Map<Id, List<Offering__c>>();
  private Map<Id, Offering__c> offerings = new Map<Id, Offering__c>();
  // Who can take them; read only when a set's times are asked for.
  private ElectiveOpenness openness;

  /** items: what is placed, each with a record Id. */
  public ElectivePlaces(List<ScheduleGrid.Item> items) {
    Map<String, Set<Id>> idsByKind = new Map<String, Set<Id>>{
      'A' => new Set<Id>(),
      'F' => new Set<Id>(),
      'R' => new Set<Id>(),
      ElectiveTimes.ELECTIVE => new Set<Id>()
    };
    for (ScheduleGrid.Item item : items) {
      if (idsByKind.containsKey(item.kind)) {
        idsByKind.get(item.kind).add(Id.valueOf(item.id));
      }
    }
    readPlaces(idsByKind);
    readSets(idsByKind.get(ElectiveTimes.ELECTIVE));
  }

  private void readPlaces(Map<String, Set<Id>> idsByKind) {
    Set<Id> activityIds = idsByKind.get('A');
    Set<Id> fixedIds = idsByKind.get('F');
    Set<Id> recurringIds = idsByKind.get('R');
    for (Activity__c activity : [
      SELECT Id, Location__c
      FROM Activity__c
      WHERE Id IN :activityIds
      WITH USER_MODE
    ]) {
      placeOf.put(activity.Id, activity.Location__c);
    }
    for (FixedActivity__c fixed : [
      SELECT Id, Location__c
      FROM FixedActivity__c
      WHERE Id IN :fixedIds
      WITH USER_MODE
    ]) {
      placeOf.put(fixed.Id, fixed.Location__c);
    }
    for (RecurringActivity__c recurring : [
      SELECT Id, Location__c
      FROM RecurringActivity__c
      WHERE Id IN :recurringIds
      WITH USER_MODE
    ]) {
      placeOf.put(recurring.Id, recurring.Location__c);
    }
  }

  /**
   * A confirmed offering's place counts for its set, whatever its seats: 0 or blank seats don't
   * close it (Greg, 2026-10-26: the seat run uses no limit and says so).
   */
  private void readSets(Set<Id> placedSets) {
    setIds.addAll(placedSets);
    setIds.sort();
    for (Id setId : setIds) {
      offeringsOfSet.put(setId, new List<Offering__c>());
    }
    for (Offering__c offering : [
      SELECT
        Id,
        ElectiveSet__c,
        Activity__c,
        Activity__r.Location__c,
        Proposed__c
      FROM Offering__c
      WHERE ElectiveSet__c IN :placedSets AND Proposed__c = FALSE
      WITH USER_MODE
      ORDER BY ElectiveSet__c, Activity__r.Name, Id
    ]) {
      offerings.put(offering.Id, offering);
      offeringsOfSet.get(offering.ElectiveSet__c).add(offering);
    }
  }

  /**
   * A set's elective times on the run's schedule as it is now, with the offerings each offers
   * (the run's own set's are state.live), for the bunks given.
   */
  public ElectiveTimes timesOf(
    Id setId,
    ElectiveRunState state,
    Map<Id, Group__c> groups
  ) {
    if (openness == null) {
      Set<Id> activityIds = new Set<Id>();
      for (Offering__c offering : offerings.values()) {
        activityIds.add(offering.Activity__c);
      }
      openness = new ElectiveOpenness(
        [
          SELECT Activity__c, Division__c, Group__c
          FROM ActivityEligibility__c
          WHERE Activity__c IN :activityIds
          WITH USER_MODE
        ],
        ElectiveClosures.activitiesClosed(state.run.Week__c, offerings.values())
      );
    }
    ElectiveTimes times = new ElectiveTimes(state.days.live, setId, groups);
    times.offer(offeringsOfSet.get(setId), openness);
    return times;
  }

  /** The places a set's electives take up: one for each with a place. */
  public List<Id> ofSet(Id setId) {
    List<Id> result = new List<Id>();
    for (Offering__c offering : offeringsOfSet.get(setId)) {
      if (ofOffering(offering.Id) != null) {
        result.add(ofOffering(offering.Id));
      }
    }
    return result;
  }

  /** The place an offering's activity takes up; none for one with no place. */
  public Id ofOffering(Id offeringId) {
    return offerings.get(offeringId)?.Activity__r?.Location__c;
  }

  /** The place an item takes up; none when it has no place, or is an elective set (timesOf). */
  public Id of(ScheduleGrid.Item item) {
    return placeOf.get(Id.valueOf(item.id));
  }
}
