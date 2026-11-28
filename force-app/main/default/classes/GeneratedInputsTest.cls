/**
 * What Generate and Rebuild build from (GeneratedInputs): each activity with its When it runs, so
 * the engine never places it in a box unticked (ADR 0031 piece A), and who leads it, so Generated
 * Schedule's Why list and its Print and Excel menus know each activity's leaders (piece B);
 * and every field and child the setup screen reads for an activity or place, from the same read
 * (one field list: #546 and #550 each added a child the engine's own read had missed).
 * Synthetic data only.
 */
@IsTest
private class GeneratedInputsTest {
  @TestSetup
  static void makeCamp() {
    User scheduler = ShoreshTestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      ids = GeneratedTestData.camp();
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  // GEN-3.14: what Generate and Rebuild build from carries When it runs, so the engine never
  // places an activity in a box unticked (live bug: Rebuild put Archery back in its off box).
  @IsTest
  static void theBuildsInputsCarryWhenItRuns() {
    Map<String, Id> ids = KeptCamp.keptIds();
    GeneratedTestData.ids = ids;
    System.runAs(KeptCamp.scheduler(ids)) {
      Database.insert(
        new ActivityOffTime__c(
          Activity__c = ids.get('Soccer'),
          TimeBlock__c = ids.get('Lunch'),
          Day__c = 'Monday'
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      Test.stopTest();
      Activity__c soccer = new Map<Id, Activity__c>(read.activities)
        .get(ids.get('Soccer'));
      Assert.isNotNull(soccer, 'Soccer is among the inputs');
      Assert.areEqual(1, soccer.OffTimes__r.size());
      Assert.areEqual(ids.get('Lunch'), soccer.OffTimes__r[0].TimeBlock__c);
      Assert.areEqual('Monday', soccer.OffTimes__r[0].Day__c);
    }
  }

  // CORE-6.20, PUB-6.13: Generated Schedule checks and prints its week with these inputs, so they
  // carry who leads each activity (live bugs: its Why list never showed a leader in two places at
  // once, and its Print and Excel menus never offered a staff member's week).
  @IsTest
  static void theBuildsInputsCarryWhoLeadsIt() {
    Map<String, Id> ids = KeptCamp.keptIds();
    GeneratedTestData.ids = ids;
    System.runAs(KeptCamp.scheduler(ids)) {
      // Two leaders, in the Staff list's order (Eli first), whatever order they were ticked in.
      StaffMember__c dana = new StaffMember__c(
        Season__c = ids.get('Season'),
        Name = 'Dana',
        SortOrder__c = 2
      );
      StaffMember__c eli = new StaffMember__c(
        Season__c = ids.get('Season'),
        Name = 'Eli',
        SortOrder__c = 1
      );
      Database.insert(
        new List<StaffMember__c>{ dana, eli },
        AccessLevel.USER_MODE
      );
      Database.insert(
        new List<ActivityLeader__c>{
          new ActivityLeader__c(
            Activity__c = ids.get('Soccer'),
            StaffMember__c = dana.Id
          ),
          new ActivityLeader__c(
            Activity__c = ids.get('Soccer'),
            StaffMember__c = eli.Id
          )
        },
        AccessLevel.USER_MODE
      );
      Test.startTest();
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      Test.stopTest();
      Activity__c soccer = new Map<Id, Activity__c>(read.activities)
        .get(ids.get('Soccer'));
      Assert.areEqual(2, soccer.Leaders__r.size());
      Assert.areEqual(eli.Id, soccer.Leaders__r[0].StaffMember__c);
      Assert.areEqual('Eli', soccer.Leaders__r[0].StaffMember__r.Name);
      Assert.areEqual(dana.Id, soccer.Leaders__r[1].StaffMember__c);
      Assert.areEqual('Dana', soccer.Leaders__r[1].StaffMember__r.Name);
    }
  }

  // One field list: the engine's inputs carry every field and child the setup screen's reader
  // (SeasonSetupReader) reads for an activity and a place, with the same values, and who each
  // activity is set up for as the one list the engine reads. A field or child added to the setup
  // read reaches the engine without a second list to remember (#546 and #550 each missed one).
  @IsTest
  static void theBuildsInputsSeeEveryFieldAndChildSetupReads() {
    Map<String, Id> ids = KeptCamp.keptIds();
    GeneratedTestData.ids = ids;
    System.runAs(KeptCamp.scheduler(ids)) {
      giveSwimEveryChild(ids);
      Test.startTest();
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      List<Activity__c> setupActivities = SeasonSetupReader.activitiesOf(
        ids.get('Season')
      );
      List<Location__c> setupPlaces = SeasonSetupReader.locationsOf(
        ids.get('Season')
      );
      Test.stopTest();
      assertSeesAll(setupActivities, read.activities);
      assertSeesAll(setupPlaces, read.locations);
      Set<String> setupWho = new Set<String>();
      for (Activity__c activity : setupActivities) {
        for (ActivityEligibility__c row : activity.Eligibilities__r) {
          setupWho.add(whoKey(row));
        }
      }
      Set<String> engineWho = new Set<String>();
      for (ActivityEligibility__c row : read.eligibilities) {
        engineWho.add(whoKey(row));
      }
      Assert.areEqual(setupWho, engineWho);
      Assert.areEqual(setupWho.size(), read.eligibilities.size());
      // Each row names its activity, as the engine reads it.
      Assert.isTrue(
        engineWho.contains(whoKey(ids.get('Swim'), ids.get('Group A'), null)),
        String.valueOf(engineWho)
      );
      Activity__c swim = new Map<Id, Activity__c>(read.activities)
        .get(ids.get('Swim'));
      Assert.areEqual(1, swim.OffTimes__r.size());
      Assert.areEqual(1, swim.Leaders__r.size());
      Assert.isFalse(swim.Eligibilities__r.isEmpty());
    }
  }

  // The season already read in the request (AgentChecks: SeasonSetupReader.read, then
  // GeneratedSetup.withSeason) is what the engine is sent: its activities and places are not read
  // again.
  @IsTest
  static void theBuildsInputsUseTheSeasonAlreadyRead() {
    Map<String, Id> ids = KeptCamp.keptIds();
    GeneratedTestData.ids = ids;
    System.runAs(KeptCamp.scheduler(ids)) {
      Test.startTest();
      SeasonSetupReader.SeasonSetup season = SeasonSetupReader.read(
        ids.get('Season')
      );
      GeneratedSetup setup = new GeneratedSetup(
          ids.get('Main'),
          ids.get('Week 1')
        )
        .withSeason(season);
      GeneratedInputs.Inputs read = GeneratedInputs.read(
        setup,
        new List<ScheduleDays.DayGrid>()
      );
      Test.stopTest();
      Assert.isTrue(
        read.activities === season.activities,
        'The engine is sent the activities setup read'
      );
      Assert.isTrue(
        read.locations === season.locations,
        'The engine is sent the places setup read'
      );
      Assert.isFalse(read.eligibilities.isEmpty());
    }
  }

  /** Swim with its notes, a box unticked under When it runs and a leader (it has who already). */
  private static void giveSwimEveryChild(Map<String, Id> ids) {
    Database.update(
      new Activity__c(
        Id = ids.get('Swim'),
        Notes__c = 'Towels from the lodge.',
        FormerNames__c = 'Swimming'
      ),
      AccessLevel.USER_MODE
    );
    Database.insert(
      new ActivityOffTime__c(
        Activity__c = ids.get('Swim'),
        TimeBlock__c = ids.get('Lunch'),
        Day__c = 'Monday'
      ),
      AccessLevel.USER_MODE
    );
    StaffMember__c dana = new StaffMember__c(
      Season__c = ids.get('Season'),
      Name = 'Dana',
      SortOrder__c = 1
    );
    Database.insert(dana, AccessLevel.USER_MODE);
    Database.insert(
      new ActivityLeader__c(
        Activity__c = ids.get('Swim'),
        StaffMember__c = dana.Id
      ),
      AccessLevel.USER_MODE
    );
  }

  /**
   * Each record setup read is among those the engine is sent, with every field and child setup
   * read for it, the same values and as many child rows.
   */
  private static void assertSeesAll(
    List<SObject> setupRead,
    List<SObject> engineRead
  ) {
    Map<Id, SObject> sent = new Map<Id, SObject>(engineRead);
    Assert.areEqual(setupRead.size(), sent.size());
    for (SObject record : setupRead) {
      SObject seen = sent.get(record.Id);
      Assert.isNotNull(seen, record.Id + ' is sent to the engine');
      Map<String, Object> theirs = seen.getPopulatedFieldsAsMap();
      Map<String, Object> setups = record.getPopulatedFieldsAsMap();
      for (String field : setups.keySet()) {
        Assert.isTrue(
          theirs.containsKey(field),
          record.Id + ': the engine is not sent ' + field
        );
        Object value = setups.get(field);
        if (value instanceof List<SObject>) {
          Assert.areEqual(
            ((List<SObject>) value).size(),
            ((List<SObject>) theirs.get(field)).size(),
            record.Id + ': ' + field
          );
        } else {
          Assert.areEqual(value, theirs.get(field), record.Id + ': ' + field);
        }
      }
    }
  }

  private static String whoKey(ActivityEligibility__c row) {
    return whoKey(row.Activity__c, row.Group__c, row.Division__c);
  }

  private static String whoKey(Id activityId, Id groupId, Id divisionId) {
    return activityId + '|' + groupId + '|' + divisionId;
  }
}
