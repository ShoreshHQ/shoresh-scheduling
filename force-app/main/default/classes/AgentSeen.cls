/**
 * What the AI hands back as seen (CORE-6.26): what it read, for the save to compare with what is
 * there now. Read here alike for every verb, so a seen left out is refused the same way; each verb
 * says in its own words what to send (sayIt). Two kinds:
 * - a ticket (a stamp: the week's revisions, an import's, a run's): read as text, spaces as
 *   AgentFields.text reads them; left out or blank is refused, never read in its place;
 * - a value (a field as it was read: a learned answer, a guess): kept exactly as sent; a value
 *   read empty is still seen, so only one left out is refused.
 */
public with sharing class AgentSeen {
  public static final String FIELD = 'seen';

  /** The ticket sent as seen; refused (sayIt) when left out or blank. */
  public static String ticket(Map<String, Object> body, String sayIt) {
    return ticket(body, FIELD, sayIt);
  }

  /** The ticket sent in field; refused (sayIt) when left out or blank. */
  public static String ticket(
    Map<String, Object> body,
    String field,
    String sayIt
  ) {
    String seen = AgentFields.text(body, field);
    if (String.isBlank(seen)) {
      throw new SchedulingException(sayIt);
    }
    return seen;
  }

  /** The value sent as seen, exactly as sent; refused (sayIt) only when left out. */
  public static String value(Map<String, Object> body, String sayIt) {
    Object sent = body.get(FIELD);
    if (sent == null) {
      throw new SchedulingException(sayIt);
    }
    return String.valueOf(sent);
  }
}
