/**
 * Ask first, enforced by Shoresh (docs/protocol/api.md API-1.106): an AI change that replaces or
 * removes the person's own work, or something for good, is done only with the ticket its own
 * preview gave. Sent without
 * confirm, the change is not made: the answer says in plain words what it would do and hands
 * back the ticket, as parts of their own (asked: preview and confirm), for the AI to show the
 * person and ask. The ticket is the person, the address,
 * what was asked and that preview, so a ticket for another target, another person, or a
 * camp that changed since (its preview reads differently now) is refused with nothing done.
 * Nobody is asked a question whose yes would be refused: that refusal is answered instead
 * (API-1.181), and the yes is checked again when it comes.
 */
public with sharing class AgentAskFirst {
  public static final String FIELD = 'confirm';
  public static final String NOT_YET = 'Nothing has been done yet.';
  // What this request's preview asked, for the answer's own parts (AgentRequest): preview, the
  // words to show the person; confirm, the ticket. Null when it asked nothing.
  public static Map<String, String> asked;
  // What the preview read that the person needn't see (a revision), still part of the ticket.
  private static String state = '';
  // True while a change is tried before asking (API-1.181) and then taken back: no background save
  // is started, no rows are emptied from the Recycle Bin, and a send a camp's Flow makes is skipped.
  // (A rollback does bring emptied rows back: tried in the test org, 2026-12-30.)
  public static Boolean trying = false;

  // The change whose preview this request read, so its run() knows it was asked first.
  private static AgentRequest.Change previewed;

  /**
   * Called first by the run() of every change that asks first: run() alone, with no preview() read
   * before it, refuses and does nothing, so a caller that skipped the question can't make the
   * change unasked (API-1.106). The runner always previews first, so it never meets this.
   */
  public static void requireAsked(AgentRequest.Change change) {
    if (previewed !== change) {
      throw new SchedulingException(
        'Shoresh has to ask before it does this. Nothing was done.'
      );
    }
  }

  /** Ties the ticket to state too, unsaid: a change since makes the ticket stale. */
  public static void stateIs(String now) {
    state = now ?? '';
  }

  /** A change that asks first: what it would do, said from the camp as it is now. */
  public interface Preview {
    /** What the change would do, in plain words; null when this call takes nothing away. */
    String preview(Map<String, Object> body);
  }

  /**
   * Runs change on its body as the runner does, asking first when it is a Preview: given is the
   * confirm the runner took out of the body (taken), or null.
   */
  public static String run(
    AgentRequest.Change change,
    Map<String, Object> body,
    String given
  ) {
    String notYet = change instanceof Preview
      ? notYet(change, body, given)
      : null;
    // Done, on its yes too: checked again then, since the camp may have changed since.
    return notYet ?? change.run(body);
  }

  /**
   * What to answer instead of doing a Preview's change (its question), or null when it goes
   * ahead: it takes nothing away, or given is the confirm its question gives.
   */
  private static String notYet(
    AgentRequest.Change change,
    Map<String, Object> body,
    String given
  ) {
    // The ticket's request: the body as sent, confirm aside, before the preview reads it; as a
    // digest, so a large camp's request is never held twice over (CORE-6.22).
    String sent = AgentRequestInOrder.digestOf(body);
    String words = ((Preview) change).preview(body);
    previewed = change;
    if (words == null) {
      return null;
    }
    String ticket = ticketFor(words, sent);
    if (ticket.equals(given)) {
      return null;
    }
    refuseAsTheYesWould(change, body);
    return question(words, ticket, given);
  }

  /** Starts a background job, unless a change is being tried (API-1.181): its id, or null. */
  public static Id executeBatch(Database.Batchable<Object> job, Integer size) {
    return trying ? null : Database.executeBatch(job, size);
  }

  /**
   * API-1.181: check before asking. The change is tried as the yes would make it and taken back
   * at once, so whatever its yes would be refused for (an elective over its seats at Finalize,
   * seats still being worked on at Clear, a version kept as history) is refused now, in the same
   * words, and nobody is asked a question whose yes can't be done. Nothing it tried is kept: its
   * rows are rolled back, no background save starts and nothing is sent (trying), and neither its
   * Undo nor what its days had no room for is answered.
   */
  private static void refuseAsTheYesWould(
    AgentRequest.Change change,
    Map<String, Object> body
  ) {
    Savepoint before = Database.setSavepoint();
    trying = true;
    try {
      change.run(body.clone());
    } finally {
      trying = false;
      Database.rollback(before);
      AgentUndoHeld.forget();
      NotPlacedUnsaid.forget();
    }
  }

  /**
   * That nothing was done yet, or refused when given is another confirm. Either way the preview
   * and its confirm go back as parts.
   */
  private static String question(String words, String ticket, String given) {
    asked = new Map<String, String>{ 'preview' => words, 'confirm' => ticket };
    if (String.isBlank(given)) {
      return NOT_YET + ' ' + words;
    }
    throw new AgentWeeks.ConflictException(
      'Nothing was done: confirm is not the one for this, or something changed since it was shown. Now it would be: ' +
      words
    );
  }

  /** confirm, taken out of the body (a Preview's), so the change reads only its own fields. */
  public static String taken(Map<String, Object> body) {
    Object given = body.remove(FIELD);
    return given == null ? null : String.valueOf(given).trim();
  }

  /**
   * The ticket: the same person, address, request (sent: the digest of its fields in order,
   * confirm aside, AgentRequestInOrder.digestOf) and preview always give the same one.
   */
  @TestVisible
  private static String ticketFor(String words, String sent) {
    String said = String.join(
      new List<String>{
        UserInfo.getUserId(),
        RestContext.request.requestURI,
        sent,
        words,
        state
      },
      '\n'
    );
    return EncodingUtil.convertToHex(
        Crypto.generateDigest('SHA-256', Blob.valueOf(said))
      )
      .left(12);
  }
}
