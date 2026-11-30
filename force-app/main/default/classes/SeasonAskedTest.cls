/**
 * The season an AI change's refusal says (docs/protocol/api.md API-1.108; SeasonAsked), through the
 * web address: named in a body the runner read, it is taken from the fields read, never by
 * reading the body again (CORE-6.22); a body refused before it was read is read for it; a body
 * that can't be read says none; an empty one, the season the screens open on. On
 * AgentElectivesTestData's synthetic camp. Each request is a test of its own: the season a
 * request found is kept for its answer.
 */
@IsTest
private class SeasonAskedTest {
  /** One AI POST to /v1/assign_elective_seats with this body as sent: its answer and status. */
  private static Map<String, Object> posted(String body) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/assign_elective_seats';
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(body);
    RestContext.response = new RestResponse();
    AgentAssignElectiveSeats.post();
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answer.put('status', RestContext.response.statusCode);
    return answer;
  }

  private static String seasonName() {
    return (String) AgentElectivesTestData.asked(new Map<String, Object>())
      .get('season');
  }

  // API-1.108, CORE-6.22: a body read, then refused (a field Shoresh doesn't know): the season it
  // named is said, taken from the fields read.
  @IsTest
  static void aRefusalAfterTheBodyWasReadSaysItsSeason() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      String body = JSON.serialize(
        AgentElectivesTestData.asked(
          new Map<String, Object>{ 'colour' => 'blue' }
        )
      );
      Test.startTest();
      Map<String, Object> answer = posted(body);
      Test.stopTest();
      Assert.areEqual(400, answer.get('status'), String.valueOf(answer));
      Assert.areEqual(seasonName(), answer.get('season'));
    }
  }

  // API-1.108: a body refused before it was read (from someone who can't change schedules) is
  // read for its season, and says none it can't see.
  @IsTest
  static void aRefusalBeforeTheBodyWasReadReadsItForItsSeason() {
    String body;
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      body = JSON.serialize(
        AgentElectivesTestData.asked(new Map<String, Object>())
      );
    }
    System.runAs(ShoreshTestData.outsider()) {
      Test.startTest();
      Map<String, Object> answer = posted(body);
      Test.stopTest();
      Assert.areNotEqual(200, answer.get('status'), String.valueOf(answer));
      Assert.isFalse(
        answer.containsKey('season'),
        'A season the person can\'t see is never said'
      );
    }
  }

  // API-1.108: a body that isn't JSON says no season.
  @IsTest
  static void aBodyThatCantBeReadSaysNoSeason() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      Test.startTest();
      Map<String, Object> answer = posted('{"season": "Summer');
      Test.stopTest();
      Assert.areEqual(400, answer.get('status'), String.valueOf(answer));
      Assert.isFalse(answer.containsKey('season'), String.valueOf(answer));
    }
  }

  // API-1.108: an empty body names no season, so the season the screens open on is said.
  @IsTest
  static void anEmptyBodySaysTheSeasonTheScreensOpenOn() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      Test.startTest();
      Map<String, Object> answer = posted('');
      Test.stopTest();
      Assert.areEqual(400, answer.get('status'), String.valueOf(answer));
      Assert.areEqual(seasonName(), answer.get('season'));
    }
  }
}
