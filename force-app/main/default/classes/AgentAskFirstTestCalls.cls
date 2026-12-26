/**
 * For tests: an AI action as a person who says yes (API-1.106). The action is sent as given;
 * when Shoresh asks first, the same request is sent again with the confirm it gave, as an AI does
 * after the person says yes. A refusal is left as it came. A change that asks first, sent as a POST
 * without a confirm, answering done without asking fails the test, so one whose preview stops
 * asking can't pass unseen. A GET, or a POST already carrying its confirm, is answered straight
 * away; so is a special schedule's frame, a call that takes nothing away, adding or changing a
 * setup record, which asks only for a fixed activity over a recurring one (API-1.147), and an
 * update to match setup or a special schedule's import, which ask only when they replace the
 * person's hand work, and putting a special day on a day, which asks only when it replaces
 * another special day there (API-1.74). Asked and said yes to at once, with nothing changed
 * between, the yes must be done: one refused then fails the test, as that refusal had to come
 * instead of the question (API-1.181).
 */
@IsTest
public class AgentAskFirstTestCalls {
  // The words of the question confirmUntried worked out, as its answer's preview part.
  public static String untriedPreview;

  public static void answer(Object door) {
    if (door instanceof AgentRequest.Read) {
      AgentRequest.answer((AgentRequest.Read) door);
      return;
    }
    AgentRequest.Change action = (AgentRequest.Change) door;
    Blob sent = RestContext.request.requestBody;
    AgentRequest.answer(action);
    String confirm = confirmIn(RestContext.response);
    if (confirm == null) {
      Assert.isFalse(
        RestContext.response.statusCode == 200 && mustAsk(action, sent),
        'Done without asking first: ' +
        RestContext.response.responseBody?.toString()
      );
      return;
    }
    Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(
      sent.toString()
    );
    body.put(AgentAskFirst.FIELD, confirm);
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentRequest.answer(action);
    // API-1.181: nothing changed between the question and this yes, so a refusal now is one the
    // question could have known: it must have been said instead of asking.
    Assert.areEqual(
      200,
      RestContext.response.statusCode,
      'Asked first, then refused at the yes: ' +
      RestContext.response.responseBody?.toString()
    );
  }

  /** One request to a door, answered as a person who says yes; [status, sentence]. */
  public static List<Object> ask(
    Object door,
    String method,
    Map<String, Object> body
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = method;
    if (method == 'GET') {
      for (String key : body.keySet()) {
        RestContext.request.addParameter(key, String.valueOf(body.get(key)));
      }
    } else {
      RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    }
    RestContext.response = new RestResponse();
    answer(door);
    Map<String, Object> said = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      said.get('message')
    };
  }

  /** A change that asks first, sent as a POST without a confirm: it must ask, not answer done. */
  private static Boolean mustAsk(AgentRequest.Change action, Blob sent) {
    return action instanceof AgentAskFirst.Preview &&
      !(action instanceof AgentSpecialFrame) &&
      !(action instanceof AgentAddSetup) &&
      !(action instanceof AgentChangeSetup) &&
      !(action instanceof AgentUpdateToMatch) &&
      !(action instanceof AgentImportSpecialSchedule) &&
      !(action instanceof AgentSpecialDay) &&
      RestContext.request.httpMethod == 'POST' &&
      sent != null &&
      sent.size() > 0 &&
      !((Map<String, Object>) JSON.deserializeUntyped(sent.toString()))
        .containsKey(AgentAskFirst.FIELD);
  }

  /**
   * The confirm Shoresh's preview gives for this POST, asked on its own: a test reads
   * Limits.getQueries() after it, so the yes request is counted alone, as it is in its own request
   * for real.
   */
  public static String confirmFor(
    AgentRequest.Change action,
    Map<String, Object> body
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentRequest.answer(action);
    return confirmIn(RestContext.response);
  }

  /**
   * The confirm the question gives for this POST, worked out as the runner does (the body as it
   * reads it, the preview's words, the ticket) without the try before asking (API-1.181): for a
   * test whose yes alone fills what its limits hold, where the try would be the yes's work twice.
   * The try itself is pinned by AgentAskFirstTest and every answer() above.
   */
  public static String confirmUntried(
    AgentRequest.Change action,
    Map<String, Object> body
  ) {
    return confirmUntried(action, body, null);
  }

  /** The same, for a request sent to this web address (the ticket binds it). */
  public static String confirmUntried(
    AgentRequest.Change action,
    Map<String, Object> body,
    String address
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = address;
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    Map<String, Object> sent = action instanceof AgentRequest.ReadsItsOwnBody
      ? ((AgentRequest.ReadsItsOwnBody) action).sent()
      : AgentFields.sent();
    SeasonAsked.bodyIs(sent);
    AgentAskFirst.taken(sent);
    String digest = AgentRequestInOrder.digestOf(sent);
    untriedPreview = ((AgentAskFirst.Preview) action).preview(sent);
    return AgentAskFirst.ticketFor(untriedPreview, digest);
  }

  /** The confirm Shoresh's ask-first answer gave (its own part), or null when it didn't ask. */
  public static String confirmIn(RestResponse response) {
    if (response.statusCode != 200 || response.responseBody == null) {
      return null;
    }
    return (String) ((Map<String, Object>) JSON.deserializeUntyped(
        response.responseBody.toString()
      ))
      .get('confirm');
  }
}
