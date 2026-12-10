/**
 * A refusal said to the person on a screen, or to an AI (docs/protocol/api.md API-1.105). A screen
 * may tell the director what to do next ("First choose another location for that activity"); an AI
 * is told only what is wrong, since a smaller AI reads advice as an instruction and repairs things
 * itself, unasked. The door that answers (AgentRequest, IncomingDoors, OutgoingDoors) says who is
 * listening.
 */
public with sharing class AgentRefusal {
  // Set by a door alone, for the request it answers (AgentRequest, IncomingDoors, OutgoingDoors).
  public static Boolean forAgent = false;
  // The screen's advice for something changed or gone since it was read.
  private static final String RELOAD = 'Reload the page';

  /** The screen's sentence, or the agent's. */
  public static String say(String screen, String agent) {
    return forAgent ? agent : screen;
  }

  /** The problem, then the screen's advice; an agent hears the problem alone. */
  public static String withFix(String problem, String fix) {
    return forAgent ? problem : problem + ' ' + fix;
  }

  /**
   * The problem, then the screen's "Reload the page."; an agent hears the problem alone (an AI
   * has no page). The screen's reload advice is spelled here and nowhere else
   * (npm run check:refusal-advice, docs/ci-setup.md CI-9).
   */
  public static String reload(String problem) {
    return withFix(problem, RELOAD + '.');
  }

  /**
   * reload(problem), the screen's advice going on: "Reload the page and try again." goingOn is the
   * rest of that sentence, lowercase and with no period ("and try again"); reloadOr's is the same.
   */
  public static String reload(String problem, String goingOn) {
    return withFix(problem, RELOAD + ' ' + goingOn + '.');
  }

  /**
   * The problem, then on a screen "Reload the page <goingOn>."; an agent hears the problem and its
   * own next step (agentFix) instead.
   */
  public static String reloadOr(
    String problem,
    String goingOn,
    String agentFix
  ) {
    return say(
      problem + ' ' + RELOAD + ' ' + goingOn + '.',
      problem + ' ' + agentFix
    );
  }

  /**
   * After what wasn't saved ("Who leads it"): " wasn't saved.", and on a screen how to change it
   * again.
   */
  public static String wasNotSaved() {
    return say(
      ' wasn\'t saved: ' + RELOAD.toLowerCase() + ' and change it again.',
      ' wasn\'t saved.'
    );
  }

  /**
   * A failure an AI door says in its own words (before, then the failure's own words, then
   * after), keeping its kind, so it is answered the same from every door (API-1.177): someone
   * else's change stays a conflict (409), Shoresh's or the screen's refusal stays a refusal (400),
   * and anything else stays Shoresh not knowing why (500), with its one support code.
   */
  public static Exception wrapped(String before, Exception e, String after) {
    return sameKind(e, (before ?? '') + ScreenErrors.words(e) + (after ?? ''));
  }

  /** wrapped(before, e, after) with nothing after. */
  public static Exception wrapped(String before, Exception e) {
    return wrapped(before, e, null);
  }

  /** The door's own sentence for e (made from ScreenErrors.words(e) once), as e's kind. */
  public static Exception sameKind(Exception e, String said) {
    return FailureKind.of(e, said);
  }
}
