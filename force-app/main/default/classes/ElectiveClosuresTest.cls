/**
 * Which of a set's activities are closed in a week (ELECT-4.13; CLOSE-4.2, 4.4): the activity's
 * own week mark or its place's, in that week only; and a closed one is offered at no time. Names and
 * numbers are made up.
 */
@IsTest
private class ElectiveClosuresTest {
  private static Offering__c offeringOf(Id activityId, Id placeId) {
    return new Offering__c(
      Activity__c = activityId,
      Activity__r = new Activity__c(Id = activityId, Location__c = placeId)
    );
  }

  @IsTest
  static void anActivityOrItsPlaceClosedThatWeekIsClosedAndNoOtherWeek() {
    TestData.fullSeason(TestData.camp('Camp Willow').Id);
    Map<String, Id> ids = TestData.lastSeasonIds;
    ids.putAll(TestData.placesAndActivities(ids.get('Season')));
    Id week = ids.get('Week 1');
    Database.insert(
      new List<WeekException__c>{
        new WeekException__c(Week__c = week, Activity__c = ids.get('Swim')),
        new WeekException__c(Week__c = week, Location__c = ids.get('Gym'))
      },
      AccessLevel.SYSTEM_MODE
    );
    List<Offering__c> offerings = new List<Offering__c>{
      offeringOf(ids.get('Swim'), ids.get('Pool')),
      offeringOf(ids.get('Soccer'), ids.get('Field A')),
      offeringOf(ids.get('Gym games'), ids.get('Gym'))
    };
    Test.startTest();
    Set<Id> closed = ElectiveClosures.activitiesClosed(week, offerings);
    Test.stopTest();
    Assert.areEqual(
      new Set<Id>{ ids.get('Swim'), ids.get('Gym games') },
      closed,
      'Swim is closed itself, Gym games by its place; Soccer is open'
    );
    Assert.isTrue(
      ElectiveClosures.activitiesClosed(ids.get('Week 2'), offerings).isEmpty(),
      'a closure on another week does not close this one'
    );
    Assert.isTrue(ElectiveClosures.activitiesClosed(null, offerings).isEmpty());
  }

  /** An activity's Id that is not in the database, with its real key prefix. */
  private static Id madeUp(Integer n) {
    return Id.valueOf(
      Activity__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + String.valueOf(n).leftPad(12, '0')
    );
  }

  @IsTest
  static void aClosedActivityIsOfferedAtNoTime() {
    Id swim = madeUp(1);
    Id soccer = madeUp(2);
    ElectivePeriod at = new ElectivePeriod();
    at.day = Date.newInstance(2026, 6, 29);
    at.blockId = 'b1';
    ElectiveOpenness open = new ElectiveOpenness(
      new List<ActivityEligibility__c>(),
      new Set<Id>{ swim }
    );
    Assert.isFalse(open.openAt(swim, at), 'closed');
    Assert.isTrue(open.openAt(soccer, at), 'open');
    Assert.isTrue(
      new ElectiveOpenness(new List<ActivityEligibility__c>()).openAt(swim, at),
      'with nothing closed it is as it was'
    );
  }
}
