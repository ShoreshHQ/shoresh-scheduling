/**
 * One status per kind of failure, from every door (docs/protocol/api.md API-1.177): someone
 * else's change is a conflict (409), Shoresh's or the screen's refusal a refusal (400), and a
 * failure Shoresh can't explain is said with its support code (500), whether the door says it in
 * its own words (AgentRefusal.wrapped) or lets it reach the runner as it is. Stand-in doors, as
 * a scheduler.
 */
@IsTest
private class AgentRefusalTest {
  /** A failure that is neither Shoresh's refusal nor a conflict: Shoresh can't explain it. */
  private class OddException extends Exception {
  }

  /** A door whose save fails with failure; wrapping, it says it in its own words first. */
  private class Saves implements AgentRequest.Change {
    private final Exception failure;
    private final Boolean wrapping;
    Saves(Exception failure, Boolean wrapping) {
      this.failure = failure;
      this.wrapping = wrapping;
    }
    public Set<String> fields() {
      return new Set<String>();
    }
    public String run(Map<String, Object> body) {
      try {
        throw failure;
      } catch (Exception e) {
        if (wrapping) {
          throw AgentRefusal.wrapped('"Archery" not saved. ', e);
        }
        throw e;
      }
    }
  }

  private static List<Object> post(Saves door) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf('{}');
    RestContext.response = new RestResponse();
    AgentRequest.answer(door);
    return new List<Object>{
      RestContext.response.statusCode,
      ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('message')
    };
  }

  // API-1.177
  @IsTest
  static void aFailureHasOneStatusFromEveryDoor() {
    System.runAs(ShoreshTestData.scheduler()) {
      Exception since = new ChangedSinceException(
        'Someone else changed this schedule since you opened it.'
      );
      Exception refusal = new ShoreshException('That name is taken.');
      Exception unknown = new OddException('A platform failure');
      // The platform's own failure Shoresh has plain words for: a refusal, from every door.
      Exception busy = new QueryException(
        'Record Currently Unavailable: another save holds it'
      );
      Test.startTest();
      List<Object> sinceAsIs = post(new Saves(since, false));
      List<Object> sinceWrapped = post(new Saves(since, true));
      List<Object> refusalAsIs = post(new Saves(refusal, false));
      List<Object> refusalWrapped = post(new Saves(refusal, true));
      List<Object> unknownAsIs = post(new Saves(unknown, false));
      List<Object> unknownWrapped = post(new Saves(unknown, true));
      List<Object> busyAsIs = post(new Saves(busy, false));
      List<Object> busyWrapped = post(new Saves(busy, true));
      Test.stopTest();

      Assert.areEqual(409, sinceAsIs[0]);
      Assert.areEqual(409, sinceWrapped[0]);
      Assert.areEqual(
        '"Archery" not saved. Someone else changed this schedule since you opened it.',
        sinceWrapped[1]
      );
      Assert.areEqual(400, refusalAsIs[0]);
      Assert.areEqual(400, refusalWrapped[0]);
      Assert.areEqual(
        '"Archery" not saved. That name is taken.',
        refusalWrapped[1]
      );
      Assert.areEqual(500, unknownAsIs[0]);
      Assert.areEqual(500, unknownWrapped[0]);
      String wrapped = (String) unknownWrapped[1];
      Assert.isTrue(
        wrapped.startsWith('"Archery" not saved. Shoresh couldn\'t tell why.'),
        wrapped
      );
      Assert.isTrue(
        wrapped.countMatches('For support') <= 1,
        'At most one support code: ' + wrapped
      );
      Assert.isFalse(wrapped.contains('A platform failure'), wrapped);
      Assert.areEqual(400, busyAsIs[0], String.valueOf(busyAsIs[1]));
      Assert.areEqual(400, busyWrapped[0], String.valueOf(busyWrapped[1]));
      Assert.areEqual(
        '"Archery" not saved. ' + String.valueOf(busyAsIs[1]),
        busyWrapped[1]
      );
      // An AI's conflict is the same kind as a screen's.
      Assert.isInstanceOfType(
        new AgentWeeks.ConflictException('x'),
        ChangedSinceException.class
      );
    }
  }
}
