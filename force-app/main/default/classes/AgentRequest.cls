/**
 * One AI request, start to end (docs/protocol/api.md API-1.9, API-1.11, API-1.105, API-1.106,
 * API-1.108, API-1.152): a read (a GET) or a change (a POST) declares the fields it takes; this
 * takes them from the web address or the body, refuses one it doesn't take, lifts out a change's
 * confirm (AgentAskFirst), says the season it used, and shapes a refusal the same way for both.
 * User mode throughout: each request runs as the person, with exactly their access.
 */
public with sharing class AgentRequest {
  /**
   * One read through an agent (a GET): the fields its web address takes, by their plain names, and
   * its answer as a JSON object.
   */
  public interface Read {
    Set<String> fields();
    String run(Map<String, Object> asked);
  }

  /** A read whose answer is one plain sentence, answered as {"message": sentence}. */
  public interface SentenceRead extends Read {
  }

  /**
   * One change through an agent (a POST): the fields its body takes, by their plain names, and
   * its answer when done, one plain sentence. It never sees confirm: the runner lifts it out.
   */
  public interface Change {
    Set<String> fields();
    String run(Map<String, Object> body);
  }

  /**
   * A change that reads its own body (sent), for a request too large to read the usual way: an
   * untyped read of a large camp's 12,000 seats alone takes Salesforce seconds, a typed one a
   * tenth of that (CORE-6.22). It answers the same fields by their plain names, as AgentFields.sent
   * would, and reads anything it can't type the usual way, so it is refused in the same words.
   */
  public interface ReadsItsOwnBody extends Change {
    Map<String, Object> sent();
  }

  /**
   * A change that is about no season (keeping a support code), so its answer is its sentence
   * alone, never naming the season the screens open on (API-1.173).
   */
  public interface SeasonlessChange extends Change {
  }

  /**
   * Runs one change and answers {"message": sentence}: 200 when done, or its refusal (refused),
   * with nothing changed. One that asks first adds its preview and confirm as their own parts
   * (AgentAskFirst.asked). Every change takes the right to change schedules, refused in the same
   * words for every one: one address is one verb (API-1.11), so only a read is a GET.
   */
  public static void answer(Change change) {
    RestResponse response = RestContext.response;
    response.addHeader('Content-Type', 'application/json');
    Savepoint before = Database.setSavepoint();
    String message;
    AgentUndoHeld.forget();
    NotPlacedUnsaid.forget();
    AgentAskFirst.asked = null;
    SeasonAsked.forget();
    AgentRefusal.forAgent = true;
    // A screen's refusal keeps its kind while this request is answered (FailureKind).
    FailureKind.answerStarted();
    try {
      // Nothing runs until the camp accepted Shoresh's terms (API-1.184).
      TermsGate.require();
      if (RestContext.request.httpMethod != 'GET') {
        AgentWeeks.requireScheduler();
      }
      Map<String, Object> body = change instanceof ReadsItsOwnBody
        ? ((ReadsItsOwnBody) change).sent()
        : AgentFields.sent();
      SeasonAsked.bodyIs(body);
      String confirm = change instanceof AgentAskFirst.Preview
        ? AgentAskFirst.taken(body)
        : null;
      AgentFields.requireKnown(body.keySet(), change.fields());
      message = NotPlacedUnsaid.addedTo(
        AgentAskFirst.run(change, body, confirm)
      );
      response.statusCode = 200;
    } catch (Exception e) {
      Database.rollback(before);
      message = refused(e, response);
    } finally {
      AgentRefusal.forAgent = false;
      FailureKind.answerEnded();
    }
    Map<String, Object> answered = AgentUndoHeld.answered(
      change instanceof SeasonlessChange
        ? new Map<String, String>{ 'message' => message }
        : OutgoingRows.answered(message),
      response.statusCode
    );
    for (
      String part : (AgentAskFirst.asked ?? new Map<String, String>()).keySet()
    ) {
      answered.put(part, AgentAskFirst.asked.get(part));
    }
    response.responseBody = Blob.valueOf(JSON.serialize(answered));
  }

  /**
   * Answers one read: a field it doesn't take is refused, naming the ones it does (API-1.152);
   * its answer, or its refusal (refused), says which season it used when it takes one
   * (API-1.108). An AI hears the screen's refusals without their advice (API-1.105).
   */
  public static void answer(Read read) {
    RestResponse response = RestContext.response;
    response.addHeader('Content-Type', 'application/json');
    Boolean seasonal = read.fields().contains('season');
    AgentRefusal.forAgent = true;
    FailureKind.answerStarted();
    try {
      // Nothing runs until the camp accepted Shoresh's terms (API-1.184).
      TermsGate.require();
      String answered = read.run(AgentFields.query(read.fields()));
      if (read instanceof SentenceRead) {
        answered = JSON.serialize(
          new Map<String, String>{ 'message' => answered }
        );
      }
      String out = seasonal ? said(answered) : answered;
      response.responseBody = Blob.valueOf(out);
      // The answer, the season said in it and as sent, held at once (CORE-6.22).
      HeapPeak.note('the answer made');
      response.statusCode = 200;
    } catch (Exception e) {
      String message = refused(e, response);
      response.responseBody = Blob.valueOf(
        JSON.serialize(
          seasonal
            ? OutgoingRows.answered(message)
            : new Map<String, String>{ 'message' => message }
        )
      );
    } finally {
      AgentRefusal.forAgent = false;
      FailureKind.answerEnded();
    }
  }

  /**
   * A refusal's words, its status set by its kind alone, here and nowhere else (API-1.177): 409
   * for someone else's change (ChangedSinceException), 400 for a refusal in Shoresh's or the
   * screen's words, 500 for anything else (in Shoresh's words too, with a support code). A door
   * that says a failure in its own words keeps its kind (AgentRefusal.wrapped).
   */
  private static String refused(Exception given, RestResponse response) {
    Exception e = given instanceof SchedulingException ||
      given instanceof AuraHandledException
      ? given
      : FailureKind.of(given, ScreenErrors.words(given));
    if (e instanceof ChangedSinceException) {
      response.statusCode = 409;
      return e.getMessage();
    }
    if (e instanceof UnexplainedException) {
      response.statusCode = 500;
      return e.getMessage();
    }
    response.statusCode = 400;
    return e.getMessage();
  }

  /**
   * A read's answer (a JSON object, as the read serialized it), saying first which season it
   * used (API-1.108), unless it already says one itself.
   */
  @TestVisible
  private static String said(String answer) {
    Season__c season = OutgoingRows.used ?? SeasonAsked.found();
    if (season == null || saysSeason(answer)) {
      return answer;
    }
    String rest = answer.substring(1).trim();
    return '{"season":' +
      JSON.serialize(season.Name) +
      (rest == '}' ? '' : ',') +
      rest;
  }

  /** Whether the answer has a season of its own at its top level (not one inside it). */
  private static Boolean saysSeason(String answer) {
    JSONParser parser = JSON.createParser(answer);
    parser.nextToken();
    while (parser.nextToken() == JSONToken.FIELD_NAME) {
      if (parser.getText().equals('season')) {
        return true;
      }
      parser.nextToken();
      parser.skipChildren();
    }
    return false;
  }
}
