/**
 * The shared "Same location?" examples (staticresources/ShoreshRuleExamples.json,
 * sameLocationKept), which Camp Setup's question must also pass (c/shoreshSameLocation): the AI's
 * read_same_locations says Camp Setup would keep the place the question starts on. Synthetic camp.
 */
@IsTest
private class SameLocationExamplesTest {
  private static List<Object> cases() {
    String ours = ShoreshSchema.namespace();
    StaticResource found = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'ShoreshRuleExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    return (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(
        found.Body.toString()
      ))
      .get('sameLocationKept');
  }

  /** read_same_locations' answer for the name, as an AI gets it. */
  private static String read(String seasonName, String name) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'GET';
    RestContext.request.addParameter('season', seasonName);
    RestContext.request.addParameter('name', name);
    RestContext.response = new RestResponse();
    AgentAskFirstTestCalls.answer(new AgentSameLocations());
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    Assert.areEqual(
      200,
      RestContext.response.statusCode,
      String.valueOf(answer.get('message'))
    );
    return (String) answer.get('message');
  }

  // API-1.178
  @IsTest
  static void theAiSaysCampSetupWouldKeepThePlaceTheQuestionStartsOn() {
    List<Object> cases = cases();
    Assert.isFalse(cases.isEmpty());
    User scheduler = ShoreshTestData.scheduler();
    System.runAs(scheduler) {
      Camp__c camp = ShoreshTestData.camp('Test Camp');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      // Each example's places, in the Locations table's order, and the activities there.
      List<Location__c> places = new List<Location__c>();
      List<Integer> activities = new List<Integer>();
      for (Object each : cases) {
        for (
          Object at : (List<Object>) ((Map<String, Object>) each).get('places')
        ) {
          Map<String, Object> place = (Map<String, Object>) at;
          places.add(
            new Location__c(
              Season__c = season.Id,
              Name = (String) place.get('name'),
              GroupsThatFit__c = (Decimal) place.get('fits'),
              SortOrder__c = places.size() + 1
            )
          );
          activities.add((Integer) place.get('activities'));
        }
      }
      Database.insert(places, AccessLevel.SYSTEM_MODE);
      List<Activity__c> held = new List<Activity__c>();
      for (Integer i = 0; i < places.size(); i++) {
        for (Integer n = 0; n < activities[i]; n++) {
          held.add(
            ShoreshTestData.activity(
              season.Id,
              'Activity ' + (held.size() + 1),
              places[i].Id
            )
          );
        }
      }
      Database.insert(held, AccessLevel.SYSTEM_MODE);
      Test.startTest();
      for (Object each : cases) {
        Map<String, Object> example = (Map<String, Object>) each;
        Map<String, Object> first = (Map<String, Object>) ((List<Object>) example.get(
          'places'
        ))[0];
        String said = read(season.Name, (String) first.get('name'));
        Assert.isTrue(
          said.contains(
            'Camp Setup would keep "' + (String) example.get('kept') + '"'
          ),
          (String) example.get('name') + ': ' + said
        );
      }
      Test.stopTest();
    }
  }
}
