/**
 * Where what is placed on a schedule takes place (electives slice E7; repo ADR 0018 choice 33), for
 * Finalize's double-booking check (ElectivePlaceClashes): an activity, fixed or recurring activity
 * at its place; each elective set's confirmed, open offerings at theirs (as the week editor counts
 * them, ADR 0018 choice 24). Four queries for any number of items, five with a second set, and one
 * more when the week's closures are needed (a closed elective takes no room, ELECT-4.13).
 */
public with sharing class ElectivePlaces {
  private Map<Id, Id> placeOf = new Map<Id, Id>();
  // The elective sets placed, in Id order, and each one's offerings.
  public List<Id> setIds = new List<Id>();
  private Map<Id, List<Offering__c>> offeringsOfSet = new Map<Id, List<Offering__c>>();
  private Map<Id, Offering__c> offerings = new Map<Id, Offering__c>();
  // Who can take them, read with the offerings.
  private List<ActivityEligibility__c> eligibility = new List<ActivityEligibility__c>();
  // The week the run is in, and the activities closed in it (read when first needed).
  private Id weekId;
  private Set<Id> closed;
  private ElectiveOpenness openness;

  /** items: what is placed, each with a record Id; weekId: the run's week. */
  public ElectivePlaces(List<ScheduleGrid.Item> items, Id weekId) {
    this.weekId = weekId;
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
    // One query rooted at the activities: their offerings in these sets, and who can take them.
    for (Activity__c activity : [
      SELECT
        Id,
        Name,
        Location__c,
        (
          SELECT Id, ElectiveSet__c, Activity__c, Proposed__c
          FROM Offerings__r
          WHERE ElectiveSet__c IN :placedSets AND Proposed__c = FALSE
          ORDER BY Id
        ),
        (SELECT Activity__c, Division__c, Group__c FROM Eligibilities__r)
      FROM Activity__c
      WHERE
        Id IN (
          SELECT Activity__c
          FROM Offering__c
          WHERE ElectiveSet__c IN :placedSets AND Proposed__c = FALSE
        )
      WITH USER_MODE
      ORDER BY Name, Id
    ]) {
      for (ActivityEligibility__c row : activity.Eligibilities__r) {
        eligibility.add(row);
      }
      for (Offering__c offering : activity.Offerings__r) {
        offering.Activity__r = activity;
        offerings.put(offering.Id, offering);
        offeringsOfSet.get(offering.ElectiveSet__c).add(offering);
      }
    }
  }

  /** The activities closed in the run's week, asked once, and only when needed. */
  private Set<Id> closedActivities() {
    if (closed == null) {
      closed = ElectiveClosures.activitiesClosed(weekId, offerings.values());
    }
    return closed;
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
      openness = new ElectiveOpenness(eligibility, closedActivities());
    }
    ElectiveTimes times = new ElectiveTimes(state.days.live, setId, groups);
    times.offer(offeringsOfSet.get(setId), openness);
    return times;
  }

  /** The places a set's electives take up: one for each with a place. */
  public List<Id> ofSet(Id setId) {
    List<Id> result = new List<Id>();
    for (Offering__c offering : offeringsOfSet.get(setId)) {
      // A closed elective takes no room at its place (ELECT-4.13).
      if (
        ofOffering(offering.Id) != null &&
        !closedActivities().contains(offering.Activity__c)
      ) {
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
