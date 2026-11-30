/**
 * The season an AI request asked for, for an answer refused before it found one (API-1.108):
 * OutgoingRows.answered and said use it when the request hadn't looked its season up yet.
 */
public with sharing class SeasonAsked {
  // The season a change's body named, once the runner read the body (AgentRequest): the body is
  // never read a second time for it, a large camp's 12,000 seats with it (CORE-6.22).
  private static String named;
  private static Boolean bodyRead = false;

  /** The body the runner read, for the season it names. */
  public static void bodyIs(Map<String, Object> body) {
    Object season = body.get('season');
    named = season instanceof String ? (String) season : null;
    bodyRead = true;
  }

  /** A new request: no body read yet. */
  public static void forget() {
    named = null;
    bodyRead = false;
  }

  /**
   * The season this request asked for, when it was refused before finding it: the one named, if
   * it is there, or the one the screens open on. Null when it can't be told (API-1.108).
   */
  public static Season__c found() {
    RestRequest request = RestContext.request;
    if (request == null) {
      return null;
    }
    try {
      return OutgoingRows.seasonCalled(nameAsked(request));
    } catch (Exception e) {
      return null; // no season can be said: the answer stands without one
    }
  }

  /** The season's name the request gave: in its web address, or in its body (read once). */
  private static String nameAsked(RestRequest request) {
    String name = request.params?.get('season');
    if (name != null) {
      return name;
    }
    if (bodyRead) {
      return named;
    }
    if (request.requestBody == null || request.requestBody.size() == 0) {
      return null;
    }
    Object body = JSON.deserializeUntyped(request.requestBody.toString());
    Object season = body instanceof Map<String, Object>
      ? ((Map<String, Object>) body).get('season')
      : null;
    return season instanceof String ? (String) season : null;
  }
}
